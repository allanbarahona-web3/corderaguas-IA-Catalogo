import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { CatalogLookupService } from './catalog-lookup.service';
import { loadConfig } from './config';
import { VoiceController } from './voice.controller';
import { VoiceService } from './voice.service';
import { TechnicalSheetController } from './technical-sheet.controller';

@Module({ controllers: [AppController, VoiceController, TechnicalSheetController], providers: [{ provide: 'APP_CONFIG', useFactory: () => loadConfig(process.env) }, CatalogLookupService, VoiceService], exports: [CatalogLookupService] })
export class AppModule {}
