import { KafkaJS } from '@confluentinc/kafka-javascript';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

@Injectable()
export class EmailConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailConsumer.name);
  private readonly consumer = new KafkaJS.Kafka({
    'broker.address.family': 'v4',
    kafkaJS: { brokers: (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(',') },
  }).consumer({ kafkaJS: { groupId: 'email-service', fromBeginning: true } });

  async onModuleInit() {
    await this.consumer.connect();
    await this.consumer.subscribe({ topics: ['user.signed-up'] });
    await this.consumer.run({
      eachMessage: async ({ topic, message }) => {
        try {
          const { id } = JSON.parse(String(message.value));
          this.logger.log(`User ${id} signed up`);
        } catch (error) {
          this.logger.error(`Could not handle ${topic} at offset ${message.offset}`, error);
        }
      },
    });
  }

  onModuleDestroy() {
    return this.consumer.disconnect();
  }
}
