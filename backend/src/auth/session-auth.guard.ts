import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { AuthenticatedRequest } from './auth.request';

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const cookieName = this.config.get<string>(
      'SESSION_COOKIE_NAME',
      'expensedesk.sid',
    );
    const sessionToken = request.cookies?.[cookieName];

    if (!sessionToken) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const authenticated = await this.authService.authenticateSession(sessionToken);
    if (!authenticated) {
      throw new UnauthorizedException('Your session is invalid or has expired.');
    }

    request.authenticated = authenticated;
    return true;
  }
}
