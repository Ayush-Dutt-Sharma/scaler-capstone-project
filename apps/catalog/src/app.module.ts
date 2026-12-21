import { JsonLoggerModule } from '@capstone/common';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import dataSource from './data-source.js';
import { HealthController } from './health/health.controller.js';
import { Category } from './products/category.entity.js';
import { DbProductService } from './products/db-product.service.js';
import { ElasticsearchClient } from './products/elasticsearch.client.js';
import { FakeStoreProductService } from './products/fakestore-product.service.js';
import { FakeStoreClient } from './products/fakestore.client.js';
import { Product } from './products/product.entity.js';
import { ProductService } from './products/product.service.js';
import { ProductsController } from './products/products.controller.js';
import { RedisClient } from './products/redis.client.js';

function productSource() {
  const source = process.env.PRODUCT_SOURCE || 'fakestore';
  if (source === 'fakestore') return { imports: [], service: FakeStoreProductService };
  if (source === 'db') {
    return {
      imports: [TypeOrmModule.forRoot(dataSource.options), TypeOrmModule.forFeature([Product, Category])],
      service: DbProductService,
    };
  }
  throw new Error(`Unknown PRODUCT_SOURCE: ${source}`);
}

const { imports, service } = productSource();

@Module({
  imports: [JsonLoggerModule, ...imports],
  controllers: [HealthController, ProductsController],
  providers: [FakeStoreClient, ElasticsearchClient, RedisClient, { provide: ProductService, useClass: service }],
})
export class AppModule {}
