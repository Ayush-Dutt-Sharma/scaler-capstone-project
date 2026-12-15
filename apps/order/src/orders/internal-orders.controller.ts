import { timingSafeEqual } from 'node:crypto';
import { Controller, Headers, Param, ParseIntPipe, Patch, UnauthorizedException } from '@nestjs/common';
import { OrderStatus } from './order.entity.js';
import { OrdersService } from './orders.service.js';

@Controller('internal/orders')
export class InternalOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Patch(':id/paid')
  markPaid(@Param('id', ParseIntPipe) id: number, @Headers('x-service-key') key = '') {
    const [given, expected] = [Buffer.from(key), Buffer.from(process.env.ORDER_SERVICE_KEY ?? '')];
    if (!expected.length || given.length !== expected.length || !timingSafeEqual(given, expected)) throw new UnauthorizedException();
    return this.ordersService.updateStatus({ id }, OrderStatus.PAID);
  }
}
