import {cloudRenderedVideo,reserveLegacyVideo,releaseLegacyVideo} from './daily-video-cloud.js';
import {youtubeRequested,youtubePin,verifyYouTube,uploadYouTube,youtubeStatus,resultStatus} from './daily-video-youtube.js';
// Private owner-only composer. No GitHub manifest, public repo or existing Reels credentials.
const platforms=['instagram','tiktok'];
const MAX=45*1024*1024;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
class SafeError extends Error{constructor(message,status=400){super(message);this.status=status}}
const check=(ok,message,status)=>{if(!ok)throw new SafeError(message,status)};
const idOf=x=>String(x?.id||x?._id||'');
const profileOf=x=>typeof x.profileId==='object'?idOf(x.profileId):String(x.profileId||'');
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
async function config(env){
 const row=await env.DB.prepare("SELECT value FROM daily_video_config WHERE id=1").first();
 try{const c=JSON.parse(row?.value||env.DAILY_VIDEO_DESTINATIONS||'{}');return env.DAILY_VIDEO_ZERNIO_KEY&&c.profileId&&platforms.every(p=>typeof c[p]==='string'&&c[p])&&new Set(platforms.map(p=>c[p])).size===platforms.length?c:null}catch{return null}
}
async function z(env,path,method='GET',body,key){
 const r=await fetch('https://api.zernio.com/v2/'+path,{method,headers:{Authorization:'Bearer '+env.DAILY_VIDEO_ZERNIO_KEY,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(!r.ok)throw new SafeError('Publishing service returned HTTP '+r.status+'. Check the separate account connection.',502);
 return r.json();
}
async function listAccounts(env){
 check(env.DAILY_VIDEO_ZERNIO_KEY,'Separate publishing key is not configured.',503);
 const r=await fetch('https://zernio.com/api/v1/accounts',{headers:{Authorization:'Bearer '+env.DAILY_VIDEO_ZERNIO_KEY,Accept:'application/json'}});
 check(r.ok,'Could not verify the new accounts (HTTP '+r.status+').',503);
 const data=await r.json();check(Array.isArray(data.accounts),'Unexpected account response.',503);return data.accounts;
}
const publicAccount=a=>({platform:a.platform,accountId:idOf(a),name:String(a.username||a.displayName||a.name||a.platform)});
async function candidates(env){
 const all=await listAccounts(env),active=all.filter(a=>a.isActive!==false);
 check(active.length===2&&platforms.every(p=>active.filter(a=>a.platform===p&&idOf(a)&&profileOf(a)).length===1),'The separate key must expose exactly one active Instagram and one active TikTok account.',409);
 const chosen=platforms.map(p=>active.find(a=>a.platform===p));
 check(profileOf(chosen[0])===profileOf(chosen[1]),'Both accounts must belong to the same dedicated profile.',409);
 return {accounts:chosen.map(publicAccount),config:{profileId:profileOf(chosen[0]),instagram:idOf(chosen[0]),tiktok:idOf(chosen[1])}};
}
async function destinations(env,c){
 const list=await listAccounts(env);
 return platforms.map(platform=>{
  const a=list.find(x=>x.platform===platform&&idOf(x)===c[platform]&&profileOf(x)===c.profileId&&x.isActive!==false);
  check(a,'A dedicated '+platform+' account is missing or disconnected. Publishing is disabled.',409);
  return publicAccount(a);
 });
}
async function init(env){
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS daily_video_posts (id TEXT PRIMARY KEY, day TEXT NOT NULL, created INTEGER NOT NULL, title TEXT NOT NULL, caption TEXT NOT NULL, status TEXT NOT NULL, external_id TEXT, results TEXT NOT NULL DEFAULT '[]')").run();
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS daily_video_config (id INTEGER PRIMARY KEY, value TEXT NOT NULL)").run();
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS daily_video_youtube (id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, status TEXT NOT NULL, video_id TEXT)").run();
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS daily_video_archive (id TEXT PRIMARY KEY, day TEXT NOT NULL, title TEXT NOT NULL, filename TEXT NOT NULL, size INTEGER NOT NULL, created INTEGER NOT NULL)").run();
}
const rows=async env=>(await env.DB.prepare('SELECT id,day,created,title,caption,status,external_id,results FROM daily_video_posts ORDER BY created DESC LIMIT 366').all()).results||[];
function normalized(post){
 return platforms.map(platform=>{const p=(post.platforms||[]).find(x=>x.platform===platform);return {platform,status:String(p?.publicPostUnconfirmed?'pending':p?.status||'pending'),url:typeof p?.platformPostUrl==='string'&&p.platformPostUrl.startsWith('https://')?p.platformPostUrl:null}});
}
async function updateStatus(env,id,externalId,post){
 const results=normalized(post),status=results.every(x=>x.status==='published')?'published':results.every(x=>['published','failed','cancelled','canceled'].includes(x.status))?'partial/failed':'processing';
 await env.DB.prepare('UPDATE daily_video_posts SET external_id=?,status=?,results=? WHERE id=?').bind(externalId,status,JSON.stringify(results),id).run();
}
async function refresh(env,list){
 for(const entry of list.filter(x=>x.external_id&&x.status==='processing').slice(0,6)){
  try{const data=await z(env,'posts/'+encodeURIComponent(entry.external_id));await updateStatus(env,entry.id,entry.external_id,data.post||data)}catch{/* retain last known status */}
 }
}
async function ytRows(env){
 return (await env.DB.prepare('SELECT id,channel_id,status,video_id FROM daily_video_youtube').all()).results||[];
}
async function ytUpdate(env,id,status,videoId=null){
 await env.DB.prepare('UPDATE daily_video_youtube SET status=?,video_id=? WHERE id=?').bind(status,videoId,id).run();
}
async function ytRefresh(env,verified){
 for(const row of (await ytRows(env)).filter(r=>r.status==='processing'&&r.video_id&&r.channel_id===verified.account.accountId).slice(0,6)){
  try{const item=await youtubeStatus(verified.token,row.video_id,row.channel_id);await ytUpdate(env,row.id,resultStatus(item),row.video_id)}catch{/* keep last state */}
 }
}
function mergedHistory(list,yt){
 const map=new Map(yt.map(r=>[r.id,r]));
 return list.map(({external_id,results,...row})=>{
  const legs=JSON.parse(results),y=map.get(row.id);
  if(!y)return {...row,results:legs};
  legs.push({platform:'youtube',status:y.status,url:y.status==='published'&&y.video_id?'https://www.youtube.com/watch?v='+y.video_id:null});
  const status=row.status==='published'&&y.status==='published'?'published':row.status==='needs review'||y.status==='needs review'?'needs review':row.status==='upload failed'||['failed','not public','not submitted'].includes(y.status)||row.status==='partial/failed'?'partial/failed':'processing';
  return {...row,status,results:legs};
 });
}
const archiveKey=id=>'daily-video/'+id+'.mp4';
const archiveName=(date,title,id)=>date+'-'+(title.normalize('NFKD').replace(/[^a-zA-Z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60)||'video')+'-'+id.slice(0,8)+'.mp4';
async function archiveRows(env){return (await env.DB.prepare('SELECT id,day,title,filename,size,created FROM daily_video_archive ORDER BY created DESC').all()).results||[]}
async function archiveVideo(env,id,video,title,date,isCloud=false){
 check(env.DAILY_VIDEO_ARCHIVE,'Private video storage is not configured. Nothing was posted.',503);
 const filename=archiveName(date,title,id);
 if(!isCloud)await env.DAILY_VIDEO_ARCHIVE.put(archiveKey(id),video,{httpMetadata:{contentType:'video/mp4',cacheControl:'private, no-store'}});
 const saved=await env.DAILY_VIDEO_ARCHIVE.head(archiveKey(id));
 check(saved&&saved.size===video.size,'Private backup could not be verified. Nothing was posted.',503);
 await env.DB.prepare('INSERT INTO daily_video_archive (id,day,title,filename,size,created) VALUES (?,?,?,?,?,?)').bind(id,date,title,filename,video.size,Date.now()).run();
}
export async function dailyVideoApi(req,env){
 try{
  const path=new URL(req.url).pathname;
  await init(env);
  const download=path.match(/^\/api\/daily-video\/archive\/([a-f0-9-]{36})$/);
  if(download&&req.method==='GET'){
   check(env.DAILY_VIDEO_ARCHIVE,'Private video storage is not configured.',503);
   const entry=await env.DB.prepare('SELECT filename,size FROM daily_video_archive WHERE id=?').bind(download[1]).first();
   check(entry,'Archived video not found.',404);
   const object=await env.DAILY_VIDEO_ARCHIVE.get(archiveKey(download[1]));
   check(object&&object.size===entry.size,'Archived video is unavailable.',404);
   return new Response(object.body,{headers:{'Content-Type':'video/mp4','Content-Length':String(object.size),'Content-Disposition':'attachment; filename="'+entry.filename+'"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  }
  const remove=path.match(/^\/api\/daily-video\/archive\/([a-f0-9-]{36})\/delete$/);
  if(remove&&req.method==='POST'){
   const b=await req.json(),id=remove[1];check(b.confirmDownloaded===true,'Confirm that you downloaded the video.');
   const item=await env.DB.prepare('SELECT id FROM daily_video_archive WHERE id=?').bind(id).first();check(item,'Archived video not found.',404);
   const post=await env.DB.prepare('SELECT status FROM daily_video_posts WHERE id=?').bind(id).first();check(!post||!['uploading','submitting','processing','needs review'].includes(post.status),'Wait for publishing to finish.',409);
   // Cloud drafts should be removed as a pair through the cloud archive.
   const table=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='daily_video_cloud'").first();
   if(table)check(!await env.DB.prepare('SELECT id FROM daily_video_cloud WHERE id=?').bind(id).first(),'Remove this original/render pair from Cloud drafts.',409);
   await env.DAILY_VIDEO_ARCHIVE.delete(archiveKey(id));await env.DB.prepare('DELETE FROM daily_video_archive WHERE id=?').bind(id).run();return json({ok:true});
  }
  const c=await config(env),pin=await youtubePin(env),wantYouTube=!!pin||youtubeRequested(env);
  if(path==='/api/daily-video'&&req.method==='GET'){
   let accounts=[],pendingAccounts=[],pendingYouTube=null,error='';
   if(c){try{accounts=await destinations(env,c);await refresh(env,await rows(env))}catch(e){error=e instanceof SafeError?e.message:'Could not verify account connections.'}}
   else if(env.DAILY_VIDEO_ZERNIO_KEY){try{pendingAccounts=(await candidates(env)).accounts}catch(e){error=e instanceof SafeError?e.message:'Could not verify new accounts.'}}
   if(wantYouTube){
    try{const y=await verifyYouTube(env,pin);if(pin){accounts.push(y.account);await ytRefresh(env,y)}else pendingYouTube=y.account}
    catch(e){error=error||e.message||'Could not verify YouTube.'}
   }
   const history=mergedHistory(await rows(env),await ytRows(env));
   return json({ready:accounts.length===platforms.length+(wantYouTube?1:0)&&!error&&!!env.DAILY_VIDEO_ARCHIVE,accounts,pendingAccounts,pendingYouTube,history,archive:await archiveRows(env),archiveReady:!!env.DAILY_VIDEO_ARCHIVE,day:day(),error:error||(!env.DAILY_VIDEO_ARCHIVE?'Private video storage is not configured yet.':'')});
  }
  if(path==='/api/daily-video/confirm-accounts'&&req.method==='POST'){
   check(!c,'Destinations are already locked.',409);
   const input=await req.json(),next=await candidates(env);
   check(input.confirm===true&&JSON.stringify(input.accounts)===JSON.stringify(next.accounts),'Account list changed. Refresh and confirm the exact accounts.',409);
   const inserted=await env.DB.prepare("INSERT INTO daily_video_config (id,value) VALUES (1,?) ON CONFLICT(id) DO NOTHING").bind(JSON.stringify(next.config)).run();
   check(inserted.meta?.changes,'Destinations already locked.',409);
   return json({ok:true});
  }
  if(path==='/api/daily-video/confirm-youtube'&&req.method==='POST'){
   check(!pin,'YouTube destination is already locked.',409);
   const input=await req.json(),y=await verifyYouTube(env,null);
   check(input.confirm===true&&JSON.stringify(input.account)===JSON.stringify(y.account),'YouTube channel changed. Refresh before confirming.',409);
   const inserted=await env.DB.prepare("INSERT INTO daily_video_config (id,value) VALUES (2,?) ON CONFLICT(id) DO NOTHING").bind(y.account.accountId).run();
   check(inserted.meta?.changes,'YouTube destination is already locked.',409);
   return json({ok:true});
  }
  check(c,'Confirm the dedicated publishing accounts before posting.',503);
  if(path==='/api/daily-video/publish'&&req.method==='POST'){
   check(env.DAILY_VIDEO_ARCHIVE,'Private video storage is not configured. Nothing was posted.',503);
   const form=await req.formData(),id=String(form.get('id')||''),caption=String(form.get('caption')||'').trim(),title=String(form.get('title')||'').trim(),cloud=form.get('cloudDraft')==='yes';let video=form.get('video');
   check(/^[a-f0-9-]{36}$/.test(id)&&title.length>0&&title.length<=100&&caption.length<=2200&&form.get('consent')==='yes','Complete the title and confirm the preview and public posting.');
   if(cloud){check(/^\d+$/.test(String(form.get('cloudVersion')||'')),'Review the saved render before publishing.');video=await cloudRenderedVideo(env,id,form.get('cloudVersion'));}
   check(video&&typeof video!=='string'&&video.type==='video/mp4'&&video.size>0&&video.size<=MAX,'Choose an MP4 video up to 45 MiB.');
   const old=await env.DB.prepare('SELECT status FROM daily_video_posts WHERE id=?').bind(id).first();
   if(old)return json({ok:false,error:'This attempt already exists ('+old.status+'). Check history; do not resubmit automatically.'},409);
   const accounts=await destinations(env,c);
   let y=null;
   if(wantYouTube){
    check(pin,'Confirm the dedicated YouTube channel first.',409);
    y=await verifyYouTube(env,pin);accounts.push(y.account);
    check(['yes','no'].includes(form.get('madeForKids')),'Choose the YouTube audience designation.',400);
   }
   // User must confirm the exact displayed targets; a changed account configuration blocks publishing.
   check(form.get('targets')===JSON.stringify(accounts),'Account destinations changed. Refresh and confirm the new accounts.',409);
   const date=day();
   if(!cloud){try{await reserveLegacyVideo(env,id,video.size)}catch(e){throw new SafeError(e.message,409)}}
   const claimed=await env.DB.prepare("INSERT INTO daily_video_posts (id,day,created,title,caption,status) VALUES (?,?,?,?,?,'uploading') ON CONFLICT(id) DO NOTHING").bind(id,date,Date.now(),title,caption).run();
   if(!claimed.meta?.changes)return json({error:'This attempt already exists. Check history.'},409);
   if(y)await env.DB.prepare("INSERT INTO daily_video_youtube (id,channel_id,status) VALUES (?,?,'waiting')").bind(id,y.account.accountId).run();
   let submitting=false;
   try{
    if(cloud){const current=await env.DB.prepare('SELECT state,updated FROM daily_video_cloud WHERE id=?').bind(id).first();check(current?.state==='rendered'&&String(current.updated)===String(form.get('cloudVersion')),'Saved render changed. Review it before posting.',409)}
    await archiveVideo(env,id,video,title,date,cloud);
    if(!cloud)await releaseLegacyVideo(env,id);
    const media=await z(env,'media/uploads','POST',{filename:id+'.mp4',contentType:'video/mp4',size:video.size},id+'-media');
    check(media.id&&typeof media.uploadUrl==='string'&&new URL(media.uploadUrl).protocol==='https:','Media upload could not be prepared.',502);
    const upload=await fetch(media.uploadUrl,{method:'PUT',headers:{'Content-Type':'video/mp4'},body:video,redirect:'error'});
    check(upload.ok,'Video upload failed.',502);
    const completed=await z(env,'media/uploads/'+encodeURIComponent(media.id)+'/complete','POST',undefined,id+'-complete');
    check(typeof completed.url==='string'&&new URL(completed.url).protocol==='https:','Media upload could not be confirmed.',502);
    const payload={content:caption||title,mediaItems:[{type:'video',url:completed.url}],publishNow:true,platforms:accounts.filter(a=>a.platform!=='youtube').map(({platform,accountId})=>({platform,accountId,...(platform==='tiktok'?{platformOptions:{privacyLevel:'PUBLIC_TO_EVERYONE',allowComment:true,allowDuet:false,allowStitch:false,contentPreviewConfirmed:true,expressConsentGiven:true}}:{})}))};
    await env.DB.prepare("UPDATE daily_video_posts SET status='submitting' WHERE id=?").bind(id).run();
    submitting=true;
    const response=await z(env,'posts','POST',payload,id),post=response.post||response;
    const externalId=idOf(post)||String(response.postId||'');
    check(externalId,'Submission returned no post ID. Check publishing service before retrying.',502);
    await updateStatus(env,id,externalId,post);
    if(y){
     try{
      await ytUpdate(env,id,'uploading');
      const item=await uploadYouTube(y.token,y.account.accountId,video,title,caption,form.get('madeForKids')==='yes');
      await ytUpdate(env,id,resultStatus(item),item.id);
     }catch{
      await ytUpdate(env,id,'needs review');
      return json({ok:true,status:'partial',message:'Instagram and TikTok submitted. YouTube upload was not confirmed. Check YouTube Studio before retrying.'});
     }
    }
    return json({ok:true,status:'submitted'});
   }catch(e){
    await env.DB.prepare('UPDATE daily_video_posts SET status=? WHERE id=?').bind(submitting?'needs review':'upload failed',id).run();
    if(y)await ytUpdate(env,id,'not submitted');
    throw e;
   }
  }
  return json({error:'Not found'},404);
 }catch(e){return e instanceof SafeError?json({error:e.message},e.status):json({error:'Daily video service unavailable. Check history before retrying.'},503)}
}

