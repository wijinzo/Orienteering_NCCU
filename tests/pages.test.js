import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {buildPages} from '../tools/build-pages.mjs';
import {checkpointFromQr} from '../public/checkpoint-utils.js';
import {checkpointFromLocation} from '../public/routing.js';
import {createApi} from '../public/progress.js';
import {startTestServer} from './helpers.js';

test('Pages build resolves project-prefixed modules, CSS and assets; publishes no backend or private files',async()=>{
 const {outputDir,basePath}=await buildPages();assert.equal(basePath,'/Orienteering_NCCU/');
 const html=await readFile(join(outputDir,'index.html'),'utf8');
 assert.ok(html.includes('src="/Orienteering_NCCU/config.js"'));assert.ok(!html.includes('jsqr.js'));
 for(const match of html.matchAll(/(?:src|href)="(\/[^\"]+)"/g)){assert.ok(match[1].startsWith(basePath));await stat(join(outputDir,decodeURIComponent(match[1].slice(basePath.length))));}
 const config=await readFile(join(outputDir,'config.js'),'utf8');assert.ok(config.includes('https://orienteering-nccu.onrender.com'));assert.ok(!/KEY|SECRET|INVITE/.test(config));
 const files=await readdir(outputDir);for(const excluded of ['server','supabase','docs','tests','.env','.local'])assert.ok(!files.includes(excluded));
 for(const file of files.filter(name=>/\.(js|css)$/.test(name)))assert.ok(!(await readFile(join(outputDir,file),'utf8')).includes("'/assets/"),file+' must use project asset paths');
 assert.ok((await stat(join(outputDir,'assets/music/credits.m4a'))).size>0);assert.ok((await stat(join(outputDir,'assets/course.jpg'))).size>0);
 for(const n of [1,3,5])await assert.rejects(stat(join(outputDir,'assets','milestone-'+n+'.wav')),{code:'ENOENT'});
 await assert.rejects(buildPages({outputDir:join(outputDir,'..')}),/Only the generated/);
});
test('QR parsing accepts Pages query routes and old root routes, rejecting other projects and duplicates',()=>{
 const origin='https://wijinzo.github.io',base='/Orienteering_NCCU/';
 assert.deepEqual(checkpointFromQr(origin+base+'?checkpoint=11&code=ABCDEFGH',origin,base),{checkpoint:11,code:'ABCDEFGH'});
 assert.deepEqual(checkpointFromQr('https://api.test/checkpoint/1?code=ABCDEFGH','https://api.test'),{checkpoint:1,code:'ABCDEFGH'});
 for(const path of ['/Other/?checkpoint=1','/Orienteering_NCCU/?checkpoint=1&checkpoint=2','/Orienteering_NCCU/?checkpoint=14','/Orienteering_NCCU/?checkpoint=1&other=x','/Orienteering_NCCU/checkpoint/2?checkpoint=1'])assert.equal(checkpointFromQr(origin+path,origin,base),null,path);
 assert.equal(checkpointFromLocation({href:origin+base+'?checkpoint=13'},base),13);assert.equal(checkpointFromLocation({href:'https://api.test/checkpoint/1'},'/'),1);
});
test('frontend calls configured Render API with bearer identity; same-origin fallback remains',async t=>{
 const before=Object.getOwnPropertyDescriptor(globalThis,'APP_CONFIG');t.after(()=>{if(before)Object.defineProperty(globalThis,'APP_CONFIG',before);else delete globalThis.APP_CONFIG;});
 Object.defineProperty(globalThis,'APP_CONFIG',{configurable:true,writable:true,value:{API_BASE_URL:'https://api.test/'}});
 const calls=[],api=createApi(()=> 'test-token',async(url,options)=>{calls.push({url,options});return new Response('{"ok":true}',{status:200});},()=>()=>{});
 await api('/api/me');assert.equal(calls[0].url,'https://api.test/api/me');assert.equal(calls[0].options.headers.Authorization,'Bearer test-token');
 globalThis.APP_CONFIG={API_BASE_URL:''};await api('/api/me');assert.equal(calls[1].url,'/api/me');
});
test('CORS preflight allows only configured frontend origins; auth still required',async t=>{
 const {url,repository}=await startTestServer(t,{frontendOrigins:['https://wijinzo.github.io']});
 const allowed=await fetch(url+'/api/progress',{method:'OPTIONS',headers:{Origin:'https://wijinzo.github.io','Access-Control-Request-Method':'PUT','Access-Control-Request-Headers':'authorization,content-type'}});
 assert.equal(allowed.status,204);assert.equal(allowed.headers.get('access-control-allow-origin'),'https://wijinzo.github.io');assert.ok(allowed.headers.get('access-control-allow-headers').includes('Authorization'));assert.equal(repository.stats.login,0);
 const denied=await fetch(url+'/api/progress',{method:'OPTIONS',headers:{Origin:'https://unrelated.test'}});assert.equal(denied.status,403);assert.equal(denied.headers.get('access-control-allow-origin'),null);
 const auth=await fetch(url+'/api/me',{headers:{Origin:'https://wijinzo.github.io'}});assert.equal(auth.status,401);assert.equal(auth.headers.get('access-control-allow-origin'),'https://wijinzo.github.io');
});
