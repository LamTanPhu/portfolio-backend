/**
 * @fileoverview UpdateEducationCommand
 *
 * Updates an education record and invalidates the public cache.
 */

import type { IEducationReadRepository } from '../../../../domain/repositories/education/IEducationReadRepository'
import { NotFoundError } from '../../../../domain/errors/NotFoundError'
import { DateRange } from '../../../../domain/value-objects/DateRange'
import { Injectable, Inject } from '@nestjs/common'
import type {
    IEducationWriteRepository,
    UpdateEducationInput,
} from '../../../../domain/repositories/education/IEducationWriteRepository'
import type { ICacheInvalidationService } from '../../../ports/ICacheInvalidationService'
import type { EducationDTO } from '../../../dtos/education/EducationDTO'
import { CACHE_INVALIDATION_SERVICE } from '../../../../application/ports/cache.tokens'

interface UpdateInput extends UpdateEducationInput {
    id: number
}

@Injectable()
export class UpdateEducationCommand {
    constructor(
        @Inject('IEducationWriteRepository')
        private readonly repo: IEducationWriteRepository,

        @Inject(CACHE_INVALIDATION_SERVICE)
        private readonly cacheService: ICacheInvalidationService,
        @Inject('IEducationReadRepository')
        private readonly readRepo: IEducationReadRepository,
    ) {}

    async execute(input: UpdateInput): Promise<EducationDTO> {
        const { id, ...data } = input
        if (data.startedAt !== undefined || data.endedAt !== undefined)
            await this.assertDateOrder(id, data.startedAt, data.endedAt)

        const updated = await this.repo.update(id, data)

        // Always invalidate public list cache after update
        await this.cacheService.invalidatePublicEducation()

        return {
            id: updated.id,
            degreeName: updated.degreeName,
            instituteName: updated.instituteName,
            instituteUrl: updated.instituteUrl,
            startedAt: updated.startedAt.toISOString(),
            endedAt: updated.endedAt?.toISOString() ?? null,
            isCompleted: updated.isCompleted,
            isPublic: updated.isPublic,
        }
    }

    // A PATCH may carry only one of the two dates, so compare against the stored one.
    private async assertDateOrder(id: number, start?: Date, end?: Date | null): Promise<void> {
        const current = (await this.readRepo.findAll()).find((record) => record.id === id)
        if (!current) throw new NotFoundError(`Education not found: ${id}`)
        const storedEnd = current.endedAt ? new Date(current.endedAt) : null
        new DateRange(start ?? new Date(current.startedAt), end === undefined ? storedEnd : end)
    }
}
