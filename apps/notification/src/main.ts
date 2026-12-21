import { NativeLogger } from '@capstone/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(NativeLogger));
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3006);
}
await bootstrap();
