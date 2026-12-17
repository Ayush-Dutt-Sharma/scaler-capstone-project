import { KafkaJS } from '@confluentinc/kafka-javascript';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

@Injectable()
export class KafkaProducer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KafkaProducer.name);
  private readonly producer = new KafkaJS.Kafka({
    'broker.address.family': 'v4',
    kafkaJS: { brokers: (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(',') },
  }).producer();

  onModuleInit() {
    return this.producer.connect();
  }

  onModuleDestroy() {
    return this.producer.disconnect();
  }

  publish(topic: string, key: string, value: object) {
    this.producer.send({ topic, messages: [{ key, value: JSON.stringify(value) }] }).catch((error) => this.logger.error(`Could not publish ${topic}`, error));
  }
}
