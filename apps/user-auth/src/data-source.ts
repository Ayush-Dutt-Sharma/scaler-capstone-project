import { DataSource } from 'typeorm';
import { Role } from './auth/role.entity.js';
import { Session } from './auth/session.entity.js';
import { User } from './auth/user.entity.js';

export default new DataSource({
  type: 'postgres',
  url: process.env.USER_AUTH_DATABASE_URL,
  entities: [User, Role, Session],
  migrations: [`${import.meta.dirname}/migrations/*.js`],
  synchronize: false,
  migrationsRun: true,
  logging: process.env.DB_LOGGING === 'true' ? ['query'] : false,
});
