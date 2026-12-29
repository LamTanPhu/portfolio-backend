/**
 * @fileoverview UpdateJobCommand
 *
 * Updates a work experience record and invalidates the public cache.
 */

import type { IJobReadRepository } from '../../../../domain/repositories/job/IJobReadRepository'
import { NotFoundError } from '../../../../domain/errors/NotFoundError'
import { DateRange } from '../../../../domain/value-objects/DateRange'
import { Inject, Injectable } from '@nestjs/common'
import type { IJobWriteRepository, UpdateJobInput } from '../../../../domain/repositories/job/IJobWriteRepository'
import type { JobDTO } from '../../../dtos/JobDTO'
import type { ICacheInvalidationService } from '../../../ports/ICacheInvalidationService'
import { CACHE_INVALIDATION_SERVICE } from '../../../../application/ports/cache.tokens'

interface UpdateInput extends UpdateJobInput {
    id: number
}

@Injectable()
export class UpdateJobCommand {
    constructor(
        @Inject('IJobWriteRepository')
        private readonly repo: IJobWriteRepository,

        @Inject(CACHE_INVALIDATION_SERVICE)
        private readonly cacheService: ICacheInvalidationService,
        @Inject('IJobReadRepository')
        private readonly readRepo: IJobReadRepository,
    ) {}

    async execute(input: UpdateInput): Promise<JobDTO> {
        const { id, ...data } = input
        if (data.startedAt !== undefined || data.endedAt !== undefined)
            await this.assertDateOrder(id, data.startedAt, data.endedAt)

        const updated = await this.repo.update(id, data)

        // Invalidate public list cache after update
        await this.cacheService.invalidatePublicJobs()

        return {
            id: updated.id,
            companyName: updated.companyName,
            role: updated.role,
            startedAt: updated.startedAt.toISOString(),
            endedAt: updated.endedAt?.toISOString() ?? null,
            isEnded: updated.isEnded,
            isPublic: updated.isPublic,
        }
    }

    // A PATCH may carry only one of the two dates, so compare against the stored one.
    private async assertDateOrder(id: number, start?: Date, end?: Date | null): Promise<void> {
        const current = (await this.readRepo.findAll()).find((record) => record.id === id)
        if (!current) throw new NotFoundError(`Job not found: ${id}`)
        const storedEnd = current.endedAt ? new Date(current.endedAt) : null
        new DateRange(start ?? new Date(current.startedAt), end === undefined ? storedEnd : end)
    }
}
