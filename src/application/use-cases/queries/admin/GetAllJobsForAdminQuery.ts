import { Inject, Injectable } from '@nestjs/common'

import type { IJobReadRepository } from '../../../../domain/repositories/job/IJobReadRepository'
import type { JobDTO } from '../../../dtos/JobDTO'

/** Includes hidden records, so deliberately uncached and only exposed behind JwtAuthGuard. */
@Injectable()
export class GetAllJobsForAdminQuery {
    constructor(
        @Inject('IJobReadRepository')
        private readonly repo: IJobReadRepository,
    ) {}

    async execute(): Promise<JobDTO[]> {
        return this.repo.findAll()
    }
}
