import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type ApprovalPolicyDocument = HydratedDocument<ApprovalPolicy>;

@Schema({ timestamps: true })
export class ApprovalPolicy {
  @Prop({ type: Types.ObjectId, ref: 'Organization', required: true, index: true })
  organizationId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  managerId?: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 0, default: 1000 })
  maxApprovalAmount!: number;

  @Prop({ type: String, required: true, uppercase: true, trim: true, default: 'USD' })
  currency!: string;

  @Prop({ type: Number, min: 0, default: 0 })
  requiresReceiptAbove!: number;

  @Prop({ default: true })
  isActive!: boolean;
}

export const ApprovalPolicySchema = SchemaFactory.createForClass(ApprovalPolicy);