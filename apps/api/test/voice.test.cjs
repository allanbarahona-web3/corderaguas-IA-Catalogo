const test = require('node:test');
const assert = require('node:assert/strict');
const { VoiceService } = require('../dist/voice.service');
const { VoiceController } = require('../dist/voice.controller');
const { Script } = require('node:vm');

test('voice page client script is valid JavaScript', () => {
  const controller = new VoiceController({ enabled: () => true, token: 'synthetic' });
  let html;
  const response = { set() { return this; }, type() { return this; }, send(value) { html = value; } };
  controller.page({ headers: { host: '127.0.0.1:3000' } }, response);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  assert.doesNotThrow(() => new Script(script));
});

test('sideband invokes catalog once, preserves the question, and forwards a citation', () => {
  const sent = [], requests = [];
  const lookup = { lookupWithContext: (question, specification) => { requests.push({ question, specification }); return { outcome: 'technical_answer', answer: { citation: { viewerPage: 1, publicAccess: 'unconfirmed' } } }; } };
  const voice = new VoiceService({ voiceEnabled: true }, lookup);
  const current = { id: 'test', state: 'connected', handled: new Set(), ws: { send: (message) => sent.push(JSON.parse(message)) } };
  voice.active = current;
  const event = JSON.stringify({ type: 'response.done', response: { status: 'completed', output: [{ type: 'function_call', name: 'consultar_catalogo', call_id: 'one', arguments: JSON.stringify({ question: '¿La ROT-002 llega a 12 pulgadas?', specification: 'diámetro' }) }] } });
  voice.handleMessage(current, event); voice.handleMessage(current, event);
  assert.deepEqual(requests, [{ question: '¿La ROT-002 llega a 12 pulgadas?', specification: 'diámetro' }]);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].item.type, 'function_call_output');
  assert.equal(sent[1].type, 'response.create');
  assert.equal(sent[1].response.tool_choice, 'none');
  assert.deepEqual(voice.status('test').citation, { page: 1, publicAccess: 'unconfirmed' });
});

test('sideband stages a quote proposal without changing the cart', () => {
  const sent = [];
  const lookup = { lookupWithContext: () => ({ outcome: 'product_match', product: { productId: 'synthetic', code: 'SYN-001', model: 'Synthetic' }, verifiedFacts: [] }) };
  const voice = new VoiceService({ voiceEnabled: true }, lookup);
  const current = { id: 'test', state: 'connected', handled: new Set(), ws: { send: (message) => sent.push(JSON.parse(message)) } };
  voice.active = current;
  voice.handleMessage(current, JSON.stringify({ type: 'response.done', response: { status: 'completed', output: [{ type: 'function_call', name: 'consultar_catalogo', call_id: 'quote', arguments: JSON.stringify({ question: 'Quiero dos unidades SYN-001', quote_requested: true }) }] } }));
  assert.deepEqual(current.quoteProposal, { productId: 'synthetic', code: 'SYN-001', model: 'Synthetic', quantity: 2 });
  assert.equal(JSON.parse(sent[0].item.output).quoteProposal.quantity, 2);
});

test('session limits reject disabled, concurrent and excess starts; cleanup closes resources', async () => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'synthetic-test-key';
  try {
    const disabled = new VoiceService({ voiceEnabled: false }, {});
    await assert.rejects(disabled.start('v=0'), /unavailable/);
    const voice = new VoiceService({ voiceEnabled: true }, {});
    let closed = false;
    const timer = setTimeout(() => {}, 60000);
    voice.active = { id: 'active', state: 'connected', timer, handled: new Set(), ws: { removeAllListeners() {}, on() {}, close() { closed = true; } } };
    await assert.rejects(voice.start('v=0'), /limit/);
    await voice.stop('active');
    assert.equal(closed, true);
    assert.equal(voice.status('active'), null);
    voice.attempts = Array(5).fill(Date.now());
    await assert.rejects(voice.start('v=0'), /limit/);
    await assert.rejects(voice.start('invalid'), /invalid/);
  } finally { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; }
});

test('expiry during setup releases the slot and hangs up a late provider call', async () => {
  const previousKey = process.env.OPENAI_API_KEY, originalFetch = global.fetch, originalTimer = global.setTimeout;
  process.env.OPENAI_API_KEY = 'synthetic-test-key';
  let expire, resolveCall, hangups = 0, requestedModel, outputLimit, vad, toolChoice;
  try {
    global.setTimeout = (fn, delay) => { if (delay === 120000) expire = fn; return originalTimer(() => {}, 60000); };
    global.fetch = (url, options) => {
      if (String(url).endsWith('/hangup')) { hangups++; return Promise.resolve({ ok: true }); }
      requestedModel = JSON.parse(options.body.get('session')).model;
      outputLimit = JSON.parse(options.body.get('session')).max_output_tokens;
      vad = JSON.parse(options.body.get('session')).audio.input.turn_detection;
      toolChoice = JSON.parse(options.body.get('session')).tool_choice;
      return new Promise((resolve) => { resolveCall = resolve; });
    };
    const voice = new VoiceService({ voiceEnabled: true, realtimeModel: 'gpt-realtime-2.1-mini' }, {});
    const pending = voice.start('v=0');
    assert.equal(requestedModel, 'gpt-realtime-2.1-mini');
    assert.equal(outputLimit, 2048);
    assert.equal(vad.interrupt_response, false);
    assert.equal(vad.create_response, true);
    assert.equal(toolChoice, 'required');
    assert.equal(typeof expire, 'function');
    const id = voice.active.id;
    expire();
    assert.equal(voice.active, null);
    assert.deepEqual(voice.status(id), { state: 'ended', reason: 'duration_limit' });
    resolveCall({ ok: true, headers: { get: () => '/v1/realtime/calls/rtc_synthetic' }, text: async () => 'answer' });
    await assert.rejects(pending, /unavailable/);
    assert.equal(hangups, 1);
  } finally {
    global.fetch = originalFetch; global.setTimeout = originalTimer;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previousKey;
  }
});
