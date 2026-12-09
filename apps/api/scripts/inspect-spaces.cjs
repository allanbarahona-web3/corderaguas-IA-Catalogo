#!/usr/bin/env node
'use strict';
require('dotenv').config({ quiet: true });
const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = require('node:fs');
const { join, basename } = require('node:path');
const { tmpdir } = require('node:os');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

async function main() {
  const region = process.env.DO_SPACES_REGION;
  if (!region || !/^[a-z0-9-]+$/.test(region) || !process.env.DO_SPACES_BUCKET || !process.env.DO_SPACES_ACCESS_KEY_ID || !process.env.DO_SPACES_SECRET_ACCESS_KEY) throw new Error('Missing or invalid Spaces configuration');
  const endpoint = process.env.DO_SPACES_ENDPOINT || `https://${region}.digitaloceanspaces.com`;
  if (new URL(endpoint).protocol !== 'https:') throw new Error('HTTPS required');
  const client = new S3Client({ region, endpoint, credentials: { accessKeyId: process.env.DO_SPACES_ACCESS_KEY_ID, secretAccessKey: process.env.DO_SPACES_SECRET_ACCESS_KEY } });
  const keys = process.argv.slice(2);
  if (!keys.length) throw new Error('Supply PDF object keys');
  const temp = mkdtempSync(join(tmpdir(), 'sheet-review-'));
  try {
    mkdirSync('local-data/review', { recursive: true, mode: 0o700 });
    for (const key of keys) {
      if (!key.endsWith('.pdf')) throw new Error('Only PDF files are supported');
      const response = await client.send(new GetObjectCommand({ Bucket: process.env.DO_SPACES_BUCKET, Key: key }));
      const bytes = Buffer.from(await response.Body.transformToByteArray());
      const pdf = join(temp, basename(key));
      writeFileSync(pdf, bytes, { mode: 0o600 });
      const pages = execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', pdf, '-'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
      writeFileSync(join('local-data/review', `${basename(key)}.txt`), pages, { mode: 0o600 });
      execFileSync('pdftoppm', ['-png', '-scale-to', '2200', pdf, join('local-data/review', basename(key))], { stdio: 'ignore' });
      console.log(`${key}\t${createHash('sha256').update(bytes).digest('hex')}`);
    }
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
main().catch((err) => { console.error(`Review failed: ${err.name}: ${err.message}`); process.exitCode = 1; });
