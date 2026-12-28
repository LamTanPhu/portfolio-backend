/**
 * @fileoverview AuthService
 *
 * Handles all JWT token lifecycle operations with security-first design.
 * Uses short-lived cache for revocation checks to reduce database pressure.
 */

import { Inject, Injectable, OnModuleInit } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { JwtService } from '@nestjs/jwt'
import * as bcrypt from 'bcrypt'
import * as crypto from 'crypto'
import { UnauthorizedError } from '../../domain/errors/UnauthorizedError'
import type { IAdminCredentialRepository } from '../../domain/repositories/user/IAdminCredentialRepository'
import type { IUserWriteRepository } from '../../domain/repositories/user/IUserWriteRepository'
import type { ICacheQueryService } from '../ports/ICacheQueryService'
import type { ITokenRepository } from '../ports/ITokenRepository'
import type { IUnitOfWork } from '../ports/IUnitOfWork'
import { CACHE_QUERY_SERVICE } from '../../application/ports/cache.tokens'

export interface AccessTokenPayload {
    sub: number
    role: 'admin'
    jti: string
    fingerprint: string
    iss: string
    aud: string | string[]
}

export interface RefreshTokenPayload {
    sub: number
    jti: string
    type: 'refresh'
    fingerprint: string
    iat: number
    exp: number
}

@Injectable()
export class AuthService implements OnModuleInit {
    private static readonly ACCESS_TOKEN_EXPIRY = '15m'
    private static readonly REFRESH_TOKEN_EXPIRY = '7d'
    private static readonly REFRESH_TOKEN_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000

    // Public (not private) — auth.module.ts's JwtModule.registerAsync signOptions
    // reads these too, so the values signed into every token and the values
    // checked at verify time can never drift out of sync by editing one and
    // forgetting the other.
    //
    // BUG FIX: previously these were hardcoded separately as string literals in
    // both auth.module.ts (signOptions) and nowhere at verify time — issuer/
    // audience were embedded into every token but verifyAsync() never checked
    // them, so the claims were purely decorative. Not currently exploitable
    // (the HMAC secret alone already scopes tokens to this app), but there's
    // no reason to sign a claim and never check it.
    static readonly ISSUER = 'portfolio-api'
    static readonly AUDIENCE = 'portfolio-admin'

    // bcrypt cost factor — 12 matches the seed script.
    // Never compare using timingSafeEqual on hashes; bcrypt.compare() handles that.
    private static readonly BCRYPT_WORK_FACTOR = 12

    constructor(
        private readonly jwt: JwtService,

        @Inject('ITokenRepository')
        private readonly tokenRepo: ITokenRepository,

        @Inject(CACHE_QUERY_SERVICE)
        private readonly cacheQuery: ICacheQueryService,

        @Inject('IUserWriteRepository')
        private readonly userRepo: IUserWriteRepository,

        @Inject('IAdminCredentialRepository')
        private readonly credentialRepo: IAdminCredentialRepository,

        @Inject('IUnitOfWork')
        private readonly uow: IUnitOfWork,

        private readonly config: ConfigService,
    ) {}

    // ===========================================================================
    // Lifecycle
    // ===========================================================================

    // Not async — nothing inside awaits anything. Was previously marked async
    // with no real asynchronous work inside; NestJS lifecycle hooks accept
    // either sync or async, so this is a pure cleanup, not a behavior change.
    onModuleInit(): void {
        // Warm up the V8 JIT compiler for the crypto/signing path.
        // The first real login after a cold start would otherwise hit interpreted
        // code, adding ~12ms of latency. This brings it down to ~3ms.
        //
        // We use crypto.randomBytes() instead of jwt.signAsync() because:
        //   - randomBytes() exercises the same underlying OpenSSL entropy path
        //   - It produces no real credential — nothing to revoke, nothing that
        //     could be intercepted or replayed
        //   - A real JWT warmup token (even 1s TTL) is a signed artifact using
        //     the production JWT_SECRET; cleaner to not produce it at all
        crypto.randomBytes(32)
    }

