const test = require('node:test');
const assert = require('node:assert/strict');
const { VoiceService } = require('../dist/voice.service');
const { VoiceController } = require('../dist/voice.controller');
const { Script } = require('node:vm');

test('voice availability reports runtime state without caching', () => {
  let enabled = false;
  const controller = new VoiceController({ enabled: () => enabled });
  let headers = {}, result;
  const response = { set(name, value) { headers[name] = value; return this; }, json(value) { result = value; } };
  const req = { headers: { host: '127.0.0.1:3000' } };
  controller.availability(req, response);
  assert.deepEqual(result, { enabled: false });
  assert.equal(headers['Cache-Control'], 'no-store');
  enabled = true;
  controller.availability(req, response);
  assert.deepEqual(result, { enabled: true });
  controller.availability({ headers: { host: 'untrusted.example' } }, response);
  assert.deepEqual(result, { enabled: false });
});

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
  voice.active.set(current.id, current);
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
  voice.active.set(current.id, current);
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
    const voice = new VoiceService({ voiceEnabled: true }, { isAvailable: () => true });
    let closed = false;
    const timer = setTimeout(() => {}, 60000);
    for (let i=0;i<5;i++) { const id = i===0 ? 'active' : 'active-'+i; voice.active.set(id, { id, state: 'connected', timer, handled: new Set(), ws: { removeAllListeners() {}, on() {}, close() { closed = true; } } }); }
    await assert.rejects(voice.start('v=0'), /limit/);
    await voice.stop('active');
    assert.equal(closed, true);
    assert.equal(voice.status('active'), null);
    for (const id of voice.active.keys()) await voice.stop(id);
    voice.attempts = Array(5).fill(Date.now());
    await assert.rejects(voice.start('v=0'), /limit/);
    await assert.rejects(voice.start('invalid'), /invalid/);
  } finally { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; }
});

test('expiry during setup releases the slot and hangs up a late provider call', async () => {
  const previousKey = process.env.OPENAI_API_KEY, originalFetch = global.fetch, originalTimer = global.setTimeout;
  process.env.OPENAI_API_KEY = 'synthetic-test-key';
  let expire, resolveCall, hangups = 0, requestedModel, outputLimit, vad, toolChoice, inputAudio;
  try {
    global.setTimeout = (fn, delay) => { if (delay === 120000) expire = fn; return originalTimer(() => {}, 60000); };
    global.fetch = (url, options) => {
      if (String(url).endsWith('/hangup')) { hangups++; return Promise.resolve({ ok: true }); }
      requestedModel = JSON.parse(options.body.get('session')).model;
      outputLimit = JSON.parse(options.body.get('session')).max_output_tokens;
      inputAudio = JSON.parse(options.body.get('session')).audio.input;
      vad = inputAudio.turn_detection;
      toolChoice = JSON.parse(options.body.get('session')).tool_choice;
      return new Promise((resolve) => { resolveCall = resolve; });
    };
    const voice = new VoiceService({ voiceEnabled: true, realtimeModel: 'gpt-realtime-2.1-mini' }, { isAvailable: () => true });
    const pending = voice.start('v=0');
    assert.equal(requestedModel, 'gpt-realtime-2.1-mini');
    assert.equal(outputLimit, 2048);
    assert.equal(vad.interrupt_response, false);
    assert.equal(vad.create_response, false);
    assert.equal(inputAudio.noise_reduction.type, 'near_field');
    assert.equal(inputAudio.transcription.model, 'gpt-4o-mini-transcribe');
    assert.equal(toolChoice, 'required');
    assert.equal(typeof expire, 'function');
    const id = voice.active.keys().next().value;
    expire();
    assert.equal(voice.active.size, 0);
    assert.deepEqual(voice.status(id), { state: 'ended', reason: 'duration_limit' });
    resolveCall({ ok: true, headers: { get: () => '/v1/realtime/calls/rtc_synthetic' }, text: async () => 'answer' });
    await assert.rejects(pending, /unavailable/);
    assert.equal(hangups, 1);
  } finally {
    global.fetch = originalFetch; global.setTimeout = originalTimer;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previousKey;
  }
});


test('short quote on Ultrimis preserves product context and requires cart confirmation', () => {
  const requests = [], sent = [];
  const lookup = { lookupWithContext(question, specification, context) { requests.push({ question, specification, context }); return { outcome: 'product_match', product: { productId: 'apator-ultrimis', code: 'APA-001', model: 'Ultrimis' }, verifiedFacts: [] }; } };
  const voice = new VoiceService({ voiceEnabled: true }, lookup);
  const current = { id: 'test', state: 'connected', contextProductId: 'apator-ultrimis', handled: new Set(), ws: { send: data => sent.push(JSON.parse(data)) } };
  voice.active.set(current.id, current);
  const event = { type: 'response.done', response: { status: 'completed', output: [{ type: 'function_call', name: 'consultar_catalogo', call_id: 'quote', arguments: JSON.stringify({ question: 'cotizame dos', quote_requested: true }) }] } };
  voice.handleMessage(current, JSON.stringify(event));
  assert.equal(requests[0].context, 'apator-ultrimis');
  assert.equal(current.quoteProposal.productId, 'apator-ultrimis');
  assert.equal(current.quoteProposal.quantity, 2);
  assert.equal(sent[1].type, 'response.create');
});


