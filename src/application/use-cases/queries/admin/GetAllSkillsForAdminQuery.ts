import { Inject, Injectable } from '@nestjs/common'

import type { ISkillReadRepository } from '../../../../domain/repositories/skill/ISkillReadRepository'
import type { SkillDTO } from '../../../dtos/SkillDTO'

/** Includes hidden records, so deliberately uncached and only exposed behind JwtAuthGuard. */
@Injectable()
export class GetAllSkillsForAdminQuery {
    constructor(
        @Inject('ISkillReadRepository')
        private readonly repo: ISkillReadRepository,
    ) {}

    async execute(): Promise<SkillDTO[]> {
        return this.repo.findAll()
    }
}
