import { Injectable, Inject } from '@nestjs/common'
import { NotFoundError } from '../../../../domain/errors/NotFoundError'
import type { IPageViewRepository } from '../../../../domain/repositories/analytics/IPageViewRepository'
import type { IBlogReadRepository } from '../../../../domain/repositories/blog/IBlogReadRepository'
import type { IProjectReadRepository } from '../../../../domain/repositories/project/IProjectReadRepository'

// =============================================================================
// Routes the frontend actually serves. Keep in sync with the public pages in the
// frontend's app/ directory — a page added there and missing here is simply not
// counted (the ping is rejected), it never breaks anything.
// =============================================================================
const STATIC_ROUTES: ReadonlySet<string> = new Set(['/', '/about', '/blog', '/projects', '/contact'])

// /blog/<slug> and /projects/<slug> — the slug must belong to a published item.
const DYNAMIC_ROUTE = /^\/(blog|projects)\/([a-z0-9-]+)$/

// =============================================================================
// TrackPageViewCommand
// Increments per-route view counter — called on every page load.
// Upsert pattern in repository — O(1), atomic, no race condition.
//
// Why routes are validated here, not just shape-checked in the DTO: the endpoint
// is public and every NEW route string becomes a NEW row in page_views. A shape
// check alone ('/a', '/b', '/c' ... all pass) lets anyone grow that table without
// bound and pollute the analytics with junk paths (bot probes, 404s). So only
// real pages count: the fixed public routes, plus blog/project detail routes
// whose slug exists AND is published — an unpublished draft is reported as "not
// tracked", identical to a slug that never existed, so this endpoint cannot be
// used to confirm that a draft exists (same rule as TrackProjectViewCommand).
// =============================================================================
@Injectable()
export class TrackPageViewCommand {
    constructor(
        @Inject('IPageViewRepository')
        private readonly repo: IPageViewRepository,

        @Inject('IBlogReadRepository')
        private readonly blogRepo: IBlogReadRepository,

        @Inject('IProjectReadRepository')
        private readonly projectRepo: IProjectReadRepository,
    ) {}

    async execute(route: string): Promise<void> {
        if (!(await this.isTrackable(route))) {
            throw new NotFoundError(`Route is not tracked: ${route}`)
        }

        await this.repo.increment(route)
    }

    private async isTrackable(route: string): Promise<boolean> {
        if (STATIC_ROUTES.has(route)) return true

        const match = DYNAMIC_ROUTE.exec(route)
        if (!match) return false

        const [, section, slug] = match as unknown as [string, 'blog' | 'projects', string]

        // One indexed, id-only lookup — NOT findBySlug(), which would pull the whole
        // post (content + a second query for tags) just to answer yes/no.
        return section === 'blog'
            ? this.blogRepo.existsPublishedBySlug(slug)
            : this.projectRepo.existsPublishedBySlug(slug)
    }
}