test('unverified question offers WhatsApp by voice without opening the panel', () => {
  const voice = new VoiceService({ voiceEnabled: true }, { lookupWithContext: () => ({ outcome: 'insufficient_evidence', product: { productId: 'apator-ultrimis' }, reason: 'No verificado' }) });
  const sent = [];
  const current = { id: 'test', state: 'connected', contextProductId: 'apator-ultrimis', handled: new Set(), ws: { send: data => sent.push(JSON.parse(data)) } };
  voice.active.set(current.id, current);
  voice.handleMessage(current, JSON.stringify({ type: 'response.done', response: { status: 'completed', output: [{ type: 'function_call', name: 'consultar_catalogo', call_id: 'one', arguments: JSON.stringify({ question: '¿Cuál es su presión máxima?', specification: 'presión máxima' }) }] } }));
  assert.equal(voice.status('test').handoff, undefined);
  assert.match(sent[1].response.instructions, /Si querés, te puedo poner en contacto/);
});


test('explicit WhatsApp action after an answer persists through later lookups', () => {
  const voice = new VoiceService({ voiceEnabled: true }, { lookupWithContext: () => ({ outcome: 'technical_answer', product: { productId: 'rothenberger-hand-roll-groover' }, answer: { value: '2–6', unit: 'pulgadas', citation: { viewerPage: 1, publicAccess: 'unconfirmed' } } }) });
  const sent = []; const current = { id: 'test', state: 'connected', contextProductId: 'rothenberger-hand-roll-groover', handled: new Set(), ws: { send: data => sent.push(JSON.parse(data)) } };
  voice.active.set(current.id, current);
  const call = (id, name, args) => voice.handleMessage(current, JSON.stringify({ type: 'response.done', response: { status: 'completed', output: [{ type: 'function_call', name, call_id: id, arguments: JSON.stringify(args) }] } }));
  call('one', 'consultar_catalogo', { question: '¿Qué diámetros admite?', specification: 'diámetro' });
  assert.equal(voice.status('test').handoff, undefined);
  call('two', 'solicitar_whatsapp', {});
  assert.deepEqual(voice.status('test').handoff, { productId: 'rothenberger-hand-roll-groover', topic: 'diámetro' });
  assert.match(sent.at(-1).response.instructions, /botón Consultar por WhatsApp/);
  call('three', 'consultar_catalogo', { question: '¿Qué hace?' });
  assert.deepEqual(voice.status('test').handoff, { productId: 'rothenberger-hand-roll-groover', topic: 'diámetro' });
});


test('ambiguous lookup stays compact until product options are requested', () => {
  const voice = new VoiceService({ voiceEnabled: true }, { lookupWithContext: () => ({ outcome: 'ambiguous', candidates: [{ productId: 'one' }, { productId: 'two' }], clarification: '¿Cuál?' }) });
  const current = { id: 'test', state: 'connected', handled: new Set(), ws: { send() {} } }; voice.active.set(current.id, current);
  const call = (id, name, args) => voice.handleMessage(current, JSON.stringify({ type: 'response.done', response: { status: 'completed', output: [{ type: 'function_call', name, call_id: id, arguments: JSON.stringify(args) }] } }));
  call('one', 'consultar_catalogo', { question: '¿Cuál es mejor?' });
  assert.equal(voice.status('test').showResults, false);
  call('two', 'mostrar_opciones', {});
  assert.equal(voice.status('test').showResults, true);
  call('three', 'consultar_catalogo', { question: 'Mostrame válvulas', show_options_requested: true });
  assert.equal(voice.status('test').showResults, true);
});

test('cross-origin iframe only accepts explicitly allowed parent origins', () => {
  const controller = new VoiceController({ enabled: () => true, token: 'synthetic' }, { allowedOrigins: ['http://127.0.0.1:39233'] });
  const response = () => ({ statusCode: 200, html: '', status(n) { this.statusCode=n; return this; }, set() { return this; }, type() { return this; }, send(value) { this.html=value; return this; } });
  const allowed = response(); controller.page({ headers: { host: '127.0.0.1:39232' }, query: { parent_origin: 'http://127.0.0.1:39233' } }, allowed);
  assert.equal(allowed.statusCode, 200); assert.match(allowed.html, /corderaguas-voice-ready/);
  const denied = response(); controller.page({ headers: { host: '127.0.0.1:39232' }, query: { parent_origin: 'https://untrusted.example' } }, denied);
  assert.equal(denied.statusCode, 403); assert.doesNotMatch(denied.html, /synthetic/);
  const publicHost = response(); controller.page({ headers: { host: 'api.example' }, query: {} }, publicHost);
  assert.equal(publicHost.statusCode, 404);
});
