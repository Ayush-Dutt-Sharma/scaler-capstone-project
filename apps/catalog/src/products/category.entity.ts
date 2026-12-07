import { Column, Entity, OneToMany } from 'typeorm';
import { BaseModel } from '../base.model.js';
import { Product } from './product.entity.js';

@Entity()
export class Category extends BaseModel {
  @Column({ unique: true })
  name: string;

  @OneToMany(() => Product, (product) => product.category)
  products: Product[];
}
