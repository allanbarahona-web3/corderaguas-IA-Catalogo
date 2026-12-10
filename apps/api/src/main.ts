import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadConfig } from './config';
import { resolve } from 'node:path';

async function bootstrap(): Promise<void> {
  const config = loadConfig(process.env);
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: config.allowedOrigins });
  if (process.env.CATALOG_PREVIEW_ENABLED === 'true' && config.voiceEnabled) {
    const express = require('express') as { static: (path: string, options: object) => any };
    const directory = process.env.CATALOG_PREVIEW_VARIANT === 'source' ? resolve(__dirname, '../../web/dist') : resolve('local-data/catalog-preview');
    app.use(express.static(directory, { setHeaders: (res: any) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex, nofollow'); } }));
  }
  await app.listen(config.port, config.bindAddress);
}

void bootstrap();
