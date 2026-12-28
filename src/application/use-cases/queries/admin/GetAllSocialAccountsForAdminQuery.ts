import { Inject, Injectable } from '@nestjs/common'

import type { ISocialAccountReadRepository } from '../../../../domain/repositories/social/ISocialAccountReadRepository'
import type { SocialAccountDTO } from '../../../dtos/SocialAccountDTO'

/** Includes hidden records, so deliberately uncached and only exposed behind JwtAuthGuard. */
@Injectable()
export class GetAllSocialAccountsForAdminQuery {
    constructor(
        @Inject('ISocialAccountReadRepository')
        private readonly repo: ISocialAccountReadRepository,
    ) {}

    async execute(): Promise<SocialAccountDTO[]> {
        const accounts = await this.repo.findAll()
        return accounts.map(({ id, name, url, imageUrl, isPublic }) => ({ id, name, url, imageUrl, isPublic }))
    }
}
