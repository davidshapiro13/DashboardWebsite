import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {dailyCloudApi,cloudRenderedVideo,reserveLegacyVideo,releaseLegacyVideo} from '../standalone/daily-video-cloud.js';
const db=new DatabaseSync(':memory:');
const DB={prepare(sql){const st=db.prepare(sql);function wrap(args=[]){return {bind(...a){return wrap(a)},async run(){const r=st.run(...args);return {meta:{changes:Number(r.changes)}}},async first(){return st.get(...args)||null},async all(){return {results:st.all(...args)}}}}return wrap()},async batch(items){return Promise.all(items.map(x=>x.run()))}};
const objects=new Map(),uploads=new Map();
const R2={
 async createMultipartUpload(key){const uploadId=crypto.randomUUID();uploads.set(uploadId,{key,parts:new Map()});return {uploadId,abort:async()=>uploads.delete(uploadId)}},
 resumeMultipartUpload(key,id){const u=uploads.get(id);return {async uploadPart(partNumber,body){assert.ok(u);const etag='part-'+partNumber;u.parts.set(partNumber,{etag,body:Buffer.from(body)});return {partNumber,etag}},async complete(parts){assert.ok(u);const chunks=parts.map(p=>{assert.equal(u.parts.get(p.partNumber).etag,p.etag);return u.parts.get(p.partNumber).body});objects.set(key,Buffer.concat(chunks));uploads.delete(id)},async abort(){uploads.delete(id)}}},
 async head(k){const b=objects.get(k);return b?{size:b.length}:null},
 async put(k,b){objects.set(k,Buffer.from(b))},
 async get(k){const b=objects.get(k);return b?{size:b.length,body:new Blob([b]).stream(),arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}:null},
 async delete(keys){for(const k of Array.isArray(keys)?keys:[keys])objects.delete(k)}
};
const env={DB,DAILY_VIDEO_ARCHIVE:R2,DAILY_VIDEO_STORAGE_CAP_BYTES:String(100*1024*1024),DAILY_VIDEO_RENDER_SECRET:'stub',DAILY_VIDEO_RENDER_GITHUB_TOKEN:'stub'};
const root='/api/daily-video/cloud';
async function call(path,method='GET',data,render=false,more={}){let body=data,headers={...more};if(data&&!(data instanceof Uint8Array)){body=JSON.stringify(data);headers['Content-Type']='application/json'}return dailyCloudApi(new Request('https://example.test'+root+path,{method,headers,body}),env,render)}
let dispatch=0;globalThis.fetch=async(url,options)=>{assert.ok(url.endsWith('/dispatches'));const input=JSON.parse(options.body);assert.equal(input.ref,'main');assert.deepEqual(Object.keys(input.inputs),['job_id']);dispatch++;return new Response(null,{status:204})};
const id=crypto.randomUUID(),other=crypto.randomUUID(),lease=crypto.randomUUID();
let response=await call('');assert.equal(response.status,200);assert.equal((await response.json()).used,0);
const bytes=8*1024*1024+100;
response=await call('/begin','POST',{id,size:bytes,mime:'video/quicktime',filename:'test.mov'});assert.equal(response.status,200);assert.equal((await response.json()).draft.state,'uploading');
response=await call('/begin','POST',{id:other,size:bytes,mime:'video/quicktime',filename:'test.mov'});assert.equal(response.status,409);
response=await call('/'+id+'/part/1','PUT',new Uint8Array(8*1024*1024),false,{'Content-Type':'application/octet-stream'});assert.equal(response.status,200);
response=await call('/'+id+'/complete','POST',{});assert.equal(response.status,409);
response=await call('/'+id+'/part/2','PUT',new Uint8Array(100),false,{'Content-Type':'application/octet-stream'});assert.equal(response.status,200);
response=await call('/'+id+'/complete','POST',{});assert.equal(response.status,200);assert.equal((await response.json()).draft.state,'saved');assert.equal(objects.get('daily-video-originals/'+id).length,bytes);
response=await call('/'+id+'/queue','POST',{overlay:'Private caption'});assert.equal(response.status,200);assert.equal(dispatch,1);
response=await call('/'+id+'/claim','POST',{run:lease});assert.equal(response.status,404);
response=await call('/'+id+'/claim','POST',{run:lease},true);assert.equal(response.status,200);assert.equal((await response.json()).overlay,'Private caption');
response=await call('/'+id+'/original','GET',undefined,true,{'X-Render-Run':'wrong'});assert.equal(response.status,409);
response=await call('/'+id+'/original','GET',undefined,true,{'X-Render-Run':lease});assert.equal(response.status,200);assert.equal((await response.arrayBuffer()).byteLength,bytes);
response=await call('/'+id+'/failed','POST',{},true,{'X-Render-Run':lease});assert.equal(response.status,200);
response=await call('/'+id+'/queue','POST',{overlay:'Retry'});assert.equal(response.status,200);assert.equal(dispatch,2);
const lease2=crypto.randomUUID();response=await call('/'+id+'/claim','POST',{run:lease2},true);assert.equal(response.status,200);
response=await call('/'+id+'/result','PUT',new Uint8Array(1000),true,{'X-Render-Run':lease2,'Content-Type':'video/mp4','Content-Length':'1000'});assert.equal(response.status,200);
const video=await cloudRenderedVideo(env,id);assert.equal(video.type,'video/mp4');assert.equal(video.size,1000);
response=await call('/'+id+'/preview');assert.equal(response.status,200);
response=await call('/'+id+'/delete','POST',{confirmDownloaded:false});assert.equal(response.status,400);
response=await call('/'+id+'/delete','POST',{confirmDownloaded:true});assert.equal(response.status,200);
response=await call('');assert.equal((await response.json()).used,0);assert.equal(objects.size,0);
await reserveLegacyVideo(env,other,1000);response=await call('');assert.equal((await response.json()).used,1000);await releaseLegacyVideo(env,other);
console.log('Cloud draft upload, storage cap, private rendering, retry, archive, and explicit removal passed.');