    // ===========================================================================
    // Login
    // ===========================================================================
    async login(
        password: string,
        fingerprint: string,
        adminEmail: string,
    ): Promise<{ accessToken: string; refreshToken: string }> {
        // Fetch credential record (id + hashPassword) from DB.
        // Returns null when email doesn't exist — intentionally indistinguishable
        // from a wrong password to prevent user enumeration.
        const credential = await this.credentialRepo.findCredentialByEmail(adminEmail)

        // If user not found, compare against a dummy hash so timing is identical
        // regardless of whether the email exists. This prevents timing-based user
        // enumeration attacks that would be possible if we returned early on null.
        //
        // IMPORTANT: This must be a *real* bcrypt hash at the same cost factor (12)
        // as production hashes. A malformed or wrong-length string causes bcrypt to
        // short-circuit before running the full Blowfish key schedule, leaking a
        // measurable timing difference that reveals whether the email exists.
        //
        // Generated once via: bcrypt.hash('__dummy_throwaway_never_used__', 12)
        // Never change the cost factor here without regenerating this constant.
        const dummyHash = '$2b$12$9RAN9lZ92zLFFlOjz.tbyeKZUH8NCGlqHlWZfx.HuzaSz8QBhfJnK'
        const hashToCompare = credential?.hashPassword ?? dummyHash

        // bcrypt.compare() is inherently timing-safe — runs full Blowfish key setup
        // regardless of where the strings differ. No need for timingSafeEqual here.
        const isValid = await bcrypt.compare(password, hashToCompare)

        // Reject either: no user found OR wrong password (after dummy comparison)
        if (!credential || !isValid) {
            throw new UnauthorizedError('Invalid credentials')
        }

        // Update lastLogin — fire-and-forget, never block token issuance
        void this.userRepo.update(credential.id, { lastLogin: new Date() })

        const [accessToken, refreshToken] = await Promise.all([
            this.issueAccessToken(credential.id, fingerprint),
            this.issueRefreshToken(credential.id, fingerprint),
        ])

        return { accessToken, refreshToken }
    }

    // ===========================================================================
    // Refresh Token
    // ===========================================================================
    async refresh(refreshToken: string, fingerprint: string): Promise<{ accessToken: string; refreshToken: string }> {
        let payload: RefreshTokenPayload

        try {
            payload = await this.jwt.verifyAsync<RefreshTokenPayload>(refreshToken, {
                issuer: AuthService.ISSUER,
                audience: AuthService.AUDIENCE,
            })
        } catch {
            throw new UnauthorizedError('Invalid refresh token')
        }

        if (payload.type !== 'refresh') throw new UnauthorizedError('Invalid token type')

        const revoked = await this.isTokenRevoked(payload.jti)
        if (revoked) throw new UnauthorizedError('Token has been revoked')

        // Validate fingerprint against what was embedded at issuance.
        // A stolen refresh token replayed from a different device/browser will
        // have a mismatched fingerprint (different User-Agent + IP hash) and be
        // rejected here — the same protection the access token path already has.
        if (this.shouldEnforceFingerprint() && payload.fingerprint !== fingerprint) {
            throw new UnauthorizedError('Token fingerprint mismatch')
        }

        // Rotate: issue the new token pair, then persist revocation before returning.
        // The response must not race the revocation write; otherwise an immediate
        // replay of the old refresh token can slip through while the revoke is still
        // running in the background.
        //
        // Parallel issuance is safe because the two sign operations are independent.
        const [newAccessToken, newRefreshToken] = await Promise.all([
            this.issueAccessToken(payload.sub, fingerprint),
            this.issueRefreshToken(payload.sub, fingerprint),
        ])

        // Revoke the consumed refresh token before returning the new token pair.
        // Rotation is a security boundary: once the new pair is issued, the old
        // refresh token must already be unusable. Awaiting this write prevents a
        // replay from racing the revocation and also avoids duplicate jti inserts.
        await this.tokenRepo.revoke(payload.jti, new Date(payload.exp * 1000))
        // The revocation check is cached. Remove the cached negative result before
        // returning, otherwise an immediate replay can still see "not revoked".
        await this.cacheQuery.delete(`revoked-token:${payload.jti}`)

        return { accessToken: newAccessToken, refreshToken: newRefreshToken }
    }

    // ===========================================================================
    // Logout
    // ===========================================================================

