/**
 * @fileoverview Social Account DTOs (Request Models)
 */

import { IsBoolean, IsNotEmpty, IsOptional, IsString, IsUrl } from 'class-validator'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class CreateSocialAccountDto {
    @ApiProperty({ description: 'Platform name', example: 'GitHub' })
    @IsString()
    @IsNotEmpty()
    name!: string

    @ApiProperty({ description: 'Profile URL', example: 'https://github.com/LamTanPhu' })
    @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
    @IsNotEmpty()
    url!: string

    @ApiPropertyOptional({ description: 'Icon image URL', example: 'https://cdn.example.com/github.svg' })
    @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
    @IsOptional()
    imageUrl?: string | null

    @ApiPropertyOptional({
        description: 'Show publicly on portfolio',
        example: true,
        default: true,
    })
    @IsBoolean()
    @IsOptional()
    isPublic?: boolean
}

export class UpdateSocialAccountDto {
    @ApiPropertyOptional({ description: 'Platform name', example: 'LinkedIn' })
    @IsString()
    @IsOptional()
    name?: string

    @ApiPropertyOptional({ description: 'Profile URL', example: 'https://linkedin.com/in/lamtanphu' })
    @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
    @IsOptional()
    url?: string

    @ApiPropertyOptional({ description: 'Icon image URL', example: 'https://cdn.example.com/linkedin.svg' })
    @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
    @IsOptional()
    imageUrl?: string | null

    @ApiPropertyOptional({ description: 'Public visibility', example: true })
    @IsBoolean()
    @IsOptional()
    isPublic?: boolean
}
