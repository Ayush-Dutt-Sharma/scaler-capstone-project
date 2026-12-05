import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { FakeStoreClient } from './products/fakestore.client.js';
import { ProductsController } from './products/products.controller.js';
import { ProductsService } from './products/products.service.js';

@Module({
  controllers: [HealthController, ProductsController],
  providers: [ProductsService, FakeStoreClient],
})
export class AppModule {}
