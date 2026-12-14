import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthenticatedRequest } from '../auth/auth.request';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { AuditLogsService } from './audit-logs.service';

@Controller('audit-logs')
@UseGuards(SessionAuthGuard)
export class AuditLogsController {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  private requireAuthenticatedUser(req: AuthenticatedRequest) {
    if (!req.authenticated?.user) {
      throw new BadRequestException('Authenticated user context is missing.');
    }
    return req.authenticated.user;
  }

  @Get()
  async listAuditLogs(
    @Req() req: AuthenticatedRequest,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('expenseId') expenseId?: string,
  ) {
    return this.auditLogsService.listAuditLogs(
      this.requireAuthenticatedUser(req),
      page,
      limit,
      expenseId,
    );
  }
}
