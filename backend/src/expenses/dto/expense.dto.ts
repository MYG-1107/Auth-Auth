import {
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateExpenseDto {
  @IsString()
  @MaxLength(140)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsString()
  @MaxLength(500)
  businessPurpose!: string;

  @IsIn(['Travel', 'Food', 'Business'])
  category!: 'Travel' | 'Food' | 'Business';

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(6)
  currency?: string;

  @IsDateString()
  expenseDate!: string;

  @IsOptional()
  @IsIn(['draft', 'pending'])
  status?: 'draft' | 'pending';
}

export class UpdateExpenseDto {
  @IsOptional()
  @IsString()
  @MaxLength(140)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  businessPurpose?: string;

  @IsOptional()
  @IsIn(['Travel', 'Food', 'Business'])
  category?: 'Travel' | 'Food' | 'Business';

  @Type(() => Number)
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(6)
  currency?: string;

  @IsOptional()
  @IsDateString()
  expenseDate?: string;

  @IsOptional()
  @IsIn(['draft', 'pending'])
  resubmitAs?: 'draft' | 'pending';
}