/**
 * @fileoverview analytics.e2e-spec.ts
 *
 * Covers the three public tracking endpoints and the admin report. A
 * project-view needs a real project id to satisfy the foreign key, so this
 * file creates and cleans up one project of its own rather than depending
 * on project.e2e-spec.ts's data (spec files must not depend on each other's
 * side effects or on run order across files).
 *
 * POST /api/analytics/resume-download is throttled to 5/60s — this file
 * only calls it twice, well under budget, so no rate-limit accounting notes
 * are needed here the way auth/contact needed them.
 */

import type { INestApplication } from '@nestjs/common'
import type { Server } from 'http'
import { createTestApp } from './utils/create-test-app'
import { api, authHeader } from './utils/http'
import { loginAsAdmin } from './utils/auth'
import { unique } from './utils/unique'

describe('Analytics (e2e)', () => {
    let app: INestApplication<Server>
    let accessToken: string
    let projectId: number
    let draftProjectId: number
    let projectSlug: string
    let draftProjectSlug: string
    // Page views are only counted for real pages (see TrackPageViewCommand): a known
    // public route, or a published blog/project slug.
    const route = '/about'

    beforeAll(async () => {
        app = await createTestApp()
        ;({ accessToken } = await loginAsAdmin(app))

        const res = await api(app)
            .post('/api/projects')
            .set(...authHeader(accessToken))
            .send({
                name: unique('analytics-target-project'),
                description: 'Exists only so project-view tracking has a real id to target.',
                techStack: ['TypeScript'],
                isOpenSource: false,
                // Project-view tracking is public and only accepts PUBLISHED projects.
                isPublished: true,
            })
            .expect(201)
        ;({ id: projectId, slug: projectSlug } = res.body as { id: number; slug: string })

        const draft = await api(app)
            .post('/api/projects')
            .set(...authHeader(accessToken))
            .send({
                name: unique('analytics-draft-project'),
                description: 'An unpublished project — its id must not be confirmable by the public endpoint.',
                techStack: ['TypeScript'],
                isOpenSource: false,
            })
            .expect(201)
        ;({ id: draftProjectId, slug: draftProjectSlug } = draft.body as { id: number; slug: string })
    })

    afterAll(async () => {
        for (const id of [projectId, draftProjectId]) {
            await api(app)
                .delete(`/api/projects/${id}`)
                .set(...authHeader(accessToken))
        }
        await app.close()
    })

    describe('POST /api/analytics/page-view', () => {
        it('rejects a route not starting with /', async () => {
            await api(app).post('/api/analytics/page-view').send({ route: 'no-leading-slash' }).expect(400)
        })

        it('rejects a route with disallowed characters', async () => {
            await api(app).post('/api/analytics/page-view').send({ route: '/Has_Underscore!' }).expect(400)
        })

        it('accepts a known public route with no auth required', async () => {
            const res = await api(app).post('/api/analytics/page-view').send({ route }).expect(201)
            expect((res.body as { success: boolean }).success).toBe(true)
        })

        it('accepts the detail route of a PUBLISHED project', async () => {
            await api(app)
                .post('/api/analytics/page-view')
                .send({ route: `/projects/${projectSlug}` })
                .expect(201)
        })

        // The table is public-writable: a well-formed route that is not a real page must
        // NOT create a row, or anyone could grow page_views without bound.
        it('rejects a well-formed route that is not a real page (404, nothing recorded)', async () => {
            const junk = `/junk-${Date.now()}`
            await api(app).post('/api/analytics/page-view').send({ route: junk }).expect(404)

            const res = await api(app)
                .get('/api/analytics/page-views')
                .set(...authHeader(accessToken))
                .expect(200)
            expect((res.body as { route: string }[]).some((p) => p.route === junk)).toBe(false)
        })

        it('rejects the detail route of a slug that does not exist', async () => {
            await api(app).post('/api/analytics/page-view').send({ route: '/blog/no-such-post-anywhere' }).expect(404)
            await api(app).post('/api/analytics/page-view').send({ route: '/projects/no-such-project' }).expect(404)
        })

        // SECURITY: same rule as project-view — a draft must look exactly like a missing slug.
        it('rejects the detail route of an UNPUBLISHED project, exactly like a missing one', async () => {
            await api(app)
                .post('/api/analytics/page-view')
                .send({ route: `/projects/${draftProjectSlug}` })
                .expect(404)
        })

        it('does not track admin or unknown sections', async () => {
            await api(app).post('/api/analytics/page-view').send({ route: '/admin/blog' }).expect(404)
            await api(app).post('/api/analytics/page-view').send({ route: '/wp-admin' }).expect(404)
        })
    })

    describe('POST /api/analytics/project-view/:id', () => {
        it('accepts a view for an existing project', async () => {
            const res = await api(app).post(`/api/analytics/project-view/${projectId}`).expect(201)
            expect((res.body as { success: boolean }).success).toBe(true)
        })

        // SECURITY regression: this endpoint is public. Answering 201 for an
        // unpublished project's id would let anyone enumerate which draft ids exist.
        it('returns 404 for an UNPUBLISHED project, exactly like a missing id', async () => {
            await api(app).post(`/api/analytics/project-view/${draftProjectId}`).expect(404)
            await api(app).post('/api/analytics/project-view/999999999').expect(404)
        })
    })

    describe('POST /api/analytics/resume-download', () => {
        it('records a resume download with no auth required', async () => {
            const res = await api(app).post('/api/analytics/resume-download').expect(201)
            expect((res.body as { success: boolean }).success).toBe(true)
        })
    })

    describe('GET /api/analytics/page-views', () => {
        it('requires authentication', async () => {
            await api(app).get('/api/analytics/page-views').expect(401)
        })

        it('reflects the page view just recorded', async () => {
            const res = await api(app)
                .get('/api/analytics/page-views')
                .set(...authHeader(accessToken))
                .expect(200)

            const body = res.body as { route: string; count: number }[]
            const found = body.find((p) => p.route === route)
            expect(found).toBeDefined()
            expect(found!.count).toBeGreaterThanOrEqual(1)
        })
    })
})
