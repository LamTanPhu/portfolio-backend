/**
 * @fileoverview TrackPageViewCommand Unit Tests
 *
 * The endpoint is public and every new route string becomes a new row, so the
 * command only counts REAL pages: the fixed public routes, plus blog/project
 * detail routes whose slug exists and is published. Everything else is rejected
 * with NotFoundError and never reaches the repository.
 */

import { Test, TestingModule } from '@nestjs/testing'
import { TrackPageViewCommand } from './TrackPageViewCommand'
import { NotFoundError } from '../../../../domain/errors/NotFoundError'

const mockRepo = { increment: jest.fn(), findByRoute: jest.fn(), findAll: jest.fn() }
const mockBlogRepo = { existsPublishedBySlug: jest.fn(), findBySlug: jest.fn() }
const mockProjectRepo = { existsPublishedBySlug: jest.fn(), findBySlug: jest.fn() }

describe('TrackPageViewCommand', () => {
    let command: TrackPageViewCommand

    beforeEach(async () => {
        jest.clearAllMocks()
        mockRepo.increment.mockResolvedValue(undefined)
        mockBlogRepo.existsPublishedBySlug.mockResolvedValue(true)
        mockProjectRepo.existsPublishedBySlug.mockResolvedValue(true)

        const module: TestingModule = await Test.createTestingModule({
            providers: [
                TrackPageViewCommand,
                { provide: 'IPageViewRepository', useValue: mockRepo },
                { provide: 'IBlogReadRepository', useValue: mockBlogRepo },
                { provide: 'IProjectReadRepository', useValue: mockProjectRepo },
            ],
        }).compile()

        command = module.get<TrackPageViewCommand>(TrackPageViewCommand)
    })

    describe('fixed public routes', () => {
        it.each(['/', '/about', '/blog', '/projects', '/contact'])(
            'counts %s without touching the DB for lookups',
            async (route) => {
                await command.execute(route)

                expect(mockRepo.increment).toHaveBeenCalledWith(route)
                expect(mockBlogRepo.findBySlug).not.toHaveBeenCalled()
                expect(mockProjectRepo.findBySlug).not.toHaveBeenCalled()
            },
        )
    })

    describe('blog and project detail routes', () => {
        it('counts /blog/<slug> for a published post', async () => {
            await command.execute('/blog/my-post')

            expect(mockBlogRepo.existsPublishedBySlug).toHaveBeenCalledWith('my-post')
            expect(mockProjectRepo.existsPublishedBySlug).not.toHaveBeenCalled()
            expect(mockRepo.increment).toHaveBeenCalledWith('/blog/my-post')
        })

        it('counts /projects/<slug> for a published project', async () => {
            await command.execute('/projects/my-project')

            expect(mockProjectRepo.existsPublishedBySlug).toHaveBeenCalledWith('my-project')
            expect(mockBlogRepo.existsPublishedBySlug).not.toHaveBeenCalled()
            expect(mockRepo.increment).toHaveBeenCalledWith('/projects/my-project')

            // The whole row is never fetched just to answer yes/no.
            expect(mockProjectRepo.findBySlug).not.toHaveBeenCalled()
            expect(mockBlogRepo.findBySlug).not.toHaveBeenCalled()
        })

        it.each([
            ['/blog/ghost', mockBlogRepo],
            ['/projects/ghost', mockProjectRepo],
        ])('rejects %s when the slug does not exist', async (route, repo) => {
            repo.existsPublishedBySlug.mockResolvedValue(false)

            await expect(command.execute(route)).rejects.toThrow(NotFoundError)
            expect(mockRepo.increment).not.toHaveBeenCalled()
        })

        // SECURITY: a draft must be indistinguishable from a missing slug. The repository
        // reports both as `false` (it filters on isPublished itself), so the command
        // cannot tell them apart — and neither can a caller.
        it.each([
            ['/blog/draft-post', mockBlogRepo],
            ['/projects/draft-project', mockProjectRepo],
        ])('rejects %s when it is UNPUBLISHED, with the same error as a missing one', async (route, repo) => {
            repo.existsPublishedBySlug.mockResolvedValue(false)

            await expect(command.execute(route)).rejects.toThrow(`Route is not tracked: ${route}`)
            expect(mockRepo.increment).not.toHaveBeenCalled()
        })

        it('propagates a repository failure instead of silently counting', async () => {
            mockBlogRepo.existsPublishedBySlug.mockRejectedValue(new Error('db down'))

            await expect(command.execute('/blog/my-post')).rejects.toThrow('db down')
            expect(mockRepo.increment).not.toHaveBeenCalled()
        })
    })

    describe('anything else is not a page', () => {
        it.each([
            '/admin',
            '/admin/blog',
            '/admin/blog/my-post/edit',
            '/wp-admin',
            '/random-path',
            '/blog/a/b',
            '/blog/',
            '/about/',
            '/projects/my_project',
            '/Blog/my-post',
            '/projects?sort=recent',
        ])('rejects %s without any lookup or write', async (route) => {
            await expect(command.execute(route)).rejects.toThrow(NotFoundError)

            expect(mockRepo.increment).not.toHaveBeenCalled()
            expect(mockBlogRepo.existsPublishedBySlug).not.toHaveBeenCalled()
            expect(mockProjectRepo.existsPublishedBySlug).not.toHaveBeenCalled()
        })
    })

    it('propagates an error if the repository throws', async () => {
        mockRepo.increment.mockRejectedValue(new Error('db unavailable'))

        await expect(command.execute('/about')).rejects.toThrow('db unavailable')
    })
})
