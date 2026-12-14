import { Body, Controller, Delete, Get, Headers, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthUser, CurrentUser } from '../auth.guard.js';
import { CartItemDto } from './cart.dto.js';
import { CartService } from './cart.service.js';

@Controller('cart')
@UseGuards(AuthGuard)
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  find(@CurrentUser() user: AuthUser) {
    return this.cartService.find(user.userId);
  }

  @Put('items/:productId')
  setQuantity(@CurrentUser() user: AuthUser, @Param('productId', ParseIntPipe) productId: number, @Body() { quantity }: CartItemDto) {
    return this.cartService.setQuantity(user.userId, productId, quantity);
  }

  @Delete('items/:productId')
  remove(@CurrentUser() user: AuthUser, @Param('productId', ParseIntPipe) productId: number) {
    return this.cartService.remove(user.userId, productId);
  }

  @Post('checkout')
  checkout(@CurrentUser() user: AuthUser, @Headers('authorization') authorization: string) {
    return this.cartService.checkout(user.userId, authorization);
  }
}
