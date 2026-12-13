import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import {
  Organization,
  OrganizationDocument,
} from './schemas/organization.schema';
import {
  Expense,
  ExpenseCustomField,
  ExpenseDocument,
  ExpenseStatus,
  ExpenseType,
} from './schemas/expense.schema';
import { ApprovalAction } from './schemas/approval-history.schema';
import {
  ApprovalHistory,
  ApprovalHistoryDocument,
} from './schemas/approval-history.schema';
import { AuditLog, AuditLogDocument } from './schemas/audit-log.schema';
import {
  Notification,
  NotificationDocument,
} from './schemas/notification.schema';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { PublicUser } from '../auth/auth.request';
import { EmailOutboxService } from '../email/email-outbox.service';
import { ExpenseEmailType } from '../email/email-outbox.schema';
import { CreateExpenseDto, UpdateExpenseDto } from './dto/expense.dto';

export interface UploadedReceiptFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

interface ExpenseNotificationEmail {
  type: ExpenseEmailType;
  actorName: string;
  expenseTitle: string;
  eventId: string;
}

@Injectable()
export class ExpensesService {
  private readonly logger = new Logger(ExpensesService.name);
  // Stored outside web/public directories so direct static URLs do not exist
  private readonly receiptStorageDir = path.resolve(
    __dirname,
    '..',
    '..',
    '..',
    '..',
    'private-receipts',
  );

  constructor(
    @InjectModel(Organization.name)
    private readonly organizationModel: Model<OrganizationDocument>,
    @InjectModel(Expense.name)
    private readonly expenseModel: Model<ExpenseDocument>,
    @InjectModel(ApprovalHistory.name)
    private readonly historyModel: Model<ApprovalHistoryDocument>,
    @InjectModel(AuditLog.name)
    private readonly auditLogModel: Model<AuditLogDocument>,
    @InjectModel(Notification.name)
    private readonly notificationModel: Model<NotificationDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly emailOutboxService: EmailOutboxService,
  ) {}

  private async getOrCreateDefaultOrganization(): Promise<OrganizationDocument> {
    const existing = await this.organizationModel
      .findOne({ slug: 'default-org' })
      .exec();
    if (existing) {
      return existing;
    }
    return this.organizationModel.create({
      name: 'Default Organization',
      slug: 'default-org',
      defaultCurrency: 'INR',
      isActive: true,
    });
  }

  private async findAssignedManagerId(
    userId: string,
  ): Promise<Types.ObjectId | undefined> {
    const employee = await this.userModel.findById(userId).select('managerId').exec();
    return employee?.managerId;
  }

