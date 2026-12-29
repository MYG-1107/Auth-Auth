import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { EmailModule } from '../email/email.module';
import {
  Organization,
  OrganizationSchema,
} from './schemas/organization.schema';
import { Expense, ExpenseSchema } from './schemas/expense.schema';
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
import { AuditLogsController } from './audit-logs.controller';
import { AuditLogsService } from './audit-logs.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [
    AuthModule,
    EmailModule,
    MongooseModule.forFeature([
      { name: Organization.name, schema: OrganizationSchema },
      { name: Expense.name, schema: ExpenseSchema },
      { name: ApprovalHistory.name, schema: ApprovalHistorySchema },
      { name: AuditLog.name, schema: AuditLogSchema },
      { name: Notification.name, schema: NotificationSchema },
    ]),
  ],
  controllers: [
    ExpensesController,
    NotificationsController,
    AuditLogsController,
  ],
  providers: [ExpensesService, NotificationsService, AuditLogsService],
  exports: [MongooseModule, ExpensesService],
})
export class ExpensesModule {}