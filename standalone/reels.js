import {parseCsv,csvLine,rowId,toReelEntries} from '../src/reelsData.js';
const repo='davidshapiro13/AutomatedContentUpload';
const manifestPath='manifests/manifest.csv',statePath='state/post_state.json';
const CHUNK=8*1024*1024,MAX=1024*1024*1024;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
class ClientError extends Error{constructor(message,status=400){super(message);this.status=status}}
const requireValue=(condition,message,status=400)=>{if(!condition)throw new ClientError(message,status)};
const decode=s=>new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0)));
function encode(s){const bytes=new TextEncoder().encode(s);let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(binary)}
function isReady(env){try{return !!env.REELS_MEDIA&&!!env.REELS_GITHUB_TOKEN&&new URL(env.REELS_PUBLIC_BASE_URL).protocol==='https:'}catch{return false}}
async function github(env,path,options={}){
 const headers={'Accept':'application/vnd.github+json','User-Agent':'DavidDashboard-Reels','X-GitHub-Api-Version':'2022-11-28'};
 if(env.REELS_GITHUB_TOKEN)headers.Authorization='Bearer '+env.REELS_GITHUB_TOKEN;
 if(options.body)headers['Content-Type']='application/json';
 return fetch('https://api.github.com/repos/'+repo+'/'+path,{...options,headers});
}
async function readFile(env,path){
 const r=await github(env,'contents/'+path+'?ref=main');if(!r.ok)throw new ClientError('Could not read the reels repository.',503);
 const d=await r.json();return {sha:d.sha,text:decode(d.content)}
}
async function manifest(env){const m=await readFile(env,manifestPath);return {...m,...parseCsv(m.text)}}
async function updateManifest(env,change){
 for(let attempt=0;attempt<4;attempt++){
  const m=await manifest(env),result=change(m);if(!result.changed)return result;
  const resp=await github(env,'contents/'+manifestPath,{method:'PUT',body:JSON.stringify({message:result.message,branch:'main',sha:m.sha,content:encode(result.text)})});
  if(resp.ok)return result;
  if(resp.status!==409&&resp.status!==422)throw new ClientError('GitHub rejected the manifest update. Check the dashboard Worker token.',503);
 }
 throw new ClientError('Another upload or publisher run changed the queue. Please try again.',409)
}
async function init(env){
 await env.DB.batch([
 env.DB.prepare('CREATE TABLE IF NOT EXISTS reel_uploads (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, upload_id TEXT NOT NULL, filename TEXT NOT NULL, size INTEGER NOT NULL, uploaded INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)'),
 env.DB.prepare('CREATE TABLE IF NOT EXISTS reel_parts (id TEXT NOT NULL, part INTEGER NOT NULL, etag TEXT NOT NULL, size INTEGER NOT NULL, PRIMARY KEY(id,part))')]);
}
const getUpload=(env,id)=>env.DB.prepare('SELECT * FROM reel_uploads WHERE id=?').bind(id).first();
const fileName=(name)=>String(name||'').split(/[\\/]/).pop().replace(/[^a-zA-Z0-9 ._-]/g,'_').slice(0,150);
const publicUrl=(env,key)=>env.REELS_PUBLIC_BASE_URL.replace(/\/$/,'')+'/'+key.split('/').map(encodeURIComponent).join('/');
const now=()=>Date.now();
function validateForm(body){
 const str=(v,max,fallback='')=>{const s=typeof v==='string'?v.trim():fallback;requireValue(s.length<=max,'Caption or field is too long.');return s};
 const date=new Date(body.scheduledAt);requireValue(Number.isFinite(date.getTime())&&date.getTime()>now()+30_000,'Choose a time at least 30 seconds in the future.');
 const platforms=['instagram','tiktok','youtube'].filter(p=>Array.isArray(body.platforms)&&body.platforms.includes(p));requireValue(platforms.length,'Select at least one platform.');
 const caption=str(body.caption,2200);requireValue(caption.length,'Enter a caption.');
 const scheduledAt=date.toISOString().replace(/\.\d{3}Z$/,'+00:00');
 return {caption,hashtags:str(body.hashtags,1000),scheduled_at:scheduledAt,post_to_instagram:String(platforms.includes('instagram')),post_to_tiktok:String(platforms.includes('tiktok')),post_to_youtube:String(platforms.includes('youtube')),post_to_facebook:'false',instagram_caption:str(body.instagramCaption,2200,caption)||caption,tiktok_caption:str(body.tiktokCaption,2200,caption)||caption,facebook_caption:caption,youtube_title:str(body.youtubeTitle,100,caption.slice(0,100))||caption.slice(0,100),youtube_description:str(body.youtubeDescription,5000),youtube_privacy:['public','unlisted','private'].includes(body.youtubePrivacy)?body.youtubePrivacy:'public'};
}
function safeToEdit(row){requireValue(row.notes!=='native-schedule-v1','This reel is locked for advance platform scheduling. Cancel or change it through the publishing platform first.',409);requireValue(row.status==='hold'||(row.status==='ready'&&Date.parse(row.scheduled_at)>now()+5*60_000),'This reel is already due or too close to posting. Edit only future reels at least five minutes away.',409)}
function rendered(m,rows){return csvLine(m.header,Object.fromEntries(m.header.map(k=>[k,k])))+'\r\n'+rows.map(r=>csvLine(m.header,r)).join('\r\n')+'\r\n'}
export async function reelsApi(req,env){
 try{
 const path=new URL(req.url).pathname,method=req.method;
 if(path==='/api/reels'&&method==='GET'){
  const [m,s]=await Promise.all([manifest(env),readFile(env,statePath)]);
  return json({ready:isReady(env),nativeScheduling:true,entries:toReelEntries(m.rows,JSON.parse(s.text))});
 }
 requireValue(isReady(env),'Reels uploading is not configured on Cloudflare yet.',503);
 await init(env);
 if(path==='/api/reels/uploads'&&method==='POST'){
  const body=await req.json(),name=fileName(body.filename),size=Number(body.size);
  requireValue(/\.(mp4|mov|m4v)$/i.test(name),'Choose an MP4, MOV or M4V video.');
  requireValue(Number.isSafeInteger(size)&&size>0&&size<=MAX,'Video must be up to 1 GB.');
  const id=crypto.randomUUID(),key='reels/'+id+'-'+name;
  const contentType=name.toLowerCase().endsWith('.mov')?'video/quicktime':'video/mp4';
  const upload=await env.REELS_MEDIA.createMultipartUpload(key,{httpMetadata:{contentType}});
  await env.DB.prepare('INSERT INTO reel_uploads (id,key,upload_id,filename,size,created_at) VALUES (?,?,?,?,?,?)').bind(id,key,upload.uploadId,name,size,now()).run();
  return json({id,chunkSize:CHUNK},201);
 }
 const match=path.match(/^\/api\/reels\/uploads\/([a-f0-9-]{36})\/(parts\/(\d+)|complete)$/);
 if(match){
  const id=match[1],u=await getUpload(env,id);requireValue(u,'Upload not found.',404);
  requireValue(now()-u.created_at<24*3600_000,'Upload expired. Start again.',409);
  if(match[3]&&method==='PUT'){
   requireValue(!u.uploaded,'Upload already completed.',409);
   const part=Number(match[3]),count=Math.ceil(u.size/CHUNK);
   requireValue(Number.isInteger(part)&&part>=1&&part<=count,'Invalid upload part.');
   const expected=part===count?u.size-(count-1)*CHUNK:CHUNK;
   const length=Number(req.headers.get('Content-Length')||expected);requireValue(length===expected,'Unexpected chunk size.',413);
   const data=await req.arrayBuffer();requireValue(data.byteLength===expected,'Unexpected chunk size.',413);
   const result=await env.REELS_MEDIA.resumeMultipartUpload(u.key,u.upload_id).uploadPart(part,data);
   await env.DB.prepare('INSERT INTO reel_parts (id,part,etag,size) VALUES (?,?,?,?) ON CONFLICT(id,part) DO UPDATE SET etag=excluded.etag,size=excluded.size').bind(id,part,result.etag,data.byteLength).run();
   return json({ok:true});
  }
  if(match[2]==='complete'&&method==='POST'){
   if(!u.uploaded){
    const parts=(await env.DB.prepare('SELECT part,etag,size FROM reel_parts WHERE id=? ORDER BY part').bind(id).all()).results||[];
    requireValue(parts.length===Math.ceil(u.size/CHUNK)&&parts.reduce((s,p)=>s+p.size,0)===u.size,'Some chunks are missing.',409);
    let object=await env.REELS_MEDIA.head(u.key);
    if(!object)object=await env.REELS_MEDIA.resumeMultipartUpload(u.key,u.upload_id).complete(parts.map(p=>({partNumber:p.part,etag:p.etag})));
    requireValue(object.size===u.size,'Uploaded video size did not match.',409);
    await env.DB.prepare('UPDATE reel_uploads SET uploaded=1 WHERE id=?').bind(id).run();
   }
   return json({ok:true,id});
  }
 }
 if(path==='/api/reels/schedule'&&method==='POST'){
  const body=await req.json(),u=await getUpload(env,String(body.uploadId||''));
  requireValue(u?.uploaded,'Complete the video upload first.');
  const fields=validateForm(body),video_file='videos/inbox/'+u.id+'-'+u.filename;
  const row={...fields,video_file,zernio_media_url:publicUrl(env,u.key),status:'ready',notes:body.nativeSchedule===true?'native-schedule-v1':''};
  await updateManifest(env,m=>{
   // Idempotent: an earlier request may have committed the same upload.
   if(m.rows.some(r=>r.video_file===video_file))return {changed:false};
   const suffix=m.text.endsWith('\n')?'':'\r\n';
   return {changed:true,text:m.text+suffix+csvLine(m.header,row)+'\r\n',message:'Schedule reel from dashboard'};
  });
  return json({ok:true,id:rowId(row)});
 }
 if(path==='/api/reels/edit'&&method==='POST'){
  const body=await req.json();requireValue(typeof body.id==='string','Reel is required.');
  const replacement=body.uploadId?await getUpload(env,String(body.uploadId)):null;
  requireValue(!body.uploadId||replacement?.uploaded,'Complete the replacement upload first.');
  await updateManifest(env,m=>{
   const index=m.rows.findIndex(r=>rowId(r)===body.id);requireValue(index>=0,'Reel changed. Refresh the list.',409);
   const old=m.rows[index];safeToEdit(old);
   const next=body.hold===true?{...old,status:'hold'}:{...old,...validateForm(body),status:'ready',...(replacement?{video_file:'videos/inbox/'+replacement.id+'-'+replacement.filename,zernio_media_url:publicUrl(env,replacement.key)}:{})};
   m.rows[index]=next;return {changed:true,text:rendered(m,m.rows),message:body.hold?'Hold scheduled reel from dashboard':'Edit scheduled reel from dashboard'};
  });
  return json({ok:true});
 }
 return json({error:'Reels route not found.'},404);
 }catch(e){return e instanceof ClientError?json({error:e.message},e.status):json({error:'Reels service temporarily unavailable.'},503)}
}

