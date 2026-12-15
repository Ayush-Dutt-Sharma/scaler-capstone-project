import { IsEnum, IsInt, Min } from 'class-validator';
import { PaymentGateway } from './payment.entity.js';

export class CreatePaymentDto {
  @IsInt()
  @Min(1)
  orderId: number;

  @IsEnum(PaymentGateway)
  gateway = PaymentGateway.RAZORPAY;
}
