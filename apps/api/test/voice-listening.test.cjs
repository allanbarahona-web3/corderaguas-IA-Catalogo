const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { VoiceController } = require('../dist/voice.controller');

test('greeting, speech detection, playback, mute and cleanup control the actual input track and meter', async () => {
  let html, nextFrame, channel, frameId = 0, sourceClosed = false, requestContext;
  const controller = new VoiceController({ enabled: () => true, token: 'synthetic' });
  controller.page({ headers: { host: '127.0.0.1:3000' } }, { set() { return this; }, type() { return this; }, send(value) { html = value; } });
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const elements = Object.fromEntries(['start','mute','end','status','citation','audio','warning','beta-access','beta-code','beta-enter','beta-error'].map(id => [id, { textContent: '', disabled: false, classList: { add() {}, remove() {} } }]));
  const orb = { style: { setProperty(_name, value) { this.level = Number(value); } } };
  const track = { enabled: true, readyState: 'live', stop() { this.readyState = 'ended'; } };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  class AudioContext {
    state = 'running';
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createAnalyser() { return { fftSize: 512, getByteTimeDomainData(data) { data.fill(144); } }; }
    close() { sourceClosed = true; return Promise.resolve(); }
  }
  class Peer {
    connectionState = 'connected';
    addTrack() {}
    createDataChannel() { channel = { readyState: 'open', sent: [], send(data) { this.sent.push(JSON.parse(data)); } }; return channel; }
    async createOffer() { return { sdp: 'v=0' }; }
    async setLocalDescription(value) { this.localDescription = value; }
    async setRemoteDescription() { channel.onopen(); }
    close() { this.connectionState = 'closed'; }
  }
  const window = { AudioContext, addEventListener() {} }; window.parent = window;
  const context = { window, location:{origin:'http://127.0.0.1:3000'}, document: { body: { classList: { add() {} } }, querySelector: selector => selector === '.orb' ? orb : elements[selector.slice(1)] }, RTCPeerConnection: Peer, navigator: {}, AbortController, Uint8Array, Math, JSON, String, Promise, setTimeout, clearTimeout, setInterval: () => 1, clearInterval() {}, requestAnimationFrame: fn => { nextFrame = fn; return ++frameId; }, cancelAnimationFrame() {}, fetch: async (_url, options) => { if (options.method === 'POST') { requestContext = JSON.parse(options.body).contextProductId; return { ok: true, json: async () => ({ id: 'synthetic', sdp: 'answer' }) }; } return { ok: true }; } };
  vm.runInNewContext(script, context);
  await window.startVoiceFromCatalog(stream, 'apator-ultrimis', 'Medidor de agua Ultrimis');
  assert.equal(requestContext, 'apator-ultrimis');
  assert.match(channel.sent[0].response.instructions, /Medidor de agua Ultrimis/);
  assert.equal(channel.sent[0].type, 'response.create');
  assert.equal(track.enabled, false);
  assert.equal(elements.status.textContent, 'Respondiendo');
  const event = (type, fields = {}) => channel.onmessage({ data: JSON.stringify({ type, ...fields }) });
  event('output_audio_buffer.started'); nextFrame(); assert.equal(orb.style.level, 0);
  event('input_audio_buffer.speech_started', { item_id: 'playback' }); event('input_audio_buffer.speech_stopped', { item_id: 'playback' }); event('conversation.item.input_audio_transcription.completed', { item_id: 'playback', transcript: 'Hola' }); assert.equal(channel.sent.at(-1).type, 'conversation.item.delete');
  event('output_audio_buffer.stopped'); assert.equal(track.enabled, true); assert.equal(elements.status.textContent, 'Micrófono listo');
  nextFrame(); assert.ok(orb.style.level > 0);
  event('input_audio_buffer.speech_started', { item_id: 'noise' }); assert.equal(elements.status.textContent, 'Te escucho');
  event('input_audio_buffer.speech_stopped', { item_id: 'noise' }); assert.equal(elements.status.textContent, 'Micrófono listo');
  event('conversation.item.input_audio_transcription.completed', { item_id: 'noise', transcript: '[ruido]' }); assert.equal(channel.sent.at(-1).type, 'conversation.item.delete');
  for (const [id, transcript] of [['empty', ''], ['unclear', '[inaudible]']]) { event('input_audio_buffer.speech_started', { item_id: id }); event('conversation.item.input_audio_transcription.completed', { item_id: id, transcript }); event('input_audio_buffer.speech_stopped', { item_id: id }); assert.equal(channel.sent.at(-1).type, 'conversation.item.delete'); }
  assert.equal(channel.sent.filter(item => item.response?.instructions).length, 1);
  for (const [id, transcript] of [['short', 'sí'], ['name', 'Ultrimis'], ['question', 'Qué equipos tienen']]) { event('input_audio_buffer.speech_started', { item_id: id }); event('input_audio_buffer.speech_stopped', { item_id: id }); event('conversation.item.input_audio_transcription.completed', { item_id: id, transcript }); assert.equal(channel.sent.at(-1).type, 'response.create'); event('output_audio_buffer.started'); event('output_audio_buffer.stopped'); }
  event('input_audio_buffer.speech_started', { item_id: 'turn' });
  event('input_audio_buffer.speech_stopped', { item_id: 'turn' });
  event('conversation.item.input_audio_transcription.completed', { item_id: 'turn', transcript: 'cotizame dos' }); assert.equal(channel.sent.at(-1).type, 'response.create');
  const count = channel.sent.length; event('conversation.item.input_audio_transcription.completed', { item_id: 'turn', transcript: 'cotizame dos' }); assert.equal(channel.sent.length, count);
  event('output_audio_buffer.started'); assert.equal(track.enabled, false); assert.equal(elements.status.textContent, 'Respondiendo');
  elements.mute.onclick(); event('output_audio_buffer.stopped'); assert.equal(track.enabled, false); assert.equal(elements.status.textContent, 'Micrófono silenciado');
  nextFrame(); assert.equal(orb.style.level, 0);
  elements.mute.onclick(); assert.equal(track.enabled, true); assert.equal(elements.status.textContent, 'Micrófono listo');
  elements.end.onclick(); assert.equal(track.readyState, 'ended'); assert.equal(orb.style.level, 0); assert.equal(sourceClosed, true);
});

