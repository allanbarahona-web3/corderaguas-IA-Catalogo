const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { S3Client } = require('@aws-sdk/client-s3');
const { CatalogLookupService } = require('../dist/catalog-lookup.service');
const { VoiceService } = require('../dist/voice.service');
const { loadConfig } = require('../dist/config');

const validIndex = { version: 2, documents: [], products: [{ productId: 'synthetic-product', code: 'SYN-001', model: 'Synthetic', searchText: 'Synthetic pump', catalogDescription: 'A synthetic pump.', manufacturerSearchText: '', documentKey: null, manufacturerReference: null, sourcePages: [], verification: { status: 'unverified', flags: [], verifiedFacts: [] } }] };

test('Spaces index is loaded once and validated before admitting voice; failures never call OpenAI', async () => {
  const before = { ...process.env }, send = S3Client.prototype.send, fetch = global.fetch;
  Object.assign(process.env, { DO_SPACES_REGION: 'test-region', DO_SPACES_BUCKET: 'test-bucket', DO_SPACES_ACCESS_KEY_ID: 'synthetic', DO_SPACES_SECRET_ACCESS_KEY: 'synthetic', OPENAI_API_KEY: 'synthetic' });
  let calls = 0, providerCalls = 0, mode = 'valid';
  S3Client.prototype.send = async function(command) {
    calls++; assert.equal(command.input.Bucket, 'test-bucket'); assert.equal(command.input.Key, 'index/catalog-index.json');
    if (mode === 'missing') throw new Error('synthetic failure');
    const data = mode === 'invalid' ? '{invalid' : JSON.stringify(validIndex);
    return { Body: Readable.from([Buffer.from(data)]), ContentLength: Buffer.byteLength(data) };
  };
  global.fetch = async () => { providerCalls++; throw new Error('unexpected provider call'); };
  try {
    const config = loadConfig({ CATALOG_INDEX_SPACES_KEY: 'index/catalog-index.json', CATALOG_INDEX_PATH: '/not-used', VOICE_ENABLED: 'true' });
    const loaded = new CatalogLookupService(config);
    assert.equal(loaded.lookup('SYN-001').outcome, 'unavailable');
    await loaded.onModuleInit();
    assert.equal(loaded.lookup('SYN-001').outcome, 'product_match');
    assert.equal(loaded.lookup('SYN-001').outcome, 'product_match'); assert.equal(calls, 1);
    for (mode of ['missing', 'invalid']) {
      const failed = new CatalogLookupService(config); await failed.onModuleInit();
      assert.deepEqual(failed.lookup('SYN-001'), { outcome: 'unavailable', reason: 'index_missing_or_invalid' });
      const voice = new VoiceService(config, failed);
      await assert.rejects(voice.start('v=0'), /unavailable/);
      assert.equal(voice.active.size, 0); assert.equal(voice.attempts.length, 0);
    }
    assert.equal(providerCalls, 0); assert.equal(calls, 3);
    assert.throws(() => loadConfig({ CATALOG_INDEX_SPACES_KEY: '../private.json' }));
    // Boot the actual application with a missing index: unrelated public routes still work.
    mode = 'missing';
    Object.assign(process.env, { CATALOG_INDEX_SPACES_KEY: 'index/catalog-index.json', DO_SPACES_PREFIX: 'fichas-tecnicas/', API_BIND_ADDRESS: '127.0.0.1', VOICE_ENABLED: 'false' });
    global.fetch = fetch;
    require('reflect-metadata');
    const { NestFactory } = require('@nestjs/core');
    const { AppModule } = require('../dist/app.module');
    const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    try {
      await app.listen(0, '127.0.0.1');
      const base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
      assert.equal((await fetch(base + '/health')).status, 200);
      assert.equal((await fetch(base + '/fichas-tecnicas/unknown.pdf', { redirect: 'manual' })).status, 404);
      assert.equal((await fetch(base + '/fichas-tecnicas/apator-ultrimis.pdf', { redirect: 'manual' })).status, 302);
    } finally { await app.close(); }
  } finally {
    S3Client.prototype.send = send; global.fetch = fetch;
    for (const key of ['DO_SPACES_REGION','DO_SPACES_BUCKET','DO_SPACES_ACCESS_KEY_ID','DO_SPACES_SECRET_ACCESS_KEY','OPENAI_API_KEY','CATALOG_INDEX_SPACES_KEY','DO_SPACES_PREFIX','API_BIND_ADDRESS','VOICE_ENABLED']) { if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key]; }
  }
});
