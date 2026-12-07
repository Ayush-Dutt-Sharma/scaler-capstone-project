import { Column, Entity } from 'typeorm';
import { BaseModel } from '../base.model.js';

@Entity()
export class Product extends BaseModel {
  @Column()
  title: string;

  @Column()
  description: string;

  @Column('numeric', { transformer: { to: (price: number) => price, from: (price: string) => Number(price) } })
  price: number;

  @Column()
  imageUrl: string;

  @Column()
  category: string;
}