export async function checkReelsSchedule(env,at=new Date()){
 if(!isReady(env))return {status:'unconfigured'};
 try{
  const [m,s]=await Promise.all([manifest(env),readFile(env,statePath)]);
  const posts=JSON.parse(s.text).posts||{};
  const due=m.rows.some(row=>{
   if(row.status!=='ready')return false;
   const when=Date.parse(row.scheduled_at);
   if(!Number.isFinite(when))return false;
   const isDue=when<=at.getTime(),ahead=row.notes==='native-schedule-v1'&&when>at.getTime()+120000;
   if(!isDue&&!ahead)return false;
   const platforms=posts[rowId(row)]?.platforms||{};
   return ['instagram','tiktok','youtube'].some(p=>{
    if(!['true','1','yes','y'].includes(String(row['post_to_'+p]).toLowerCase()))return false;
    if(!isDue&&p==='youtube'&&row.youtube_privacy&&row.youtube_privacy!=='public')return false;
    const state=platforms[p];
    return !state||(isDue&&state.pending&&!!state.external_id);
   });
  });
  if(!due)return {status:'idle'};
  const runs=await github(env,'actions/workflows/reels-publisher.yml/runs?branch=main&per_page=10');
  if(!runs.ok)return {status:'github-access-needed',http:runs.status};
  const data=await runs.json();
  if((data.workflow_runs||[]).some(run=>['queued','in_progress','waiting','requested','pending'].includes(run.status)))return {status:'already-running'};
  const response=await github(env,'actions/workflows/reels-publisher.yml/dispatches',{method:'POST',body:JSON.stringify({ref:'main'})});
  return {status:response.ok?'dispatched':'github-access-needed',http:response.status};
 }catch{return {status:'check-failed'}}
}
