import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import * as argon2 from 'argon2';
import {
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { Model, Types } from 'mongoose';
import {
  EmailOutboxService,
  EmailOutboxUnavailableError,
} from '../email/email-outbox.service';
import { EmailDto, LoginDto, RegisterDto, ResetPasswordDto } from './dto/auth.dto';
import { AuthenticatedSession, PublicUser } from './auth.request';
import { User } from './schemas/user.schema';
import { VerificationToken } from './schemas/verification-token.schema';
import { PasswordResetToken } from './schemas/password-reset-token.schema';
import { Session } from './schemas/session.schema';

const GENERIC_FORGOT_MESSAGE =
  'If an eligible account exists for that address, a password reset email will be sent.';
const GENERIC_VERIFY_MESSAGE =
  'If the account needs verification, a verification email will be sent.';
const GENERIC_REGISTER_MESSAGE =
  'If this address can be registered, a verification email will be sent.';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly frontendBaseUrl: string;

  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(VerificationToken.name)
    private readonly verificationTokens: Model<VerificationToken>,
    @InjectModel(PasswordResetToken.name)
    private readonly passwordResetTokens: Model<PasswordResetToken>,
    @InjectModel(Session.name) private readonly sessions: Model<Session>,
    private readonly emailService: EmailOutboxService,
    private readonly config: ConfigService,
  ) {
    this.frontendBaseUrl = config.getOrThrow<string>('FRONTEND_BASE_URL').replace(/\/+$/, '');
  }

  async register(dto: RegisterDto): Promise<{ message: string }> {
    if (dto.password !== dto.confirmPassword) {
      throw new BadRequestException('The passwords do not match.');
    }

    const email = this.normalizeEmail(dto.email);
    const existing = await this.users.exists({ email });
    if (existing) {
      // Do not reveal whether an email address is already registered.
      return { message: GENERIC_REGISTER_MESSAGE };
    }

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
    });

    let user: any;
    try {
      user = await this.users.create({
        name: dto.name.trim(),
        email,
        passwordHash,
        role: 'employee',
        isEmailVerified: false,
        isActive: true,
      });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        return { message: GENERIC_REGISTER_MESSAGE };
      }
      throw error;
    }

    try {
      await this.sendNewVerification(user);
    } catch (error) {
      if (!(error instanceof EmailOutboxUnavailableError)) {
        throw error;
      }
      this.logger.warn('A verification email could not be queued after signup.');
    }
    return { message: GENERIC_REGISTER_MESSAGE };
  }

  async verifyEmail(token: string): Promise<{ message: string }> {
    const record = await this.verificationTokens.findOneAndUpdate(
      {
        tokenHash: this.hashToken(token),
        expiresAt: { $gt: new Date() },
        consumedAt: null,
      },
      { $set: { consumedAt: new Date() } },
      { new: true },
    );

    if (!record) {
      throw new BadRequestException('This verification link is invalid, expired or already used.');
    }

    const user = await this.users.findById(record.userId);
    if (!user || !user.isActive) {
      throw new BadRequestException('This verification link is no longer valid.');
    }

    user.isEmailVerified = true;
    await user.save();

    await this.verificationTokens.deleteMany({ userId: user._id, _id: { $ne: record._id } });

    // Verification remains successful even if the optional welcome message is delayed.
    try {
      await this.emailService.sendWelcomeEmail(user.email, user.name);
    } catch {
      this.logger.warn('Welcome email could not be sent after email verification.');
    }

    return { message: 'Your email has been verified. You can now sign in.' };
  }

  async resendVerification(dto: EmailDto): Promise<{ message: string }> {
    const user = await this.users.findOne({
      email: this.normalizeEmail(dto.email),
      isEmailVerified: false,
      isActive: true,
    });

    if (user) {
      try {
        await this.sendNewVerification(user);
      } catch {
        this.logger.warn('A verification resend attempt could not be completed.');
      }
    }

    return { message: GENERIC_VERIFY_MESSAGE };
  }

  async forgotPassword(dto: EmailDto): Promise<{ message: string }> {
    const user = await this.users.findOne({
      email: this.normalizeEmail(dto.email),
      isEmailVerified: true,
      isActive: true,
    });

    if (user) {
      try {
        await this.passwordResetTokens.deleteMany({ userId: user._id });
        const rawToken = this.newToken();
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

        await this.passwordResetTokens.create({
          userId: user._id,
          tokenHash: this.hashToken(rawToken),
          expiresAt,
          consumedAt: null,
        });

        const resetUrl = this.frontendBaseUrl +
          '/reset-password/?token=' + encodeURIComponent(rawToken);

        await this.emailService.sendPasswordResetEmail(
          user.email,
          user.name,
          resetUrl,
          expiresAt,
        );
      } catch {
        // Keep the public response identical for existing and unknown email addresses.
        this.logger.warn('A password reset email could not be issued.');
      }
    }

    return { message: GENERIC_FORGOT_MESSAGE };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    if (dto.password !== dto.confirmPassword) {
      throw new BadRequestException('The passwords do not match.');
    }

    const record = await this.passwordResetTokens.findOneAndUpdate(
      {
        tokenHash: this.hashToken(dto.token),
        expiresAt: { $gt: new Date() },
        consumedAt: null,
      },
      { $set: { consumedAt: new Date() } },
      { new: true },
    );

    if (!record) {
      throw new BadRequestException('This password reset link is invalid, expired or already used.');
    }

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
    });

    await this.users.updateOne(
      { _id: record.userId, isActive: true },
      { $set: { passwordHash } },
    );

    // Revoke every existing login after a password reset.
    await Promise.all([
      this.passwordResetTokens.deleteMany({ userId: record.userId }),
      this.sessions.deleteMany({ userId: record.userId }),
    ]);

    return { message: 'Your password has been reset. Please sign in with your new password.' };
  }

  async login(dto: LoginDto): Promise<{
    user: PublicUser;
    sessionToken: string;
    csrfToken: string;
    cookieMaxAge: number;
  }> {
    const user = await this.users
      .findOne({ email: this.normalizeEmail(dto.email), isActive: true })
      .select('+passwordHash')
      .exec();

    let passwordMatches = false;
    if (user) {
      try {
        passwordMatches = await argon2.verify(user.passwordHash, dto.password);
      } catch {
        passwordMatches = false;
      }
    }

    if (!user || !passwordMatches) {
      throw new UnauthorizedException('The email or password is incorrect.');
    }

    if (!user.isEmailVerified) {
      throw new UnauthorizedException('Please verify your email address before signing in.');
    }

    const sessionToken = this.newToken();
    const csrfToken = this.newToken();
    const cookieMaxAge = this.sessionDuration(dto.rememberMe === true);
    const expiresAt = new Date(Date.now() + cookieMaxAge);

    await this.sessions.create({
      userId: user._id,
      tokenHash: this.hashToken(sessionToken),
      csrfTokenHash: this.hashToken(csrfToken),
      rememberMe: dto.rememberMe === true,
      expiresAt,
      revokedAt: null,
    });

    return {
      user: this.toPublicUser(user),
      sessionToken,
      csrfToken,
      cookieMaxAge,
    };
  }

  async refresh(sessionToken: string | undefined): Promise<{
    user: PublicUser;
    sessionToken: string;
    csrfToken: string;
    cookieMaxAge: number;
  }> {
    if (!sessionToken) {
      throw new UnauthorizedException('Your session has expired. Please sign in again.');
    }

    const session = await this.sessions.findOne({
      tokenHash: this.hashToken(sessionToken),
      expiresAt: { $gt: new Date() },
      revokedAt: null,
    });

    if (!session) {
      throw new UnauthorizedException('Your session has expired. Please sign in again.');
    }

    const user = await this.users.findOne({
      _id: session.userId,
      isActive: true,
      isEmailVerified: true,
    });

    if (!user) {
      await this.sessions.deleteOne({ _id: session._id });
      throw new UnauthorizedException('Your account is not available.');
    }

    const nextSessionToken = this.newToken();
    const csrfToken = this.newToken();
    const cookieMaxAge = this.sessionDuration(session.rememberMe);

    await this.sessions.updateOne(
      { _id: session._id },
      {
        $set: {
          tokenHash: this.hashToken(nextSessionToken),
          csrfTokenHash: this.hashToken(csrfToken),
          expiresAt: new Date(Date.now() + cookieMaxAge),
        },
      },
    );

    return {
      user: this.toPublicUser(user),
      sessionToken: nextSessionToken,
      csrfToken,
      cookieMaxAge,
    };
  }

  async authenticateSession(
    sessionToken: string,
  ): Promise<AuthenticatedSession | null> {
    const session = await this.sessions.findOne({
      tokenHash: this.hashToken(sessionToken),
      expiresAt: { $gt: new Date() },
      revokedAt: null,
    });

    if (!session) {
      return null;
    }

    const user = await this.users.findOne({
      _id: session.userId,
      isActive: true,
      isEmailVerified: true,
    });

    if (!user) {
      await this.sessions.deleteOne({ _id: session._id });
      return null;
    }

    return {
      sessionId: String(session._id),
      user: this.toPublicUser(user),
    };
  }

  async issueCsrfToken(sessionId: string): Promise<string> {
    const csrfToken = this.newToken();
    const result = await this.sessions.updateOne(
      { _id: new Types.ObjectId(sessionId), expiresAt: { $gt: new Date() } },
      { $set: { csrfTokenHash: this.hashToken(csrfToken) } },
    );

    if (result.matchedCount !== 1) {
      throw new UnauthorizedException('Your session has expired.');
    }

    return csrfToken;
  }

  async logout(sessionId: string, csrfToken: string | undefined): Promise<void> {
    if (!csrfToken) {
      throw new UnauthorizedException('A valid CSRF token is required.');
    }

    const session = await this.sessions.findById(sessionId).select('+csrfTokenHash');
    if (!session || !this.safeHashEquals(session.csrfTokenHash, this.hashToken(csrfToken))) {
      throw new UnauthorizedException('The CSRF token is invalid.');
    }

    await this.sessions.deleteOne({ _id: session._id });
  }

  private async sendNewVerification(user: any): Promise<void> {
    await this.verificationTokens.deleteMany({ userId: user._id });

    const rawToken = this.newToken();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await this.verificationTokens.create({
      userId: user._id,
      tokenHash: this.hashToken(rawToken),
      expiresAt,
      consumedAt: null,
    });

    const verificationUrl = this.frontendBaseUrl +
      '/verify-email/?token=' + encodeURIComponent(rawToken);

    await this.emailService.sendVerificationEmail(
      user.email,
      user.name,
      verificationUrl,
      expiresAt,
    );
  }

  private sessionDuration(rememberMe: boolean): number {
    if (!rememberMe) {
      return 24 * 60 * 60 * 1000;
    }

    const days = Math.max(
      1,
      Math.min(30, Number(this.config.get('SESSION_TTL_DAYS', 7)) || 7),
    );
    return days * 24 * 60 * 60 * 1000;
  }

  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  private newToken(): string {
    return randomBytes(32).toString('base64url');
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private safeHashEquals(left: string, right: string): boolean {
    const leftBuffer = Buffer.from(left || '', 'hex');
    const rightBuffer = Buffer.from(right, 'hex');
    return leftBuffer.length === rightBuffer.length &&
      leftBuffer.length > 0 &&
      timingSafeEqual(leftBuffer, rightBuffer);
  }

  private toPublicUser(user: any): PublicUser {
    return {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      isEmailVerified: user.isEmailVerified,
    };
  }
}
