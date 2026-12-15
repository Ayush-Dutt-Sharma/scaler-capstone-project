import { BadGatewayException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Payment, PaymentGateway } from './payment.entity.js';

const ORDER_URL = process.env.ORDER_URL ?? 'http://localhost:3004';

type Order = { status: string; items: { price: number; quantity: number }[] };

@Injectable()
export class PaymentsService {
  constructor(@InjectRepository(Payment) private readonly payments: Repository<Payment>) {}

  async create(orderId: number, authorization: string) {
    const order = await this.findOrder(orderId, authorization);
    if (order.status !== 'CREATED') throw new ConflictException(`Order ${orderId} is ${order.status}; only a CREATED order can be paid`);
    const existing = await this.payments.findOneBy({ orderId });
    if (existing) return existing;
    const amount = order.items.reduce((sum, { price, quantity }) => sum + Math.round(price * 100) * quantity, 0);
    const link = await this.createRazorpayLink(orderId, amount);
    return this.payments.save({ orderId, amount, gateway: PaymentGateway.RAZORPAY, linkId: link.id, linkUrl: link.short_url });
  }

  private async findOrder(id: number, authorization: string): Promise<Order> {
    const res = await fetch(`${ORDER_URL}/orders/${id}`, { headers: { authorization }, signal: AbortSignal.timeout(5000) }).catch((error) => {
      throw new BadGatewayException('order request failed', { cause: error });
    });
    const body = await res.json().catch(() => {
      throw new BadGatewayException(`order app answered ${res.status} without JSON`);
    });
    if (!res.ok) throw new HttpException(body, res.status);
    return body;
  }

  private async createRazorpayLink(orderId: number, amount: number): Promise<{ id: string; short_url: string }> {
    const res = await fetch('https://api.razorpay.com/v1/payment_links/', {
      method: 'POST',
      headers: {
        authorization: `Basic ${btoa(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`)}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        amount,
        currency: 'INR',
        reference_id: String(orderId),
        callback_url: process.env.RAZORPAY_CALLBACK_URL || undefined,
        callback_method: 'get',
        expire_by: Math.floor(Date.now() / 1000) + 30 * 60,
      }),
      signal: AbortSignal.timeout(15000),
    }).catch((error) => {
      throw new BadGatewayException('razorpay request failed', { cause: error });
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new BadGatewayException(`razorpay answered ${res.status}`, { description: body.error?.description });
    return body;
  }
}
