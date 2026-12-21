import { JsonLoggerModule, MonitoringModule } from '@capstone/common';
import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { createProxyMiddleware } from 'http-proxy-middleware';

const targets = new Map(
  Object.entries({
    auth: process.env.USER_AUTH_URL ?? 'http://localhost:3001',
    products: process.env.CATALOG_URL ?? 'http://localhost:3002',
    cart: process.env.CART_URL ?? 'http://localhost:3003',
    orders: process.env.ORDER_URL ?? 'http://localhost:3004',
    payments: process.env.PAYMENT_URL ?? 'http://localhost:3005',
  }),
);
const targetOf = (url = '') => targets.get(url.split(/[/?]/)[1]);

const proxy = createProxyMiddleware({
  pathFilter: (path) => targetOf(path) !== undefined,
  router: (req) => targetOf(req.url)!,
  on: { proxyReq: (proxyReq, req) => proxyReq.setHeader('x-request-id', String(req.id)) },
});

@Module({
  imports: [JsonLoggerModule, MonitoringModule],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(proxy).forRoutes('/');
  }
}
