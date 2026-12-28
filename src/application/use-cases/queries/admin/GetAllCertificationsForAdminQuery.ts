import { Inject, Injectable } from '@nestjs/common'

import type { ICertificationReadRepository } from '../../../../domain/repositories/certification/ICertificationReadRepository'
import type { CertificationDTO } from '../../../dtos/certification/CertificationDTO'

/** Includes hidden records, so deliberately uncached and only exposed behind JwtAuthGuard. */
@Injectable()
export class GetAllCertificationsForAdminQuery {
    constructor(
        @Inject('ICertificationReadRepository')
        private readonly repo: ICertificationReadRepository,
    ) {}

    async execute(): Promise<CertificationDTO[]> {
        return this.repo.findAll()
    }
}
