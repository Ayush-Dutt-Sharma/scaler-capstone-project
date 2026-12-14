import { BadGatewayException, BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { OrderItemDto } from './order.dto.js';
import { Order } from './order.entity.js';

const CATALOG_URL = process.env.CATALOG_URL ?? 'http://localhost:3002';

@Injectable()
export class OrdersService {
  constructor(@InjectRepository(Order) private readonly orders: Repository<Order>) {}

  async create(userId: number, items: OrderItemDto[]) {
    const products = await Promise.all(items.map((item) => this.findProduct(item.productId)));
    const order = await this.orders.save(
      this.orders.create({
        userId,
        items: items.map(({ productId, quantity }, i) => ({ productId, quantity, title: products[i].title, price: products[i].price })),
      }),
    );
    return this.findOne(userId, order.id);
  }

  findAll(userId: number) {
    return this.orders.find({ where: { userId }, relations: { items: true }, order: { id: 'DESC', items: { id: 'ASC' } } });
  }

  async findOne(userId: number, id: number) {
    const order = await this.orders.findOne({ where: { id, userId }, relations: { items: true }, order: { items: { id: 'ASC' } } });
    if (!order) throw new NotFoundException(`Order ${id} not found`);
    return order;
  }

  private async findProduct(id: number): Promise<{ title: string; price: number }> {
    const res = await fetch(`${CATALOG_URL}/products/${id}`, { signal: AbortSignal.timeout(5000) }).catch((error) => {
      throw new BadGatewayException('catalog request failed', { cause: error });
    });
    if (res.status === 404) throw new BadRequestException(`Product ${id} not found`);
    if (!res.ok) throw new BadGatewayException(`catalog answered ${res.status}`);
    return res.json();
  }
}
