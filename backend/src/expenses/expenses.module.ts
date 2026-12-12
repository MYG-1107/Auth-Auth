import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import {
  Organization,
  OrganizationSchema,
} from './schemas/organization.schema';
import { Expense, ExpenseSchema } from './schemas/expense.schema';
import {
  ApprovalPolicy,
  ApprovalPolicySchema,
} from './schemas/approval-policy.schema';
import {
  ApprovalHistory,
  ApprovalHistorySchema,
} from './schemas/approval-history.schema';
import { AuditLog, AuditLogSchema } from './schemas/audit-log.schema';
import {
  Notification,
  NotificationSchema,
} from './schemas/notification.schema';
import { ExpensesController } from './expenses.controller';
import { ExpensesService } from './expenses.service';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: Organization.name, schema: OrganizationSchema },
      { name: Expense.name, schema: ExpenseSchema },
      { name: ApprovalPolicy.name, schema: ApprovalPolicySchema },
      { name: ApprovalHistory.name, schema: ApprovalHistorySchema },
      { name: AuditLog.name, schema: AuditLogSchema },
      { name: Notification.name, schema: NotificationSchema },
    ]),
  ],
  controllers: [ExpensesController],
  providers: [ExpensesService],
  exports: [MongooseModule, ExpensesService],
})
export class ExpensesModule {}