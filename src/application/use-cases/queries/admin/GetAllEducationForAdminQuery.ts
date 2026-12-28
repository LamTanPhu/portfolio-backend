import { Inject, Injectable } from '@nestjs/common'

import type { IEducationReadRepository } from '../../../../domain/repositories/education/IEducationReadRepository'
import type { EducationDTO } from '../../../dtos/education/EducationDTO'

/** Includes hidden records, so deliberately uncached and only exposed behind JwtAuthGuard. */
@Injectable()
export class GetAllEducationForAdminQuery {
    constructor(
        @Inject('IEducationReadRepository')
        private readonly repo: IEducationReadRepository,
    ) {}

    async execute(): Promise<EducationDTO[]> {
        return this.repo.findAll()
    }
}
