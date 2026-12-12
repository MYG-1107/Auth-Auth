import {
  BadRequestException,
  ForbiddenException,
  Injectable,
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
  ExpenseDocument,
  ExpenseStatus,
} from './schemas/expense.schema';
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
import { CreateExpenseDto, UpdateExpenseDto } from './dto/expense.dto';

export interface UploadedReceiptFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Injectable()
export class ExpensesService {
  // Stored outside web/public directories so direct static URLs do not exist
  private readonly receiptStorageDir = path.resolve(
    process.cwd(),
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
      defaultCurrency: 'USD',
      isActive: true,
    });
  }

  private async findDefaultManagerId(
    excludeUserId: Types.ObjectId,
  ): Promise<Types.ObjectId | undefined> {
    const manager = await this.userModel
      .findOne({
        _id: { $ne: excludeUserId },
        role: { $in: ['manager', 'admin'] },
        isActive: true,
      })
      .select('_id')
      .exec();
    return manager?._id;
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
        const fullPath = path.resolve(this.receiptStorageDir, storageKey);
        if (!fullPath.startsWith(this.receiptStorageDir)) {
          throw new BadRequestException('Invalid receipt path.');
        }
        await fs.mkdir(path.dirname(fullPath), { recursive: true });
        await fs.writeFile(fullPath, file.buffer);
      },
    };
  }

  async createExpense(
    user: PublicUser,
    dto: CreateExpenseDto,
    file?: UploadedReceiptFile,
    ipAddress?: string,
  ) {
    const org = await this.getOrCreateDefaultOrganization();
    const employeeObjectId = new Types.ObjectId(user.id);
    const managerObjectId = await this.findDefaultManagerId(employeeObjectId);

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
      await this.historyModel.create({
        organizationId: org._id,
        expenseId: created._id,
        actorId: employeeObjectId,
        action: 'submitted',
        comments: 'Submitted expense for approval.',
      });

      if (managerObjectId) {
        await this.notificationModel.create({
          organizationId: org._id,
          recipientId: managerObjectId,
          expenseId: created._id,
          type: 'expense_submitted',
          message: `${user.name} submitted "${created.title}" (${created.currency} ${created.amount}) for review.`,
          isRead: false,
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

  async getExpenseDetails(user: PublicUser, expenseId: string) {
    if (!Types.ObjectId.isValid(expenseId)) {
      throw new BadRequestException('Invalid expense ID.');
    }

    const expense = await this.expenseModel.findById(expenseId).lean().exec();
    if (!expense) {
      throw new NotFoundException('Expense not found.');
    }

    const isOwner = expense.employeeId.toString() === user.id;
    const isAssignedManager =
      expense.assignedManagerId &&
      expense.assignedManagerId.toString() === user.id;
    const isAdmin = user.role === 'admin';

    if (!isOwner && !isAssignedManager && !isAdmin) {
      throw new ForbiddenException('You do not have access to this expense.');
    }

    const history = await this.historyModel
      .find({ expenseId: expense._id })
      .sort({ createdAt: 1 })
      .lean()
      .exec();

    return { expense, history };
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

    if (expense.status !== 'draft' && expense.status !== 'changes_requested') {
      throw new BadRequestException(
        `Expenses with status "${expense.status}" cannot be edited or resubmitted.`,
      );
    }

    const previousStatus = expense.status;

    if (dto.title !== undefined) expense.title = dto.title.trim();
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

    const targetStatus: ExpenseStatus =
      dto.resubmitAs === 'draft' ? 'draft' : 'pending';
    expense.status = targetStatus;
    if (targetStatus === 'pending') {
      expense.managerComments = '';
    }

    await expense.save();

    if (targetStatus === 'pending') {
      await this.historyModel.create({
        organizationId: expense.organizationId,
        expenseId: expense._id,
        actorId: new Types.ObjectId(user.id),
        action:
          previousStatus === 'changes_requested' ? 'resubmitted' : 'submitted',
        comments: 'Updated and submitted expense for review.',
      });

      if (expense.assignedManagerId) {
        await this.notificationModel.create({
          organizationId: expense.organizationId,
          recipientId: expense.assignedManagerId,
          expenseId: expense._id,
          type: 'expense_resubmitted',
          message: `${user.name} resubmitted "${expense.title}" for approval.`,
          isRead: false,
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

    const expense = await this.expenseModel.findById(expenseId).lean().exec();
    if (!expense) {
      throw new NotFoundException('Expense not found.');
    }

    const isOwner = expense.employeeId.toString() === user.id;
    const isAssignedManager =
      expense.assignedManagerId &&
      expense.assignedManagerId.toString() === user.id;
    const isAdmin = user.role === 'admin';

    if (!isOwner && !isAssignedManager && !isAdmin) {
      throw new ForbiddenException(
        'You are not authorized to view this receipt.',
      );
    }

    if (!expense.receipt?.storageKey) {
      throw new NotFoundException('No receipt attached to this expense.');
    }

    const fullPath = path.resolve(
      this.receiptStorageDir,
      expense.receipt.storageKey,
    );
    if (!fullPath.startsWith(this.receiptStorageDir)) {
      throw new ForbiddenException('Invalid receipt storage path.');
    }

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