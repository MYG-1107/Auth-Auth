import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthenticatedRequest } from '../auth/auth.request';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
@UseGuards(SessionAuthGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  private requireAuthenticatedUser(req: AuthenticatedRequest) {
    if (!req.authenticated?.user) {
      throw new BadRequestException('Authenticated user context is missing.');
    }
    return req.authenticated.user;
  }

  @Get()
  async listMyNotifications(
    @Req() req: AuthenticatedRequest,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.notificationsService.listMyNotifications(
      this.requireAuthenticatedUser(req),
      page,
      limit,
    );
  }

  @Get('unread-count')
  async getMyUnreadCount(@Req() req: AuthenticatedRequest) {
    return {
      unreadCount: await this.notificationsService.getMyUnreadCount(
        this.requireAuthenticatedUser(req),
      ),
    };
  }

  @Patch('read-all')
  async markAllMyNotificationsAsRead(@Req() req: AuthenticatedRequest) {
    return {
      modifiedCount:
        await this.notificationsService.markAllMyNotificationsAsRead(
          this.requireAuthenticatedUser(req),
        ),
    };
  }

  @Patch(':id/read')
  async markMyNotificationAsRead(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return {
      notification: await this.notificationsService.markMyNotificationAsRead(
        this.requireAuthenticatedUser(req),
        id,
      ),
    };
  }
}
