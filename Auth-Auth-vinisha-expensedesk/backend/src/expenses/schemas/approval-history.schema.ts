import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type ApprovalHistoryDocument = HydratedDocument<ApprovalHistory>;

export type ApprovalAction =
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'changes_requested'
  | 'correction_requested'
  | 'escalated'
  | 'resubmitted';

@Schema({ timestamps: true })
export class ApprovalHistory {
  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Expense', required: true, index: true })
  expenseId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  actorId!: Types.ObjectId;

  @Prop({
    type: String,
    enum: [
      'submitted',
      'approved',
      'rejected',
      'changes_requested',
      'correction_requested',
      'escalated',
      'resubmitted',
    ],
    required: true,
  })
  action!: ApprovalAction;

  @Prop({ type: String, trim: true, maxlength: 1000, default: '' })
  comments!: string;
}

export const ApprovalHistorySchema = SchemaFactory.createForClass(ApprovalHistory);
