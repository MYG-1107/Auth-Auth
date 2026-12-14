import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type ExpenseDocument = HydratedDocument<Expense>;

export type ExpenseCategory = 'Travel' | 'Food' | 'Business';
export type ExpenseStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'changes_requested'
  | 'correction_requested'
  | 'escalated'
  | 'paid'
  | 'processed';

export type ExpenseType =
  | 'reimbursable'
  | 'corporate_card'
  | 'mileage'
  | 'per_diem';

export type ExpenseCustomFieldType = 'text' | 'number' | 'date' | 'dropdown';

export interface ExpenseCustomField {
  key: string;
  type: ExpenseCustomFieldType;
  value?: string | number;
  options?: string[];
}

@Schema({ _id: false })
export class ReceiptInfo {
  @Prop({ type: String })
  storageKey?: string;

  @Prop({ type: String })
  originalName?: string;

  @Prop({ type: String })
  mimeType?: string;

  @Prop({ type: Number })
  sizeBytes?: number;
}

const ReceiptInfoSchema = SchemaFactory.createForClass(ReceiptInfo);

@Schema({ timestamps: true })
export class Expense {
  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  employeeId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', index: true })
  assignedManagerId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', index: true })
  escalatedTo?: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: 140 })
  title!: string;

  @Prop({ trim: true, maxlength: 200, default: '' })
  vendor!: string;

  @Prop({ type: String, trim: true, maxlength: 200, default: '' })
  reference!: string;

  @Prop({
    type: String,
    enum: ['reimbursable', 'corporate_card', 'mileage', 'per_diem'],
    default: 'reimbursable',
  })
  expenseType!: ExpenseType;

  @Prop({ type: String, trim: true, maxlength: 100, default: '' })
  supplierId!: string;

  @Prop({ type: String, trim: true, maxlength: 100, default: '' })
  quoteId!: string;

  @Prop({ type: String, trim: true, maxlength: 100, default: '' })
  projectId!: string;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  customFields!: ExpenseCustomField[];

  @Prop({ trim: true, maxlength: 1000, default: '' })
  description!: string;

  @Prop({ required: true, trim: true, maxlength: 500 })
  businessPurpose!: string;

  @Prop({ type: String, enum: ['Travel', 'Food', 'Business'], required: true })
  category!: ExpenseCategory;

  @Prop({ type: Number, required: true, min: 0.01 })
  amount!: number;

  @Prop({ type: String, required: true, uppercase: true, trim: true, default: 'USD' })
  currency!: string;

  @Prop({ type: Date, required: true })
  expenseDate!: Date;

  @Prop({ type: ReceiptInfoSchema })
  receipt?: ReceiptInfo;

  @Prop({
    type: String,
    enum: [
      'draft',
      'pending',
      'approved',
      'rejected',
      'changes_requested',
      'correction_requested',
      'escalated',
      'paid',
      'processed',
    ],
    default: 'pending',
    index: true,
  })
  status!: ExpenseStatus;

  @Prop({ type: String, trim: true, maxlength: 1000, default: '' })
  managerComments!: string;

  @Prop({ type: String, trim: true, maxlength: 1000, default: '' })
  correctionNote!: string;

  @Prop({ type: String, trim: true, maxlength: 1000, default: '' })
  rejectionReason!: string;

  @Prop({ type: String, trim: true, maxlength: 1000, default: '' })
  escalationNote!: string;
}

export const ExpenseSchema = SchemaFactory.createForClass(Expense);
ExpenseSchema.index({ organizationId: 1, employeeId: 1, createdAt: -1 });