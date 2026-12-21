import { randomUUID } from 'node:crypto';
import { LoggerModule } from 'nestjs-pino';
import type { Options } from 'pino-http';

export const httpLogOptions: Options = {
  genReqId: (req, res) => {
    const id = req.headers['x-request-id']?.toString() ?? randomUUID();
    res.setHeader('x-request-id', id);
    return id;
  },
  redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-service-key"]', 'req.headers["x-csrf-token"]', 'res.headers["set-cookie"]'],
};

export const JsonLoggerModule = LoggerModule.forRoot({ pinoHttp: httpLogOptions });

export { NativeLogger } from 'nestjs-pino';
