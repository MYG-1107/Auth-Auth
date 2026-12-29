import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PublicUser } from '../auth/auth.request';
import { User, UserDocument, UserRole } from '../auth/schemas/user.schema';
import { AuditLog, AuditLogDocument } from '../expenses/schemas/audit-log.schema';
import { Expense, ExpenseDocument } from '../expenses/schemas/expense.schema';

@Injectable()
export class AdminService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(Expense.name) private readonly expenses: Model<ExpenseDocument>,
    @InjectModel(AuditLog.name) private readonly auditLogs: Model<AuditLogDocument>,
  ) {}

  async listUsers(admin: PublicUser) {
    const organizationId = await this.organizationOf(admin);
    // Includes new sign-ups that have no organization yet.
    const users = await this.users
      .find({ $or: [{ organizationId }, { organizationId: null }] })
      .sort({ name: 1 })
      .exec();
    return users.map((user) => this.toView(user));
  }

  async updateRole(admin: PublicUser, userId: string, role: UserRole, ip?: string) {
    if (userId === admin.id) {
      throw new BadRequestException('You cannot change your own role.');
    }
    const organizationId = await this.organizationOf(admin);
    const target = await this.findInOrganization(userId, organizationId);
    const previousRole = target.role;

    if (!['manager', 'admin'].includes(role)) {
      const reports = await this.users.countDocuments({ managerId: target._id }).exec();
      const pending = await this.expenses
        .countDocuments({ assignedManagerId: target._id, status: 'pending' })
        .exec();
      if (reports || pending) {
        throw new ConflictException(
          `This user still has ${reports} employee(s) and ${pending} pending expense(s). Reassign them first.`,
        );
      }
    }

    target.role = role;
    target.set('organizationId', organizationId);
    await target.save();
    await this.record(admin, organizationId, target._id, 'role_changed', { previousRole, role }, ip);
    return this.toView(target);
  }

  async assignManager(admin: PublicUser, userId: string, managerId: string, ip?: string) {
    if (userId === managerId) {
      throw new BadRequestException('A user cannot be their own manager.');
    }
    const organizationId = await this.organizationOf(admin);
    const target = await this.findInOrganization(userId, organizationId);
    const manager = await this.findInOrganization(managerId, organizationId);
    if (
      !manager.isActive ||
      !['manager', 'admin'].includes(manager.role) ||
      String(manager.get('organizationId') ?? '') !== String(organizationId)
    ) {
      throw new BadRequestException('Choose an active manager or admin in your organization.');
    }

    const previousManagerId = String(target.get('managerId') ?? '') || null;
    target.set('organizationId', organizationId);
    target.set('managerId', manager._id);
    await target.save();
    await this.record(
      admin,
      organizationId,
      target._id,
      'manager_assigned',
      { previousManagerId, managerId },
      ip,
    );
    return this.toView(target);
  }

  private async organizationOf(admin: PublicUser): Promise<Types.ObjectId> {
    const actor = await this.users.findById(admin.id).exec();
    const organizationId = actor?.get('organizationId');
    if (!actor || !actor.isActive || actor.role !== 'admin' || !organizationId) {
      throw new ForbiddenException('An active admin with an organization is required.');
    }
    return organizationId;
  }

  private async findInOrganization(userId: string, organizationId: Types.ObjectId) {
    const user = Types.ObjectId.isValid(userId)
      ? await this.users.findById(userId).exec()
      : null;
    const theirs = user?.get('organizationId');
    // Another organization's user looks the same as a missing one.
    if (!user || (theirs && String(theirs) !== String(organizationId))) {
      throw new NotFoundException('User not found in your organization.');
    }
    return user;
  }

  private async record(
    admin: PublicUser,
    organizationId: Types.ObjectId,
    entityId: Types.ObjectId,
    action: string,
    metadata: Record<string, unknown>,
    ipAddress?: string,
  ) {
    await this.auditLogs.create({
      organizationId,
      actorId: new Types.ObjectId(admin.id),
      entityType: 'user',
      entityId,
      action,
      metadata,
      ipAddress,
    });
  }

  private toView(user: UserDocument) {
    return {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      organizationId: user.get('organizationId') ? String(user.get('organizationId')) : null,
      managerId: user.get('managerId') ? String(user.get('managerId')) : null,
    };
  }
}
