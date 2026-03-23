import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const corsOrigin = process.env.CORS_ORIGIN?.split(',').map((x) => x.trim()).filter(Boolean) ?? true;
  app.enableCors({ origin: corsOrigin, credentials: true });

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);

  const logger = new Logger('Bootstrap');
  logger.log(`DID mock backend listening on :${port}`);
  logger.log(`CORS origin: ${Array.isArray(corsOrigin) ? corsOrigin.join(',') : 'true'}`);
}

bootstrap();
