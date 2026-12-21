import { JsonLoggerModule, MonitoringModule } from '@capstone/common';
import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import cookieParser from 'cookie-parser';
import { doubleCsrf } from 'csrf-csrf';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { Role } from './auth/role.entity.js';
import { Session } from './auth/session.entity.js';
import { User } from './auth/user.entity.js';
import dataSource from './data-source.js';
import { KafkaProducer } from './kafka.producer.js';
import { InteractionController } from './oidc/interaction.controller.js';
import { oidcProvider } from './oidc/oidc.provider.js';

const { doubleCsrfProtection } = doubleCsrf({
  getSecret: () => process.env.CSRF_SECRET!,
  getSessionIdentifier: (req) => req.cookies.token ?? '',
  skipCsrfProtection: (req) => req.headers.authorization !== undefined || !req.cookies.token,
});

@Module({
  imports: [JsonLoggerModule, MonitoringModule, TypeOrmModule.forRoot(dataSource.options), TypeOrmModule.forFeature([User, Role, Session])],
  controllers: [AuthController, InteractionController],
  providers: [AuthService, oidcProvider, KafkaProducer],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(cookieParser(), doubleCsrfProtection).forRoutes(AuthController);
    consumer.apply(cookieParser()).forRoutes(InteractionController);
  }
}
