import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedRequest } from './auth.request';
import { ROLES_KEY } from './roles.decorator';
import { UserRole } from './schemas/user.schema';

// Must run after SessionAuthGuard, which sets request.authenticated.
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowed = this.reflector.getAllAndOverride<UserRole[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!allowed) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const role = request.authenticated?.user.role;
    if (!role || !allowed.includes(role as UserRole)) {
      throw new ForbiddenException('Your role cannot access this resource.');
    }
    return true;
  }
}
