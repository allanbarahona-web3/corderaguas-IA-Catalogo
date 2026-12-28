const test = require('node:test');
const assert = require('node:assert/strict');
const { QuoteController } = require('../dist/quote.controller');
const catalog = require('../../web/src/catalogo.json');
const product = catalog.products[0];
const request = ip => ({ ip });
const input = () => ({ fullName: 'Persona de prueba', email: 'persona@example.test', company: '', website: '', channel: 'email', items: [{ id: product.id, quantity: 2 }] });

test('validates, sends trusted catalog data, and rejects abuse and provider failures', async () => {
  const prev = { ...process.env }, fetchOriginal = global.fetch;
  process.env.RESEND_API_KEY = 'test-key'; process.env.QUOTE_EMAIL_FROM = 'sender@example.test'; process.env.QUOTE_EMAIL_TO = 'recipient@example.test'; process.env.QUOTE_EMAIL_CC = 'copy@example.test';
  let calls = 0, payload, confirmation;
  global.fetch = async (url, options) => { calls++; if (calls % 2) payload = JSON.parse(options.body); else confirmation = JSON.parse(options.body); return { ok: true }; };
  const controller = new QuoteController();
  try {
    const body = input(); body.fullName = '<Prueba>'; body.specialRequest = 'Tubería de ½ pulgada\n<detalles>'; body.items[0].name = 'untrusted';
    assert.deepEqual(await controller.submit(body, request('192.0.2.1')), { accepted: true });
    assert.equal(payload.to[0], 'recipient@example.test'); assert.deepEqual(payload.cc, ['copy@example.test']); assert.equal(payload.reply_to, 'persona@example.test');
    assert.match(payload.html, /&lt;Prueba&gt;/); assert.match(payload.html, /Tubería de ½ pulgada<br>&lt;detalles&gt;/); assert.doesNotMatch(confirmation.html, /Tubería de/); assert.ok(payload.html.includes(product.sku)); assert.ok(payload.html.includes('Cantidad: 2')); assert.ok(payload.html.includes('<img')); assert.ok(!payload.html.includes('untrusted')); assert.equal(confirmation.to[0], 'persona@example.test'); assert.match(confirmation.html, /Recibimos su solicitud/); assert.match(confirmation.html, /alt="Corderaguas"/); assert.match(confirmation.html, /href="https:\/\/catalogo\.costarica\.lambtech\.us\/"/); assert.equal(confirmation.cc, undefined);
    const trap = input(); trap.website = 'spam'; await controller.submit(trap, request('192.0.2.2')); assert.equal(calls, 2);
    const oversized = input(); oversized.specialRequest = 'x'.repeat(1001); await assert.rejects(controller.submit(oversized, request('192.0.2.7')), e => e.status === 400);
    const invalid = input(); invalid.items[0].id = 'not-in-catalog'; await assert.rejects(controller.submit(invalid, request('192.0.2.3')), e => e.status === 400);
    for (let i = 0; i < 5; i++) await controller.submit(input(), request('192.0.2.4'));
    await assert.rejects(controller.submit(input(), request('192.0.2.4')), e => e.status === 429);
    global.fetch = async () => ({ ok: false }); await assert.rejects(controller.submit(input(), request('192.0.2.5')), e => e.status === 503);
    let attempts = 0; const warn = console.warn; console.warn = () => {};
    try { global.fetch = async () => ({ ok: ++attempts === 1 }); assert.deepEqual(await controller.submit(input(), request('192.0.2.6')), { accepted: true }); assert.equal(attempts, 2); } finally { console.warn = warn; }
  } finally { global.fetch = fetchOriginal; for (const name of ['RESEND_API_KEY','QUOTE_EMAIL_FROM','QUOTE_EMAIL_TO','QUOTE_EMAIL_CC']) { if (prev[name] === undefined) delete process.env[name]; else process.env[name] = prev[name]; } }
});
