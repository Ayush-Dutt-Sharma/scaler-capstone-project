import { BadGatewayException, BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { OrderItemDto } from './order.dto.js';
import { Order, OrderStatus } from './order.entity.js';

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
    return this.findOne({ id: order.id, userId });
  }

  findAll(userId: number) {
    return this.orders.find({ where: { userId }, relations: { items: true }, order: { id: 'DESC', items: { id: 'ASC' } } });
  }

  async findOne(where: { id: number; userId?: number }) {
    const order = await this.orders.findOne({ where, relations: { items: true }, order: { items: { id: 'ASC' } } });
    if (!order) throw new NotFoundException(`Order ${where.id} not found`);
    return order;
  }

  async updateStatus(where: { id: number; userId?: number }, status: OrderStatus) {
    const { affected } = await this.orders.update({ ...where, status: OrderStatus.CREATED }, { status });
    const order = await this.findOne(where);
    if (!affected) throw new ConflictException(`Order ${where.id} is ${order.status}; only a CREATED order can be paid or cancelled`);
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
