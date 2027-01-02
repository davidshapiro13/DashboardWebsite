import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from '../standalone/index.js';
const db=new DatabaseSync(':memory:');
const DB={prepare(sql){const stmt=db.prepare(sql);let args=[];return{bind(...v){args=v;return this},first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>({meta:{changes:Number(stmt.run(...args).changes)}})}},batch:async st=>Promise.all(st.map(x=>x.run()))};
const config={profileId:'private-profile',instagram:'new-ig',tiktok:'new-tt'};
const env={DB,DASHBOARD_PASSWORD:'password-for-tests',RESEARCH_API_KEY:'research-key-000000000000000000000000000000000',DAILY_VIDEO_ZERNIO_KEY:'separate-test-key'};
const archiveObjects=new Map();let archiveFail=false;
env.DAILY_VIDEO_ARCHIVE={put:async(key,video)=>{if(archiveFail)throw Error('storage failure');archiveObjects.set(key,video);return {}},head:async key=>archiveObjects.has(key)?{size:archiveObjects.get(key).size}:null,get:async key=>archiveObjects.has(key)?{body:archiveObjects.get(key).stream(),size:archiveObjects.get(key).size}:null};
let posts=0,upload=0,stale=false;
const ytChannel='UC'+'a'.repeat(22),oldChannel='UC'+'b'.repeat(22),ytVideo='a1234567890';let ytWrong=false,ytUploads=0,ytFail=false;
const accounts=['instagram','tiktok'].map(p=>({platform:p,id:config[p],profileId:config.profileId,username:'test-'+p,isActive:true}));
globalThis.fetch=async (url,opts={})=>{
 if(url==='https://oauth2.googleapis.com/token'){assert.equal(opts.body.get('client_id'),'new-client');assert.equal(opts.body.get('client_secret'),'new-secret');assert.equal(opts.body.get('refresh_token'),'new-refresh');return Response.json({access_token:'new-access'})}
 if(url==='https://www.googleapis.com/youtube/v3/channels?part=id,snippet&mine=true'){assert.equal(opts.headers.Authorization,'Bearer new-access');return Response.json({items:[{id:ytWrong?oldChannel:ytChannel,snippet:{title:'New channel',customUrl:'@newchannel'}}]})}
 if(url==='https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status'){assert.equal(opts.headers.Authorization,'Bearer new-access');const payload=JSON.parse(opts.body);assert.equal(payload.status.privacyStatus,'public');assert.equal(payload.status.selfDeclaredMadeForKids,false);return new Response(null,{headers:{Location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=mock'}})}
 if(url==='https://www.googleapis.com/upload/youtube/v3/videos?upload_id=mock'){ytUploads++;assert.equal(opts.method,'PUT');assert.equal(opts.headers.Authorization,'Bearer new-access');return ytFail?new Response('',{status:503}):Response.json({id:ytVideo,snippet:{channelId:ytChannel},status:{uploadStatus:'uploaded',privacyStatus:'public'}})}
 if(url==='https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id='+ytVideo){return Response.json({items:[{id:ytVideo,snippet:{channelId:ytChannel},status:{uploadStatus:'processed',privacyStatus:'public'}}]})}
 if(url==='https://zernio.com/api/v1/accounts'){assert.equal(opts.headers.Authorization,'Bearer separate-test-key');return Response.json({accounts:stale?accounts.filter(x=>x.platform!=='instagram').concat({platform:'instagram',id:'old-ig',profileId:'old-profile'}):accounts})}
 if(url==='https://api.zernio.com/v2/media/uploads'){assert.ok(archiveObjects.size>0);return Response.json({id:'upload123',uploadUrl:'https://upload.example.invalid/secret'});}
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
Object.assign(env,{DAILY_VIDEO_YOUTUBE_CLIENT_ID:'new-client',DAILY_VIDEO_YOUTUBE_CLIENT_SECRET:'new-secret',DAILY_VIDEO_YOUTUBE_REFRESH_TOKEN:'new-refresh',YOUTUBE_REFRESH_TOKEN:'old-forbidden-token'});
const yp=await (await call('/api/daily-video',token)).json();assert.equal(yp.ready,false);assert.equal(yp.pendingYouTube.accountId,ytChannel);
assert.equal((await call('/api/daily-video/confirm-youtube',env.RESEARCH_API_KEY,{confirm:true,account:yp.pendingYouTube})).status,403);
assert.equal((await call('/api/daily-video/confirm-youtube',token,{confirm:true,account:{...yp.pendingYouTube,accountId:oldChannel}})).status,409);
assert.equal((await call('/api/daily-video/confirm-youtube',token,{confirm:true,account:yp.pendingYouTube})).status,200);
const ready=await (await call('/api/daily-video',token)).json();assert.equal(ready.ready,true);assert.equal(ready.accounts.length,3);
const f3=id=>{const f=form(id,ready.accounts);f.set('madeForKids','no');return f};
const id3=crypto.randomUUID();
assert.equal((await call('/api/daily-video/publish',token,form(id3,ready.accounts))).status,400);
ytWrong=true;assert.ok((await call('/api/daily-video/publish',token,f3(id3))).status>=400);assert.equal(posts,1);assert.equal(ytUploads,0);ytWrong=false;
assert.equal((await call('/api/daily-video/publish',token,f3(id3))).status,200);assert.equal(posts,2);assert.equal(ytUploads,1);
assert.equal((await call('/api/daily-video/publish',token,f3(id3))).status,409);assert.equal(ytUploads,1);
let h3=await (await call('/api/daily-video',token)).json();assert.equal(h3.history.find(r=>r.id===id3).status,'published');assert.equal(h3.history.find(r=>r.id===id3).results.length,3);assert.equal(h3.history.find(r=>r.id===id).results.length,2);
ytFail=true;const id4=crypto.randomUUID();const partial=await (await call('/api/daily-video/publish',token,f3(id4))).json();assert.equal(partial.status,'partial');assert.equal(posts,3);assert.equal(ytUploads,2);
h3=await (await call('/api/daily-video',token)).json();assert.equal(h3.history.find(r=>r.id===id4).status,'needs review');assert.equal(h3.history.find(r=>r.id===id4).results.find(r=>r.platform==='youtube').status,'needs review');
assert.ok(h3.archive.find(a=>a.id===id4));assert.equal(h3.archive.length,3);
assert.equal((await call('/api/daily-video/archive/'+id3)).status,401);
assert.equal((await call('/api/daily-video/archive/'+id3,env.RESEARCH_API_KEY)).status,403);
const download=await call('/api/daily-video/archive/'+id3,token);assert.equal(download.status,200);assert.equal(await download.text(),'mock');assert.ok(download.headers.get('Content-Disposition').includes('.mp4'));
archiveFail=true;const id5=crypto.randomUUID();assert.equal((await call('/api/daily-video/publish',token,f3(id5))).status,503);assert.equal(posts,3);assert.equal(ytUploads,2);
console.log('Daily video owner auth, strict dedicated routing, consent, duplicate protection, and publication status passed.');
