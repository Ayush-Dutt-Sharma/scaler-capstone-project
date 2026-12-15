import { Body, Controller, Headers, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@capstone/common';
import { CreatePaymentDto } from './payment.dto.js';
import { PaymentsService } from './payments.service.js';

@Controller('payments')
@UseGuards(AuthGuard)
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  create(@Body() { orderId, gateway }: CreatePaymentDto, @Headers('authorization') authorization: string) {
    return this.paymentsService.create(orderId, gateway, authorization);
  }
}
