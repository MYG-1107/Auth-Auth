import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Response } from 'express';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { AuthenticatedRequest } from '../auth/auth.request';
import { ExpensesService, UploadedReceiptFile } from './expenses.service';
import { CreateExpenseDto, UpdateExpenseDto } from './dto/expense.dto';

const receiptUploadInterceptor = FileInterceptor('receipt', {
  storage: memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB
  },
});

@Controller('api/expenses')
@UseGuards(SessionAuthGuard)
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  private requireAuthenticatedUser(req: AuthenticatedRequest) {
    if (!req.authenticated?.user) {
      throw new BadRequestException('Authenticated user context is missing.');
    }
    return req.authenticated.user;
  }

  @Post()
  @UseInterceptors(receiptUploadInterceptor)
  async createExpense(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateExpenseDto,
    @UploadedFile() file?: UploadedReceiptFile,
  ) {
    const user = this.requireAuthenticatedUser(req);
    const expense = await this.expensesService.createExpense(
      user,
      dto,
      file,
      req.ip,
    );
    return { expense };
  }

  @Get('my')
  async listMyExpenses(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: string,
    @Query('category') category?: string,
  ) {
    const user = this.requireAuthenticatedUser(req);
    const expenses = await this.expensesService.listMyExpenses(user, {
      status,
      category,
    });
    return { expenses };
  }

  @Get(':id/receipt')
  async getReceipt(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const user = this.requireAuthenticatedUser(req);
    const receipt = await this.expensesService.getAuthorizedReceiptFile(
      user,
      id,
    );

    res.setHeader('Content-Type', receipt.mimeType);
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(receipt.originalName)}"`,
    );
    return res.sendFile(receipt.fullPath);
  }

  @Get(':id')
  async getExpenseById(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    const user = this.requireAuthenticatedUser(req);
    return this.expensesService.getExpenseDetails(user, id);
  }

  @Patch(':id')
  @UseInterceptors(receiptUploadInterceptor)
  async updateAndResubmit(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateExpenseDto,
    @UploadedFile() file?: UploadedReceiptFile,
  ) {
    const user = this.requireAuthenticatedUser(req);
    const expense = await this.expensesService.editAndResubmitExpense(
      user,
      id,
      dto,
      file,
      req.ip,
    );
    return { expense };
  }
}