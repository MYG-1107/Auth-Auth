import {
  Controller,
  Get,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

@Controller('health')
export class HealthController {
  constructor(
    @InjectConnection() private readonly connection: Connection,
  ) {}

  @Get()
  async getHealth(): Promise<{ status: string; service: string }> {
    try {
      if (this.connection.readyState !== 1 || !this.connection.db) {
        throw new Error('MongoDB is not connected.');
      }
      await this.connection.db.admin().ping();
      return { status: 'ok', service: 'expensedesk-auth-api' };
    } catch {
      throw new ServiceUnavailableException('The API database is not ready.');
    }
  }
}
