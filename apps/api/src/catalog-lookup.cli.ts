import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { CatalogLookupService } from './catalog-lookup.service';

async function main(): Promise<void> {
  const [query, specification] = process.argv.slice(2);
  if (!query || process.argv.length > 4) { console.error('Usage: npm run lookup -- "query" ["specification"]'); process.exitCode = 1; return; }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const result = app.get(CatalogLookupService).lookup(query, specification);
    if (result.outcome === 'technical_answer') {
      console.log(JSON.stringify({ outcome: result.outcome, product: result.product, verifiedValue: `${result.answer.value} ${result.answer.unit}`, citationPage: result.answer.citation.viewerPage, citationPublicAccess: result.answer.citation.publicAccess }, null, 2));
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
  }
  finally { await app.close(); }
}
void main();
