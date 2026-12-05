import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { FakeStoreProductService } from './products/fakestore-product.service.js';
import { FakeStoreClient } from './products/fakestore.client.js';
import { ProductService } from './products/product.service.js';
import { ProductsController } from './products/products.controller.js';

function productServiceClass() {
  const source = process.env.PRODUCT_SOURCE || 'fakestore';
  if (source === 'fakestore') return FakeStoreProductService;
  throw new Error(`Unknown PRODUCT_SOURCE: ${source}`);
}

@Module({
  controllers: [HealthController, ProductsController],
  providers: [FakeStoreClient, { provide: ProductService, useClass: productServiceClass() }],
})
export class AppModule {}
