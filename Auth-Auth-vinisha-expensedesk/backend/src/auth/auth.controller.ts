import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { CookieOptions, Response } from 'express';
import {
  EmailDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  TokenDto,
} from './dto/auth.dto';
import { AuthenticatedRequest } from './auth.request';
import { AuthService } from './auth.service';
import { SessionAuthGuard } from './session-auth.guard';

@Controller('auth')
export class AuthController {
  private readonly cookieName: string;

  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {
    this.cookieName = config.get<string>('SESSION_COOKIE_NAME', 'expensedesk.sid');
  }

  @Post('register')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  register(@Body() dto: RegisterDto): Promise<{ message: string }> {
    return this.authService.register(dto);
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verifyEmail(@Body() dto: TokenDto): Promise<{ message: string }> {
    return this.authService.verifyEmail(dto.token);
  }

  @Post('resend-verification')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  resendVerification(@Body() dto: EmailDto): Promise<{ message: string }> {
    return this.authService.resendVerification(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ user: unknown; csrfToken: string }> {
    const result = await this.authService.login(dto);
    response.cookie(
      this.cookieName,
      result.sessionToken,
      this.cookieOptions(result.cookieMaxAge),
    );
    return { user: result.user, csrfToken: result.csrfToken };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async refresh(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ user: unknown; csrfToken: string }> {
    const result = await this.authService.refresh(
      request.cookies?.[this.cookieName],
    );
    response.cookie(
      this.cookieName,
      result.sessionToken,
      this.cookieOptions(result.cookieMaxAge),
    );
    return { user: result.user, csrfToken: result.csrfToken };
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  forgotPassword(@Body() dto: EmailDto): Promise<{ message: string }> {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  resetPassword(@Body() dto: ResetPasswordDto): Promise<{ message: string }> {
    return this.authService.resetPassword(dto);
  }

  @Get('me')
  @UseGuards(SessionAuthGuard)
  async currentUser(
    @Req() request: AuthenticatedRequest,
  ): Promise<{ user: unknown; csrfToken: string }> {
    const authenticated = request.authenticated!;
    const csrfToken = await this.authService.issueCsrfToken(
      authenticated.sessionId,
    );
    return { user: authenticated.user, csrfToken };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Headers('x-csrf-token') csrfToken: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ message: string }> {
    await this.authService.logout(
      request.authenticated!.sessionId,
      csrfToken,
    );
    response.clearCookie(this.cookieName, this.cookieOptions());
    return { message: 'You have been signed out.' };
  }

  private cookieOptions(maxAge?: number): CookieOptions {
    const sameSite = this.config.get<string>(
      'AUTH_COOKIE_SAME_SITE',
      'lax',
    ) as CookieOptions['sameSite'];
    const secureDefault = this.config.get<string>('NODE_ENV') === 'production';
    const secure = this.config.get<string>(
      'AUTH_COOKIE_SECURE',
      String(secureDefault),
    ) === 'true';
    const domain = this.config.get<string>('AUTH_COOKIE_DOMAIN', '').trim();

    return {
      httpOnly: true,
      secure,
      sameSite,
      path: '/',
      ...(domain ? { domain } : {}),
      ...(typeof maxAge === 'number' ? { maxAge } : {}),
    };
  }
}
