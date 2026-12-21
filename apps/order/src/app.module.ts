import { JsonLoggerModule, MonitoringModule } from '@capstone/common';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import dataSource from './data-source.js';
import { InternalOrdersController } from './orders/internal-orders.controller.js';
import { Order } from './orders/order.entity.js';
import { OrdersController } from './orders/orders.controller.js';
import { OrdersService } from './orders/orders.service.js';

@Module({
  imports: [JsonLoggerModule, MonitoringModule, TypeOrmModule.forRoot(dataSource.options), TypeOrmModule.forFeature([Order])],
  controllers: [OrdersController, InternalOrdersController],
  providers: [OrdersService],
})
export class AppModule {}
