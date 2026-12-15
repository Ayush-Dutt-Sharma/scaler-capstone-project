import { Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import { PaymentsService } from './payments.service.js';

@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('razorpay')
  @HttpCode(200)
  razorpay(@Req() { rawBody }: { rawBody?: Buffer }, @Headers('x-razorpay-signature') signature?: string) {
    return this.paymentsService.razorpayWebhook(rawBody, signature);
  }

  @Post('stripe')
  @HttpCode(200)
  stripe(@Req() { rawBody }: { rawBody?: Buffer }, @Headers('stripe-signature') signature?: string) {
    return this.paymentsService.stripeWebhook(rawBody, signature);
  }
}
