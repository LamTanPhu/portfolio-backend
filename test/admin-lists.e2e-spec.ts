import type { INestApplication } from '@nestjs/common'
import type { Server } from 'http'
import { loginAsAdmin } from './utils/auth'
import { createTestApp } from './utils/create-test-app'
import { api } from './utils/http'

describe('Admin listings (e2e)', () => {
    let app: INestApplication<Server>
    let accessToken: string

    beforeAll(async () => {
        app = await createTestApp()
        ;({ accessToken } = await loginAsAdmin(app))
    })

    afterAll(async () => {
        await app.close()
    })

    it.each(['skills', 'jobs', 'education', 'certifications', 'social'])(
        'GET /api/%s/admin requires a token',
        async (path) => {
            await api(app).get(`/api/${path}/admin`).expect(401)
            await api(app).get(`/api/${path}/admin`).set('Authorization', `Bearer ${accessToken}`).expect(200)
        },
    )

    it('returns a hidden skill to the admin only', async () => {
        const name = `hidden-${Date.now()}`
        await api(app)
            .post('/api/skills')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ name, category: 'other', isPublic: false })
            .expect(201)

        const admin = await api(app).get('/api/skills/admin').set('Authorization', `Bearer ${accessToken}`).expect(200)
        const open = await api(app).get('/api/skills').expect(200)

        expect(admin.body).toEqual(expect.arrayContaining([expect.objectContaining({ name, isPublic: false })]))
        expect(open.body).not.toEqual(expect.arrayContaining([expect.objectContaining({ name })]))
    })
})
