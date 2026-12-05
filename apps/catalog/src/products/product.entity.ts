import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class Product {
  @PrimaryGeneratedColumn()
  id: number;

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
