import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema()
export class Cart {
  @Prop({ required: true, unique: true })
  userId: number;

  @Prop({ type: Map, of: Number })
  items: Record<string, number>;
}

export const CartSchema = SchemaFactory.createForClass(Cart);
