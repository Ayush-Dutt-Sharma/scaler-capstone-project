import dataSource from './data-source.js';
import { Category } from './products/category.entity.js';
import { DbProductService } from './products/db-product.service.js';
import { ElasticsearchClient } from './products/elasticsearch.client.js';
import { Product } from './products/product.entity.js';
import { RedisClient } from './products/redis.client.js';

await dataSource.initialize();
const elasticsearch = new ElasticsearchClient();
const service = new DbProductService(dataSource.getRepository(Product), dataSource.getRepository(Category), elasticsearch, new RedisClient());
const products = (await service.findGroupedByCategory()).flatMap((group) => group.products);
await elasticsearch.reindex(products);
await dataSource.destroy();
console.log(`Indexed ${products.length} products`);
