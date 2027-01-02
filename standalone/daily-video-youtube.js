// Independent Google OAuth credentials. Never accesses the existing Reels uploader.
export const youtubeConfigured=env=>!!(env.DAILY_VIDEO_YOUTUBE_CLIENT_ID&&env.DAILY_VIDEO_YOUTUBE_CLIENT_SECRET&&env.DAILY_VIDEO_YOUTUBE_REFRESH_TOKEN);
export const youtubeRequested=env=>!!(env.DAILY_VIDEO_YOUTUBE_CLIENT_ID||env.DAILY_VIDEO_YOUTUBE_CLIENT_SECRET||env.DAILY_VIDEO_YOUTUBE_REFRESH_TOKEN);
const assert=(ok,msg)=>{if(!ok)throw new Error(msg)};
const headers=token=>({Authorization:'Bearer '+token,Accept:'application/json'});
const idPattern=/^UC[A-Za-z0-9_-]{22}$/;
export async function googleToken(env){
 assert(youtubeConfigured(env),'Separate YouTube credentials are incomplete.');
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.DAILY_VIDEO_YOUTUBE_CLIENT_ID,client_secret:env.DAILY_VIDEO_YOUTUBE_CLIENT_SECRET,refresh_token:env.DAILY_VIDEO_YOUTUBE_REFRESH_TOKEN,grant_type:'refresh_token'}),redirect:'error'});
 assert(r.ok,'YouTube authorization failed (HTTP '+r.status+'). Reauthorize the separate channel.');
 const d=await r.json();assert(typeof d.access_token==='string'&&d.access_token,'Google did not return an access token.');return d.access_token;
}
export async function googleChannel(token){
 const r=await fetch('https://www.googleapis.com/youtube/v3/channels?part=id,snippet&mine=true',{headers:headers(token),redirect:'error'});
 assert(r.ok,'Could not verify the authorized YouTube channel (HTTP '+r.status+').');
 const d=await r.json(),a=d.items;
 assert(Array.isArray(a)&&a.length===1&&idPattern.test(a[0].id),'Google must authorize exactly one YouTube channel.');
 const c=a[0];return {platform:'youtube',accountId:c.id,name:[c.snippet?.title,c.snippet?.customUrl].filter(Boolean).join(' · ')||c.id};
}
export async function youtubePin(env){
 const row=await env.DB.prepare("SELECT value FROM daily_video_config WHERE id=2").first();
 return row?.value||null;
}
export async function verifyYouTube(env,pin){
 const token=await googleToken(env),account=await googleChannel(token);
 assert(!pin||pin===account.accountId,'The authorized YouTube channel changed. Publishing is disabled.');
 return {token,account};
}
export async function uploadYouTube(token,accountId,video,title,caption,madeForKids){
 const r=await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',{
  method:'POST',headers:{...headers(token),'Content-Type':'application/json','X-Upload-Content-Type':'video/mp4','X-Upload-Content-Length':String(video.size)},
  body:JSON.stringify({snippet:{title,description:caption,categoryId:'22'},status:{privacyStatus:'public',selfDeclaredMadeForKids:madeForKids}}),redirect:'error'});
 assert(r.ok,'YouTube could not initiate upload (HTTP '+r.status+').');
 const location=r.headers.get('Location');assert(location,'YouTube did not return an upload session.');
 const url=new URL(location);assert(url.protocol==='https:'&&['www.googleapis.com','youtube.googleapis.com'].includes(url.hostname)&&url.pathname==='/upload/youtube/v3/videos'&&!url.username&&!url.password&&!url.port,'Unexpected YouTube upload destination.');
 const uploaded=await fetch(url.href,{method:'PUT',headers:{...headers(token),'Content-Type':'video/mp4','Content-Length':String(video.size)},body:video,redirect:'error'});
 assert(uploaded.ok,'YouTube upload not confirmed (HTTP '+uploaded.status+'). Check Studio before retrying.');
 const result=await uploaded.json();assert(/^[A-Za-z0-9_-]{11}$/.test(result.id)&&result.snippet?.channelId===accountId,'YouTube upload response could not be verified. Check Studio.');
 return result;
}
export async function youtubeStatus(token,id,accountId){
 const r=await fetch('https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id='+encodeURIComponent(id),{headers:headers(token),redirect:'error'});
 assert(r.ok,'YouTube status could not be verified.');
 const item=(await r.json()).items?.[0];assert(item?.id===id&&item.snippet?.channelId===accountId,'YouTube video could not be verified.');
 return item;
}
export function resultStatus(item){
 const s=item.status||{};
 if(['failed','rejected','deleted'].includes(s.uploadStatus))return 'failed';
 if(s.uploadStatus==='processed')return s.privacyStatus==='public'?'published':'not public';
 return 'processing';
}
