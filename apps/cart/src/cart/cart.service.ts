import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Cart } from './cart.schema.js';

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
}
