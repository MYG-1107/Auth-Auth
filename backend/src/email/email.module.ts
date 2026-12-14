import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { EmailOutbox, EmailOutboxSchema } from './email-outbox.schema';
import { EmailOutboxService } from './email-outbox.service';
import { ResendEmailService } from './resend.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: EmailOutbox.name, schema: EmailOutboxSchema },
    ]),
  ],
  providers: [ResendEmailService, EmailOutboxService],
  exports: [ResendEmailService, EmailOutboxService],
})
export class EmailModule {}
