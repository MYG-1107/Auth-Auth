import { Body, Controller, Get, Param, Patch, Req, UseGuards } from '@nestjs/common';
import { AuthenticatedRequest } from '../auth/auth.request';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { AssignManagerDto, UpdateRoleDto } from './admin.dto';
import { AdminService } from './admin.service';

@Controller('admin')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('users')
  async listUsers(@Req() req: AuthenticatedRequest) {
    return { users: await this.adminService.listUsers(req.authenticated!.user) };
  }

  @Patch('users/:id/role')
  async updateRole(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return {
      user: await this.adminService.updateRole(req.authenticated!.user, id, dto.role, req.ip),
    };
  }

  @Patch('users/:id/manager')
  async assignManager(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: AssignManagerDto,
  ) {
    return {
      user: await this.adminService.assignManager(
        req.authenticated!.user,
        id,
        dto.managerId,
        req.ip,
      ),
    };
  }
}
