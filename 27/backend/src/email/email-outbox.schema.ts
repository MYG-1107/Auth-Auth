import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type EmailOutboxDocument = HydratedDocument<EmailOutbox>;
export type EmailOutboxStatus = 'pending' | 'sent' | 'failed';
export type ExpenseEmailType =
  | 'expense_submitted'
  | 'expense_approved'
  | 'expense_rejected'
  | 'expense_correction_requested'
  | 'expense_resubmitted'
  | 'expense_escalated'
  | 'expense_processed'
  | 'expense_paid';
export type EmailOutboxType =
  | 'verification'
  | 'password_reset'
  | 'welcome'
  | ExpenseEmailType;

@Schema({ timestamps: true })
export class EmailOutbox {
  @Prop({ required: true, trim: true, lowercase: true, maxlength: 254 })
  recipient!: string;

  @Prop({ required: true, trim: true, maxlength: 60 })
  type!: EmailOutboxType;

  @Prop({ type: MongooseSchema.Types.Mixed, required: true })
  data?: Record<string, unknown>;

  @Prop({
    type: String,
    enum: ['pending', 'sent', 'failed'],
    default: 'pending',
    index: true,
  })
  status!: EmailOutboxStatus;

  @Prop({ type: Number, min: 0, default: 0 })
  attemptCount!: number;

  @Prop({ type: String, maxlength: 2000 })
  lastError?: string;

  @Prop({ type: Date, default: Date.now, index: true })
  nextRetryAt?: Date;

  @Prop({ type: Date, index: true })
  expiresAt?: Date;

  @Prop({ required: true, unique: true, maxlength: 64 })
  dedupeKey!: string;
}

export const EmailOutboxSchema = SchemaFactory.createForClass(EmailOutbox);
EmailOutboxSchema.index({ status: 1, nextRetryAt: 1 });
