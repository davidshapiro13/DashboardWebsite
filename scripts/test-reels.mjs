import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from '../standalone/index.js';
import {parseCsv,csvLine,toReelEntries} from '../src/reelsData.js';
const sqlite=new DatabaseSync(':memory:');
const DB={prepare(sql){const stmt=sqlite.prepare(sql);let args=[];return{bind(...v){args=v;return this},first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>({meta:{changes:Number(stmt.run(...args).changes)}})}},batch:async stmts=>Promise.all(stmts.map(s=>s.run()))};
const header='video_file,caption,hashtags,post_to_tiktok,post_to_instagram,post_to_facebook,post_to_youtube,scheduled_at,status,notes,tiktok_caption,instagram_caption,facebook_caption,zernio_media_url,zernio_profile_id,facebook_page_id,youtube_title,youtube_description,youtube_privacy';
let csv=header+'\r\n';let sha='first';let puts=0,conflict=true;
const files=new Map(),parts=new Map();
const bucket={async createMultipartUpload(key){parts.set(key,new Map());return {uploadId:'upload-test'}},resumeMultipartUpload(key){return {async uploadPart(part,body){parts.get(key).set(part,body.byteLength);return {etag:'etag-'+part}},async complete(list){assert.equal(list.length,parts.get(key).size);const size=[...parts.get(key).values()].reduce((a,b)=>a+b,0);const result={size};files.set(key,result);return result}}},async head(key){return files.get(key)||null}};
const env={DB,DASHBOARD_PASSWORD:'test-password-only',RESEARCH_API_KEY:'test-research-key-000000000000000000000000000000000000000000',REELS_MEDIA:bucket,REELS_GITHUB_TOKEN:'test-repo-token',REELS_PUBLIC_BASE_URL:'https://test.r2.dev'};
globalThis.fetch=async(url,options={})=>{
 assert.ok(String(url).startsWith('https://api.github.com/repos/davidshapiro13/AutomatedContentUpload/contents/'));
 if(options.method==='PUT'){
  assert.equal(options.headers.Authorization,'Bearer test-repo-token');
  const body=JSON.parse(options.body);assert.equal(body.sha,sha);assert.equal(body.branch,'main');
  if(conflict){conflict=false;return new Response('{}',{status:409})}
  csv=Buffer.from(body.content,'base64').toString('utf8');sha='next-'+(++puts);return new Response('{}');
 }
 return Response.json({sha,content:Buffer.from(String(url).includes('post_state.json')?'{"posts":{}}':csv).toString('base64')});
};
const base='https://backend.example.invalid',origin='https://dashboard.davidsshapiro.com';
const call=(path,{method='GET',token='',body,binary=false}={})=>worker.fetch(new Request(base+path,{method,headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':binary?'application/octet-stream':'application/json'})},body:body===undefined?undefined:binary?body:JSON.stringify(body)}),env);
assert.equal((await call('/api/reels')).status,401);
assert.equal((await call('/api/reels',{token:env.RESEARCH_API_KEY})).status,403);
const login=await call('/api/login',{method:'POST',body:{password:env.DASHBOARD_PASSWORD}});const {token}=await login.json();
const opts={token,method:'POST'};
const chunk=8*1024*1024,size=chunk+19;
assert.equal((await call('/api/reels/uploads',{...opts,body:{filename:'bad.exe',size}})).status,400);
const start=await call('/api/reels/uploads',{...opts,body:{filename:'Phone video.mov',size}});assert.equal(start.status,201);
const {id,chunkSize}=await start.json();assert.equal(chunkSize,chunk);
assert.equal((await call('/api/reels/uploads/'+id+'/complete',{...opts,body:{}})).status,409);
const put=(n,body)=>call('/api/reels/uploads/'+id+'/parts/'+n,{token,method:'PUT',body,binary:true});
assert.equal((await put(1,new Uint8Array(20))).status,413);
assert.equal((await put(1,new Uint8Array(chunk))).status,200);
assert.equal((await put(2,new Uint8Array(19))).status,200);
assert.equal((await call('/api/reels/uploads/'+id+'/complete',{...opts,body:{}})).status,200);
const form={uploadId:id,caption:'A quote "and a comma,"\nwith a new line 🌎',hashtags:'#travel',scheduledAt:new Date(Date.now()+86400000).toISOString(),platforms:['instagram','youtube'],youtubeTitle:'Test upload'};
assert.equal((await call('/api/reels/schedule',{...opts,body:form})).status,200);assert.equal(puts,1);
assert.equal((await call('/api/reels/schedule',{...opts,body:form})).status,200);assert.equal(puts,1);
const rows=parseCsv(csv).rows;assert.equal(rows.length,1);assert.equal(rows[0].caption,form.caption);assert.equal(rows[0].post_to_tiktok,'false');assert.match(rows[0].zernio_media_url,/https:\/\/test\.r2\.dev\/reels\//);
const listed=await (await call('/api/reels',{token})).json();assert.equal(listed.ready,true);assert.equal(listed.entries.length,1);assert.equal(listed.entries[0].platforms.length,2);
assert.equal((await call('/api/reels/edit',{...opts,body:{id:listed.entries[0].id,hold:true}})).status,200);assert.equal(parseCsv(csv).rows[0].status,'hold');
assert.equal((await call('/api/reels/edit',{...opts,body:{...form,id:listed.entries[0].id,uploadId:undefined,caption:'Rescheduled'}})).status,200);
assert.equal(parseCsv(csv).rows[0].caption,'Rescheduled');assert.equal(parseCsv(csv).rows[0].status,'ready');
const normalized=toReelEntries(rows,{posts:{[listed.entries[0].id]:{platforms:{instagram:{success:false,pending:true},youtube:{success:true,external_url:'https://www.youtube.com/watch?v=example'}}}}});
assert.equal(normalized[0].platforms[0].status,'pending');assert.equal(normalized[0].platforms[1].status,'published');
console.log('Reels owner-only auth, chunk validation, multipart completion, GitHub conflict and idempotency, CSV captions, edit/hold and status tests passed.');
const {checkReelsSchedule}=await import('../standalone/reels.js');
const oldFetch=globalThis.fetch;
let dispatches=0,runActive=false;
globalThis.fetch=async(url,options={})=>{
 if(String(url).includes('/actions/workflows/')){
  if(String(url).endsWith('/dispatches')){dispatches++;assert.equal(options.method,'POST');return new Response(null,{status:204})}
  return Response.json({workflow_runs:runActive?[{status:'in_progress'}]:[]});
 }
 return oldFetch(url,options);
};
let legacy=parseCsv(csv).rows[0];
assert.equal((await checkReelsSchedule(env)).status,'idle');
legacy.notes='native-schedule-v1';csv=header+'\r\n'+csvLine(parseCsv(header+'\r\n').header,legacy)+'\r\n';
assert.equal((await call('/api/reels/edit',{...opts,body:{id:legacy.video_file+'|'+legacy.scheduled_at,hold:true}})).status,409);
assert.equal((await checkReelsSchedule(env)).status,'dispatched');
assert.equal(dispatches,1);
runActive=true;assert.equal((await checkReelsSchedule(env)).status,'already-running');assert.equal(dispatches,1);
console.log('Advance scheduling lock and backup dispatch tests passed.');
