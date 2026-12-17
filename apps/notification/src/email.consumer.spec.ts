import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailConsumer } from './email.consumer.js';

const kafka = vi.hoisted(() => {
  const consumer = { connect: vi.fn(), subscribe: vi.fn(), run: vi.fn(), disconnect: vi.fn() };
  return { consumer, newConsumer: vi.fn(() => consumer) };
});
vi.mock('@confluentinc/kafka-javascript', () => ({
  KafkaJS: {
    Kafka: vi.fn(function () {
      return { consumer: kafka.newConsumer };
    }),
  },
}));

const message = (topic: string, value: string, offset = '0') => ({ topic, message: { value: Buffer.from(value), offset } });

describe('EmailConsumer', () => {
  let eachMessage: (payload: ReturnType<typeof message>) => Promise<void>;

  beforeEach(async () => {
    await new EmailConsumer().onModuleInit();
    eachMessage = kafka.consumer.run.mock.lastCall![0].eachMessage;
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('joins consumer group email-service and reads user.signed-up from the beginning', () => {
    expect(kafka.newConsumer).toHaveBeenCalledWith({ kafkaJS: { groupId: 'email-service', fromBeginning: true } });
    expect(kafka.consumer.connect).toHaveBeenCalledOnce();
    expect(kafka.consumer.subscribe).toHaveBeenCalledWith({ topics: ['user.signed-up'] });
  });

  it('reads a user.signed-up event', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    await eachMessage(message('user.signed-up', JSON.stringify({ id: 7, email: 'new@example.com' })));
    expect(log).toHaveBeenCalledWith('User 7 signed up');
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
