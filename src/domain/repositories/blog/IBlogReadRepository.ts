// src/domain/repositories/blog/IBlogReadRepository.ts
import type { Blog } from '../../entities/Blog'
import type { BlogSummary } from '../../projections/BlogSummary'

// =============================================================================
// IBlogReadRepository
// Read interface for Blog aggregate.
// Separated from write — ISP enforced.
//
// findPublished and findAll return lightweight projections:
// - optimized for list rendering
// - excludes large content field
//
// findById and findBySlug return full Blog aggregate.
//
// existsPublishedBySlug answers ONE yes/no question with a single indexed
// lookup that reads no content and no tags — use it instead of findBySlug()
// whenever only existence + published state matters (e.g. page-view tracking).
// =============================================================================
export interface IBlogReadRepository {
    findPublished(): Promise<BlogSummary[]>
    findAll(): Promise<BlogSummary[]>
    search(query: string, limit?: number): Promise<BlogSummary[]>

    findById(id: number): Promise<Blog | null>
    findBySlug(slug: string): Promise<Blog | null>
    existsPublishedBySlug(slug: string): Promise<boolean>
}
