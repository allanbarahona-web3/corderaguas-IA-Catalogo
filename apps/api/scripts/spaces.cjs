#!/usr/bin/env node
'use strict';
require('dotenv').config({ quiet: true });
const { S3Client, ListObjectsV2Command, GetObjectCommand } = require('@aws-sdk/client-s3');
const { mkdir, writeFile } = require('node:fs/promises');
const { resolve, relative, isAbsolute, dirname } = require('node:path');

async function main() {
  const { DO_SPACES_REGION: region, DO_SPACES_BUCKET: bucket, DO_SPACES_ACCESS_KEY_ID: accessKeyId, DO_SPACES_SECRET_ACCESS_KEY: secretAccessKey } = process.env;
  if (!region || !bucket || !accessKeyId || !secretAccessKey) throw new Error('Missing required DO_SPACES_REGION, DO_SPACES_BUCKET or credentials');
  if (!/^[a-z0-9-]+$/.test(region)) throw new Error('Invalid Spaces region');
  const endpoint = process.env.DO_SPACES_ENDPOINT || `https://${region}.digitaloceanspaces.com`;
  const endpointUrl = new URL(endpoint);
  if (endpointUrl.protocol !== 'https:' || endpointUrl.username || endpointUrl.password) throw new Error('Spaces endpoint must be an HTTPS URL without credentials');
  const client = new S3Client({ region, endpoint, credentials: { accessKeyId, secretAccessKey } });
  const prefix = process.env.DO_SPACES_PREFIX || '';
  const action = process.argv[2];
  if (action === 'list' && process.argv.length === 3) {
    let ContinuationToken;
    do {
      const result = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken }));
      for (const item of result.Contents || []) console.log(item.Key);
      ContinuationToken = result.NextContinuationToken;
    } while (ContinuationToken);
  } else if (action === 'download' && process.argv.length === 5) {
    const key = process.argv[3];
    if (!key.startsWith(prefix) || key.endsWith('/')) throw new Error('Object key must be within the configured prefix');
    const base = resolve('local-data');
    const target = resolve(process.argv[4]);
    const rel = relative(base, target);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('Download destination must be within local-data/');
    const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, await result.Body.transformToByteArray(), { flag: 'wx', mode: 0o600 });
    console.log(`Downloaded to ${target}`);
  } else throw new Error('Usage: npm run spaces:list OR npm run spaces:download -- <object-key> <local-data/path>');
}
main().catch((err) => { console.error(`Spaces operation failed: ${err.name}: ${err.message}`); process.exitCode = 1; });
