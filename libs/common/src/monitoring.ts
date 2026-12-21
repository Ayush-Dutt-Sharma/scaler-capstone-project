import { Controller, Get, Global, Header, type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { collectDefaultMetrics, Histogram, register } from '@prometheus-io/client';
import type { IncomingMessage, ServerResponse } from 'node:http';

collectDefaultMetrics();

const httpRequestDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'status_code'],
});

export function httpMetrics(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const end = httpRequestDuration.startTimer({ method: req.method });
  res.on('finish', () => end({ status_code: res.statusCode }));
  next();
}

@Controller()
class MonitoringController {
  @Get('health')
  health() {
    return { status: 'ok' };
  }

  @Get('metrics')
  @Header('Content-Type', register.contentType)
  metrics() {
    return register.metrics();
  }
}

@Global()
@Module({ controllers: [MonitoringController] })
export class MonitoringModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(httpMetrics).forRoutes('{*splat}');
  }
}
