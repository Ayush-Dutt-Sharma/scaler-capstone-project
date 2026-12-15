import { DataSource } from 'typeorm';
import { Payment } from './payments/payment.entity.js';
import { ProcessedEvent } from './payments/processed-event.entity.js';

export default new DataSource({
  type: 'postgres',
  url: process.env.PAYMENT_DATABASE_URL,
  entities: [Payment, ProcessedEvent],
  migrations: [`${import.meta.dirname}/migrations/*.js`],
  synchronize: false,
  migrationsRun: true,
  logging: process.env.DB_LOGGING === 'true' ? ['query'] : false,
});
