import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PublicUser } from '../auth/auth.request';
import { User, UserDocument } from '../auth/schemas/user.schema';
import {
  Notification,
  NotificationDocument,
} from './schemas/notification.schema';

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

@Injectable()
export class NotificationsService {
  constructor(
    @InjectModel(Notification.name)
    private readonly notificationModel: Model<NotificationDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
  ) {}

  async listMyNotifications(
    user: PublicUser,
    pageValue?: string,
    limitValue?: string,
  ) {
    const actor = await this.getCurrentUser(user);
    const page = this.parsePositiveInteger(pageValue, DEFAULT_PAGE, 'page');
    const limit = this.parsePositiveInteger(limitValue, DEFAULT_LIMIT, 'limit');
    if (limit > MAX_LIMIT) {
      throw new BadRequestException(`Limit cannot exceed ${MAX_LIMIT}.`);
    }

    const filter = this.ownerFilter(actor);
    const [notifications, total] = await Promise.all([
      this.notificationModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.notificationModel.countDocuments(filter).exec(),
    ]);

    return {
      notifications,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getMyUnreadCount(user: PublicUser): Promise<number> {
    const actor = await this.getCurrentUser(user);
    return this.notificationModel
      .countDocuments({ ...this.ownerFilter(actor), isRead: false })
      .exec();
  }

  async markMyNotificationAsRead(
    user: PublicUser,
    notificationId: string,
  ): Promise<NotificationDocument> {
    const actor = await this.getCurrentUser(user);
    if (!Types.ObjectId.isValid(notificationId)) {
      throw new BadRequestException('Invalid notification ID.');
    }

    const notification = await this.notificationModel
      .findOneAndUpdate(
        {
          _id: new Types.ObjectId(notificationId),
          ...this.ownerFilter(actor),
        },
        { $set: { isRead: true } },
        { new: true },
      )
      .exec();
    if (!notification) {
      throw new NotFoundException('Notification not found.');
    }
    return notification;
  }

  async markAllMyNotificationsAsRead(user: PublicUser): Promise<number> {
    const actor = await this.getCurrentUser(user);
    const result = await this.notificationModel
      .updateMany(
        { ...this.ownerFilter(actor), isRead: false },
        { $set: { isRead: true } },
      )
      .exec();
    return result.modifiedCount;
  }

  private async getCurrentUser(user: PublicUser): Promise<UserDocument> {
    const actor = await this.userModel
      .findById(user.id)
      .select('organizationId role isActive')
      .exec();
    if (!actor || !actor.isActive || actor.role !== user.role) {
      throw new ForbiddenException(
        'Your current account cannot access notifications.',
      );
    }
    if (!actor.organizationId) {
      throw new ForbiddenException(
        'Your account is not associated with an organization.',
      );
    }
    return actor;
  }

  private ownerFilter(actor: UserDocument) {
    return {
      recipientId: actor._id,
      organizationId: actor.organizationId,
    };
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
