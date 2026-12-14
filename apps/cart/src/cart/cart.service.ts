import { BadGatewayException, BadRequestException, HttpException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Cart } from './cart.schema.js';

const ORDER_URL = process.env.ORDER_URL ?? 'http://localhost:3004';

const view = (cart: { items?: Record<string, number> } | null) => ({
  items: Object.entries(cart?.items ?? {}).map(([productId, quantity]) => ({ productId: Number(productId), quantity })),
});

@Injectable()
export class CartService {
  constructor(@InjectModel(Cart.name) private readonly carts: Model<Cart>) {}

  async find(userId: number) {
    return view(await this.carts.findOne({ userId }).lean());
  }

  async setQuantity(userId: number, productId: number, quantity: number) {
    return view(await this.carts.findOneAndUpdate({ userId }, { $set: { [`items.${productId}`]: quantity } }, { upsert: true, returnDocument: 'after' }).lean());
  }

  async remove(userId: number, productId: number) {
    return view(await this.carts.findOneAndUpdate({ userId }, { $unset: { [`items.${productId}`]: 1 } }, { returnDocument: 'after' }).lean());
  }

  async checkout(userId: number, authorization: string) {
    const { items } = await this.find(userId);
    if (!items.length) throw new BadRequestException('Cart is empty');
    const res = await fetch(`${ORDER_URL}/orders`, {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json' },
      body: JSON.stringify({ items }),
      signal: AbortSignal.timeout(15000),
    }).catch((error) => {
      throw new BadGatewayException('order request failed', { cause: error });
    });
    const order = await res.json().catch(() => {
      throw new BadGatewayException(`order app answered ${res.status} without JSON`);
    });
    if (!res.ok) throw new HttpException(order, res.status);
    await this.carts.updateOne({ userId }, { $unset: Object.fromEntries(items.map(({ productId }) => [`items.${productId}`, 1])) });
    return order;
  }
}
