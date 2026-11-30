import { ProjectSummaryDTO } from '../../../application/dtos/ProjectDTO'
import type { Project } from '../../entities/Project'

// =============================================================================
// IProjectReadRepository
// Read interface for Project aggregate — separated from write per ISP.
// findAll returns all projects — admin use only.
// findPublished returns summaries — description excluded at repository level.
// findById and findBySlug return full project including description.
//
// existsPublishedBySlug answers ONE yes/no question with a single indexed
// lookup that reads no description — use it instead of findBySlug() whenever
// only existence + published state matters (e.g. page-view tracking).
// =============================================================================
export interface IProjectReadRepository {
    findAll(): Promise<ProjectSummaryDTO[]>
    findPublished(): Promise<ProjectSummaryDTO[]>
    findById(id: number): Promise<Project | null>
    findBySlug(slug: string): Promise<Project | null>
    existsPublishedBySlug(slug: string): Promise<boolean>
}
