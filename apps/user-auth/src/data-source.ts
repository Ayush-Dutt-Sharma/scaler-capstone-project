import { DataSource } from 'typeorm';

export default new DataSource({
  type: 'postgres',
  url: process.env.USER_AUTH_DATABASE_URL,
  synchronize: false,
  logging: process.env.DB_LOGGING === 'true' ? ['query'] : false,
});
