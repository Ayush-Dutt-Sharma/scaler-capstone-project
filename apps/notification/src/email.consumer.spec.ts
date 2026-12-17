import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailConsumer } from './email.consumer.js';

const kafka = vi.hoisted(() => {
  const consumer = { connect: vi.fn(), subscribe: vi.fn(), run: vi.fn(), disconnect: vi.fn() };
  return { consumer, newConsumer: vi.fn(() => consumer) };
});
const mail = vi.hoisted(() => {
  const sendMail = vi.fn();
  return { sendMail, createTransport: vi.fn(() => ({ sendMail })) };
});
vi.mock('@confluentinc/kafka-javascript', () => ({
  KafkaJS: {
    Kafka: vi.fn(function () {
      return { consumer: kafka.newConsumer };
    }),
  },
}));
vi.mock('nodemailer', () => ({ createTransport: mail.createTransport }));

const message = (topic: string, value: string, offset = '0') => ({ topic, message: { value: Buffer.from(value), offset } });

describe('EmailConsumer', () => {
  let eachMessage: (payload: ReturnType<typeof message>) => Promise<void>;

  beforeEach(async () => {
    vi.stubEnv('SMTP_URL', 'smtp://localhost:2525');
    vi.stubEnv('MAIL_FROM', 'Shop <shop@example.com>');
    await new EmailConsumer().onModuleInit();
    eachMessage = kafka.consumer.run.mock.lastCall![0].eachMessage;
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('joins consumer group email-service, reads both topics from the beginning and looks for new topics every 10 s', () => {
    expect(kafka.newConsumer).toHaveBeenCalledWith({ 'topic.metadata.refresh.interval.ms': 10000, kafkaJS: { groupId: 'email-service', fromBeginning: true } });
    expect(kafka.consumer.connect).toHaveBeenCalledOnce();
    expect(kafka.consumer.subscribe).toHaveBeenCalledWith({ topics: ['user.signed-up', 'payment.succeeded'] });
    expect(mail.createTransport).toHaveBeenCalledWith('smtp://localhost:2525');
  });

  it('sends the welcome e-mail to a user who signed up', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    await eachMessage(message('user.signed-up', JSON.stringify({ id: 7, email: 'new@example.com' }), '4'));
    expect(mail.sendMail).toHaveBeenCalledExactlyOnceWith({
      from: 'Shop <shop@example.com>',
      to: 'new@example.com',
      subject: 'Welcome! Your account is ready',
      text: expect.stringContaining('Your account is ready'),
    });
    expect(log).toHaveBeenCalledWith('Sent the user.signed-up e-mail at offset 4');
  });

  it('sends a receipt for a payment to the e-mail the payer gave', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    await eachMessage(message('payment.succeeded', JSON.stringify({ orderId: 12, amount: 7997, email: 'buyer@example.com' })));
    expect(mail.sendMail).toHaveBeenCalledExactlyOnceWith({
      from: 'Shop <shop@example.com>',
      to: 'buyer@example.com',
      subject: 'Receipt for order 12',
      text: expect.stringContaining('payment of ₹79.97 for order 12'),
    });
  });

  it('logs and skips an e-mail that cannot be sent', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const refused = new Error('connection refused');
    mail.sendMail.mockRejectedValueOnce(refused);
    await expect(eachMessage(message('user.signed-up', JSON.stringify({ id: 7, email: 'new@example.com' }), '5'))).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith('Could not handle user.signed-up at offset 5', refused);
  });

  it('logs and skips a message it cannot read, so the consumer does not stop', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    await expect(eachMessage(message('user.signed-up', 'not json', '3'))).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith('Could not handle user.signed-up at offset 3', expect.any(SyntaxError));
  });

  it('disconnects when the app stops', async () => {
    await new EmailConsumer().onModuleDestroy();
    expect(kafka.consumer.disconnect).toHaveBeenCalledOnce();
  });
});
