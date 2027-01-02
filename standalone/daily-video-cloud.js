// Private originals and FFmpeg render queue. Only opaque job IDs leave the Worker.
const CHUNK=8*1024*1024, FINAL_MAX=45*1024*1024, SOURCE_MAX=300*1024*1024;
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const rawKey=id=>'daily-video-originals/'+id;
const finalKey=id=>'daily-video/'+id+'.mp4';
const easternDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
class CloudError extends Error{constructor(message,status=400){super(message);this.status=status}}
const check=(ok,message,status)=>{if(!ok)throw new CloudError(message,status)};
const cap=env=>{const n=Number(env.DAILY_VIDEO_STORAGE_CAP_BYTES);return Number.isSafeInteger(n)&&n>=100*1024*1024&&n<=6_000_000_000?n:0};
const configured=env=>!!(env.DAILY_VIDEO_ARCHIVE&&cap(env)&&env.DAILY_VIDEO_RENDER_SECRET&&env.DAILY_VIDEO_RENDER_GITHUB_TOKEN);
const changed=r=>!!r.meta?.changes;
const safeName=(name,mime)=>{const base=String(name||'original').replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,100);return /\.(mp4|mov|webm|m4v)$/i.test(base)?base:base+(mime==='video/quicktime'?'.mov':mime==='video/webm'?'.webm':'.mp4')};
const select='SELECT id,day,filename,mime,source_size,output_size,state,overlay,error,created,updated,upload_id,run_id FROM daily_video_cloud';
async function init(env){
 await env.DB.batch([
  "CREATE TABLE IF NOT EXISTS daily_video_cloud (id TEXT PRIMARY KEY, day TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL, source_size INTEGER NOT NULL, output_size INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, overlay TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, updated INTEGER NOT NULL, upload_id TEXT, run_id TEXT)",
  "CREATE TABLE IF NOT EXISTS daily_video_posts (id TEXT PRIMARY KEY, day TEXT NOT NULL, created INTEGER NOT NULL, title TEXT NOT NULL, caption TEXT NOT NULL, status TEXT NOT NULL, external_id TEXT, results TEXT NOT NULL DEFAULT '[]')",
  "CREATE TABLE IF NOT EXISTS daily_video_cloud_parts (id TEXT NOT NULL, part INTEGER NOT NULL, etag TEXT NOT NULL, PRIMARY KEY(id,part))",
  "CREATE TABLE IF NOT EXISTS daily_video_archive (id TEXT PRIMARY KEY, day TEXT NOT NULL, title TEXT NOT NULL, filename TEXT NOT NULL, size INTEGER NOT NULL, created INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS daily_video_storage_reservations (id TEXT PRIMARY KEY, size INTEGER NOT NULL)"
 ].map(s=>env.DB.prepare(s)));
}
const row=(env,id)=>env.DB.prepare(select+' WHERE id=?').bind(id).first();
const expose=({upload_id,run_id,...r})=>r;
const quotaSql="(SELECT COALESCE(SUM(source_size + "+FINAL_MAX+"),0) FROM daily_video_cloud)+(SELECT COALESCE(SUM(size),0) FROM daily_video_archive WHERE id NOT IN (SELECT id FROM daily_video_cloud))+(SELECT COALESCE(SUM(size),0) FROM daily_video_storage_reservations)";
async function quota(env){
 const result=await env.DB.prepare('SELECT '+quotaSql+' AS used').first();
 return {used:Number(result?.used||0),cap:cap(env)};
}
async function orphanBytes(env){
 // Dedicated bucket only. Do not assume untracked objects are free.
 if(!env.DAILY_VIDEO_ARCHIVE?.list)return 0;
 const drafts=(await env.DB.prepare('SELECT id FROM daily_video_cloud').all()).results||[];
 const archives=(await env.DB.prepare('SELECT id FROM daily_video_archive').all()).results||[];
 const reservations=(await env.DB.prepare('SELECT id FROM daily_video_storage_reservations').all()).results||[];
 const known=new Set([...drafts.flatMap(d=>[rawKey(d.id),finalKey(d.id)]),...archives.map(d=>finalKey(d.id)),...reservations.map(d=>finalKey(d.id))]);
 let cursor,extra=0;
 do{const result=await env.DAILY_VIDEO_ARCHIVE.list({cursor,limit:1000});for(const o of result.objects||[])if(!known.has(o.key))extra+=o.size;cursor=result.truncated?result.cursor:undefined}while(cursor);
 return extra;
}
export async function reserveLegacyVideo(env,id,bytes){
 if(!cap(env))return;await init(env);
 if(await row(env,id))return;
 const r=await env.DB.prepare('INSERT INTO daily_video_storage_reservations (id,size) SELECT ?,? WHERE '+quotaSql+' + ? <= ? ON CONFLICT(id) DO NOTHING').bind(id,bytes,bytes,Math.max(0,cap(env)-await orphanBytes(env))).run();
 check(changed(r),'Private video storage limit reached. Download and remove older saved videos before uploading.',409);
}
export async function releaseLegacyVideo(env,id){if(cap(env))await env.DB.prepare('DELETE FROM daily_video_storage_reservations WHERE id=?').bind(id).run()}
export async function cloudRenderedVideo(env,id,expected){
 await init(env);const r=await row(env,id);if(!r||r.state!=='rendered'||(expected!==undefined&&String(r.updated)!==String(expected)))return null;
 const object=await env.DAILY_VIDEO_ARCHIVE.get(finalKey(id));
 check(object&&object.size===r.output_size,'Saved render is unavailable.',409);
 const blob=new Blob([await object.arrayBuffer()],{type:'video/mp4'});const current=await row(env,id);check(current?.state==='rendered'&&current.updated===r.updated,'Render changed. Review the current preview again.',409);return blob;
}
async function download(env,key,name,mime,size,attachment=true){
 const object=await env.DAILY_VIDEO_ARCHIVE.get(key);
 check(object&&object.size===size,'Saved video is unavailable.',404);
 return new Response(object.body,{headers:{'Content-Type':mime,'Content-Length':String(object.size),'Content-Disposition':(attachment?'attachment':'inline')+'; filename="'+name+'"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
async function dispatch(env,id){
 // The default branch has a workflow that receives only a random ID.
 const response=await fetch('https://api.github.com/repos/davidshapiro13/DashboardWebsite/actions/workflows/daily-video-render.yml/dispatches',{method:'POST',headers:{Authorization:'Bearer '+env.DAILY_VIDEO_RENDER_GITHUB_TOKEN,'User-Agent':'DavidDashboard','Accept':'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},body:JSON.stringify({ref:'main',inputs:{job_id:id}})});
 check(response.ok,'Cloud render could not be queued. Your original is safe; retry later.',502);
}
async function receivePart(req,env,r,number){
 check(r.state==='uploading'&&r.upload_id,'Upload is not active.',409);
 const count=Math.ceil(r.source_size/CHUNK);check(number>=1&&number<=count,'Invalid part.');
 const expected=number===count?r.source_size-CHUNK*(count-1):CHUNK;
 const length=Number(req.headers.get('Content-Length')||0);check(!length||length===expected,'Incorrect chunk size.');
 const existing=await env.DB.prepare('SELECT etag FROM daily_video_cloud_parts WHERE id=? AND part=?').bind(r.id,number).first();
 if(existing)return json({ok:true,part:number});
 const bytes=await req.arrayBuffer();check(bytes.byteLength===expected,'Incorrect chunk size.');
 const upload=env.DAILY_VIDEO_ARCHIVE.resumeMultipartUpload(rawKey(r.id),r.upload_id);
 const p=await upload.uploadPart(number,bytes);
 await env.DB.prepare('INSERT INTO daily_video_cloud_parts (id,part,etag) VALUES (?,?,?) ON CONFLICT(id,part) DO UPDATE SET etag=excluded.etag').bind(r.id,number,p.etag).run();
 return json({ok:true,part:number});
}
export async function dailyCloudApi(req,env,renderer=false){
 try{
  await init(env);
  const path=new URL(req.url).pathname,method=req.method;
  const root='/api/daily-video/cloud';
  if(!renderer&&path===root&&method==='GET'){
   const all=(await env.DB.prepare(select+' ORDER BY created DESC').all()).results||[];
   return json({ready:configured(env),...await quota(env),chunk:CHUNK,sourceMax:SOURCE_MAX,drafts:all.map(expose)});
  }
  check(configured(env),'Cloud video is not configured yet.',503);
  if(!renderer&&path===root+'/begin'&&method==='POST'){
   const b=await req.json(),id=String(b.id||''),size=Number(b.size),mime=String(b.mime||'');
   check(idPattern.test(id)&&Number.isSafeInteger(size)&&size>0&&size<=SOURCE_MAX&&['video/mp4','video/quicktime','video/webm','video/x-m4v'].includes(mime),'Choose a supported video up to 300 MiB.');
   let r=await row(env,id);
   if(!r){
    const now=Date.now(),filename=safeName(b.filename,mime);
    const insert=await env.DB.prepare('INSERT INTO daily_video_cloud (id,day,filename,mime,source_size,state,created,updated) SELECT ?,?,?,?,?,\'uploading\',?,? WHERE '+quotaSql+' + ? <= ? ON CONFLICT(id) DO NOTHING').bind(id,easternDay(),filename,mime,size,now,now,size+FINAL_MAX,Math.max(0,cap(env)-await orphanBytes(env))).run();
    check(changed(insert),'Storage cap reached. Download and remove older saved videos before uploading.',409);
    r=await row(env,id);
   }
   check(r.source_size===size&&r.mime===mime,'Draft ID belongs to another upload.',409);
   if(r.state==='uploading'&&!r.upload_id){
    const up=await env.DAILY_VIDEO_ARCHIVE.createMultipartUpload(rawKey(id),{httpMetadata:{contentType:mime,cacheControl:'private, no-store'}});
    const take=await env.DB.prepare('UPDATE daily_video_cloud SET upload_id=? WHERE id=? AND upload_id IS NULL AND state=\'uploading\'').bind(up.uploadId,id).run();
    if(!changed(take))await up.abort();
    r=await row(env,id);
   }
   const parts=(await env.DB.prepare('SELECT part FROM daily_video_cloud_parts WHERE id=? ORDER BY part').bind(id).all()).results||[];
   return json({draft:expose(r),parts:parts.map(x=>x.part),chunk:CHUNK});
  }
  const match=path.match(/^\/api\/daily-video\/cloud\/([0-9a-f-]{36})\/(part\/\d+|complete|queue|original|preview|delete|claim|result|failed)$/);
  check(match&&idPattern.test(match[1]),'Not found.',404);
  const id=match[1],action=match[2];let r=await row(env,id);check(r,'Draft not found.',404);
  if(!renderer){
   if(action.startsWith('part/')&&method==='PUT')return receivePart(req,env,r,Number(action.split('/')[1]));
   if(action==='complete'&&method==='POST'){
    if(r.state!=='uploading')return json({draft:expose(r)});
    const parts=(await env.DB.prepare('SELECT part AS partNumber,etag FROM daily_video_cloud_parts WHERE id=? ORDER BY part').bind(id).all()).results||[];
    check(parts.length===Math.ceil(r.source_size/CHUNK),'Upload is incomplete.',409);
    let existing=await env.DAILY_VIDEO_ARCHIVE.head(rawKey(id));
    if(!existing){
     const up=env.DAILY_VIDEO_ARCHIVE.resumeMultipartUpload(rawKey(id),r.upload_id);
     await up.complete(parts);existing=await env.DAILY_VIDEO_ARCHIVE.head(rawKey(id));
    }
    check(existing&&existing.size===r.source_size,'Original could not be verified.',409);
    await env.DB.prepare("UPDATE daily_video_cloud SET state='saved',upload_id=NULL,updated=? WHERE id=? AND state='uploading'").bind(Date.now(),id).run();
    await env.DB.prepare('DELETE FROM daily_video_cloud_parts WHERE id=?').bind(id).run();
    return json({draft:expose(await row(env,id))});
   }
   if(action==='queue'&&method==='POST'){
    const b=await req.json(),overlay=String(b.overlay||'').trim();check(overlay.length<=100,'On-screen text is too long.');
    check(['saved','failed','rendered','queued','rendering'].includes(r.state),'Original is not ready, or has already been rendered.',409);
    if(r.state==='rendered')check(!await env.DB.prepare('SELECT id FROM daily_video_posts WHERE id=?').bind(id).first(),'Published render is locked. Download the original to make a separate edit.',409);
    if(['queued','rendering'].includes(r.state)&&Date.now()-r.updated<20*60*1000)return json({draft:expose(r)});
    check(await env.DAILY_VIDEO_ARCHIVE.head(rawKey(id)),'Original was not backed up.',409);
    const change=await env.DB.prepare("UPDATE daily_video_cloud SET state='queued',overlay=?,error='',run_id=NULL,updated=? WHERE id=? AND updated=? AND NOT EXISTS (SELECT 1 FROM daily_video_posts WHERE id=daily_video_cloud.id)").bind(overlay,Date.now(),id,r.updated).run();
    check(changed(change),'Another render is being queued.',409);
    try{await dispatch(env,id)}catch(e){await env.DB.prepare("UPDATE daily_video_cloud SET state='failed',error='Queue unavailable. Original is saved.',updated=? WHERE id=? AND state='queued'").bind(Date.now(),id).run();throw e}
    return json({draft:expose(await row(env,id))});
   }
   if(action==='original'&&method==='GET'&&r.state!=='uploading')return download(env,rawKey(id),r.filename,r.mime,r.source_size);
   if(action==='preview'&&method==='GET'&&r.state==='rendered')return download(env,finalKey(id),r.day+'-captioned-'+id.slice(0,8)+'.mp4','video/mp4',r.output_size,false);
   if(action==='delete'&&method==='POST'){
    const b=await req.json();check(b.confirmDownloaded===true,'Confirm you saved both files before removing the backups.');
    check(!['rendering','queued','saving'].includes(r.state),'Wait until the render is finished.',409);
    // Never delete a file involved in an active publishing attempt.
    const published=await env.DB.prepare("SELECT status FROM daily_video_posts WHERE id=?").bind(id).first();
    check(!published||!['uploading','submitting','processing','needs review'].includes(published.status),'Wait until publishing is confirmed.',409);
    const claim=await env.DB.prepare("UPDATE daily_video_cloud SET state='deleting' WHERE id=? AND state=?").bind(id,r.state).run();
    check(changed(claim),'Draft changed. Try again.',409);
    if(r.upload_id)await env.DAILY_VIDEO_ARCHIVE.resumeMultipartUpload(rawKey(id),r.upload_id).abort().catch(()=>{});
    await env.DAILY_VIDEO_ARCHIVE.delete([rawKey(id),finalKey(id)]);
    await env.DB.batch([env.DB.prepare('DELETE FROM daily_video_archive WHERE id=?').bind(id),env.DB.prepare('DELETE FROM daily_video_cloud_parts WHERE id=?').bind(id),env.DB.prepare('DELETE FROM daily_video_cloud WHERE id=?').bind(id)]);
    return json({ok:true});
   }
   throw new CloudError('Not found.',404);
  }
  // This branch is reachable only using the separate render service credential.
  if(action==='claim'&&method==='POST'){
   const b=await req.json(),run=String(b.run||'');check(idPattern.test(run),'Invalid renderer run.');
   const claim=await env.DB.prepare("UPDATE daily_video_cloud SET state='rendering',run_id=?,updated=? WHERE id=? AND state='queued'").bind(run,Date.now(),id).run();
   check(changed(claim),'Job is not available.',409);
   r=await row(env,id);return json({overlay:r.overlay,mime:r.mime,size:r.source_size});
  }
  const run=req.headers.get('X-Render-Run');
  check((r.state==='rendering'||(r.state==='saving'&&action==='failed'))&&run===r.run_id&&idPattern.test(run||''),'Invalid or expired render lease.',409);
  if(action==='original'&&method==='GET')return download(env,rawKey(id),r.filename,r.mime,r.source_size);
  if(action==='result'&&method==='PUT'){
   const bytes=Number(req.headers.get('Content-Length')||0);check(bytes>0&&bytes<=FINAL_MAX&&req.headers.get('Content-Type')==='video/mp4','Invalid render output.');
   const body=await req.arrayBuffer();check(body.byteLength===bytes,'Incorrect output size.');
   // Claim completion before writing; a stale renderer cannot overwrite a newer output.
   const saving=await env.DB.prepare("UPDATE daily_video_cloud SET state='saving',updated=? WHERE id=? AND state='rendering' AND run_id=?").bind(Date.now(),id,run).run();
   check(changed(saving),'Render lease expired.',409);
   await env.DAILY_VIDEO_ARCHIVE.put(finalKey(id),body,{httpMetadata:{contentType:'video/mp4',cacheControl:'private, no-store'}});
   const saved=await env.DAILY_VIDEO_ARCHIVE.head(finalKey(id));check(saved&&saved.size===bytes,'Rendered backup not confirmed.',503);
   const done=await env.DB.prepare("UPDATE daily_video_cloud SET state='rendered',output_size=?,run_id=NULL,updated=? WHERE id=? AND run_id=?").bind(bytes,Date.now(),id,run).run();
   check(changed(done),'Render lease expired.',409);return json({ok:true});
  }
  if(action==='failed'&&method==='POST'){
   await env.DB.prepare("UPDATE daily_video_cloud SET state='failed',error='Cloud render failed. Your original is saved; retry rendering.',run_id=NULL,updated=? WHERE id=? AND run_id=?").bind(Date.now(),id,run).run();
   return json({ok:true});
  }
  return json({error:'Not found.'},404);
 }catch(e){return e instanceof CloudError?json({error:e.message},e.status):json({error:'Cloud video service unavailable. Your saved original is not deleted.'},503)}
}
