/**
 * @fileoverview UpdateCertificationCommand
 *
 * Updates a certification and invalidates relevant caches.
 * If the certification is published, the public list cache is cleared.
 */

import type { ICertificationReadRepository } from '../../../../domain/repositories/certification/ICertificationReadRepository'
import { NotFoundError } from '../../../../domain/errors/NotFoundError'
import { DateRange } from '../../../../domain/value-objects/DateRange'
import { Inject, Injectable } from '@nestjs/common'
import { CACHE_INVALIDATION_SERVICE } from '../../../../application/ports/cache.tokens'
import type {
    ICertificationWriteRepository,
    UpdateCertificationInput,
} from '../../../../domain/repositories/certification/ICertificationWriteRepository'
import type { CertificationDTO } from '../../../dtos/certification/CertificationDTO'
import type { ICacheInvalidationService } from '../../../ports/ICacheInvalidationService'

interface UpdateInput extends UpdateCertificationInput {
    id: number
}

@Injectable()
export class UpdateCertificationCommand {
    constructor(
        @Inject('ICertificationWriteRepository')
        private readonly repo: ICertificationWriteRepository,

        @Inject(CACHE_INVALIDATION_SERVICE)
        private readonly cacheService: ICacheInvalidationService,
        @Inject('ICertificationReadRepository')
        private readonly readRepo: ICertificationReadRepository,
    ) {}

    async execute(input: UpdateInput): Promise<CertificationDTO> {
        const { id, ...data } = input
        if (data.startDate !== undefined || data.endDate !== undefined)
            await this.assertDateOrder(id, data.startDate, data.endDate)

        const updated = await this.repo.update(id, data)

        // Always invalidate public list
        await this.cacheService.invalidatePublicCertifications()

        return {
            id: updated.id,
            name: updated.name,
            url: updated.url,
            startDate: updated.startDate.toISOString(),
            endDate: updated.endDate?.toISOString() ?? null,
        }
    }

    // A PATCH may carry only one of the two dates, so compare against the stored one.
    private async assertDateOrder(id: number, start?: Date, end?: Date | null): Promise<void> {
        const current = (await this.readRepo.findAll()).find((record) => record.id === id)
        if (!current) throw new NotFoundError(`Certification not found: ${id}`)
        const storedEnd = current.endDate ? new Date(current.endDate) : null
        new DateRange(start ?? new Date(current.startDate), end === undefined ? storedEnd : end)
    }
}
