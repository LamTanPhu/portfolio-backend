/**
 * @fileoverview BlogModule
 *
 * Organizes all Blog-related concerns following Clean Architecture.
 * - Controllers
 * - Application Use Cases (Commands & Queries)
 * - Infrastructure Implementations
 */

import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module'

import { BlogController } from './blog.controller'

// Use Cases
import { CreateBlogCommand } from '../../../application/use-cases/commands/blog/CreateBlogCommand'
import { UpdateBlogCommand } from '../../../application/use-cases/commands/blog/UpdateBlogCommand'
import { DeleteBlogCommand } from '../../../application/use-cases/commands/blog/DeleteBlogCommand'
import { GetPublishedBlogsQuery } from '../../../application/use-cases/queries/blog/GetPublishedBlogsQuery'
import { GetAllBlogsQuery } from '../../../application/use-cases/queries/blog/GetAllBlogsQuery'
import { GetBlogBySlugQuery } from '../../../application/use-cases/queries/blog/GetBlogBySlugQuery'
import { GetBlogForAdminQuery } from '../../../application/use-cases/queries/blog/GetBlogForAdminQuery'
import { SearchBlogsQuery } from '../../../application/use-cases/queries/blog/SearchBlogsQuery'

// Repositories
import { PrismaBlogReadRepository } from '../../../infrastructure/database/repositories/blog/PrismaBlogReadRepository'
import { PrismaBlogWriteRepository } from '../../../infrastructure/database/repositories/blog/PrismaBlogWriteRepository'
import { CacheInfrastructureModule } from '../../../infrastructure/cache/cache.module'

// Cache

@Module({
    imports: [
        AuthModule,
        CacheInfrastructureModule, // ← Important: brings cache services
    ],

    controllers: [BlogController],

    providers: [
        PrismaBlogReadRepository,
        PrismaBlogWriteRepository,

        // Read / Write Ports
        {
            provide: 'IBlogReadRepository',
            useExisting: PrismaBlogReadRepository,
        },
        {
            provide: 'IBlogWriteRepository',
            useExisting: PrismaBlogWriteRepository,
        },

        // Use Cases
        GetPublishedBlogsQuery,
        GetAllBlogsQuery,
        GetBlogBySlugQuery,
        GetBlogForAdminQuery,
        SearchBlogsQuery,
        CreateBlogCommand,
        UpdateBlogCommand,
        DeleteBlogCommand,
    ],

    // IBlogReadRepository exported for AnalyticsModule's TrackPageViewCommand, which
    // checks that a /blog/<slug> route belongs to a published post before counting it
    // (same pattern ProjectModule uses for IProjectReadRepository).
    exports: [{ provide: 'IBlogReadRepository', useExisting: PrismaBlogReadRepository }],
})
export class BlogModule {}
