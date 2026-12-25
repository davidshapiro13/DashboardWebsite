// Private, single-owner OAuth authorization code + PKCE adapter for the dashboard MCP.
// No OAuth token grants access to planner/owner endpoints.
export function oauthWrap(baseApp) {
 const scope='research offline_access', cb='https://chatgpt.com/connector_platform_oauth_redirect';
 const now=()=>Math.floor(Date.now()/1000), random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
 const sha=async(s)=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
 const hash=async(s)=>Array.from(await sha(s),b=>b.toString(16).padStart(2,'0')).join('');
 const pkce=async(s)=>btoa(String.fromCharCode(...await sha(s))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const equal=async(a,b)=>{if(!a||!b)return false;const x=await sha(a),y=await sha(b);let d=0;for(let i=0;i<x.length;i++)d|=x[i]^y[i];return d===0};
 const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
 const err=(error,status=400)=>json({error},status);
 const validId=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 const scopeValid=s=>!s||s.split(/\s+/).every(x=>['research','offline_access'].includes(x));
 const allowedRedirect=s=>s===cb||/^https:\/\/chatgpt\.com\/connector\/oauth\/[a-zA-Z0-9_-]{8,128}$/.test(s);
 let initialized;
 async function init(env){
  if(!initialized)initialized=env.DB.batch([
   'CREATE TABLE IF NOT EXISTS oauth_clients (id TEXT PRIMARY KEY, redirects TEXT NOT NULL)',
   'CREATE TABLE IF NOT EXISTS oauth_pending (id TEXT PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER NOT NULL)',
   'CREATE TABLE IF NOT EXISTS oauth_codes (id TEXT PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER NOT NULL)',
   'CREATE TABLE IF NOT EXISTS oauth_access (id TEXT PRIMARY KEY, client TEXT NOT NULL, resource TEXT NOT NULL, expires INTEGER NOT NULL)',
   'CREATE TABLE IF NOT EXISTS oauth_refresh (id TEXT PRIMARY KEY, client TEXT NOT NULL, resource TEXT NOT NULL, expires INTEGER NOT NULL)',
   'CREATE TABLE IF NOT EXISTS login_attempts (client TEXT PRIMARY KEY, bucket INTEGER NOT NULL, attempts INTEGER NOT NULL)'
  ].map(s=>env.DB.prepare(s))).catch(e=>{initialized=undefined;throw e});
  await initialized;
 }
 async function row(env,table,id){return await env.DB.prepare('SELECT * FROM '+table+' WHERE id=?').bind(id).first()}
 async function take(env,table,id){return (await env.DB.prepare('DELETE FROM '+table+' WHERE id=?').bind(id).run()).meta?.changes===1}
 function html(nonce,message=''){
  const h={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://chatgpt.com; frame-ancestors 'none'; base-uri 'none'",'Referrer-Policy':'same-origin','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Set-Cookie':'__Host-dashboard_oauth='+nonce+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=600'};
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>David’s Dashboard – Research authorization</title><style>body{font-family:system-ui,sans-serif;background:#f6f5f1;color:#222;max-width:420px;margin:10vh auto;padding:24px}input,button{box-sizing:border-box;width:100%;font:inherit;padding:12px;margin:8px 0;border-radius:8px;border:1px solid #aaa}button{background:#202733;color:white;border:0}p{line-height:1.5}small{color:#555}</style><h1>Connect your dashboard</h1><p>Authorize ChatGPT to read due research requests and publish research. Your tasks, goals and notes remain private.</p><form method="post" action="/oauth/authorize"><input type="hidden" name="nonce" value="'+nonce+'"><label for="password">Dashboard password</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="256"><button type="submit">Authorize research access</button></form><p role="alert">'+message+'</p><small>Only approve if you started this connection in ChatGPT.</small></html>',{headers:h});
 }
 async function issue(env,client,resource){
  const access=random(),refresh=random();
  await env.DB.batch([
   env.DB.prepare('INSERT INTO oauth_access VALUES (?,?,?,?)').bind(await hash(access),client,resource,now()+3600),
   env.DB.prepare('INSERT INTO oauth_refresh VALUES (?,?,?,?)').bind(await hash(refresh),client,resource,now()+90*86400)
  ]);
  return json({access_token:access,token_type:'Bearer',expires_in:3600,refresh_token:refresh,scope});
 }
 async function dispatch(req,env){
  const u=new URL(req.url),origin=u.origin,resource=origin+'/mcp',p=u.pathname,method=req.method;
  const challenge=()=>json({error:'Research authorization required'},401,{'WWW-Authenticate':'Bearer resource_metadata="'+origin+'/.well-known/oauth-protected-resource/mcp", scope="research"'});
  if(p==='/.well-known/oauth-protected-resource'||p==='/.well-known/oauth-protected-resource/mcp')return method==='GET'?json({resource,authorization_servers:[origin],scopes_supported:['research','offline_access'],bearer_methods_supported:['header']}):err('method_not_allowed',405);
  if(p==='/.well-known/oauth-authorization-server')return method==='GET'?json({issuer:origin,authorization_endpoint:origin+'/oauth/authorize',token_endpoint:origin+'/oauth/token',registration_endpoint:origin+'/oauth/register',response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],token_endpoint_auth_methods_supported:['none'],code_challenge_methods_supported:['S256'],scopes_supported:['research','offline_access'],authorization_response_iss_parameter_supported:true}):err('method_not_allowed',405);
  if(p!=='/mcp'&&!p.startsWith('/oauth/'))return baseApp.fetch(req,env);
  if(!env.DB||!env.DASHBOARD_PASSWORD)return err('temporarily_unavailable',503);
  await init(env);
  if(p==='/mcp'){
   if(method!=='POST')return new Response(null,{status:405,headers:{Allow:'POST'}});
   const token=req.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
   if(token){
    const access=await row(env,'oauth_access',await hash(token));
    if(access&&access.expires>now()&&access.resource===resource){
     const headers=new Headers(req.headers);headers.delete('Origin');
     return baseApp.fetch(new Request(req,{headers}),{...env,RESEARCH_API_KEY:token});
    }
   }
   const res=await baseApp.fetch(req,env);
   return res.status===401?challenge():res;
  }
  if(p==='/oauth/register'&&method==='POST'){
   if(Number(req.headers.get('Content-Length')||0)>10000)return err('invalid_client_metadata');
   const a=await req.json();
   if(!Array.isArray(a.redirect_uris)||!a.redirect_uris.length||a.redirect_uris.length>3||!a.redirect_uris.every(allowedRedirect)||a.token_endpoint_auth_method&&a.token_endpoint_auth_method!=='none')return err('invalid_client_metadata');
   const id=random();await env.DB.prepare('INSERT INTO oauth_clients VALUES (?,?)').bind(id,JSON.stringify(a.redirect_uris)).run();
   return json({client_id:id,client_id_issued_at:now(),redirect_uris:a.redirect_uris,token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code'],scope},201);
  }
  if(p==='/oauth/authorize'&&method==='GET'){
   const a=Object.fromEntries(u.searchParams);
   const client=validId(a.client_id)?await row(env,'oauth_clients',a.client_id):null;
   if(!client||!JSON.parse(client.redirects).includes(a.redirect_uri)||!allowedRedirect(a.redirect_uri))return err('invalid_client');
   if(a.response_type!=='code'||a.code_challenge_method!=='S256'||!/^[A-Za-z0-9_-]{43}$/.test(a.code_challenge||'')||(a.resource&&a.resource!==resource)||!scopeValid(a.scope)||typeof a.state!=='string'||!a.state||a.state.length>1024)return err('invalid_request');
   const nonce=random();await env.DB.prepare('DELETE FROM oauth_pending WHERE expires<=?').bind(now()).run();
   await env.DB.prepare('INSERT INTO oauth_pending VALUES (?,?,?)').bind(await hash(nonce),JSON.stringify({client:a.client_id,redirect:a.redirect_uri,challenge:a.code_challenge,state:a.state,resource}),now()+600).run();
   return html(nonce);
  }
  if(p==='/oauth/authorize'&&method==='POST'){
   if(!(req.headers.get('Content-Type')||'').toLowerCase().startsWith('application/x-www-form-urlencoded'))return err('invalid_request');
   const a=Object.fromEntries(new URLSearchParams(await req.text()));
   if(!validId(a.nonce))return err('invalid_request');
   // Safari/privacy contexts can submit form POST with Origin:null. The random,
   // host-only, SameSite cookie binds a pending grant to the browser in that case.
   const requestOrigin=req.headers.get('Origin');
   const cookie=req.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-dashboard_oauth=([a-f0-9]{64})(?:;|$)/)?.[1];
   if(requestOrigin!==origin&&(![null,'null'].includes(requestOrigin)||!await equal(cookie,a.nonce)))return err('invalid_request');
   const id=await hash(a.nonce),pending=await row(env,'oauth_pending',id);
   if(!pending||pending.expires<=now())return err('expired_request');
   const client=await hash(req.headers.get('CF-Connecting-IP')||'unknown'),bucket=Math.floor(now()/900);
   await env.DB.prepare('INSERT INTO login_attempts (client,bucket,attempts) VALUES (?,?,1) ON CONFLICT(client) DO UPDATE SET attempts=CASE WHEN bucket=excluded.bucket THEN attempts+1 ELSE 1 END,bucket=excluded.bucket').bind(client,bucket).run();
   if((await env.DB.prepare('SELECT attempts FROM login_attempts WHERE client=?').bind(client).first()).attempts>8)return html(a.nonce,'Too many attempts. Try again in 15 minutes.');
   if(typeof a.password!=='string'||a.password.length>256||!await equal(a.password,env.DASHBOARD_PASSWORD))return html(a.nonce,'Incorrect dashboard password.');
   if(!await take(env,'oauth_pending',id))return err('expired_request');
   await env.DB.prepare('DELETE FROM login_attempts WHERE client=?').bind(client).run();
   const data=JSON.parse(pending.payload),code=random();
   await env.DB.prepare('DELETE FROM oauth_codes WHERE expires<=?').bind(now()).run();
   await env.DB.prepare('INSERT INTO oauth_codes VALUES (?,?,?)').bind(await hash(code),pending.payload,now()+120).run();
   const redirect=new URL(data.redirect);redirect.searchParams.set('code',code);redirect.searchParams.set('state',data.state);redirect.searchParams.set('iss',origin);
   return new Response(null,{status:303,headers:{Location:redirect.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Set-Cookie':'__Host-dashboard_oauth=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'}});
  }
  if(p==='/oauth/token'&&method==='POST'){
   if(!(req.headers.get('Content-Type')||'').startsWith('application/x-www-form-urlencoded'))return err('invalid_request');
   const a=Object.fromEntries(new URLSearchParams(await req.text()));
   if(!validId(a.client_id)||!await row(env,'oauth_clients',a.client_id)||(a.resource&&a.resource!==resource)||!scopeValid(a.scope))return err('invalid_client');
   if(a.grant_type==='authorization_code'){
    if(!validId(a.code)||!/^[A-Za-z0-9._~-]{43,128}$/.test(a.code_verifier||''))return err('invalid_grant');
    const id=await hash(a.code),code=await row(env,'oauth_codes',id);
    if(!code||code.expires<=now())return err('invalid_grant');
    const data=JSON.parse(code.payload);
    if(data.client!==a.client_id||data.redirect!==a.redirect_uri||data.resource!==resource||data.challenge!==await pkce(a.code_verifier)||!await take(env,'oauth_codes',id))return err('invalid_grant');
    return issue(env,a.client_id,resource);
   }
   if(a.grant_type==='refresh_token'){
    if(!validId(a.refresh_token))return err('invalid_grant');
    const id=await hash(a.refresh_token),r=await row(env,'oauth_refresh',id);
    if(!r||r.expires<=now()||r.resource!==resource||r.client!==a.client_id||!await take(env,'oauth_refresh',id))return err('invalid_grant');
    return issue(env,a.client_id,resource);
   }
   return err('unsupported_grant_type');
  }
  return err('not_found',404);
 }
 return {async fetch(req,env){try{return await dispatch(req,env)}catch{return err('temporarily_unavailable',503)}}};
}
