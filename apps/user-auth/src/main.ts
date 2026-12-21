import { httpLogOptions, httpMetrics, NativeLogger } from '@capstone/common';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import Provider from 'oidc-provider';
import { pinoHttp } from 'pino-http';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module.js';
import { OidcAdapter } from './oidc/oidc.adapter.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(NativeLogger));
  app.enableShutdownHooks();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await new OidcAdapter('Client', app.get(DataSource)).upsert('test-client', {
    client_id: 'test-client',
    client_secret: process.env.OIDC_CLIENT_SECRET!,
    redirect_uris: ['https://oauth.pstmn.io/v1/callback'],
  });
  app.use('/oidc', pinoHttp(httpLogOptions), httpMetrics, app.get(Provider).callback());
  await app.listen(process.env.PORT ?? 3001);
}
await bootstrap();
