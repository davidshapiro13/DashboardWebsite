import {pushApi,nightlyReminders} from './push.js';
import {dailyVideoApi} from './daily-video.js';
import {dailyCloudApi} from './daily-video-cloud.js';
import {reelsApi,checkReelsSchedule} from './reels.js';
import {oauthWrap} from './oauth.js';
import privateApp from '../worker/index.js';
const allowed=new Set(['https://dashboard.davidsshapiro.com','https://davidshapiro13.github.io']);
const encoder=new TextEncoder();
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const digest=async v=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(v)));
const equal=async(a,b)=>{if(!a||!b)return false;const x=await digest(a),y=await digest(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x.charCodeAt(i)^y.charCodeAt(i);return diff===0};
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const ttl=30*86400;
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const keys=new Set(['tasks','goals','ideas','notes']);
let initialized;
async function init(env){
 if(!initialized)initialized=env.DB.batch([
  'CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS login_attempts (client TEXT PRIMARY KEY, bucket INTEGER NOT NULL, attempts INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS dashboard_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1)',
  'CREATE TABLE IF NOT EXISTS daily_discoveries (day TEXT PRIMARY KEY NOT NULL, marketing_title TEXT NOT NULL, marketing_description TEXT NOT NULL, marketing_url TEXT NOT NULL, travel_title TEXT NOT NULL, travel_description TEXT NOT NULL, travel_url TEXT NOT NULL, fact_title TEXT NOT NULL, fact_body TEXT NOT NULL, fact_url TEXT NOT NULL, updated_at TEXT NOT NULL)',
  "CREATE TABLE IF NOT EXISTS research_requests (id TEXT PRIMARY KEY NOT NULL, question TEXT NOT NULL, due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','cancelled','archived')), result TEXT, sources TEXT, created_at TEXT NOT NULL, completed_at TEXT)"
 ].map(sql=>env.DB.prepare(sql))).catch(e=>{initialized=undefined;throw e});
 await initialized;
}
const now=()=>Math.floor(Date.now()/1000);
const tokenOf=req=>req.headers.get('Authorization')?.match(/^Bearer ([a-zA-Z0-9_-]{32,256})$/)?.[1]||'';
async function ownerSession(req,env){
 const token=tokenOf(req); if(!token)return null; const hash=await digest(token);
 const session=await env.DB.prepare('SELECT expires FROM sessions WHERE token_hash=? AND expires>?').bind(hash,now()).first();
 return session?hash:null;
}
function validData(key,v){
 if(key==='notes')return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.entries(v).every(([d,n])=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&typeof n==='string');
 if(!Array.isArray(v))return false;
 const str=(x)=>typeof x==='string';
 return v.every(x=>x&&typeof x==='object'&&str(x.id)&&str(x.title)&&(
 key==='tasks'?str(x.date)&&typeof x.done==='boolean':
 key==='goals'?['week','month'].includes(x.period)&&str(x.key)&&typeof x.done==='boolean':
 ['travel','marketing'].includes(x.category)&&str(x.description)&&['new','saved','dismissed'].includes(x.status)&&(!x.url||/^https:\/\//.test(x.url))));
}
async function handle(req,env){
 const url=new URL(req.url), p=url.pathname, method=req.method, origin=req.headers.get('Origin');
 if(origin&&!allowed.has(origin))return response({error:'Origin not allowed'},403);
 if(method==='OPTIONS')return new Response(null,{status:204});
 if(p==='/health'&&method==='GET')return response({ready:!!env.DASHBOARD_PASSWORD&&!!env.DB});
 if(!env.DASHBOARD_PASSWORD||!env.DB)return response({error:'Dashboard backend is not configured.'},503);
 const reelBinary=method==='PUT'&&/^\/api\/reels\/uploads\/[a-f0-9-]{36}\/parts\/\d+$/.test(p);
 const dailyBinary=method==='POST'&&p==='/api/daily-video/publish';
 const cloudBinary=method==='PUT'&&/^\/api\/daily-video\/cloud\/[0-9a-f-]{36}\/(part\/\d+|result)$/.test(p);
 if(dailyBinary&&(!req.headers.get('Content-Type')?.startsWith('multipart/form-data')||Number(req.headers.get('Content-Length')||0)>48*1024*1024))return response({error:'Invalid or oversized upload.'},413);
 if((method==='POST'||method==='PUT')&&!reelBinary&&!dailyBinary&&!cloudBinary){
  if(!(req.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return response({error:'JSON required'},415);
  if(Number(req.headers.get('Content-Length')||0)>2000000)return response({error:'Request too large'},413);
 }
 await init(env);
 if(p==='/api/login'&&method==='POST'){
  if(!origin)return response({error:'Browser origin required'},403);
  const client=await digest(req.headers.get('CF-Connecting-IP')||'unknown'),bucket=Math.floor(now()/900);
  await env.DB.prepare('INSERT INTO login_attempts (client,bucket,attempts) VALUES (?,?,1) ON CONFLICT(client) DO UPDATE SET attempts=CASE WHEN bucket=excluded.bucket THEN attempts+1 ELSE 1 END,bucket=excluded.bucket').bind(client,bucket).run();
  const row=await env.DB.prepare('SELECT attempts FROM login_attempts WHERE client=?').bind(client).first();
  if(row.attempts>8)return response({error:'Too many attempts. Try again in 15 minutes.'},429);
  const body=await req.json();
  if(typeof body.password!=='string'||body.password.length>256||!await equal(body.password,env.DASHBOARD_PASSWORD))return response({error:'Incorrect password.'},401);
  await env.DB.prepare('DELETE FROM login_attempts WHERE client=?').bind(client).run();
  await env.DB.prepare('DELETE FROM sessions WHERE expires<=?').bind(now()).run();
  const token=random(),expires=now()+ttl;
  await env.DB.prepare('INSERT INTO sessions (token_hash,expires) VALUES (?,?)').bind(await digest(token),expires).run();
  return response({token,expires});
 }
 // Render credential is isolated from login, research and publishing.
 if(p.startsWith('/api/daily-video/cloud/')&&env.DAILY_VIDEO_RENDER_SECRET&&await equal(tokenOf(req),env.DAILY_VIDEO_RENDER_SECRET))return dailyCloudApi(req,env,true);
 const isResearch=!!env.RESEARCH_API_KEY&&await equal(tokenOf(req),env.RESEARCH_API_KEY);
 const session=isResearch?null:await ownerSession(req,env);
 if(!session&&!isResearch)return response({error:'Sign in required.'},401);
 if(p==='/api/logout'&&method==='POST'&&session){
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(session).run();return response({ok:true});
 }
 if(p==='/api/push'&&session)return pushApi(req,env);
 if(p==='/api/daily-video/cloud'||p.startsWith('/api/daily-video/cloud/'))return session?dailyCloudApi(req,env):response({error:'Owner session required.'},403);
 if(p==='/api/daily-video'||p.startsWith('/api/daily-video/'))return session?dailyVideoApi(req,env):response({error:'Owner session required.'},403);
 if(p==='/api/reels'||p.startsWith('/api/reels/'))return session?reelsApi(req,env):response({error:'Owner session required.'},403);
 if(p==='/api/state'&&method==='GET'&&session){
  const rows=(await env.DB.prepare('SELECT key,value,revision FROM dashboard_state').all()).results||[];
  return response({data:Object.fromEntries(rows.filter(r=>keys.has(r.key)).map(r=>[r.key,JSON.parse(r.value)])),revisions:Object.fromEntries(rows.map(r=>[r.key,r.revision]))});
 }
 if(p==='/api/state'&&method==='PUT'&&session){
  const body=await req.json(),key=body.key,value=body.value,rev=body.revision;
  if(!keys.has(key)||!validData(key,value)||!Number.isInteger(rev)||rev<0)return response({error:'Invalid dashboard data.'},400);
  const json=JSON.stringify(value); if(json.length>1000000)return response({error:'Data too large'},413);
  const change=rev===0?await env.DB.prepare('INSERT INTO dashboard_state (key,value,revision) VALUES (?,?,1) ON CONFLICT(key) DO NOTHING').bind(key,json).run():await env.DB.prepare('UPDATE dashboard_state SET value=?,revision=revision+1 WHERE key=? AND revision=?').bind(json,key,rev).run();
  if(!change.meta?.changes)return response({error:'Another device updated this section. Export changes before reloading.'},409);
  return response({revision:rev+1});
 }
 if(p==='/api/daily'||p==='/api/requests'||p==='/mcp'){
  if(p==='/mcp'&&!isResearch)return response({error:'Research API key required.'},403);
  if(isResearch&&p==='/api/requests'&&method==='GET'&&url.searchParams.get('due')!=='1')return response({error:'Only due requests are available to researchers.'},403);
  if(p==='/api/daily'&&method==='POST'&&!isResearch)return response({error:'Research API key required.'},403);
  if(p==='/api/requests'&&method==='POST'){
   const body=await req.clone().json();
   if(isResearch?body.action!=='complete':!['create','hide'].includes(body.action))return response({error:'Action not permitted.'},403);
  }
  const headers=new Headers(req.headers);headers.delete('Origin'); // Verified above, then pass to shared API.
  return privateApp.fetch(new Request(req,{headers}),env);
 }
 return response({error:'Not found'},404);
}
const app=oauthWrap({async fetch(req,env){
 let res;try{res=await handle(req,env)}catch{res=response({error:'Service temporarily unavailable.'},503)}
 const headers=new Headers(res.headers); const origin=req.headers.get('Origin');
 if(origin&&allowed.has(origin)){headers.set('Access-Control-Allow-Origin',origin);headers.set('Access-Control-Allow-Methods','GET, POST, PUT, OPTIONS');headers.set('Access-Control-Allow-Headers','Authorization, Content-Type');headers.set('Vary','Origin');}
 headers.set('Cache-Control','no-store');return new Response(res.body,{status:res.status,headers});
}});

export default {...app,async scheduled(event,env,ctx){if(event.cron==='*/5 * * * *'){ctx.waitUntil(checkReelsSchedule(env,new Date(event.scheduledTime)).then(result=>console.log('Reels schedule:',JSON.stringify(result))));}else{ctx.waitUntil(nightlyReminders(env,new Date(event.scheduledTime)));}}};


