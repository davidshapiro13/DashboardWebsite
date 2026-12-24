const zone='America/New_York';
const dayKey=()=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const dateValid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const clean=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max)throw new Error('Missing or invalid text field (maximum '+max+' characters)');return v.trim()};
const sourceURL=(v,wiki=false)=>{let url;try{url=new URL(clean(v,1500))}catch{throw new Error('A verified HTTPS source URL is required.')};if(url.protocol!=='https:'||url.username||url.password||(wiki&&(url.hostname!=='en.wikipedia.org'||!url.pathname.startsWith('/wiki/'))))throw new Error(wiki?'Use an English Wikipedia article URL.':'Use an HTTPS source URL.');return url.href};
const dateFrom=v=>{const d=v??dayKey();if(!dateValid(d))throw new Error('Date must be YYYY-MM-DD');return d};
const ideaSchema={type:'object',properties:{title:{type:'string',maxLength:150},description:{type:'string',maxLength:800},url:{type:'string',description:'Verified HTTPS source link'}},required:['title','description','url'],additionalProperties:false};
const tools=[
 {name:'get_daily_discoveries',description:'Read the current Eastern date and recent researched daily entries to avoid repeating topics; include optional YYYY-MM-DD date to read a specific entry.',inputSchema:{type:'object',properties:{date:{type:'string'}},additionalProperties:false}},
 {name:'publish_daily_discoveries',description:'Save or update one complete daily research edition for David’s private dashboard. Provide one researched marketing idea, one current travel opportunity, and one fun fact with an English Wikipedia link. This is idempotent by date.',inputSchema:{type:'object',properties:{date:{type:'string',description:'YYYY-MM-DD Eastern date'},marketing:ideaSchema,travel:ideaSchema,fact:{type:'object',properties:{title:{type:'string',maxLength:150},body:{type:'string',maxLength:800},url:{type:'string',description:'Verified English Wikipedia article URL'}},required:['title','body','url'],additionalProperties:false}},required:['date','marketing','travel','fact'],additionalProperties:false}}
];
function decode(row){return row?{date:row.day,marketing:{title:row.marketing_title,description:row.marketing_description,url:row.marketing_url},travel:{title:row.travel_title,description:row.travel_description,url:row.travel_url},fact:{title:row.fact_title,body:row.fact_body,url:row.fact_url},updatedAt:row.updated_at}:null}
async function read(env,day){return decode(await env.DB.prepare('SELECT * FROM daily_discoveries WHERE day=?').bind(day).first())}
async function recent(env){const r=await env.DB.prepare('SELECT * FROM daily_discoveries ORDER BY day DESC LIMIT 30').all();return (r.results??[]).map(decode)}
async function publish(env,args){
 const d=dateFrom(args.date),m=args.marketing??{},t=args.travel??{},f=args.fact??{};
 const v=[d,clean(m.title,150),clean(m.description,800),sourceURL(m.url),clean(t.title,150),clean(t.description,800),sourceURL(t.url),clean(f.title,150),clean(f.body,800),sourceURL(f.url,true),new Date().toISOString()];
 await env.DB.prepare('INSERT INTO daily_discoveries (day,marketing_title,marketing_description,marketing_url,travel_title,travel_description,travel_url,fact_title,fact_body,fact_url,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET marketing_title=excluded.marketing_title,marketing_description=excluded.marketing_description,marketing_url=excluded.marketing_url,travel_title=excluded.travel_title,travel_description=excluded.travel_description,travel_url=excluded.travel_url,fact_title=excluded.fact_title,fact_body=excluded.fact_body,fact_url=excluded.fact_url,updated_at=excluded.updated_at').bind(...v).run();
 return await read(env,d)
}
const rpcResult=(id,result)=>json({jsonrpc:'2.0',id,result});
const rpcError=(id,code,message)=>json({jsonrpc:'2.0',id,error:{code,message}});
const toolText=(v,isError=false)=>({content:[{type:'text',text:typeof v==='string'?v:JSON.stringify(v)}],isError});
async function mcp(request,env){
 let msg;try{msg=await request.json()}catch{return rpcError(null,-32700,'Parse error')}
 const id=msg.id??null;
 if(msg.method==='server/discover')return rpcResult(id,{supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
 if(msg.method==='initialize')return rpcResult(id,{protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'David Dashboard',version:'1.0.0'}});
 if(msg.method==='notifications/initialized'||msg.method==='notifications/cancelled')return new Response(null,{status:202});
 if(msg.method==='ping')return rpcResult(id,{});
 if(msg.method==='tools/list')return rpcResult(id,{tools});
 if(msg.method!=='tools/call')return rpcError(id,-32601,'Method not found');
 const args=msg.params?.arguments??{};
 try{
  if(msg.params?.name==='get_daily_discoveries'){const d=dateFrom(args.date);return rpcResult(id,toolText({today:dayKey(),entry:await read(env,d),recent:await recent(env)}))}
  if(msg.params?.name==='publish_daily_discoveries'){if(!args.date)throw new Error('Date required');return rpcResult(id,toolText({saved:await publish(env,args)}))}
  return rpcResult(id,toolText('Unknown tool',true));
 }catch(e){return rpcResult(id,toolText(e.message||'Operation failed',true))}
}
export default {async fetch(request,env){
 const url=new URL(request.url);
 if(url.pathname==='/mcp'&&request.method==='POST')return mcp(request,env);
 if(url.pathname==='/api/daily'&&request.method==='POST'){
  // Private dispatch authenticates service callers. JSON-only requests and same-origin
  // browser requests avoid cross-origin form writes.
  if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return json({error:'JSON required'},415);
  const origin=request.headers.get('Origin');
  if(origin&&origin!==url.origin)return json({error:'Origin not allowed'},403);
  try{const args=await request.json();if(!args.date)throw new Error('Date required');return json({saved:await publish(env,args)})}
  catch(e){return json({error:e.message||'Could not save edition'},400)}
 }
 if(url.pathname==='/api/daily'&&request.method==='GET'){
  try{return json({date:dayKey(),edition:await read(env,dayKey())})}catch{return json({error:'Daily discoveries unavailable'},503)}
 }
 // Owner-only Sites dispatch authenticates all routes including service and MCP access.
 // A public deployment would require additional authorization; keep this Site private.
 if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405});
 const asset=ASSETS[url.pathname];
 if(!asset)return new Response('Not found',{status:404});
 return new Response(request.method==='HEAD'?null:asset.body,{headers:{'Content-Type':asset.contentType,'Cache-Control':url.pathname.startsWith('/assets/')?'public, max-age=31536000, immutable':'no-cache','X-Content-Type-Options':'nosniff'}});
}};
