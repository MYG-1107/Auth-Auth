import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ExpensesService, UploadedReceiptFile } from './expenses.service';
import { CreateExpenseDto, UpdateExpenseDto } from './dto/expense.dto';
import {
  EscalateExpenseDto,
  RejectExpenseDto,
  RequestCorrectionDto,
} from './dto/approval.dto';

const receiptUploadInterceptor = FileInterceptor('receipt', {
  storage: memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB
  },
});

@Controller('expenses')
@UseGuards(SessionAuthGuard, RolesGuard)
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  private requireAuthenticatedUser(req: AuthenticatedRequest) {
    if (!req.authenticated?.user) {
      throw new BadRequestException('Authenticated user context is missing.');
    }
    return req.authenticated.user;
  }

  @Get('approvals')
  @Roles('manager', 'finance', 'admin')
  async listApprovalQueue(@Req() req: AuthenticatedRequest) {
    return this.expensesService.listApprovalQueue(
      this.requireAuthenticatedUser(req),
    );
  }

  @Get('lookups')
  async getExpenseLookups(@Req() req: AuthenticatedRequest) {
    return this.expensesService.getExpenseLookups(
      this.requireAuthenticatedUser(req),
    );
  }

  @Get('approvals/history')
  @Roles('manager', 'finance', 'admin')
  async listApprovalHistory(
    @Req() req: AuthenticatedRequest,
    @Query('action') action?: string,
  ) {
    return {
      history: await this.expensesService.listApprovalHistory(
        this.requireAuthenticatedUser(req),
        action,
      ),
    };
  }

  @Post(':id/approve')
  @Roles('manager', 'finance', 'admin')
  @HttpCode(HttpStatus.OK)
  async approveExpense(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return {
      expense: await this.expensesService.approveExpense(
        this.requireAuthenticatedUser(req),
        id,
        req.ip,
      ),
    };
  }

  @Post(':id/reject')
  @Roles('manager', 'finance', 'admin')
  @HttpCode(HttpStatus.OK)
  async rejectExpense(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: RejectExpenseDto,
  ) {
    return {
      expense: await this.expensesService.rejectExpense(
        this.requireAuthenticatedUser(req),
        id,
        dto.reason,
        req.ip,
      ),
    };
  }

  @Post(':id/request-correction')
  @Roles('manager', 'finance', 'admin')
  @HttpCode(HttpStatus.OK)
  async requestCorrection(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: RequestCorrectionDto,
  ) {
    return {
      expense: await this.expensesService.requestExpenseCorrection(
        this.requireAuthenticatedUser(req),
        id,
        dto.note,
        req.ip,
      ),
    };
  }

  @Post(':id/escalate')
  @Roles('manager')
  @HttpCode(HttpStatus.OK)
  async escalateExpense(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: EscalateExpenseDto = new EscalateExpenseDto(),
  ) {
    return {
      expense: await this.expensesService.escalateExpense(
        this.requireAuthenticatedUser(req),
        id,
        dto.note,
        req.ip,
      ),
    };
  }

  @Post(':id/mark-paid')
  @Roles('finance', 'admin')
  @HttpCode(HttpStatus.OK)
  async markExpensePaid(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return {
      expense: await this.expensesService.markFinanceExpenseStatus(
        this.requireAuthenticatedUser(req),
        id,
        'paid',
        req.ip,
      ),
    };
  }

  @Post(':id/mark-processed')
  @Roles('finance', 'admin')
  @HttpCode(HttpStatus.OK)
  async markExpenseProcessed(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return {
      expense: await this.expensesService.markFinanceExpenseStatus(
        this.requireAuthenticatedUser(req),
        id,
        'processed',
        req.ip,
      ),
    };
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

  @Get('finance/dashboard')
  @Roles('finance', 'admin')
  async getFinanceDashboard(@Req() req: AuthenticatedRequest) {
    return this.expensesService.listFinanceDashboard(
      this.requireAuthenticatedUser(req),
    );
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
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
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