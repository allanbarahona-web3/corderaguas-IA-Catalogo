const test = require('node:test');
const assert = require('node:assert/strict');
const { TechnicalSheetController } = require('../dist/technical-sheet.controller');

test('only approved catalog sheets receive short-lived inline or download redirects', async () => {
  const keys = ['DO_SPACES_REGION','DO_SPACES_BUCKET','DO_SPACES_ACCESS_KEY_ID','DO_SPACES_SECRET_ACCESS_KEY','DO_SPACES_PREFIX','DO_SPACES_ENDPOINT'];
  const saved = Object.fromEntries(keys.map(k => [k,process.env[k]]));
  Object.assign(process.env, { DO_SPACES_REGION:'test-region', DO_SPACES_BUCKET:'synthetic-bucket', DO_SPACES_ACCESS_KEY_ID:'synthetic-key', DO_SPACES_SECRET_ACCESS_KEY:'synthetic-secret', DO_SPACES_PREFIX:'fichas-tecnicas/' }); delete process.env.DO_SPACES_ENDPOINT;
  const controller = new TechnicalSheetController();
  const make = () => ({headers:{},code:200,set(k,v){this.headers[k]=v;return this},status(n){this.code=n;return this},end(){return this},redirect(code,url){this.code=code;this.url=url;return this}});
  try {
    for (const [query,expected] of [[undefined,'inline'],['1','attachment']]) {
      const res=make(); await controller.get('apator-ultrimis.pdf',query,res);assert.equal(res.code,302);assert.equal(res.headers['Cache-Control'],'no-store');
      const url=new URL(res.url);assert.equal(url.searchParams.get('response-content-type'),'application/pdf');assert.equal(url.searchParams.get('response-content-disposition'),`${expected}; filename="apator-ultrimis.pdf"`);assert.equal(url.searchParams.get('X-Amz-Expires'),'60');
    }
    for(const name of ['not-in-catalog.pdf','../apator-ultrimis.pdf','APATOR-ULTRIMIS.pdf']){const res=make();await controller.get(name,undefined,res);assert.equal(res.code,404);assert.equal(res.url,undefined)}
    const invalid=make();await controller.get('apator-ultrimis.pdf','other',invalid);assert.equal(invalid.code,400);
    delete process.env.DO_SPACES_SECRET_ACCESS_KEY;const missing=make();await controller.get('apator-ultrimis.pdf',undefined,missing);assert.equal(missing.code,503);
  } finally {for(const k of keys)if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}
});
