import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PublicUser } from '../auth/auth.request';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { Expense, ExpenseDocument } from './schemas/expense.schema';
import { AuditLog, AuditLogDocument } from './schemas/audit-log.schema';

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

@Injectable()
export class AuditLogsService {
  constructor(
    @InjectModel(AuditLog.name)
    private readonly auditLogModel: Model<AuditLogDocument>,
    @InjectModel(Expense.name)
    private readonly expenseModel: Model<ExpenseDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
  ) {}

  async listAuditLogs(
    user: PublicUser,
    pageValue?: string,
    limitValue?: string,
    expenseIdValue?: string,
  ) {
    const actor = await this.getCurrentUser(user);
    const page = this.parsePositiveInteger(pageValue, DEFAULT_PAGE, 'page');
    const limit = this.parsePositiveInteger(limitValue, DEFAULT_LIMIT, 'limit');
    if (limit > MAX_LIMIT) {
      throw new BadRequestException(`Limit cannot exceed ${MAX_LIMIT}.`);
    }

    let expenseId: Types.ObjectId | undefined;
    if (expenseIdValue !== undefined) {
      if (!Types.ObjectId.isValid(expenseIdValue)) {
        throw new BadRequestException('Invalid expense ID.');
      }
      expenseId = new Types.ObjectId(expenseIdValue);
    }

    const organizationId = actor.organizationId;
    if (!organizationId) {
      throw new ForbiddenException(
        'Your account is not associated with an organization.',
      );
    }
    const filter: Record<string, unknown> = { organizationId };
    if (actor.role === 'admin' || actor.role === 'finance') {
      if (expenseId) {
        filter.entityType = 'expense';
        filter.entityId = expenseId;
      }
    } else {
      const expenseFilter: Record<string, unknown> = {
        organizationId,
        ...(actor.role === 'manager'
          ? {
              $or: [
                { employeeId: actor._id },
                { assignedManagerId: actor._id },
              ],
            }
          : { employeeId: actor._id }),
        ...(expenseId ? { _id: expenseId } : {}),
      };
      const accessibleExpenses = await this.expenseModel
        .find(expenseFilter)
        .select('_id')
        .lean()
        .exec();
      filter.entityType = 'expense';
      filter.entityId = {
        $in: accessibleExpenses.map(expense => expense._id),
      };
    }

    const [logs, total] = await Promise.all([
      this.auditLogModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.auditLogModel.countDocuments(filter).exec(),
    ]);

    return {
      logs:
        actor.role === 'admin'
          ? logs
          : logs.map(log => {
              const safeLog = { ...log };
              delete safeLog.ipAddress;
              delete safeLog.metadata;
              return safeLog;
            }),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }

  private async getCurrentUser(user: PublicUser): Promise<UserDocument> {
    const actor = await this.userModel
      .findById(user.id)
      .select('organizationId role isActive')
      .exec();
    if (!actor || !actor.isActive || actor.role !== user.role) {
      throw new ForbiddenException(
        'Your current account cannot access audit logs.',
      );
    }
    if (!actor.organizationId) {
      throw new ForbiddenException(
        'Your account is not associated with an organization.',
      );
    }
    return actor;
  }

  private parsePositiveInteger(
    value: string | undefined,
    defaultValue: number,
    fieldName: string,
  ): number {
    if (value === undefined) {
      return defaultValue;
    }
    if (!/^[1-9]\d*$/.test(value)) {
      throw new BadRequestException(`${fieldName} must be a positive integer.`);
    }
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed)) {
      throw new BadRequestException(`${fieldName} is out of range.`);
    }
    return parsed;
  }
}
