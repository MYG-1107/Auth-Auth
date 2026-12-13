import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type UserDocument = HydratedDocument<User>;
export type UserRole = 'employee' | 'manager' | 'finance' | 'admin';

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true, trim: true, maxlength: 80 })
  name!: string;

  @Prop({ required: true, unique: true, lowercase: true, trim: true, maxlength: 254 })
  email!: string;

  @Prop({ required: true, select: false })
  passwordHash!: string;

  @Prop({ type: String, enum: ['employee', 'manager', 'finance', 'admin'], default: 'employee' })
  role!: UserRole;

  @Prop({ type: Types.ObjectId, ref: 'Organization', index: true })
  organizationId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  managerId?: Types.ObjectId;

  @Prop({ type: Number, min: 0, default: 10_000 })
  approvalLimit!: number;

  @Prop({ type: String, uppercase: true, trim: true, maxlength: 3, default: 'INR' })
  approvalLimitCurrency!: string;

  @Prop({ default: false })
  isEmailVerified!: boolean;

  @Prop({ default: true })
  isActive!: boolean;
}

export const UserSchema = SchemaFactory.createForClass(User);