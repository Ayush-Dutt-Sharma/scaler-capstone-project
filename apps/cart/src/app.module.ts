import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Cart, CartSchema } from './cart/cart.schema.js';

@Module({
  imports: [MongooseModule.forRoot(process.env.CART_DATABASE_URL!), MongooseModule.forFeature([{ name: Cart.name, schema: CartSchema }])],
})
export class AppModule {}
