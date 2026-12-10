import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { spacesClient } from './spaces';

@Controller('fichas-tecnicas')
export class TechnicalSheetController {
  private readonly allowed = new Set<string>();
  constructor() {
    try {
      const catalog = JSON.parse(readFileSync(resolve(__dirname, '../../web/src/catalogo.json'), 'utf8'));
      if (Array.isArray(catalog.products)) for (const product of catalog.products) {
        if (typeof product.technicalSheet === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*\.pdf$/.test(product.technicalSheet)) this.allowed.add(product.technicalSheet);
      }
    } catch { /* Fail closed if the approved catalog is unavailable. */ }
  }

  @Get(':filename')
  async get(@Param('filename') filename: string, @Query('download') download: unknown, @Res() res: any): Promise<void> {
    res.set('Cache-Control', 'no-store');
    if (!this.allowed.has(filename)) { res.status(404).end(); return; }
    if (download !== undefined && download !== '1') { res.status(400).end(); return; }
    const prefix = process.env.DO_SPACES_PREFIX;
    if (!prefix || !/^[a-z0-9][a-z0-9/_-]*\/$/.test(prefix) || prefix.includes('//')) { res.status(503).end(); return; }
    try {
      const { client, bucket } = spacesClient(process.env);
      const command = new GetObjectCommand({ Bucket: bucket, Key: prefix + filename, ResponseContentType: 'application/pdf', ResponseContentDisposition: `${download === '1' ? 'attachment' : 'inline'}; filename="${filename}"` });
      const url = await getSignedUrl(client, command, { expiresIn: 60 });
      res.redirect(302, url);
    } catch { res.status(503).end(); }
  }
}
