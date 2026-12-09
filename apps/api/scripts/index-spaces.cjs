#!/usr/bin/env node
'use strict';
require('dotenv').config({ quiet: true });
const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
const { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, renameSync } = require('node:fs');
const { resolve, relative, isAbsolute, join } = require('node:path');
const { tmpdir } = require('node:os');
const { buildIndex } = require('./index-sheets.cjs');

async function main() {
  const [input, output, ...extra] = process.argv.slice(2);
  if (!input || !output || extra.length) throw new Error('Usage: node scripts/index-spaces.cjs <manifest> <local-data/output.json>');
  const target = resolve(output);
  const rel = relative(resolve('local-data'), target);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('Output must be under local-data/');
  const region = process.env.DO_SPACES_REGION;
  const bucket = process.env.DO_SPACES_BUCKET;
  if (!region || !/^[a-z0-9-]+$/.test(region) || !bucket || !/^[a-z0-9][a-z0-9.-]*$/.test(bucket) || !process.env.DO_SPACES_ACCESS_KEY_ID || !process.env.DO_SPACES_SECRET_ACCESS_KEY) throw new Error('Missing or invalid Spaces configuration');
  const endpoint = new URL(process.env.DO_SPACES_ENDPOINT || `https://${region}.digitaloceanspaces.com`);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) throw new Error('Invalid Spaces endpoint');
  const client = new S3Client({ region, endpoint: endpoint.href, credentials: { accessKeyId: process.env.DO_SPACES_ACCESS_KEY_ID, secretAccessKey: process.env.DO_SPACES_SECRET_ACCESS_KEY } });
  const manifest = JSON.parse(readFileSync(input, 'utf8'));
  if (manifest.version !== 1 || !Array.isArray(manifest.products) || !manifest.products.length) throw new Error('Invalid manifest');
  const temp = mkdtempSync(join(tmpdir(), 'sheet-index-'));
  try {
    const paths = new Map();
    for (const product of manifest.products) {
      const key = product.objectKey;
      if (typeof key !== 'string' || !key.endsWith('.pdf') || key.startsWith('/') || key.split('/').includes('..')) throw new Error('Invalid PDF object key');
      if (!paths.has(key)) {
        const name = `source-${paths.size}.pdf`;
        const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        writeFileSync(join(temp, name), await result.Body.transformToByteArray(), { mode: 0o600 });
        paths.set(key, name);
      }
      product.pdfPath = paths.get(key);
      product.pdfUrl = `https://${bucket}.${endpoint.host}/${key.split('/').map(encodeURIComponent).join('/')}`;
    }
    const stagedManifest = join(temp, 'manifest.json');
    writeFileSync(stagedManifest, JSON.stringify(manifest), { mode: 0o600 });
    const index = buildIndex(stagedManifest);
    mkdirSync(resolve('local-data'), { recursive: true, mode: 0o700 });
    const tmpOutput = `${target}.${process.pid}.tmp`;
    try {
      writeFileSync(tmpOutput, JSON.stringify(index, null, 2) + '\n', { flag: 'wx', mode: 0o400 });
      renameSync(tmpOutput, target);
    } finally { rmSync(tmpOutput, { force: true }); }
    console.log(`Indexed ${index.products.length} products to ${target}`);
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
main().catch((err) => { console.error(`Indexing failed: ${err.name}: ${err.message}`); process.exitCode = 1; });
