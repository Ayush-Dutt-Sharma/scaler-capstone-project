import { Body, Controller, ForbiddenException, Get, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthUser, CurrentUser } from '@capstone/common';
import { CreateOrderDto, UpdateOrderDto } from './order.dto.js';
import { OrderStatus } from './order.entity.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
@UseGuards(AuthGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() order: CreateOrderDto) {
    return this.ordersService.create(user.userId, order.items);
  }

  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.ordersService.findAll(user.userId);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.ordersService.findOne({ id, userId: user.userId });
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() { status }: UpdateOrderDto) {
    if (status === OrderStatus.PAID && !user.roles.includes('ADMIN')) throw new ForbiddenException('ADMIN role required');
    return this.ordersService.updateStatus(status === OrderStatus.PAID ? { id } : { id, userId: user.userId }, status);
  }
}
