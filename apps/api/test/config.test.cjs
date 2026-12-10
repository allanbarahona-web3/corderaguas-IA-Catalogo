const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../dist/config');

test('safe defaults and explicit values', () => {
  assert.deepEqual(loadConfig({}), { port: 3000, bindAddress: '127.0.0.1', allowedOrigins: [], voiceEnabled: false, catalogIndexPath: 'local-data/catalog-index.json', realtimeModel: 'gpt-realtime-2.1-mini', voiceSessionSeconds: 120 });
  assert.deepEqual(loadConfig({ PORT: '4000', ALLOWED_ORIGINS: 'https://example.com, http://localhost:3000', VOICE_ENABLED: 'true' }), {
    port: 4000, bindAddress: '127.0.0.1', allowedOrigins: ['https://example.com', 'http://localhost:3000'], voiceEnabled: true, catalogIndexPath: 'local-data/catalog-index.json', realtimeModel: 'gpt-realtime-2.1-mini', voiceSessionSeconds: 120,
  });
  assert.equal(loadConfig({ OPENAI_REALTIME_MODEL: 'custom-realtime-model' }).realtimeModel, 'custom-realtime-model');
  assert.equal(loadConfig({}).voiceSessionSeconds, 120);
  assert.equal(loadConfig({VOICE_SESSION_SECONDS:'45'}).voiceSessionSeconds, 45);
});

test('rejects invalid configuration', () => {
  for (const env of [{ PORT: '0' }, { PORT: '65536' }, { PORT: '1.5' }, { VOICE_ENABLED: 'yes' }, { ALLOWED_ORIGINS: '*' }, { ALLOWED_ORIGINS: 'https://example.com/path' }, { CATALOG_INDEX_PATH: '' }, { OPENAI_REALTIME_MODEL: '' }, { OPENAI_REALTIME_MODEL: 'invalid model' }, { VOICE_SESSION_SECONDS: '19' }, { VOICE_SESSION_SECONDS: '601' }, { VOICE_SESSION_SECONDS: 'abc' }, { API_BIND_ADDRESS: 'invalid' }, { API_BIND_ADDRESS: '0.0.0.0', VOICE_ENABLED: 'true' }]) {
    assert.throws(() => loadConfig(env));
  }
});
