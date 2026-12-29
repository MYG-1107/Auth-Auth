import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'node:crypto';
import { Model } from 'mongoose';
import {
  EmailOutbox,
  EmailOutboxDocument,
  ExpenseEmailType,
  EmailOutboxType,
} from './email-outbox.schema';
import { ResendEmailService } from './resend.service';

const MAX_ATTEMPTS = 5;
const BASE_RETRY_DELAY_MS = 60_000;
const PROCESSING_LEASE_MS = 60_000;
const POLL_INTERVAL_MS = 30_000;

export class EmailOutboxUnavailableError extends Error {
  constructor() {
    super('Email could not be queued.');
    this.name = EmailOutboxUnavailableError.name;
  }
}

class ExpiredEmailLinkError extends Error {}

@Injectable()
export class EmailOutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailOutboxService.name);
  private pollingTimer?: NodeJS.Timeout;

  constructor(
    @InjectModel(EmailOutbox.name)
    private readonly outboxModel: Model<EmailOutboxDocument>,
    private readonly resendEmailService: ResendEmailService,
  ) {}

  onModuleInit(): void {
    this.pollingTimer = setInterval(() => {
      void this.processDueEmails().catch((error: unknown) => {
        this.logger.error(
          'Email outbox polling failed.',
          error instanceof Error ? error.stack : undefined,
        );
      });
    }, POLL_INTERVAL_MS);
    this.pollingTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
    }
  }

  sendVerificationEmail(
    recipient: string,
    name: string,
    verificationUrl: string,
    expiresAt: Date,
  ): Promise<string> {
    return this.enqueue(
      recipient,
      'verification',
      { name, verificationUrl },
      expiresAt,
    );
  }

  sendPasswordResetEmail(
    recipient: string,
    name: string,
    resetUrl: string,
    expiresAt: Date,
  ): Promise<string> {
    return this.enqueue(
      recipient,
      'password_reset',
      { name, resetUrl },
      expiresAt,
    );
  }

  sendWelcomeEmail(recipient: string, name: string): Promise<string> {
    return this.enqueue(recipient, 'welcome', { name });
  }

  sendExpenseNotificationEmail(
    recipient: string,
    type: ExpenseEmailType,
    data: { actorName: string; expenseTitle: string },
    eventId: string,
  ): Promise<string> {
    return this.enqueue(recipient, type, data, undefined, eventId);
  }

  private async enqueue(
    recipient: string,
    type: EmailOutboxType,
    data: Record<string, unknown>,
    expiresAt?: Date,
    eventId?: string,
  ): Promise<string> {
    if (
      (type === 'verification' || type === 'password_reset') &&
      (!expiresAt || Number.isNaN(expiresAt.getTime()))
    ) {
      throw new Error('Verification and reset emails require a valid expiry time.');
    }
    const normalizedRecipient = recipient.trim().toLowerCase();
    const dedupeKey = createHash('sha256')
      .update(
        JSON.stringify({
          recipient: normalizedRecipient,
          type,
          data,
          expiresAt: expiresAt?.toISOString(),
          eventId,
        }),
      )
      .digest('hex');
    let job: EmailOutboxDocument | null;
    try {
      job = await this.outboxModel
        .findOneAndUpdate(
          { dedupeKey },
          {
            $setOnInsert: {
              recipient: normalizedRecipient,
              type,
              data,
              status: 'pending',
              attemptCount: 0,
              nextRetryAt: new Date(),
              expiresAt,
              dedupeKey,
            },
          },
          { upsert: true, new: true, setDefaultsOnInsert: true },
        )
        .exec();
    } catch {
      throw new EmailOutboxUnavailableError();
    }
    if (!job) {
      throw new EmailOutboxUnavailableError();
    }
    return job._id.toString();
  }

  async processDueEmails(now = new Date()): Promise<number> {
    let processed = 0;
    while (true) {
      const job = await this.outboxModel
        .findOneAndUpdate(
          {
            status: 'pending',
            attemptCount: { $lt: MAX_ATTEMPTS },
            $or: [
              { nextRetryAt: { $lte: now } },
              {
                type: { $in: ['verification', 'password_reset'] },
                expiresAt: { $lte: now },
              },
            ],
          },
          {
            $inc: { attemptCount: 1 },
            $set: {
              nextRetryAt: new Date(now.getTime() + PROCESSING_LEASE_MS),
            },
          },
          { new: true, sort: { nextRetryAt: 1, createdAt: 1 } },
        )
        .exec();
      if (!job) {
        return processed;
      }

      processed += 1;
      try {
        await this.deliver(job, now);
      } catch (error) {
        const expired = error instanceof ExpiredEmailLinkError;
        const lastError = expired
          ? 'Email link expired before delivery.'
          : 'Email delivery failed.';
        const exhausted = expired || job.attemptCount >= MAX_ATTEMPTS;
        const update = exhausted
          ? {
              $set: { status: 'failed', lastError },
              $unset: { nextRetryAt: 1, data: 1 },
            }
          : {
              $set: {
                lastError,
                nextRetryAt: new Date(
                  now.getTime() +
                    BASE_RETRY_DELAY_MS * 2 ** (job.attemptCount - 1),
                ),
              },
            };
        await this.outboxModel
          .updateOne({ _id: job._id, status: 'pending' }, update)
          .exec();
        this.logger.warn(
          `Email outbox delivery failed for ${job._id} on attempt ${job.attemptCount}.`,
        );
        continue;
      }

      await this.outboxModel
        .updateOne(
          { _id: job._id, status: 'pending' },
          {
            $set: { status: 'sent', lastError: null },
            $unset: { nextRetryAt: 1, data: 1 },
          },
        )
        .exec();
    }
  }

  private async deliver(
    job: EmailOutboxDocument,
    now: Date,
  ): Promise<void> {
    if (!job.data) {
      throw new Error('Email outbox message data is missing.');
    }
    if (
      (job.type === 'verification' || job.type === 'password_reset') &&
      (!job.expiresAt || job.expiresAt <= now)
    ) {
      throw new ExpiredEmailLinkError();
    }
    const idempotencyKey = job._id.toString();
    switch (job.type) {
      case 'verification':
        await this.resendEmailService.sendVerificationEmail(
          job.recipient,
          this.requireString(job.data, 'name'),
          this.requireString(job.data, 'verificationUrl'),
          idempotencyKey,
        );
        return;
      case 'password_reset':
        await this.resendEmailService.sendPasswordResetEmail(
          job.recipient,
          this.requireString(job.data, 'name'),
          this.requireString(job.data, 'resetUrl'),
          idempotencyKey,
        );
        return;
      case 'welcome':
        await this.resendEmailService.sendWelcomeEmail(
          job.recipient,
          this.requireString(job.data, 'name'),
          idempotencyKey,
        );
        return;
      case 'expense_submitted':
      case 'expense_approved':
      case 'expense_rejected':
      case 'expense_correction_requested':
      case 'expense_resubmitted':
      case 'expense_escalated':
      case 'expense_processed':
      case 'expense_paid':
        await this.resendEmailService.sendExpenseNotificationEmail(
          job.recipient,
          job.type,
          {
            actorName: this.requireString(job.data, 'actorName'),
            expenseTitle: this.requireString(job.data, 'expenseTitle'),
          },
          idempotencyKey,
        );
        return;
      default:
        throw new Error(`Unsupported email outbox type: ${job.type}.`);
    }
  }

  private requireString(
    data: Record<string, unknown> | undefined,
    key: string,
  ): string {
    const value = data?.[key];
    if (typeof value !== 'string') {
      throw new Error(`Email outbox data is missing ${key}.`);
    }
    return value;
  }
}
