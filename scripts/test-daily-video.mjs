import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from '../standalone/index.js';
const db=new DatabaseSync(':memory:');
const DB={prepare(sql){const stmt=db.prepare(sql);let args=[];return{bind(...v){args=v;return this},first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>({meta:{changes:Number(stmt.run(...args).changes)}})}},batch:async st=>Promise.all(st.map(x=>x.run()))};
const config={profileId:'private-profile',instagram:'new-ig',tiktok:'new-tt'};
const env={DB,DASHBOARD_PASSWORD:'password-for-tests',RESEARCH_API_KEY:'research-key-000000000000000000000000000000000',DAILY_VIDEO_ZERNIO_KEY:'separate-test-key'};
let posts=0,upload=0,stale=false;
const accounts=['instagram','tiktok'].map(p=>({platform:p,id:config[p],profileId:config.profileId,username:'test-'+p,isActive:true}));
globalThis.fetch=async (url,opts={})=>{
 if(url==='https://zernio.com/api/v1/accounts'){assert.equal(opts.headers.Authorization,'Bearer separate-test-key');return Response.json({accounts:stale?accounts.filter(x=>x.platform!=='instagram').concat({platform:'instagram',id:'old-ig',profileId:'old-profile'}):accounts})}
 if(url==='https://api.zernio.com/v2/media/uploads')return Response.json({id:'upload123',uploadUrl:'https://upload.example.invalid/secret'});
 if(url==='https://upload.example.invalid/secret'){upload++;assert.equal(opts.headers['Content-Type'],'video/mp4');return new Response('')}
 if(url.endsWith('/uploads/upload123/complete'))return Response.json({url:'https://media.example.invalid/random-video.mp4'});
 if(url==='https://api.zernio.com/v2/posts'){posts++;const b=JSON.parse(opts.body);assert.ok(b.publishNow);assert.deepEqual(b.platforms.map(x=>x.accountId),['new-ig','new-tt']);assert.equal(b.platforms[1].platformOptions.expressConsentGiven,true);assert.ok(opts.headers['Idempotency-Key']);return Response.json({id:'post1',platforms:b.platforms.map(p=>({platform:p.platform,status:'pending'}))},{status:202})}
 if(url==='https://api.zernio.com/v2/posts/post1')return Response.json({id:'post1',platforms:accounts.map(p=>({platform:p.platform,status:'published',platformPostUrl:'https://example.invalid/'+p.platform}))});
 throw Error('Unexpected external request '+url)
};
const origin='https://dashboard.davidsshapiro.com';
const call=(path,token='',body)=>worker.fetch(new Request('https://backend.example.invalid'+path,{method:body?'POST':'GET',headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{}),...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined}),env);
assert.equal((await call('/api/daily-video')).status,401);
assert.equal((await call('/api/daily-video',env.RESEARCH_API_KEY)).status,403);
const {token}=await (await call('/api/login','',{password:env.DASHBOARD_PASSWORD})).json();
const pending=await (await call('/api/daily-video',token)).json();assert.equal(pending.ready,false);assert.equal(pending.pendingAccounts.length,2);
assert.equal((await call('/api/daily-video/confirm-accounts',env.RESEARCH_API_KEY,{confirm:true,accounts:pending.pendingAccounts})).status,403);
assert.equal((await call('/api/daily-video/confirm-accounts',token,{confirm:true,accounts:[]})).status,409);
assert.equal((await call('/api/daily-video/confirm-accounts',token,{confirm:true,accounts:pending.pendingAccounts})).status,200);
assert.equal((await call('/api/daily-video/confirm-accounts',token,{confirm:true,accounts:pending.pendingAccounts})).status,409);
const d=await (await call('/api/daily-video',token)).json();assert.equal(d.ready,true);assert.equal(d.accounts.length,2);assert.equal(d.history.length,0);
const form=(id,targets=d.accounts,consent='yes')=>{const f=new FormData();f.set('id',id);f.set('title','test');f.set('caption','private draft');f.set('video',new Blob(['mock'],{type:'video/mp4'}),'test.mp4');f.set('consent',consent);f.set('targets',JSON.stringify(targets));return f}
const id=crypto.randomUUID();
assert.equal((await call('/api/daily-video/publish',env.RESEARCH_API_KEY,form(id))).status,403);
assert.equal((await call('/api/daily-video/publish',token,form(id,[]))).status,409);
assert.equal((await call('/api/daily-video/publish',token,form(id,d.accounts,'no'))).status,400);
stale=true;assert.equal((await call('/api/daily-video/publish',token,form(id))).status,409);assert.equal(posts,0);assert.equal(upload,0);stale=false;
assert.equal((await call('/api/daily-video/publish',token,form(id))).status,200);assert.equal(posts,1);
assert.equal((await call('/api/daily-video/publish',token,form(id))).status,409);assert.equal(posts,1);
const h=await (await call('/api/daily-video',token)).json();assert.equal(h.history[0].status,'published');assert.equal(h.history[0].results.length,2);assert.equal(h.history[0].external_id,undefined);
console.log('Daily video owner auth, strict dedicated routing, consent, duplicate protection, and publication status passed.');
