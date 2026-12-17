import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { config } from './config';

async function iniciar() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Corpo original guardado para conferir a assinatura dos avisos do WhatsApp (Meta).
    rawBody: true,
  });
  // Fotos da OS (até 5 MB) e arquivos do migrador de dados (até 25 MB) chegam em base64: o limite padrão de 100 KB não comporta.
  app.useBodyParser('json', { limit: '35mb' });
  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.corsOrigem.split(',') });
  app.enableShutdownHooks();
  await app.listen(config.porta);
  console.log(`API do ERP NEXTAN em http://localhost:${config.porta}/api`);
}
iniciar();