test('warning is silent; expiry releases mic and restart preserves product only after a click', async () => {
  let html, tick, channel, state = { state: 'connected', remainingSeconds: 20 }, starts = [], messages = [], micRequests = 0;
  const controller = new VoiceController({ enabled: () => true, token: 'synthetic' });
  controller.page({ headers: { host: '127.0.0.1:3000' } }, { set() { return this; }, type() { return this; }, send(value) { html = value; } });
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const elements = Object.fromEntries(['start','mute','end','status','citation','audio','warning','beta-access','beta-code','beta-enter','beta-error'].map(id => [id, { textContent:'', disabled:false, hidden:false, classList:{add(){},remove(){}} }]));
  const makeStream = () => { const track = { enabled:true, readyState:'live', stop(){this.readyState='ended'} }; return { track, getAudioTracks:()=>[track], getTracks:()=>[track] }; };
  const first = makeStream(), second = makeStream();
  class Peer { connectionState='connected'; addTrack(){} createDataChannel(){ channel = { readyState:'open', send(){}, onopen:null }; return channel; } async createOffer(){return {sdp:'v=0'}} async setLocalDescription(x){this.localDescription=x} async setRemoteDescription(){channel.onopen()} close(){this.connectionState='closed'} }
  const parent = { postMessage: message => messages.push(message.type) }, window = { parent, addEventListener(){} };
  const context = { window, location:{origin:'http://127.0.0.1:3000'}, document:{body:{classList:{add(){}}},querySelector:s=>s==='.orb'?{style:{setProperty(){}}}:elements[s.slice(1)]}, RTCPeerConnection:Peer, navigator:{mediaDevices:{async getUserMedia(){micRequests++;return second}}}, AbortController, Uint8Array, Math, JSON, String, Promise, setTimeout, clearTimeout, setInterval:fn=>{tick=fn;return 1}, clearInterval(){}, requestAnimationFrame(){return 1},cancelAnimationFrame(){},fetch:async(_url,options={})=>{if(options.method==='POST'){starts.push(JSON.parse(options.body));return {ok:true,json:async()=>({id:'synthetic',sdp:'answer'})}}if(options.method==='DELETE')return {ok:true};return {ok:true,json:async()=>state}} };
  vm.runInNewContext(script,context);
  await window.startVoiceFromCatalog(first,'apator-ultrimis','Medidor de agua Ultrimis');
  assert.equal(elements.status.textContent,'Respondiendo'); await tick(); assert.equal(elements.status.textContent,'Respondiendo'); assert.equal(elements.warning.hidden,false); assert.ok(messages.includes('corderaguas-voice-warning')); assert.equal(first.track.readyState,'live');
  state={state:'ended',reason:'duration_limit'}; await tick();
  assert.equal(first.track.readyState,'ended'); assert.equal(elements.start.textContent,'Iniciar otra sesión'); assert.ok(messages.includes('corderaguas-voice-expired')); assert.equal(micRequests,0);
  elements.start.onclick(); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(micRequests,1); assert.equal(starts.length,2); assert.equal(starts[1].contextProductId,'apator-ultrimis'); assert.ok(messages.includes('corderaguas-voice-restart'));
  elements.end.onclick();
});
