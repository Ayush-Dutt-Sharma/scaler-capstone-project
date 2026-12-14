import { DataSource } from 'typeorm';
import * as concreteTable from './inheritance/concrete-table.entities.js';
import * as singleTable from './inheritance/single-table.entities.js';
import { Category } from './products/category.entity.js';
import { Product } from './products/product.entity.js';

export default new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [Product, Category, ...Object.values(singleTable), ...Object.values(concreteTable)],
  migrations: [`${import.meta.dirname}/migrations/*.js`],
  synchronize: false,
  migrationsRun: true,
  logging: process.env.DB_LOGGING === 'true' ? ['query'] : false,
});
