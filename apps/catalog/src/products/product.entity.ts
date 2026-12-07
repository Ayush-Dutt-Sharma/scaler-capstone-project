import { Column, Entity, ManyToOne, type Relation } from 'typeorm';
import { BaseModel } from '../base.model.js';
import { Category } from './category.entity.js';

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

  @ManyToOne(() => Category, (category) => category.products, { nullable: false })
  category: Relation<Category>;
}
