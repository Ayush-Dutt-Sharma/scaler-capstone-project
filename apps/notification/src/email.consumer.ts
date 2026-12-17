import { KafkaJS } from '@confluentinc/kafka-javascript';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { createTransport } from 'nodemailer';

@Injectable()
export class EmailConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailConsumer.name);
  private readonly consumer = new KafkaJS.Kafka({
    'broker.address.family': 'v4',
    kafkaJS: { brokers: (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(',') },
  }).consumer({ kafkaJS: { groupId: 'email-service', fromBeginning: true } });
  private readonly mailer = createTransport(process.env.SMTP_URL);

  async onModuleInit() {
    await this.consumer.connect();
    await this.consumer.subscribe({ topics: ['user.signed-up'] });
    await this.consumer.run({
      eachMessage: async ({ topic, message }) => {
        try {
          const { id, email } = JSON.parse(String(message.value));
          await this.mailer.sendMail({
            from: process.env.MAIL_FROM,
            to: email,
            subject: 'Welcome! Your account is ready',
            text: 'Hello,\n\nThank you for signing up. Your account is ready: you can now sign in, look at our products and place orders.\n',
          });
          this.logger.log(`Sent the welcome e-mail to user ${id}`);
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
