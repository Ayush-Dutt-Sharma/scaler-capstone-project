import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadGatewayException, BadRequestException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Payment, PaymentGateway, PaymentStatus } from './payment.entity.js';

const ORDER_URL = process.env.ORDER_URL ?? 'http://localhost:3004';

type Order = { status: string; items: { price: number; quantity: number }[] };

const same = (expected: string, given = '') => {
  const [a, b] = [Buffer.from(expected), Buffer.from(given)];
  return a.length === b.length && timingSafeEqual(a, b);
};

@Injectable()
export class PaymentsService {
  constructor(@InjectRepository(Payment) private readonly payments: Repository<Payment>) {}

  async create(orderId: number, gateway: PaymentGateway, authorization: string) {
    const order = await this.findOrder(orderId, authorization);
    if (order.status !== 'CREATED') throw new ConflictException(`Order ${orderId} is ${order.status}; only a CREATED order can be paid`);
    const existing = await this.payments.findOneBy({ orderId });
    if (existing) return existing;
    const amount = order.items.reduce((sum, { price, quantity }) => sum + Math.round(price * 100) * quantity, 0);
    const link = gateway === PaymentGateway.STRIPE ? await this.createStripeLink(orderId, amount) : await this.createRazorpayLink(orderId, amount);
    return this.payments.save({ orderId, amount, gateway, ...link });
  }

  async razorpayWebhook(raw?: Buffer, signature?: string) {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!raw || !secret || !same(createHmac('sha256', secret).update(raw).digest('hex'), signature)) throw new BadRequestException('Invalid webhook signature');
    const event = JSON.parse(raw.toString());
    if (event.event === 'payment_link.paid') await this.markPaid(PaymentGateway.RAZORPAY, event.payload.payment_link.entity.id);
  }

  async stripeWebhook(raw?: Buffer, signature = '') {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    const parts = signature.split(',').map((part) => part.split('='));
    const t = parts.find(([key]) => key === 't')?.[1];
    const expected = raw && secret && t && createHmac('sha256', secret).update(`${t}.`).update(raw).digest('hex');
    if (!expected || !parts.some(([key, value]) => key === 'v1' && same(expected, value)) || Date.now() / 1000 - Number(t) > 300) {
      throw new BadRequestException('Invalid webhook signature');
    }
    const { type, data } = JSON.parse(String(raw));
    if (type === 'checkout.session.completed' && data.object.payment_status === 'paid') await this.markPaid(PaymentGateway.STRIPE, data.object.payment_link);
  }

  private async markPaid(gateway: PaymentGateway, linkId?: string) {
    const payment = linkId && (await this.payments.findOneBy({ gateway, linkId, status: PaymentStatus.PENDING }));
    if (!payment) return;
    const res = await fetch(`${ORDER_URL}/internal/orders/${payment.orderId}/paid`, {
      method: 'PATCH',
      headers: { 'x-service-key': process.env.ORDER_SERVICE_KEY ?? '' },
      signal: AbortSignal.timeout(5000),
    }).catch((error) => {
      throw new BadGatewayException('order request failed', { cause: error });
    });
    if (!res.ok && res.status !== 409) throw new BadGatewayException(`order app answered ${res.status}`);
    await this.payments.update(payment.id, { status: PaymentStatus.SUCCESS });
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

  private async createRazorpayLink(orderId: number, amount: number) {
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
    return { linkId: body.id as string, linkUrl: body.short_url as string };
  }

  private async createStripeLink(orderId: number, amount: number) {
    const res = await fetch('https://api.stripe.com/v1/payment_links', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
      body: new URLSearchParams({
        'line_items[0][price_data][currency]': 'inr',
        'line_items[0][price_data][product_data][name]': `Order ${orderId}`,
        'line_items[0][price_data][unit_amount]': String(amount),
        'line_items[0][quantity]': '1',
        'restrictions[completed_sessions][limit]': '1',
      }),
      signal: AbortSignal.timeout(15000),
    }).catch((error) => {
      throw new BadGatewayException('stripe request failed', { cause: error });
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new BadGatewayException(`stripe answered ${res.status}`, { description: body.error?.message });
    return { linkId: body.id as string, linkUrl: body.url as string };
  }
}
