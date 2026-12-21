import { NativeLogger } from '@capstone/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true, bodyParser: false });
  app.useLogger(app.get(NativeLogger));
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
