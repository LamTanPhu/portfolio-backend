import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module'
import { BlogModule } from '../blog/blog.module'
import { ProjectModule } from '../project/project.module'
import { AnalyticsController } from './analytics.controller'
import { GetPageViewsQuery } from '../../../application/use-cases/queries/analytics/GetPageViewsQuery'
import { GetProjectViewsQuery } from '../../../application/use-cases/queries/analytics/GetProjectViewsQuery'
import { TrackPageViewCommand } from '../../../application/use-cases/commands/analytics/TrackPageViewCommand'
import { TrackProjectViewCommand } from '../../../application/use-cases/commands/analytics/TrackProjectViewCommand'
import { TrackResumeDownloadCommand } from '../../../application/use-cases/commands/analytics/TrackResumeDownloadCommand'
import { PrismaPageViewRepository } from '../../../infrastructure/database/repositories/PrismaPageViewRepository'
import { PrismaProjectViewRepository } from '../../../infrastructure/database/repositories/PrismaProjectViewRepository'
import { PrismaResumeDownloadRepository } from '../../../infrastructure/database/repositories/PrismaResumeDownloadRepository'
import type { IBlogReadRepository } from '../../../domain/repositories/blog/IBlogReadRepository'
import type { IProjectReadRepository } from '../../../domain/repositories/project/IProjectReadRepository'

// =============================================================================
// AnalyticsModule
// Tracks page views, project views, resume downloads.
// AuthModule imported — JwtAuthGuard on admin GET endpoints needs AuthService.
// ProjectModule imported — TrackProjectViewCommand and GetProjectViewsQuery
// both need IProjectReadRepository to check project existence (exported by
// ProjectModule) before writing/reading a project's view data.
// BlogModule imported — TrackPageViewCommand needs IBlogReadRepository (exported
// by BlogModule) to confirm a /blog/<slug> route is a real, published post.
// =============================================================================
@Module({
    imports: [AuthModule, ProjectModule, BlogModule],
    controllers: [AnalyticsController],
    providers: [
        // ─── Repositories ───────────────────────────────────────────────────────
        PrismaPageViewRepository,
        PrismaResumeDownloadRepository,
        PrismaProjectViewRepository,

        // ─── Interface tokens ───────────────────────────────────────────────────
        { provide: 'IPageViewRepository', useExisting: PrismaPageViewRepository },
        { provide: 'IResumeDownloadRepository', useExisting: PrismaResumeDownloadRepository },
        { provide: 'IProjectViewRepository', useExisting: PrismaProjectViewRepository },

        // ─── Use cases ──────────────────────────────────────────────────────────
        {
            provide: GetPageViewsQuery,
            useFactory: (repo: PrismaPageViewRepository) => new GetPageViewsQuery(repo),
            inject: [PrismaPageViewRepository],
        },
        {
            provide: GetProjectViewsQuery,
            useFactory: (viewRepo: PrismaProjectViewRepository, projectRepo: IProjectReadRepository) =>
                new GetProjectViewsQuery(viewRepo, projectRepo),
            inject: [PrismaProjectViewRepository, 'IProjectReadRepository'],
        },
        {
            provide: TrackPageViewCommand,
            useFactory: (
                repo: PrismaPageViewRepository,
                blogRepo: IBlogReadRepository,
                projectRepo: IProjectReadRepository,
            ) => new TrackPageViewCommand(repo, blogRepo, projectRepo),
            inject: [PrismaPageViewRepository, 'IBlogReadRepository', 'IProjectReadRepository'],
        },
        {
            provide: TrackResumeDownloadCommand,
            useFactory: (repo: PrismaResumeDownloadRepository) => new TrackResumeDownloadCommand(repo),
            inject: [PrismaResumeDownloadRepository],
        },
        {
            provide: TrackProjectViewCommand,
            useFactory: (viewRepo: PrismaProjectViewRepository, projectRepo: IProjectReadRepository) =>
                new TrackProjectViewCommand(viewRepo, projectRepo),
            inject: [PrismaProjectViewRepository, 'IProjectReadRepository'],
        },
    ],

    // IResumeDownloadRepository exported for DataRetentionTask (root-level
    // provider in AppModule) to inject — same pattern AuthModule uses for
    // ITokenRepository → TokenCleanupTask.
    exports: [{ provide: 'IResumeDownloadRepository', useExisting: PrismaResumeDownloadRepository }],
})
export class AnalyticsModule {}
