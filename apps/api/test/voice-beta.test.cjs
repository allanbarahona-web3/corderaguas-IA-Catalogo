const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const Module = require('node:module');
const { loadConfig } = require('../dist/config');

const betaEnv = { VOICE_ENABLED: 'true', API_BIND_ADDRESS: '0.0.0.0', VOICE_BETA_ORIGIN: 'https://beta.example.test', VOICE_API_ORIGIN: 'https://api.example.test', ALLOWED_ORIGINS: 'https://beta.example.test', VOICE_BETA_ACCESS_CODE: 'synthetic-access-code-for-test-only' };

test('public beta fails closed without an exact authorized origin, secret and 120-second cap', () => {
  assert.equal(loadConfig({}).voiceEnabled, false);
  assert.equal(loadConfig(betaEnv).voiceSessionSeconds, 120);
  for (const change of [ {VOICE_BETA_ORIGIN:''}, {VOICE_BETA_ORIGIN:'http://beta.example.test'}, {VOICE_API_ORIGIN:'https://api.example.test/path'}, {VOICE_BETA_ACCESS_CODE:'short'}, {ALLOWED_ORIGINS:'https://other.example.test'}, {VOICE_SESSION_SECONDS:'121'}, {CATALOG_PREVIEW_ENABLED:'true'} ]) assert.throws(() => loadConfig({...betaEnv,...change}));
});

test('public access requires explicit opt-in and accepts a 180-second cap without a beta code', () => {
  const env = { ...betaEnv, VOICE_PUBLIC_ACCESS: 'true', VOICE_BETA_ACCESS_CODE: '', VOICE_SESSION_SECONDS: '180' };
  const config = loadConfig(env); assert.equal(config.voicePublicAccess, true); assert.equal(config.voiceSessionSeconds, 180);
  assert.throws(() => loadConfig({ ...env, VOICE_SESSION_SECONDS: '181' }));
  assert.throws(() => loadConfig({ ...env, VOICE_BETA_ORIGIN: 'https://other.example.test' }));
  assert.throws(() => loadConfig({ ...env, VOICE_PUBLIC_ACCESS: 'invalid' }));
  const { VoiceController } = require('../dist/voice.controller'); const { VoiceService } = require('../dist/voice.service');
  const oldKey = process.env.OPENAI_API_KEY; process.env.OPENAI_API_KEY = 'synthetic-only';
  try {
    const service = new VoiceService(config, { isAvailable: () => true }); const controller = new VoiceController(service, config);
    const res = () => ({ code: 200, body: null, headers: {}, set(k,v){this.headers[k]=v;return this},status(n){this.code=n;return this},send(v){this.body=v;return this},type(){return this},json(v){this.body=v;return this} });
    const good = res(); controller.page({ headers:{host:'api.example.test'}, query:{parent_origin:'https://beta.example.test'} }, good);
    assert.equal(good.code, 200); assert.equal(good.headers['Cache-Control'], 'no-store');
    const token = good.body.match(/const beta=false; let token="([a-f0-9]+)"/)?.[1];
    assert.equal(typeof token, 'string'); assert.equal(service.acceptsToken(token, true), true);
    const bad = res(); controller.page({ headers:{host:'api.example.test'}, query:{parent_origin:'https://other.example.test'} }, bad); assert.equal(bad.code,403);
    const auth = res(); controller.authorize({headers:{host:'api.example.test',origin:'https://api.example.test'}},{accessCode:'synthetic'},auth); assert.equal(auth.code,403);
  } finally { if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey; }
});

