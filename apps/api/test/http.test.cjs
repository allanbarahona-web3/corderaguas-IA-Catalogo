const test = require('node:test');
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');

test('health endpoint returns only status and CORS follows the allowlist', async () => {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.enableCors({ origin: ['https://allowed.example'] });
  await app.listen(0, '127.0.0.1');
  try {
    const url = `http://127.0.0.1:${app.getHttpServer().address().port}/health`;
    const allowed = await fetch(url, { headers: { Origin: 'https://allowed.example' } });
    assert.equal(allowed.status, 200);
    assert.deepEqual(await allowed.json(), { status: 'ok' });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://allowed.example');
    const denied = await fetch(url, { headers: { Origin: 'https://denied.example' } });
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
  } finally {
    await app.close();
  }
});
