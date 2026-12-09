#!/usr/bin/env node
'use strict';
require('dotenv').config({ quiet: true });
const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
const { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, renameSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { execFileSync } = require('node:child_process');
const { buildCatalogIndex } = require('./catalog-index.cjs');

async function main() {
  const region = process.env.DO_SPACES_REGION, bucket = process.env.DO_SPACES_BUCKET;
  if (!region || !/^[a-z0-9-]+$/.test(region) || !bucket || !/^[a-z0-9][a-z0-9.-]*$/.test(bucket) || !process.env.DO_SPACES_ACCESS_KEY_ID || !process.env.DO_SPACES_SECRET_ACCESS_KEY) throw new Error('Missing or invalid Spaces configuration');
  const endpoint = new URL(process.env.DO_SPACES_ENDPOINT || `https://${region}.digitaloceanspaces.com`);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) throw new Error('Invalid Spaces endpoint');
  const client = new S3Client({ region, endpoint: endpoint.href, credentials: { accessKeyId: process.env.DO_SPACES_ACCESS_KEY_ID, secretAccessKey: process.env.DO_SPACES_SECRET_ACCESS_KEY } });
  const config = JSON.parse(readFileSync('config/corderaguas/catalog.json', 'utf8'));
  const verified = JSON.parse(readFileSync(config.verifiedManifest, 'utf8'));
  const readObject = async (key) => Buffer.from(await (await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))).Body.transformToByteArray());
  const catalog = JSON.parse((await readObject(config.catalogKey)).toString('utf8'));
  const temp = mkdtempSync(join(tmpdir(), 'catalog-index-'));
  try {
    const extractPdf = async (bytes) => {
      const path = join(temp, 'source.pdf');
      writeFileSync(path, bytes, { mode: 0o600 });
      const info = execFileSync('pdfinfo', [path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      const count = Number(info.match(/^Pages:\s+(\d+)\s*$/m)?.[1]);
      if (!count) throw new Error('Invalid page count');
      const text = execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', path, '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
      return { pageCount: count, pages: text.split('\f') };
    };
    const objectUrl = (key) => `https://${bucket}.${endpoint.host}/${key.split('/').map(encodeURIComponent).join('/')}`;
    const index = await buildCatalogIndex(catalog, config, verified, readObject, extractPdf, objectUrl);
    mkdirSync('local-data', { recursive: true, mode: 0o700 });
    const target = resolve('local-data/catalog-index.json'), staged = `${target}.${process.pid}.tmp`;
    try { writeFileSync(staged, JSON.stringify(index, null, 2) + '\n', { flag: 'wx', mode: 0o400 }); renameSync(staged, target); }
    finally { rmSync(staged, { force: true }); }
    console.log(JSON.stringify(index.summary));
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
main().catch((error) => { console.error(`Catalog indexing failed: ${error.name}: ${error.message}`); process.exitCode = 1; });
