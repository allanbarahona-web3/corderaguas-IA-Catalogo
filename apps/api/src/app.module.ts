import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { CatalogLookupService } from './catalog-lookup.service';
import { loadConfig } from './config';
import { VoiceController } from './voice.controller';
import { VoiceService } from './voice.service';
import { QuoteController } from './quote.controller';
import { TechnicalSheetController } from './technical-sheet.controller';

@Module({ controllers: [AppController, VoiceController, TechnicalSheetController, QuoteController], providers: [{ provide: 'APP_CONFIG', useFactory: () => loadConfig(process.env) }, CatalogLookupService, VoiceService], exports: [CatalogLookupService] })
export class AppModule {}
