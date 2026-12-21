import { JsonLoggerModule } from '@capstone/common';
import { Module } from '@nestjs/common';
import { EmailConsumer } from './email.consumer.js';

@Module({
  imports: [JsonLoggerModule],
  providers: [EmailConsumer],
})
export class AppModule {}
