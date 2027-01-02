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
export async function dailyVideoApi(req,env){
 try{
  const path=new URL(req.url).pathname;
  await init(env);
  const c=await config(env);
  if(path==='/api/daily-video'&&req.method==='GET'){
   let accounts=[],pendingAccounts=[],error='';
   if(c){try{accounts=await destinations(env,c);await refresh(env,await rows(env))}catch(e){error=e instanceof SafeError?e.message:'Could not verify account connections.'}}
   else if(env.DAILY_VIDEO_ZERNIO_KEY){try{pendingAccounts=(await candidates(env)).accounts}catch(e){error=e instanceof SafeError?e.message:'Could not verify new accounts.'}}
   const history=(await rows(env)).map(({external_id,results,...row})=>({...row,results:JSON.parse(results)}));
   return json({ready:accounts.length===platforms.length,accounts,pendingAccounts,history,day:day(),error});
  }
  if(path==='/api/daily-video/confirm-accounts'&&req.method==='POST'){
   check(!c,'Destinations are already locked.',409);
   const input=await req.json(),next=await candidates(env);
   check(input.confirm===true&&JSON.stringify(input.accounts)===JSON.stringify(next.accounts),'Account list changed. Refresh and confirm the exact accounts.',409);
   const inserted=await env.DB.prepare("INSERT INTO daily_video_config (id,value) VALUES (1,?) ON CONFLICT(id) DO NOTHING").bind(JSON.stringify(next.config)).run();
   check(inserted.meta?.changes,'Destinations already locked.',409);
   return json({ok:true});
  }
  check(c,'Confirm the dedicated publishing accounts before posting.',503);
  if(path==='/api/daily-video/publish'&&req.method==='POST'){
   const form=await req.formData(),id=String(form.get('id')||''),caption=String(form.get('caption')||'').trim(),title=String(form.get('title')||'').trim(),video=form.get('video');
   check(/^[a-f0-9-]{36}$/.test(id)&&title.length>0&&title.length<=100&&caption.length<=2200&&form.get('consent')==='yes','Complete the title and confirm the preview and public posting.');
   check(video&&typeof video!=='string'&&video.type==='video/mp4'&&video.size>0&&video.size<=MAX,'Choose an MP4 video up to 45 MiB.');
   const old=await env.DB.prepare('SELECT status FROM daily_video_posts WHERE id=?').bind(id).first();
   if(old)return json({ok:false,error:'This attempt already exists ('+old.status+'). Check history; do not resubmit automatically.'},409);
   const accounts=await destinations(env,c);
   // User must confirm the exact displayed targets; a changed account configuration blocks publishing.
   check(form.get('targets')===JSON.stringify(accounts),'Account destinations changed. Refresh and confirm the new accounts.',409);
   const claimed=await env.DB.prepare("INSERT INTO daily_video_posts (id,day,created,title,caption,status) VALUES (?,?,?,?,?,'uploading') ON CONFLICT(id) DO NOTHING").bind(id,day(),Date.now(),title,caption).run();
   if(!claimed.meta?.changes)return json({error:'This attempt already exists. Check history.'},409);
   let submitting=false;
   try{
    const media=await z(env,'media/uploads','POST',{filename:id+'.mp4',contentType:'video/mp4',size:video.size},id+'-media');
    check(media.id&&typeof media.uploadUrl==='string'&&new URL(media.uploadUrl).protocol==='https:','Media upload could not be prepared.',502);
    const upload=await fetch(media.uploadUrl,{method:'PUT',headers:{'Content-Type':'video/mp4'},body:video,redirect:'error'});
    check(upload.ok,'Video upload failed.',502);
    const completed=await z(env,'media/uploads/'+encodeURIComponent(media.id)+'/complete','POST',undefined,id+'-complete');
    check(typeof completed.url==='string'&&new URL(completed.url).protocol==='https:','Media upload could not be confirmed.',502);
    const payload={content:caption||title,mediaItems:[{type:'video',url:completed.url}],publishNow:true,platforms:accounts.map(({platform,accountId})=>({platform,accountId,...(platform==='tiktok'?{platformOptions:{privacyLevel:'PUBLIC_TO_EVERYONE',allowComment:true,allowDuet:false,allowStitch:false,contentPreviewConfirmed:true,expressConsentGiven:true}}:{})}))};
    await env.DB.prepare("UPDATE daily_video_posts SET status='submitting' WHERE id=?").bind(id).run();
    submitting=true;
    const response=await z(env,'posts','POST',payload,id),post=response.post||response;
    const externalId=idOf(post)||String(response.postId||'');
    check(externalId,'Submission returned no post ID. Check publishing service before retrying.',502);
    await updateStatus(env,id,externalId,post);
    return json({ok:true,status:'submitted'});
   }catch(e){
    await env.DB.prepare('UPDATE daily_video_posts SET status=? WHERE id=?').bind(submitting?'needs review':'upload failed',id).run();
    throw e;
   }
  }
  return json({error:'Not found'},404);
 }catch(e){return e instanceof SafeError?json({error:e.message},e.status):json({error:'Daily video service unavailable. Check history before retrying.'},503)}
}
