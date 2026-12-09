import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types, HydratedDocument } from 'mongoose';

export type VerificationTokenDocument = HydratedDocument<VerificationToken>;

@Schema({ timestamps: true })
export class VerificationToken {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId!: Types.ObjectId;

  @Prop({ required: true, unique: true })
  tokenHash!: string;

  @Prop({ required: true, index: { expireAfterSeconds: 0 } })
  expiresAt!: Date;

  @Prop({ default: null })
  consumedAt!: Date | null;
}

export const VerificationTokenSchema = SchemaFactory.createForClass(VerificationToken);
VerificationTokenSchema.index({ tokenHash: 1 }, { unique: true });
VerificationTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
