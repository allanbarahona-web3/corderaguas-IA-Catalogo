const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const Module = require('node:module');

test('connected duration starts after provider setup and expiry releases capacity', async () => {
  const oldLoad = Module._load, oldFetch = global.fetch, oldSetTimeout = global.setTimeout, oldClearTimeout = global.clearTimeout, oldNow = Date.now, oldKey = process.env.OPENAI_API_KEY;
  let now = 100000, hangups = 0; const timers = [];
  class FakeSocket extends EventEmitter { constructor(){super();setImmediate(()=>this.emit('open'))} close(){} }
  Module._load = function(request, parent, isMain) { return request === 'ws' ? FakeSocket : oldLoad.call(this, request, parent, isMain); };
  delete require.cache[require.resolve('../dist/voice.service')];
  const {VoiceService} = require('../dist/voice.service'); Module._load = oldLoad;
  process.env.OPENAI_API_KEY = 'synthetic-test';
  global.fetch = async url => String(url).endsWith('/hangup') ? (hangups++, {ok:true}) : {ok:true,headers:{get:()=>'/v1/realtime/calls/rtc_synthetic'},text:async()=>{now+=15000;return 'synthetic-answer'}};
  global.setTimeout = (fn, delay) => { const timer = {fn,delay,cleared:false}; timers.push(timer); return timer; };
  global.clearTimeout = timer => { if(timer) timer.cleared=true; }; Date.now = () => now;
  try {
    const voice = new VoiceService({voiceEnabled:true,voiceSessionSeconds:180,realtimeModel:'synthetic'}, {isAvailable:()=>true});
    const result = await voice.start('v=0');
    assert.equal(timers[0].delay,120000); assert.equal(timers[0].cleared,true);
    assert.equal(timers[1].delay,180000); assert.equal(voice.status(result.id).remainingSeconds,180);
    now += 160000; assert.equal(voice.status(result.id).remainingSeconds,20);
    now += 20000; timers[1].fn(); await Promise.resolve();
    assert.equal(voice.status(result.id).reason,'duration_limit'); assert.equal(voice.active.size,0); assert.equal(hangups,1);
  } finally { Module._load=oldLoad;global.fetch=oldFetch;global.setTimeout=oldSetTimeout;global.clearTimeout=oldClearTimeout;Date.now=oldNow;if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey; }
});
