import { KafkaJS } from '@confluentinc/kafka-javascript';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { createTransport } from 'nodemailer';

const welcome = {
  subject: 'Welcome! Your account is ready',
  text: 'Hello,\n\nThank you for signing up. Your account is ready: you can now sign in, look at our products and place orders.\n',
};

const receipt = ({ orderId, amount }: { orderId: number; amount: number }) => ({
  subject: `Receipt for order ${orderId}`,
  text: `Hello,\n\nWe received your payment of ₹${(amount / 100).toFixed(2)} for order ${orderId}. Thank you for shopping with us.\n`,
});

@Injectable()
export class EmailConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailConsumer.name);
  private readonly consumer = new KafkaJS.Kafka({
    'broker.address.family': 'v4',
    kafkaJS: { brokers: (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(',') },
  }).consumer({ 'topic.metadata.refresh.interval.ms': 10000, kafkaJS: { groupId: 'email-service', fromBeginning: true } });
  private readonly mailer = createTransport(process.env.SMTP_URL);

  async onModuleInit() {
    await this.consumer.connect();
    await this.consumer.subscribe({ topics: ['user.signed-up', 'payment.succeeded'] });
    await this.consumer.run({
      eachMessage: async ({ topic, message }) => {
        try {
          const event = JSON.parse(String(message.value));
          await this.mailer.sendMail({ from: process.env.MAIL_FROM, to: event.email, ...(topic === 'payment.succeeded' ? receipt(event) : welcome) });
          this.logger.log(`Sent the ${topic} e-mail at offset ${message.offset}`);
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
