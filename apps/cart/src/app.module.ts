import { JsonLoggerModule, MonitoringModule } from '@capstone/common';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CartController } from './cart/cart.controller.js';
import { Cart, CartSchema } from './cart/cart.schema.js';
import { CartService } from './cart/cart.service.js';

@Module({
  imports: [JsonLoggerModule, MonitoringModule, MongooseModule.forRoot(process.env.CART_DATABASE_URL!), MongooseModule.forFeature([{ name: Cart.name, schema: CartSchema }])],
  controllers: [CartController],
  providers: [CartService],
})
export class AppModule {}
