import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import { ExpenseEmailType } from './email-outbox.schema';

@Injectable()
export class ResendEmailService {
  private readonly resend: Resend;
  private readonly from: string;
  private readonly logger = new Logger(ResendEmailService.name);

  constructor(private readonly config: ConfigService) {
    this.resend = new Resend(config.getOrThrow<string>('RESEND_API_KEY'));
    this.from = config.getOrThrow<string>('RESEND_FROM_EMAIL');
  }

  async sendVerificationEmail(
    email: string,
    name: string,
    verificationUrl: string,
    idempotencyKey?: string,
  ): Promise<string> {
    const safeName = this.escapeHtml(name);
    const html = this.emailLayout(
      'Verify your email',
      '<p>Hello ' + safeName + ',</p><p>Confirm your email address to activate your ExpenseDesk account.</p>' +
      '<p><a href="' + this.escapeHtml(verificationUrl) + '" style="display:inline-block;background:#17263c;color:#fff;padding:13px 20px;border-radius:8px;text-decoration:none;font-weight:600">Verify email address</a></p>' +
      '<p>This link expires in 24 hours and can only be used once.</p>',
    );

    return this.send(
      email,
      'Verify your ExpenseDesk email',
      html,
      'Hello ' + name + ', verify your email: ' + verificationUrl,
      idempotencyKey,
    );
  }

  async sendPasswordResetEmail(
    email: string,
    name: string,
    resetUrl: string,
    idempotencyKey?: string,
  ): Promise<string> {
    const safeName = this.escapeHtml(name);
    const html = this.emailLayout(
      'Reset your password',
      '<p>Hello ' + safeName + ',</p><p>We received a request to reset your ExpenseDesk password.</p>' +
      '<p><a href="' + this.escapeHtml(resetUrl) + '" style="display:inline-block;background:#17263c;color:#fff;padding:13px 20px;border-radius:8px;text-decoration:none;font-weight:600">Reset password</a></p>' +
      '<p>This link expires in 30 minutes and can only be used once. If you did not request this, you can ignore this email.</p>',
    );

    return this.send(
      email,
      'Reset your ExpenseDesk password',
      html,
      'Hello ' + name + ', reset your password: ' + resetUrl,
      idempotencyKey,
    );
  }

  async sendWelcomeEmail(
    email: string,
    name: string,
    idempotencyKey?: string,
  ): Promise<string> {
    const html = this.emailLayout(
      'Welcome to ExpenseDesk',
      '<p>Hello ' + this.escapeHtml(name) + ',</p>' +
      '<p>Your email address has been verified. You can now sign in to ExpenseDesk.</p>' +
      '<p>Keep your account credentials private. ExpenseDesk will never ask you to share your password by email.</p>',
    );

    return this.send(
      email,
      'Welcome to ExpenseDesk',
      html,
      'Hello ' + name + ', your email has been verified. You can now sign in to ExpenseDesk.',
      idempotencyKey,
    );
  }

  async sendExpenseNotificationEmail(
    email: string,
    type: ExpenseEmailType,
    data: { actorName: string; expenseTitle: string },
    idempotencyKey: string,
  ): Promise<string> {
    const subjects: Record<ExpenseEmailType, string> = {
      expense_submitted: 'Expense submitted',
      expense_approved: 'Expense approved',
      expense_rejected: 'Expense rejected',
      expense_correction_requested: 'Expense correction requested',
      expense_resubmitted: 'Expense resubmitted',
      expense_escalated: 'Expense escalated',
      expense_processed: 'Expense processed',
      expense_paid: 'Expense paid',
    };
    const descriptions: Record<ExpenseEmailType, string> = {
      expense_submitted: 'submitted for your review',
      expense_approved: 'approved',
      expense_rejected: 'rejected',
      expense_correction_requested: 'requested a correction for',
      expense_resubmitted: 'resubmitted for your review',
      expense_escalated: 'escalated for higher approval',
      expense_processed: 'marked as processed',
      expense_paid: 'marked as paid',
    };
    const safeActorName = this.escapeHtml(data.actorName);
    const safeExpenseTitle = this.escapeHtml(data.expenseTitle);
    const action = descriptions[type];
    const html = this.emailLayout(
      subjects[type],
      `<p>${safeActorName} ${action} the expense <strong>${safeExpenseTitle}</strong>.</p>`,
    );
    const text = `${data.actorName} ${action} the expense "${data.expenseTitle}".`;

    return this.send(
      email,
      subjects[type],
      html,
      text,
      idempotencyKey,
    );
  }

  private async send(
    to: string,
    subject: string,
    html: string,
    text: string,
    idempotencyKey?: string,
  ): Promise<string> {
    try {
      const { data, error } = await this.resend.emails.send({
        from: this.from,
        to: [to],
        subject,
        html,
        text,
      }, idempotencyKey ? { idempotencyKey } : undefined);

      if (error || !data?.id) {
        this.logger.error('Resend did not accept the transactional email.');
        throw new ServiceUnavailableException(
          'Email delivery is temporarily unavailable. Please try again later.',
        );
      }

      this.logger.log('Transactional email accepted by Resend. Message ID: ' + data.id);
      return data.id;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }
      this.logger.error('Resend request failed.');
      throw new ServiceUnavailableException(
        'Email delivery is temporarily unavailable. Please try again later.',
      );
    }
  }

  private emailLayout(title: string, body: string): string {
    return '<!doctype html><html><body style="margin:0;background:#f4f6fa;font-family:Arial,sans-serif;color:#17263c">' +
      '<div style="max-width:560px;margin:32px auto;padding:32px;background:#fff;border:1px solid #e7eaf0;border-radius:14px">' +
      '<p style="font-size:13px;letter-spacing:1px;color:#607087;font-weight:700">EXPENSE DESK</p>' +
      '<h1 style="font-size:24px;margin:20px 0">' + title + '</h1>' +
      body +
      '<hr style="border:0;border-top:1px solid #e7eaf0;margin:28px 0">' +
      '<p style="font-size:12px;color:#738095">This is an automated security message from ExpenseDesk. Please do not reply.</p>' +
      '</div></body></html>';
  }

  private escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => {
      const entities: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };
      return entities[character] || character;
    });
  }
}
