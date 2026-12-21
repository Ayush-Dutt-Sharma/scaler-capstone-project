import { JsonLoggerModule, MonitoringModule } from '@capstone/common';
import { Module } from '@nestjs/common';
import { EmailConsumer } from './email.consumer.js';

@Module({
  imports: [JsonLoggerModule, MonitoringModule],
  providers: [EmailConsumer],
})
export class AppModule {}
