import { DataSource } from 'typeorm';
import { Order, OrderItem } from './orders/order.entity.js';

export default new DataSource({
  type: 'postgres',
  url: process.env.ORDER_DATABASE_URL,
  entities: [Order, OrderItem],
  migrations: [`${import.meta.dirname}/migrations/*.js`],
  synchronize: false,
  migrationsRun: true,
  logging: process.env.DB_LOGGING === 'true' ? ['query'] : false,
});