  private resolveReceiptPath(storageKey: string): string {
    const fullPath = path.resolve(this.receiptStorageDir, storageKey);
    const relativePath = path.relative(this.receiptStorageDir, fullPath);
    if (
      !relativePath ||
      relativePath === '..' ||
      relativePath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativePath)
    ) {
      throw new BadRequestException('Invalid receipt storage path.');
    }
    return fullPath;
  }

  private detectReceiptMimeType(buffer: Buffer): string | undefined {
    if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
      return 'image/jpeg';
    }
    if (
      buffer
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    ) {
      return 'image/png';
    }
    if (
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
      return 'image/webp';
    }
    if (buffer.toString('ascii', 0, 5) === '%PDF-') {
      return 'application/pdf';
    }
    return undefined;
  }

  private normalizeCustomFields(
    fields?: Record<string, unknown>[],
  ): ExpenseCustomField[] {
    if (fields === undefined) return [];
    if (!Array.isArray(fields) || fields.length > 30) {
      throw new BadRequestException('Custom fields must contain at most 30 entries.');
    }

    const seenKeys = new Set<string>();
    return fields.map((field) => {
      if (!field || typeof field !== 'object' || Array.isArray(field)) {
        throw new BadRequestException('Each custom field must be an object.');
      }

      const key = field.key;
      const type = field.type;
      const rawValue = field.value;
      if (typeof key !== 'string' || !key.trim() || key.trim().length > 80) {
        throw new BadRequestException('Custom field names must be 1–80 characters.');
      }
      const normalizedKey = key.trim();
      if (seenKeys.has(normalizedKey.toLowerCase())) {
        throw new BadRequestException('Custom field names must be unique.');
      }
      seenKeys.add(normalizedKey.toLowerCase());

      if (!['text', 'number', 'date', 'dropdown'].includes(String(type))) {
        throw new BadRequestException('Custom field type is not supported.');
      }

      const optionsValue = field.options;
      let options: string[] | undefined;
      if (optionsValue !== undefined) {
        if (
          !Array.isArray(optionsValue) ||
          optionsValue.length > 30 ||
          optionsValue.some((option) => typeof option !== 'string')
        ) {
          throw new BadRequestException('Dropdown options must be a list of up to 30 strings.');
        }
        options = optionsValue.map((option) => option.trim()).filter(Boolean);
      }

      let value: string | number | undefined;
      if (rawValue !== undefined && rawValue !== null && rawValue !== '') {
        if (type === 'number') {
          const numberValue = typeof rawValue === 'number' ? rawValue : Number(rawValue);
          if (!Number.isFinite(numberValue)) {
            throw new BadRequestException(`Custom field "${normalizedKey}" must be a valid number.`);
          }
          value = numberValue;
        } else {
          if (typeof rawValue !== 'string' || rawValue.length > 1000) {
            throw new BadRequestException(
              `Custom field "${normalizedKey}" must be a string of 1,000 characters or fewer.`,
            );
          }
          if (type === 'date' && Number.isNaN(Date.parse(rawValue))) {
            throw new BadRequestException(`Custom field "${normalizedKey}" must be a valid date.`);
          }
          if (type === 'dropdown' && options && !options.includes(rawValue)) {
            throw new BadRequestException(
              `Custom field "${normalizedKey}" must match one of its dropdown options.`,
            );
          }
          value = rawValue;
        }
      }

      if (type === 'dropdown' && !options?.length) {
        throw new BadRequestException(
          `Custom dropdown "${normalizedKey}" must have at least one option.`,
        );
      }

      return {
        key: normalizedKey,
        type: type as ExpenseCustomField['type'],
        value,
        ...(type === 'dropdown' ? { options } : {}),
      };
    });
  }

  private validateAndSaveReceipt(
    orgId: string,
    expenseId: string,
    file?: UploadedReceiptFile,
  ) {
    if (!file) {
      return undefined;
    }

    const allowedMimeTypes = new Set([
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
    ]);
    const maxBytes = 10 * 1024 * 1024; // 10 MB

    if (!allowedMimeTypes.has(file.mimetype)) {
      throw new BadRequestException(
        'Receipt must be a JPEG, PNG, WebP image, or PDF.',
      );
    }

    if (file.size > maxBytes) {
      throw new BadRequestException('Receipt file size must be 10 MB or less.');
    }
    if (this.detectReceiptMimeType(file.buffer) !== file.mimetype) {
      throw new BadRequestException(
        'Receipt file content does not match an allowed file type.',
      );
    }

    const extMap: Record<string, string> = {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
      'application/pdf': '.pdf',
    };
    const safeExt = extMap[file.mimetype] || '';
    const storageKey = path.posix.join(
      orgId,
      expenseId,
      `${randomUUID()}${safeExt}`,
    );

    return {
      storageKey,
      originalName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      writeFile: async () => {
        const fullPath = this.resolveReceiptPath(storageKey);
        await fs.mkdir(path.dirname(fullPath), {
          recursive: true,
          mode: 0o700,
        });
        await fs.writeFile(fullPath, file.buffer, {
          flag: 'wx',
          mode: 0o600,
        });
      },
    };
  }

  async createExpense(
    user: PublicUser,
    dto: CreateExpenseDto,
    file?: UploadedReceiptFile,
    ipAddress?: string,
  ) {
    const employee = await this.userModel
      .findById(user.id)
      .select('organizationId managerId')
      .exec();
    if (!employee?.organizationId) {
      throw new BadRequestException(
        'Your account is not assigned to an organization. Ask an admin to assign one.',
      );
    }
    const org = await this.organizationModel
      .findById(employee.organizationId)
      .exec();
    if (!org) {
      throw new NotFoundException('Your organization could not be found.');
    }
    const employeeObjectId = new Types.ObjectId(user.id);
    const managerObjectId = employee.managerId;
    if (dto.status !== 'draft' && !managerObjectId) {
      throw new BadRequestException('No manager is assigned to you. Ask an admin to assign one.');
    }

    const expenseId = new Types.ObjectId();
    const receiptPrep = this.validateAndSaveReceipt(
      org._id.toString(),
      expenseId.toString(),
      file,
    );

    if (receiptPrep) {
      await receiptPrep.writeFile();
    }

    const nextStatus: ExpenseStatus =
      dto.status === 'draft' ? 'draft' : 'pending';

    const created = await this.expenseModel.create({
      _id: expenseId,
      organizationId: org._id,
      employeeId: employeeObjectId,
      assignedManagerId: managerObjectId,
      title: dto.title.trim(),
      vendor: dto.vendor?.trim() || '',
      reference: dto.reference?.trim() || '',
      expenseType: (dto.expenseType || 'reimbursable') as ExpenseType,
      supplierId: dto.supplierId?.trim() || '',
      quoteId: dto.quoteId?.trim() || '',
      projectId: dto.projectId?.trim() || '',
      customFields: this.normalizeCustomFields(dto.customFields),
      description: dto.description?.trim() || '',
      businessPurpose: dto.businessPurpose.trim(),
      category: dto.category,
      amount: dto.amount,
      currency: (dto.currency || org.defaultCurrency || 'USD').toUpperCase(),
      expenseDate: new Date(dto.expenseDate),
      receipt: receiptPrep
        ? {
            storageKey: receiptPrep.storageKey,
            originalName: receiptPrep.originalName,
            mimeType: receiptPrep.mimeType,
            sizeBytes: receiptPrep.sizeBytes,
          }
        : undefined,
      status: nextStatus,
      managerComments: '',
    });

    if (nextStatus === 'pending') {
      const submittedHistory = await this.historyModel.create({
        organizationId: org._id,
        expenseId: created._id,
        actorId: employeeObjectId,
        action: 'submitted',
        comments: 'Submitted expense for approval.',
      });

      if (managerObjectId) {
        await this.createNotificationSafely({
          organizationId: org._id,
          recipientId: managerObjectId,
          expenseId: created._id,
          type: 'expense_submitted',
          message: `${user.name} submitted "${created.title}" (${created.currency} ${created.amount}) for review.`,
        }, {
          type: 'expense_submitted',
          actorName: user.name,
          expenseTitle: created.title,
          eventId: submittedHistory._id.toString(),
        });
      }
    }

    await this.auditLogModel.create({
      organizationId: org._id,
      actorId: employeeObjectId,
      entityType: 'expense',
      entityId: created._id,
      action: `created_${nextStatus}`,
      metadata: {
        title: created.title,
        amount: created.amount,
        currency: created.currency,
        category: created.category,
        hasReceipt: Boolean(created.receipt?.storageKey),
      },
      ipAddress,
    });

    return created;
  }

  async listMyExpenses(
    user: PublicUser,
    filters?: { status?: string; category?: string },
  ) {
    const query: Record<string, unknown> = {
      employeeId: new Types.ObjectId(user.id),
    };

    if (filters?.status && filters.status !== 'all') {
      query.status = filters.status;
    }
    if (filters?.category && filters.category !== 'all') {
      query.category = filters.category;
    }

    return this.expenseModel.find(query).sort({ createdAt: -1 }).lean().exec();
  }

  async getExpenseLookups(user: PublicUser) {
    const previousExpenses = await this.expenseModel
      .find({ employeeId: new Types.ObjectId(user.id) })
      .select('vendor supplierId quoteId projectId')
      .lean()
      .exec();
    const uniqueValues = (values: Array<string | undefined>) =>
      Array.from(new Set(values.map((value) => value?.trim()).filter(Boolean)));
    const suppliers = new Map<string, { id: string; name: string }>();

    for (const expense of previousExpenses) {
      const name = expense.vendor?.trim();
      if (name) {
        const id = expense.supplierId?.trim() || '';
        suppliers.set(name.toLowerCase(), { id, name });
      }
    }

    return {
      categories: ['Travel', 'Food', 'Business'],
      suppliers: Array.from(suppliers.values()),
      quotes: uniqueValues(previousExpenses.map((expense) => expense.quoteId)),
      projects: uniqueValues(previousExpenses.map((expense) => expense.projectId)),
    };
  }

  private async getCurrentApprover(user: PublicUser): Promise<UserDocument> {
    if (!['manager', 'admin', 'finance'].includes(user.role)) {
      throw new ForbiddenException('Only approvers can access this resource.');
    }

    return this.getCurrentUser(user);
  }

  private async getCurrentUser(user: PublicUser): Promise<UserDocument> {
    const actor = await this.userModel.findById(user.id).exec();
    if (!actor || !actor.isActive || actor.role !== user.role) {
      throw new ForbiddenException('Your current account role cannot access this resource.');
    }
    return actor;
  }

  private async getCurrentFinanceUser(user: PublicUser): Promise<UserDocument> {
    if (!['finance', 'admin'].includes(user.role)) {
      throw new ForbiddenException(
        'Only Finance or Admin can access the finance dashboard.',
      );
    }

    return this.getCurrentUser(user);
  }

  private getActorOrganizationId(actor: UserDocument): Types.ObjectId {
    if (!actor.organizationId) {
      throw new ForbiddenException(
        'Your account is not associated with an organization.',
      );
    }
    return actor.organizationId;
  }

  private isInOrganization(
    actor: UserDocument,
    organizationId: Types.ObjectId,
  ): boolean {
    return Boolean(
      actor.organizationId &&
        actor.organizationId.toString() === organizationId.toString(),
    );
  }

  private async createNotificationSafely(
    notification: Pick<
      Notification,
      'organizationId' | 'recipientId' | 'expenseId' | 'type' | 'message'
    >,
    email: ExpenseNotificationEmail,
  ): Promise<void> {
    try {
      await this.notificationModel.create({ ...notification, isRead: false });
    } catch {
      this.logger.warn(`Failed to create ${notification.type} notification.`);
    }

    try {
      const recipient = await this.userModel
        .findById(notification.recipientId)
        .select('email organizationId')
        .exec();
      if (
        !recipient?.email ||
        recipient.organizationId?.toString() !==
          notification.organizationId.toString()
      ) {
        this.logger.warn(`Failed to queue ${email.type} email.`);
        return;
      }
      await this.emailOutboxService.sendExpenseNotificationEmail(
        recipient.email,
        email.type,
        {
          actorName: email.actorName,
          expenseTitle: email.expenseTitle,
        },
        email.eventId,
      );
    } catch {
      this.logger.warn(`Failed to queue ${email.type} email.`);
    }
  }

  private canAccessExpense(
    actor: UserDocument,
    expense: Pick<Expense, 'organizationId' | 'employeeId' | 'assignedManagerId'>,
  ): boolean {
    const sameOrganization = this.isInOrganization(
      actor,
      expense.organizationId,
    );
    if (!sameOrganization) {
      return false;
    }
    return (
      actor._id.toString() === expense.employeeId.toString() ||
      (actor.role === 'manager' &&
        expense.assignedManagerId?.toString() === actor._id.toString()) ||
      ['finance', 'admin'].includes(actor.role)
    );
  }

  async listFinanceDashboard(user: PublicUser) {
    const actor = await this.getCurrentFinanceUser(user);
    const organizationId = this.getActorOrganizationId(actor);
    const organization = await this.organizationModel
      .findById(organizationId)
      .exec();
    if (!organization) {
      throw new NotFoundException('Organization not found.');
    }
    const expenses = await this.expenseModel
      .find({ organizationId })
      .sort({ expenseDate: -1, createdAt: -1 })
      .populate('employeeId', 'name email')
      .lean()
      .exec();

    return {
      organization: {
        id: organization._id.toString(),
        name: organization.name,
        currency: (organization.defaultCurrency || 'INR').toUpperCase(),
      },
      expenses,
    };
  }

  async markFinanceExpenseStatus(
    user: PublicUser,
    expenseId: string,
    status: 'paid' | 'processed',
    ipAddress?: string,
  ): Promise<ExpenseDocument> {
    const actor = await this.getCurrentFinanceUser(user);
    const organizationId = this.getActorOrganizationId(actor);
    if (!Types.ObjectId.isValid(expenseId)) {
      throw new BadRequestException('Invalid expense ID.');
    }

    const id = new Types.ObjectId(expenseId);
    const expense = await this.expenseModel
      .findOne({ _id: id, organizationId })
      .exec();
    if (!expense) {
      throw new NotFoundException('Expense not found in your organization.');
    }
    if (expense.status !== 'approved') {
      throw new BadRequestException(
        `Only approved expenses can be marked as ${status}.`,
      );
    }

    const updated = await this.expenseModel
      .findOneAndUpdate(
        { _id: id, organizationId, status: 'approved' },
        { $set: { status } },
        { new: true },
      )
      .exec();
    if (!updated) {
      throw new BadRequestException(
        'The expense status changed before this finance action could be applied.',
      );
    }

    const auditEntry = await this.auditLogModel.create({
      organizationId,
      actorId: new Types.ObjectId(user.id),
      entityType: 'expense',
      entityId: updated._id,
      action: `marked_${status}`,
      metadata: { previousStatus: 'approved', newStatus: status },
      ipAddress,
    });

    await this.createNotificationSafely({
      organizationId,
      recipientId: updated.employeeId,
      expenseId: updated._id,
      type: `expense_${status}`,
      message: `Your expense "${updated.title}" was marked as ${status}.`,
    }, {
      type: `expense_${status}`,
      actorName: user.name,
      expenseTitle: updated.title,
      eventId: auditEntry._id.toString(),
    });

    return updated;
  }

  async listApprovalQueue(user: PublicUser) {
    const actor = await this.getCurrentApprover(user);
    const organizationId = this.getActorOrganizationId(actor);
    const userId = new Types.ObjectId(user.id);
    const expensesQuery =
      actor.role === 'manager'
        ? this.expenseModel.find({
            organizationId,
            assignedManagerId: userId,
            status: 'pending',
          })
        : this.expenseModel.find({
            organizationId,
            status: 'escalated',
            $or: [
              { escalatedTo: userId },
              { escalatedTo: { $exists: false } },
            ],
          });
    const expenses = await expensesQuery
      .sort({ createdAt: -1 })
      .populate('employeeId', 'name email')
      .lean()
      .exec();

    return {
      approvalLimit:
        actor.role === 'manager' ? Number(actor.approvalLimit ?? 10_000) : null,
      approvalLimitCurrency:
        actor.role === 'manager'
          ? (actor.approvalLimitCurrency || 'INR').toUpperCase()
          : null,
      expenses,
    };
  }

  async listApprovalHistory(user: PublicUser, action?: string) {
    await this.getCurrentApprover(user);
    const allowedActions = [
      'approved',
      'rejected',
      'correction_requested',
      'changes_requested',
      'escalated',
    ];
    if (action && action !== 'all' && !allowedActions.includes(action)) {
      throw new BadRequestException('Invalid approval history filter.');
    }

    const query = {
      actorId: new Types.ObjectId(user.id),
      ...(action && action !== 'all' ? { action: action as ApprovalAction } : {}),
    };

    return this.historyModel
      .find(query)
      .sort({ createdAt: -1 })
      .limit(100)
      .populate({
        path: 'expenseId',
        select: 'title vendor amount currency category expenseDate status employeeId',
        populate: { path: 'employeeId', select: 'name email' },
      })
      .lean()
      .exec();
  }

  private async getExpenseForApproval(
    user: PublicUser,
    actor: UserDocument,
    expenseId: string,
  ): Promise<ExpenseDocument> {
    if (!Types.ObjectId.isValid(expenseId)) {
      throw new BadRequestException('Invalid expense ID.');
    }

    const expense = await this.expenseModel.findById(expenseId).exec();
    if (!expense) {
      throw new NotFoundException('Expense not found.');
    }
    if (!this.isInOrganization(actor, expense.organizationId)) {
      throw new ForbiddenException('This expense is not in your organization.');
    }
    if (expense.employeeId.toString() === user.id) {
      throw new ForbiddenException('You cannot act as approver on your own expense.');
    }

    if (actor.role === 'manager') {
      if (expense.assignedManagerId?.toString() !== user.id) {
        throw new ForbiddenException('This expense is not assigned to you.');
      }
      if (expense.status !== 'pending') {
        throw new BadRequestException('Only pending expenses can be reviewed.');
      }
    } else {
      if (expense.status !== 'escalated') {
        throw new BadRequestException('Only escalated expenses can be reviewed here.');
      }
      if (expense.escalatedTo && expense.escalatedTo.toString() !== user.id) {
        throw new ForbiddenException('This escalation is assigned to another approver.');
      }
    }

    return expense;
  }

  private async updateApprovalState(
    user: PublicUser,
    actor: UserDocument,
    expense: ExpenseDocument,
    updates: Partial<Expense>,
  ): Promise<ExpenseDocument> {
    const actorId = new Types.ObjectId(user.id);
    const update = { $set: updates };
    const options = { returnDocument: 'after' as const, runValidators: true };
    const updated =
      actor.role === 'manager'
        ? await this.expenseModel
            .findOneAndUpdate<ExpenseDocument>(
              {
                _id: expense._id,
                organizationId: expense.organizationId,
                employeeId: { $ne: actorId },
                status: expense.status,
                assignedManagerId: actorId,
              },
              update,
              options,
            )
            .exec()
        : await this.expenseModel
            .findOneAndUpdate<ExpenseDocument>(
              {
                _id: expense._id,
                organizationId: expense.organizationId,
                employeeId: { $ne: actorId },
                status: 'escalated',
                $or: expense.escalatedTo
                  ? [{ escalatedTo: actorId }]
                  : [{ escalatedTo: { $exists: false } }],
              },
              update,
              options,
            )
            .exec();
    if (!updated) {
      throw new BadRequestException('This expense is no longer available for review.');
    }
    return updated;
  }

  private async recordApprovalAction(
    expense: ExpenseDocument,
    user: PublicUser,
    action: ApprovalAction,
    comments: string,
    ipAddress?: string,
  ): Promise<string> {
    const actorId = new Types.ObjectId(user.id);
    const historyEntry = await this.historyModel.create({
      organizationId: expense.organizationId,
      expenseId: expense._id,
      actorId,
      action,
      comments,
    });
    await this.auditLogModel.create({
      organizationId: expense.organizationId,
      actorId,
      entityType: 'expense',
      entityId: expense._id,
      action: `expense_${action}`,
      metadata: { status: expense.status },
      ipAddress,
    });
    return historyEntry._id.toString();
  }

  async approveExpense(
    user: PublicUser,
    expenseId: string,
    ipAddress?: string,
  ): Promise<ExpenseDocument> {
    const actor = await this.getCurrentApprover(user);
    const expense = await this.getExpenseForApproval(user, actor, expenseId);

    if (actor.role === 'manager') {
      const approvalLimit = Number(actor.approvalLimit ?? 10_000);
      const approvalCurrency = (actor.approvalLimitCurrency || 'INR').toUpperCase();
      if (expense.currency.toUpperCase() !== approvalCurrency) {
        throw new BadRequestException(
          `This expense is in ${expense.currency}, but your approval limit is in ${approvalCurrency}. Escalate it instead.`,
        );
      }
      if (expense.amount > approvalLimit) {
        throw new BadRequestException(
          `This expense exceeds your ${approvalCurrency} ${approvalLimit} approval limit. Escalate it instead.`,
        );
      }
    }

    const updated = await this.updateApprovalState(user, actor, expense, {
      status: 'approved',
      managerComments: '',
    });
    const eventId = await this.recordApprovalAction(
      updated,
      user,
      'approved',
      actor.role === 'manager'
        ? `Approved within the ${actor.approvalLimitCurrency || 'INR'} ${actor.approvalLimit ?? 10_000} limit.`
        : 'Approved by an elevated approver after escalation.',
      ipAddress,
    );
    await this.createNotificationSafely({
      organizationId: updated.organizationId,
      recipientId: updated.employeeId,
      expenseId: updated._id,
      type: 'expense_approved',
      message: `${user.name} approved "${updated.title}".`,
    }, {
      type: 'expense_approved',
      actorName: user.name,
      expenseTitle: updated.title,
      eventId,
    });
    return updated;
  }

  async rejectExpense(
    user: PublicUser,
    expenseId: string,
    reason: string,
    ipAddress?: string,
  ): Promise<ExpenseDocument> {
    const rejectionReason = reason.trim();
    if (!rejectionReason || rejectionReason.length > 1000) {
      throw new BadRequestException('A rejection reason of 1,000 characters or fewer is required.');
    }
    const actor = await this.getCurrentApprover(user);
    const expense = await this.getExpenseForApproval(user, actor, expenseId);
    const updated = await this.updateApprovalState(user, actor, expense, {
      status: 'rejected',
      rejectionReason,
      managerComments: rejectionReason,
    });
    const eventId = await this.recordApprovalAction(updated, user, 'rejected', rejectionReason, ipAddress);
    await this.createNotificationSafely({
      organizationId: updated.organizationId,
      recipientId: updated.employeeId,
      expenseId: updated._id,
      type: 'expense_rejected',
      message: `${user.name} rejected "${updated.title}".`,
    }, {
      type: 'expense_rejected',
      actorName: user.name,
      expenseTitle: updated.title,
      eventId,
    });
    return updated;
  }

  async requestExpenseCorrection(
    user: PublicUser,
    expenseId: string,
    note: string,
    ipAddress?: string,
  ): Promise<ExpenseDocument> {
    const correctionNote = note.trim();
    if (!correctionNote || correctionNote.length > 1000) {
      throw new BadRequestException('A correction note of 1,000 characters or fewer is required.');
    }
    const actor = await this.getCurrentApprover(user);
    const expense = await this.getExpenseForApproval(user, actor, expenseId);
    const updated = await this.updateApprovalState(user, actor, expense, {
      status: 'correction_requested',
      correctionNote,
      managerComments: correctionNote,
    });
    const eventId = await this.recordApprovalAction(
      updated,
      user,
      'correction_requested',
      correctionNote,
      ipAddress,
    );
    await this.createNotificationSafely({
      organizationId: updated.organizationId,
      recipientId: updated.employeeId,
      expenseId: updated._id,
      type: 'expense_correction_requested',
      message: `${user.name} requested a correction to "${updated.title}".`,
    }, {
      type: 'expense_correction_requested',
      actorName: user.name,
      expenseTitle: updated.title,
      eventId,
    });
    return updated;
  }

  async escalateExpense(
    user: PublicUser,
    expenseId: string,
    note = '',
    ipAddress?: string,
  ): Promise<ExpenseDocument> {
    const escalationNote = note.trim();
    if (escalationNote.length > 1000) {
      throw new BadRequestException('Escalation note must be 1,000 characters or fewer.');
    }
    const actor = await this.getCurrentApprover(user);
    if (actor.role !== 'manager') {
      throw new ForbiddenException('Only the assigned manager can escalate this expense.');
    }
    const expense = await this.getExpenseForApproval(user, actor, expenseId);
    const higherApprover = await this.userModel
      .findOne({
        _id: { $ne: new Types.ObjectId(user.id) },
        organizationId: expense.organizationId,
        role: { $in: ['admin', 'finance'] },
        isActive: true,
      })
      .select('_id')
      .exec();
    const updated = await this.updateApprovalState(user, actor, expense, {
      status: 'escalated',
      escalatedTo: higherApprover?._id,
      escalationNote,
      managerComments: escalationNote,
    });
    const eventId = await this.recordApprovalAction(
      updated,
      user,
      'escalated',
      escalationNote || 'Escalated for higher approval.',
      ipAddress,
    );
    await this.createNotificationSafely({
      organizationId: updated.organizationId,
      recipientId: higherApprover?._id || updated.employeeId,
      expenseId: updated._id,
      type: 'expense_escalated',
      message: `Expense "${updated.title}" was escalated for higher approval.`,
    }, {
      type: 'expense_escalated',
      actorName: user.name,
      expenseTitle: updated.title,
      eventId,
    });
    return updated;
  }

  async getExpenseDetails(user: PublicUser, expenseId: string) {
    if (!Types.ObjectId.isValid(expenseId)) {
      throw new BadRequestException('Invalid expense ID.');
    }

    const actor = await this.getCurrentUser(user);
    const expense = await this.expenseModel.findById(expenseId).lean().exec();
    if (!expense) {
      throw new NotFoundException('Expense not found.');
    }

    if (!this.canAccessExpense(actor, expense)) {
      throw new ForbiddenException('You do not have access to this expense.');
    }

    const history = await this.historyModel
      .find({ expenseId: expense._id })
      .sort({ createdAt: 1 })
      .populate('actorId', 'name role')
      .lean()
      .exec();

    const employee = await this.userModel
      .findById(expense.employeeId)
      .select('name email')
      .lean()
      .exec();

    return { expense, employee, history };
  }

  async editAndResubmitExpense(
    user: PublicUser,
    expenseId: string,
    dto: UpdateExpenseDto,
    file?: UploadedReceiptFile,
    ipAddress?: string,
  ) {
    if (!Types.ObjectId.isValid(expenseId)) {
      throw new BadRequestException('Invalid expense ID.');
    }

    const expense = await this.expenseModel.findById(expenseId).exec();
    if (!expense) {
      throw new NotFoundException('Expense not found.');
    }

    if (expense.employeeId.toString() !== user.id) {
      throw new ForbiddenException('You can only edit your own expenses.');
    }

    if (
      expense.status !== 'draft' &&
      expense.status !== 'changes_requested' &&
      expense.status !== 'correction_requested'
    ) {
      throw new BadRequestException(
        `Expenses with status "${expense.status}" cannot be edited or resubmitted.`,
      );
    }

    const previousStatus = expense.status;
    const previousReceiptKey = expense.receipt?.storageKey;

    if (dto.title !== undefined) expense.title = dto.title.trim();
    if (dto.vendor !== undefined) expense.vendor = dto.vendor.trim();
    if (dto.reference !== undefined) expense.reference = dto.reference.trim();
    if (dto.expenseType !== undefined) {
      expense.expenseType = dto.expenseType as ExpenseType;
    }
    if (dto.supplierId !== undefined) expense.supplierId = dto.supplierId.trim();
    if (dto.quoteId !== undefined) expense.quoteId = dto.quoteId.trim();
    if (dto.projectId !== undefined) expense.projectId = dto.projectId.trim();
    if (dto.customFields !== undefined) {
      expense.customFields = this.normalizeCustomFields(dto.customFields);
    }
    if (dto.description !== undefined) expense.description = dto.description.trim();
    if (dto.businessPurpose !== undefined) {
      expense.businessPurpose = dto.businessPurpose.trim();
    }
    if (dto.category !== undefined) expense.category = dto.category;
    if (dto.amount !== undefined) expense.amount = dto.amount;
    if (dto.currency !== undefined) expense.currency = dto.currency.toUpperCase();
    if (dto.expenseDate !== undefined) {
      expense.expenseDate = new Date(dto.expenseDate);
    }

    if (file) {
      const receiptPrep = this.validateAndSaveReceipt(
        expense.organizationId.toString(),
        expense._id.toString(),
        file,
      );
      if (receiptPrep) {
        await receiptPrep.writeFile();
        expense.receipt = {
          storageKey: receiptPrep.storageKey,
          originalName: receiptPrep.originalName,
          mimeType: receiptPrep.mimeType,
          sizeBytes: receiptPrep.sizeBytes,
        };
      }
    }
    if (!file && dto.removeReceipt && expense.receipt?.storageKey) {
      expense.receipt = undefined;
    }

    const targetStatus: ExpenseStatus =
      dto.resubmitAs === 'draft' ? 'draft' : 'pending';
    if (targetStatus === 'pending' && !expense.assignedManagerId) {
      expense.assignedManagerId = await this.findAssignedManagerId(user.id);
      if (!expense.assignedManagerId) {
        throw new BadRequestException('No manager is assigned to you. Ask an admin to assign one.');
      }
    }
    expense.status = targetStatus;
    if (targetStatus === 'pending') {
      expense.managerComments = '';
      expense.correctionNote = '';
      expense.rejectionReason = '';
      expense.escalationNote = '';
      expense.escalatedTo = undefined;
    }

    await expense.save();
    if (
      previousReceiptKey &&
      (file || (dto.removeReceipt && !expense.receipt?.storageKey))
    ) {
      await fs.rm(this.resolveReceiptPath(previousReceiptKey), { force: true });
    }

    if (targetStatus === 'pending') {
      const resubmittedHistory = await this.historyModel.create({
        organizationId: expense.organizationId,
        expenseId: expense._id,
        actorId: new Types.ObjectId(user.id),
        action:
          previousStatus === 'changes_requested' ||
          previousStatus === 'correction_requested'
            ? 'resubmitted'
            : 'submitted',
        comments: 'Updated and submitted expense for review.',
      });

      if (expense.assignedManagerId) {
        await this.createNotificationSafely({
          organizationId: expense.organizationId,
          recipientId: expense.assignedManagerId,
          expenseId: expense._id,
          type: 'expense_resubmitted',
          message: `${user.name} resubmitted "${expense.title}" for approval.`,
        }, {
          type: 'expense_resubmitted',
          actorName: user.name,
          expenseTitle: expense.title,
          eventId: resubmittedHistory._id.toString(),
        });
      }
    }

    await this.auditLogModel.create({
      organizationId: expense.organizationId,
      actorId: new Types.ObjectId(user.id),
      entityType: 'expense',
      entityId: expense._id,
      action: 'edited_and_resubmitted',
      metadata: { previousStatus, newStatus: targetStatus },
      ipAddress,
    });

    return expense;
  }

  async getAuthorizedReceiptFile(user: PublicUser, expenseId: string) {
    if (!Types.ObjectId.isValid(expenseId)) {
      throw new BadRequestException('Invalid expense ID.');
    }

    const actor = await this.getCurrentUser(user);
    const expense = await this.expenseModel.findById(expenseId).lean().exec();
    if (!expense) {
      throw new NotFoundException('Expense not found.');
    }

    if (!this.canAccessExpense(actor, expense)) {
      throw new ForbiddenException(
        'You are not authorized to view this receipt.',
      );
    }

    if (!expense.receipt?.storageKey) {
      throw new NotFoundException('No receipt attached to this expense.');
    }

    const fullPath = this.resolveReceiptPath(expense.receipt.storageKey);

    try {
      await fs.access(fullPath);
    } catch {
      throw new NotFoundException('Receipt file not found on disk.');
    }

    return {
      fullPath,
      mimeType: expense.receipt.mimeType || 'application/octet-stream',
      originalName: expense.receipt.originalName || 'receipt',
    };
  }
}