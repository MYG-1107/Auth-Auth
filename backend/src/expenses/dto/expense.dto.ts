import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

const customFieldsTransform = Transform(({ value }) => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
});

export class CreateExpenseDto {
  @IsString()
  @MaxLength(140)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  vendor?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reference?: string;

  @IsOptional()
  @IsIn(['reimbursable', 'corporate_card', 'mileage', 'per_diem'])
  expenseType?: 'reimbursable' | 'corporate_card' | 'mileage' | 'per_diem';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  supplierId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  quoteId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  projectId?: string;

  @IsOptional()
  @customFieldsTransform
  @IsArray()
  @ArrayMaxSize(30)
  @IsObject({ each: true })
  customFields?: Record<string, unknown>[];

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
  @MaxLength(200)
  vendor?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reference?: string;

  @IsOptional()
  @IsIn(['reimbursable', 'corporate_card', 'mileage', 'per_diem'])
  expenseType?: 'reimbursable' | 'corporate_card' | 'mileage' | 'per_diem';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  supplierId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  quoteId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  projectId?: string;

  @IsOptional()
  @customFieldsTransform
  @IsArray()
  @ArrayMaxSize(30)
  @IsObject({ each: true })
  customFields?: Record<string, unknown>[];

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

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  removeReceipt?: boolean;
}