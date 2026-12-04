import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { config } from './config';

async function iniciar() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.corsOrigem.split(',') });
  app.enableShutdownHooks();
  await app.listen(config.porta);
  console.log(`API do ERP NEXTAN em http://localhost:${config.porta}/api`);
}
iniciar();
