import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';

function messageOf(exception: unknown) {
  if (!(exception instanceof HttpException)) return 'Internal server error';
  const response = exception.getResponse();
  return typeof response === 'object' && 'message' in response ? response.message : exception.message;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const statusCode = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    if (statusCode >= 500) this.logger.error(exception);
    http.getResponse().status(statusCode).json({
      statusCode,
      message: messageOf(exception),
      path: http.getRequest().originalUrl,
      timestamp: new Date().toISOString(),
    });
  }
}
