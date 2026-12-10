const test=require('node:test');const assert=require('node:assert/strict');const handler=require('../../../api/technical-sheet/[filename].js');
test('web-host routing keeps the filename and download flag and never follows the signed redirect',async()=>{
 const oldFetch=global.fetch,oldOrigin=process.env.PUBLIC_API_URL;let requested;
 process.env.PUBLIC_API_URL='https://api.example.test';global.fetch=async(url,options)=>{requested={url:String(url),options};return {status:302,headers:{get:()=> 'https://storage.example.test/synthetic'}}};
 const res={headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.code=n;return this},end(){}};
 try{await handler({method:'GET',query:{filename:'apator-ultrimis.pdf',download:'1'}},res);assert.equal(res.code,302);assert.equal(res.headers['Cache-Control'],'no-store');assert.equal(requested.url,'https://api.example.test/fichas-tecnicas/apator-ultrimis.pdf?download=1');assert.equal(requested.options.redirect,'manual');
 const invalid={...res,headers:{}};await handler({method:'GET',query:{filename:'../file.pdf'}},invalid);assert.equal(invalid.code,404);
 }finally{global.fetch=oldFetch;if(oldOrigin===undefined)delete process.env.PUBLIC_API_URL;else process.env.PUBLIC_API_URL=oldOrigin}
});
