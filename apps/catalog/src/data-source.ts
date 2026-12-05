import { DataSource } from 'typeorm';
import { Category } from './products/category.entity.js';
import { Product } from './products/product.entity.js';

export default new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [Product, Category],
  migrations: [`${import.meta.dirname}/migrations/*.js`],
  synchronize: false,
});
