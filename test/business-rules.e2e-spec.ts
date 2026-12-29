import type { INestApplication } from '@nestjs/common'
import type { Server } from 'http'
import { loginAsAdmin } from './utils/auth'
import { createTestApp } from './utils/create-test-app'
import { api } from './utils/http'

describe('Business rules (e2e)', () => {
    let app: INestApplication<Server>
    let token: string

    beforeAll(async () => {
        app = await createTestApp()
        token = `Bearer ${(await loginAsAdmin(app)).accessToken}`
    })

    afterAll(async () => {
        await app.close()
    })

    const post = (path: string, body: object) => api(app).post(path).set('Authorization', token).send(body)
    const patch = (path: string, body: object) => api(app).patch(path).set('Authorization', token).send(body)

    it('keeps the original publish date when a published post is edited', async () => {
        const created = await post('/api/blogs', {
            title: `dated ${Date.now()}`,
            content: 'x',
            isPublished: true,
        }).expect(201)
        const { id, publishedAt } = created.body as { id: number; publishedAt: string }

        const edited = await patch(`/api/blogs/${id}`, { content: 'y', isPublished: true }).expect(200)

        expect((edited.body as { publishedAt: string }).publishedAt).toBe(publishedAt)
    })

    it('clears a job end date and rejects an end date before the start date', async () => {
        const job = { companyName: 'A', role: 'dev', startedAt: '2024-01-01' }
        await post('/api/jobs', { ...job, endedAt: '2023-01-01' }).expect(400)
        const created = await post('/api/jobs', { ...job, endedAt: '2025-01-01', isEnded: true }).expect(201)
        const url = `/api/jobs/${(created.body as { id: number }).id}`

        await patch(url, { endedAt: '2000-01-01' }).expect(400)
        const reopened = await patch(url, { endedAt: null, isEnded: false }).expect(200)

        expect((reopened.body as { endedAt: string | null }).endedAt).toBeNull()
    })

    it('rejects a project URL without a protocol', async () => {
        await post('/api/projects', { name: `p ${Date.now()}`, description: 'd', repoUrl: 'github.com/a/b' }).expect(
            400,
        )
    })
})
