#!/usr/bin/env node
'use strict';
require('dotenv').config({ quiet: true });
const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
const { readFile, mkdir, writeFile, rename, unlink } = require('node:fs/promises');
const { resolve, join } = require('node:path');

async function main() {
  const { DO_SPACES_REGION: region, DO_SPACES_BUCKET: bucket, DO_SPACES_ACCESS_KEY_ID: accessKeyId, DO_SPACES_SECRET_ACCESS_KEY: secretAccessKey } = process.env;
  if (!region || !/^[a-z0-9-]+$/.test(region) || !bucket || !/^[a-z0-9][a-z0-9.-]*$/.test(bucket) || !accessKeyId || !secretAccessKey) throw new Error('Missing or invalid Spaces configuration');
  const endpoint = new URL(process.env.DO_SPACES_ENDPOINT || `https://${region}.digitaloceanspaces.com`);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) throw new Error('Invalid Spaces endpoint');
  const root = resolve(__dirname, '../..');
  const catalog = JSON.parse(await readFile(join(root, 'web/src/catalogo.json'), 'utf8'));
  const config = JSON.parse(await readFile(join(root, 'api/config/corderaguas/catalog.json'), 'utf8'));
  if (typeof config.sheetPrefix !== 'string' || !/^[a-z0-9/_-]*\/$/.test(config.sheetPrefix)) throw new Error('Invalid sheet prefix');
  const filenames = [...new Set(catalog.products.map(product => product.technicalSheet).filter(Boolean))].sort();
  if (!filenames.length || filenames.some(name => typeof name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*\.pdf$/.test(name))) throw new Error('Invalid catalog technical-sheet filename');
  const client = new S3Client({ region, endpoint: endpoint.href, credentials: { accessKeyId, secretAccessKey } });
  const destination = join(root, 'web/src/technical-sheets');
  await mkdir(destination, { recursive: true, mode: 0o700 });
  for (const filename of filenames) {
    let data;
    try {
      const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: config.sheetPrefix + filename }));
      data = Buffer.from(await response.Body.transformToByteArray());
    } catch { throw new Error(`Unable to download technical sheet: ${filename}`); }
    if (data.subarray(0, 5).toString('ascii') !== '%PDF-') throw new Error(`Invalid PDF: ${filename}`);
    const target = join(destination, filename), temp = `${target}.${process.pid}.tmp`;
    try { await writeFile(temp, data, { mode: 0o600, flag: 'wx' }); await rename(temp, target); }
    finally { await unlink(temp).catch(() => {}); }
  }
  console.log(`Fetched ${filenames.length} unique technical sheets.`);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
