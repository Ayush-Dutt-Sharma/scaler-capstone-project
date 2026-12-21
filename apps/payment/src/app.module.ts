import { JsonLoggerModule, MonitoringModule } from '@capstone/common';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import dataSource from './data-source.js';
import { KafkaProducer } from './kafka.producer.js';
import { Payment } from './payments/payment.entity.js';
import { PaymentsController } from './payments/payments.controller.js';
import { PaymentsService } from './payments/payments.service.js';
import { WebhooksController } from './payments/webhooks.controller.js';

@Module({
  imports: [JsonLoggerModule, MonitoringModule, TypeOrmModule.forRoot(dataSource.options), TypeOrmModule.forFeature([Payment])],
  controllers: [PaymentsController, WebhooksController],
  providers: [PaymentsService, KafkaProducer],
})
export class AppModule {}