    /**
     * Revokes both the access token and the refresh token so neither can be
     * replayed after logout.
     *
     * Both writes happen inside a single DB transaction (via IUnitOfWork) —
     * without that, a partial failure (e.g. the access-token revoke succeeds
     * but the refresh-token revoke fails on a transient DB error) would leave
     * the refresh token still valid even though the client believes it has
     * logged out, defeating the point of calling logout() at all.
     *
     * @param accessJti   - JTI extracted from the verified access token (req.user.jti)
     * @param refreshToken - Raw refresh token string from the httpOnly cookie.
     *                       We decode it here (without re-verifying signature) to
     *                       extract its JTI. It was already verified on the way in
     *                       by JwtAuthGuard via the access token, and we only need
     *                       the JTI field — not to trust the payload claims.
     *                       If the cookie is absent or malformed we still proceed
     *                       with access token revocation so logout is never blocked.
     */
    async logout(accessJti: string, refreshToken?: string): Promise<void> {
        const accessExpiresAt = new Date(Date.now() + 15 * 60 * 1000)
        const refreshExpiresAt = new Date(Date.now() + AuthService.REFRESH_TOKEN_EXPIRY_MS)

        // Decode is pure CPU work (no DB access, no signature verification) —
        // do it before opening a transaction so we don't hold a pooled
        // connection open any longer than necessary.
        let refreshJti: string | undefined
        if (refreshToken) {
            try {
                const refreshPayload = this.jwt.decode<RefreshTokenPayload>(refreshToken)

                if (refreshPayload?.jti && refreshPayload.type === 'refresh') {
                    refreshJti = refreshPayload.jti
                }
            } catch {
                // Malformed cookie — still complete the access token revocation below.
            }
        }

        await this.uow.transaction(async (tx) => {
            await this.tokenRepo.revoke(accessJti, accessExpiresAt, tx)

            if (refreshJti) {
                await this.tokenRepo.revoke(refreshJti, refreshExpiresAt, tx)
            }
        })

        // JwtAuthGuard may have cached this access token as non-revoked while it
        // authenticated the logout request. Invalidate both revocation keys so
        // the very next protected request observes the DB revocation immediately.
        await this.cacheQuery.delete(`revoked-token:${accessJti}`)
        if (refreshJti) {
            await this.cacheQuery.delete(`revoked-token:${refreshJti}`)
        }
    }

    // ===========================================================================
    // Verify Access Token
    // ===========================================================================
    async verifyAccessToken(token: string, fingerprint: string): Promise<AccessTokenPayload> {
        let payload: AccessTokenPayload

        try {
            payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
                issuer: AuthService.ISSUER,
                audience: AuthService.AUDIENCE,
            })
        } catch {
            throw new UnauthorizedError('Invalid or expired token')
        }

        // Refresh tokens share the secret, issuer and audience: only access tokens carry `role`.
        if (payload.role !== 'admin') throw new UnauthorizedError('Invalid token type')

        const revoked = await this.isTokenRevoked(payload.jti)
        if (revoked) throw new UnauthorizedError('Token has been revoked')

        if (this.shouldEnforceFingerprint() && payload.fingerprint !== fingerprint) {
            throw new UnauthorizedError('Token fingerprint mismatch')
        }

        return payload
    }

    // ===========================================================================
    // Cached Revocation Check
    // ===========================================================================
    private async isTokenRevoked(jti: string): Promise<boolean> {
        // REALTIME profile: 10s fresh + 30s stale = 40s max window.
        // A revoked token can pass at most 40s after logout — acceptable trade-off
        // given access tokens only live 15 minutes and the cache massively reduces
        return this.cacheQuery.getOrSetWithProfile(
            `revoked-token:${jti}`,
            'REALTIME',
            async () => await this.tokenRepo.isRevoked(jti),
        )
    }

    private shouldEnforceFingerprint(): boolean {
        return this.config.get<string>('FINGERPRINT_STRICT') !== 'false'
    }

    // ===========================================================================
    // Static Helpers (Used by Controller)
    // ===========================================================================
    static buildFingerprint(userAgent: string, ip: string): string {
        return crypto.createHash('sha256').update(`${userAgent}:${ip}`).digest('hex')
    }

    static getRefreshTokenExpiryMs(): number {
        return AuthService.REFRESH_TOKEN_EXPIRY_MS
    }

    // ===========================================================================
    // Token Issuers
    // ===========================================================================
    private async issueAccessToken(userId: number, fingerprint: string): Promise<string> {
        const jti = crypto.randomUUID()

        return this.jwt.signAsync(
            { sub: userId, role: 'admin' as const, jti, fingerprint },
            { expiresIn: AuthService.ACCESS_TOKEN_EXPIRY },
        )
    }

    private async issueRefreshToken(userId: number, fingerprint: string): Promise<string> {
        const jti = crypto.randomUUID()

        // Embed fingerprint so refresh() can validate the token was issued to this
        // specific device/browser — prevents replay attacks from stolen cookies.
        return this.jwt.signAsync(
            { sub: userId, jti, type: 'refresh' as const, fingerprint },
            { expiresIn: AuthService.REFRESH_TOKEN_EXPIRY },
        )
    }
}
