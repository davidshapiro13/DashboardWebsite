import {buildPushPayload} from '@block65/webcrypto-web-push';

const zone='America/New_York';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const configured=env=>!!(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY);
const idOf=async endpoint=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(endpoint))),b=>b.toString(16).padStart(2,'0')).join('');
export async function initPush(env){
 await env.DB.batch([
  'CREATE TABLE IF NOT EXISTS push_subscriptions (id TEXT PRIMARY KEY, subscription TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS push_deliveries (subscription_id TEXT NOT NULL, day TEXT NOT NULL, status TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(subscription_id,day))'
 ].map(sql=>env.DB.prepare(sql)));
}
export function validateSubscription(s){
 if(!s||typeof s.endpoint!=='string'||s.endpoint.length>2048)throw new Error('Invalid subscription.');
 const u=new URL(s.endpoint),host=u.hostname;
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!(host==='web.push.apple.com'||host.endsWith('.push.apple.com')||host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||host.endsWith('.notify.windows.com')))throw new Error('Unsupported push service.');
 if(!/^[A-Za-z0-9_-]{87}={0,2}$/.test(s.keys?.p256dh??'')||!/^[A-Za-z0-9_-]{22}={0,2}$/.test(s.keys?.auth??''))throw new Error('Invalid subscription keys.');
 return {endpoint:u.href,expirationTime:null,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}};
}
export function easternClock(date){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
 return {day:parts.year+'-'+parts.month+'-'+parts.day,hour:Number(parts.hour),minute:Number(parts.minute)};
}
export function unfinishedToday(records,date){
 const items=Array.isArray(records)?records:[];
 const pending=items.filter(t=>t.kind!=='daily-template'&&!t.skipped&&!t.done&&t.date===date);
 const existing=new Set(items.map(t=>t.id));
 for(const t of items)if(t.kind==='daily-template'&&t.active!==false&&t.date<=date&&!existing.has('daily:'+t.id+':'+date))pending.push({title:t.title});
 return pending;
}
export async function sendPush(env,subscription,message){
 const payload=await buildPushPayload({data:JSON.stringify(message),options:{ttl:3600,urgency:'normal'}},subscription,{subject:'https://dashboard.davidsshapiro.com',publicKey:env.VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY});
 const result=await fetch(subscription.endpoint,{...payload,redirect:'error',signal:AbortSignal.timeout(15000)});
 return result.status;
}
export async function pushApi(req,env){
 await initPush(env);
 if(req.method==='GET')return json({configured:configured(env),publicKey:env.VAPID_PUBLIC_KEY??null,time:'21:00',timezone:zone});
 if(req.method!=='POST')return json({error:'Method not allowed.'},405);
 try{
  const body=await req.json(),s=validateSubscription(body.subscription),id=await idOf(s.endpoint);
  if(body.action==='status'){
   const row=await env.DB.prepare('SELECT enabled FROM push_subscriptions WHERE id=?').bind(id).first();
   return json({enabled:row?.enabled===1});
  }
  if(body.action==='unsubscribe'){
   await env.DB.prepare('DELETE FROM push_subscriptions WHERE id=?').bind(id).run();
   return json({enabled:false});
  }
  if(!configured(env))return json({error:'Notifications are not configured on the server yet.'},503);
  if(body.action==='subscribe'){
   const count=await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first();
   const existing=await env.DB.prepare('SELECT id FROM push_subscriptions WHERE id=?').bind(id).first();
   if(!existing&&count.n>=10)return json({error:'Ten devices are already connected. Disable an old device first.'},400);
   await env.DB.prepare('INSERT INTO push_subscriptions (id,subscription,enabled,updated_at) VALUES (?,?,1,?) ON CONFLICT(id) DO UPDATE SET subscription=excluded.subscription,enabled=1,updated_at=excluded.updated_at').bind(id,JSON.stringify(s),new Date().toISOString()).run();
   return json({enabled:true});
  }
  if(body.action==='test'){
   const existing=await env.DB.prepare('SELECT id FROM push_subscriptions WHERE id=? AND enabled=1').bind(id).first();
   if(!existing)return json({error:'Enable reminders on this device first.'},400);
   const status=await sendPush(env,s,{title:'Dashboard reminders are ready',body:'At 9 PM Eastern, I’ll remind you only if tasks are unfinished.',tag:'dashboard-test'});
   if(status===404||status===410)await env.DB.prepare('DELETE FROM push_subscriptions WHERE id=?').bind(id).run();
   if(status<200||status>=300)return json({error:'The push service did not accept the test. Try enabling reminders again.'},502);
   return json({accepted:true});
  }
  return json({error:'Unknown notification action.'},400);
 }catch{return json({error:'Could not update notifications. Check the subscription and try again.'},400)}
}
export async function nightlyReminders(env,date=new Date(),send=sendPush){
 const clock=easternClock(date);
 // Two UTC hours cover both Eastern daylight and standard time. Runs at 9:00,
 // 9:05 and 9:10 retry only failed sends, using the per-device daily receipt.
 if(!configured(env)||clock.hour!==21||clock.minute>=15)return;
 await initPush(env);
 const stored=await env.DB.prepare("SELECT value FROM dashboard_state WHERE key='tasks'").first();
 const pending=unfinishedToday(stored?JSON.parse(stored.value):[],clock.day);
 if(!pending.length)return;
 const result=await env.DB.prepare('SELECT id,subscription FROM push_subscriptions WHERE enabled=1').all();
 for(const device of result.results??[]){
  const claimed=await env.DB.prepare("INSERT INTO push_deliveries (subscription_id,day,status,updated_at) VALUES (?,?,'sending',?) ON CONFLICT(subscription_id,day) DO UPDATE SET status='sending',updated_at=excluded.updated_at WHERE push_deliveries.status='failed'").bind(device.id,clock.day,date.toISOString()).run();
  if(!claimed.meta?.changes)continue;
  let status='failed';
  try{
   const titles=pending.slice(0,3).map(t=>String(t.title).slice(0,90)).join(' · ');
   const code=await send(env,JSON.parse(device.subscription),{title:pending.length+' '+(pending.length===1?'task':'tasks')+' left today',body:titles+(pending.length>3?' · +'+(pending.length-3)+' more':''),tag:'dashboard-'+clock.day});
   if(code>=200&&code<300)status='sent';
   if(code===404||code===410)await env.DB.prepare('DELETE FROM push_subscriptions WHERE id=?').bind(device.id).run();
  }catch{/* Do not log subscription endpoints, keys, or task contents. */}
  await env.DB.prepare('UPDATE push_deliveries SET status=?,updated_at=? WHERE subscription_id=? AND day=?').bind(status,new Date().toISOString(),device.id,clock.day).run();
 }
 await env.DB.prepare('DELETE FROM push_deliveries WHERE day<?').bind(new Date(date.getTime()-35*86400000).toISOString().slice(0,10)).run();
}