test('five independent sessions are admitted, a sixth is rejected before OpenAI, and cleanup is isolated', async () => {
  const oldLoad=Module._load, oldFetch=global.fetch, oldKey=process.env.OPENAI_API_KEY;
  let providerCalls=0, hangups=0; const sockets=[];
  class FakeSocket extends EventEmitter { constructor(){super();sockets.push(this);setImmediate(()=>this.emit('open'))} close(){} }
  Module._load=function(request,parent,isMain){return request==='ws'?FakeSocket:oldLoad.call(this,request,parent,isMain)};
  delete require.cache[require.resolve('../dist/voice.service')];const {VoiceService}=require('../dist/voice.service');Module._load=oldLoad;
  process.env.OPENAI_API_KEY='synthetic-only';
  global.fetch=async url=>{if(String(url).endsWith('/hangup')){hangups++;return {ok:true}}const n=++providerCalls;return {ok:true,headers:{get:()=>'/v1/realtime/calls/rtc_test'+n},text:async()=> 'synthetic-sdp'}};
  const voice=new VoiceService(loadConfig(betaEnv),{isAvailable:()=>true});
  try {
    assert.equal(voice.authorizeBeta('wrong'),null);
    const owners=Array.from({length:5},()=>voice.authorizeBeta(betaEnv.VOICE_BETA_ACCESS_CODE));
    assert.equal(new Set(owners).size,5);assert.ok(owners.every(x=>voice.acceptsToken(x,true)));
    const sessions=await Promise.all(owners.map(owner=>voice.start('v=0',undefined,owner)));
    assert.equal(new Set(sessions.map(x=>x.id)).size,5);assert.equal(providerCalls,5);
    await assert.rejects(voice.start('v=0',undefined,owners[0]),/limit/);assert.equal(providerCalls,5);
    assert.equal(voice.status(sessions[0].id,owners[1]),null);
    await voice.stop(sessions[0].id,undefined,owners[1]);assert.equal(voice.active.size,5);
    sockets[0].emit('close');await new Promise(r=>setImmediate(r));
    assert.equal(voice.active.size,4);assert.equal(hangups,1);assert.equal(voice.status(sessions[1].id,owners[1]).state,'connected');
    for(const session of sessions.slice(1)) await voice.stop(session.id);
    assert.equal(voice.active.size,0);assert.equal(hangups,5);
  } finally {voice.onModuleDestroy();Module._load=oldLoad;global.fetch=oldFetch;if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;}
});

test('beta origin and access code are checked server-side before a grant is issued', () => {
  const { VoiceController }=require('../dist/voice.controller');const { VoiceService }=require('../dist/voice.service');
  const oldKey=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='synthetic-only';
  const config=loadConfig(betaEnv),service=new VoiceService(config,{}),controller=new VoiceController(service,config);
  const res=()=>({code:200,body:null,headers:{},set(k,v){this.headers[k]=v;return this},status(n){this.code=n;return this},send(v){this.body=v;return this},type(){return this},json(v){this.body=v;return this}});
  try {
    const goodPage=res();controller.page({headers:{host:'api.example.test'},query:{parent_origin:'https://beta.example.test'}},goodPage);assert.equal(goodPage.code,200);assert.match(goodPage.headers['Content-Security-Policy'],/frame-ancestors https:\/\/beta\.example\.test/);assert.doesNotMatch(goodPage.body,/synthetic-access-code-for-test-only/);
    const badPage=res();controller.page({headers:{host:'api.example.test'},query:{parent_origin:'https://other.example.test'}},badPage);assert.equal(badPage.code,403);
    const req={headers:{host:'api.example.test',origin:'https://api.example.test'}};
    const bad=res();controller.authorize(req,{accessCode:'wrong'},bad);assert.equal(bad.code,403);
    const wrongOrigin=res();controller.authorize({headers:{host:'api.example.test',origin:'https://other.example.test'}},{accessCode:betaEnv.VOICE_BETA_ACCESS_CODE},wrongOrigin);assert.equal(wrongOrigin.code,403);
    const good=res();controller.authorize(req,{accessCode:betaEnv.VOICE_BETA_ACCESS_CODE},good);assert.equal(good.code,200);assert.ok(service.acceptsToken(good.body.token,true));assert.equal(good.headers['Cache-Control'],'no-store');
  } finally {if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;}
});
