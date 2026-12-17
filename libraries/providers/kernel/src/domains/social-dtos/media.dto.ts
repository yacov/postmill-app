import {
  IsDefined,
  IsNumber,
  IsString,
  IsUrl,
  ValidateIf,
  Validate,
} from 'class-validator';
import { ValidUrlExtension, ValidUrlPath } from '@postmill-ai/helpers/utils/valid.url.path';

export class MediaDto {
  @IsString()
  @IsDefined()
  id: string;

  @IsString()
  @IsDefined()
  @Validate(ValidUrlPath)
  @Validate(ValidUrlExtension)
  path: string;

  @ValidateIf((o) => o.alt)
  @IsString()
  alt?: string;

  @ValidateIf((o) => o.thumbnail)
  @IsUrl()
  thumbnail?: string;

  // Video poster frame (seconds). The composer sends it on every media item,
  // so it must be whitelisted here or forbidNonWhitelisted rejects the save.
  // Mirrors SaveMediaInformationDto.
  @ValidateIf((o) => !!o.thumbnailTimestamp)
  @IsNumber()
  thumbnailTimestamp?: number;
}
