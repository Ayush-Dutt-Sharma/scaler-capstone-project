import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import Provider from 'oidc-provider';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module.js';
import { OidcAdapter } from './oidc/oidc.adapter.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  const db = app.get(DataSource);
  await new OidcAdapter('Client', db).upsert('test-client', {
    client_id: 'test-client',
    client_secret: process.env.OIDC_CLIENT_SECRET!,
    redirect_uris: ['https://oauth.pstmn.io/v1/callback'],
  });
  const oidc = new Provider(`${process.env.USER_AUTH_URL ?? 'http://localhost:3001'}/oidc`, {
    adapter: (name) => new OidcAdapter(name, db),
    jwks: JSON.parse(process.env.OIDC_JWKS!),
    cookies: { keys: [process.env.OIDC_COOKIE_KEY!] },
  });
  app.use('/oidc', oidc.callback());
  await app.listen(process.env.PORT ?? 3001);
}
await bootstrap();
