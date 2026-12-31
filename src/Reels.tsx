import React,{useEffect,useState,useRef} from 'react';
import {api,jsonApi} from './api';
import {parseCsv,toReelEntries,type ReelEntry} from './reelsData.js';
const raw='https://raw.githubusercontent.com/davidshapiro13/AutomatedContentUpload/main/';
const platforms=['instagram','tiktok','youtube'];
const name=(p:string)=>({instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube'}[p]||p);
const fmt=(v:string)=>new Date(v).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const localDate=(date:Date)=>{const local=new Date(date.getTime()-date.getTimezoneOffset()*60000);return local.toISOString().slice(0,16)};
const fresh=()=>({caption:'',hashtags:'',scheduledAt:localDate(new Date(Date.now()+3600000)),platforms:[...platforms],instagramCaption:'',tiktokCaption:'',youtubeTitle:'',youtubeDescription:'',youtubePrivacy:'public',nativeSchedule:true});
type Form=ReturnType<typeof fresh>;
export function Reels(){
 const [entries,setEntries]=useState<ReelEntry[]>([]),[ready,setReady]=useState(false),[nativeAvailable,setNativeAvailable]=useState(false),[loading,setLoading]=useState(true),[message,setMessage]=useState(''),[error,setError]=useState(''),[form,setForm]=useState<Form>(fresh),[file,setFile]=useState<File|null>(null),[editing,setEditing]=useState<ReelEntry|null>(null),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[uploadedId,setUploadedId]=useState(''),[showHistory,setShowHistory]=useState(false);
 const fileInput=useRef<HTMLInputElement>(null),formRef=useRef<HTMLDivElement>(null);
 const [advanced,setAdvanced]=useState(false);
 const tz=Intl.DateTimeFormat().resolvedOptions().timeZone;
 async function refresh(){
  setLoading(true);
  try{
   const data=await jsonApi('/api/reels');setEntries(data.entries);setReady(data.ready===true);setNativeAvailable(data.nativeScheduling===true);setError('');
  }catch{
   // Existing media manifest/state are already public, so show a read-only
   // preview during the one-time Worker configuration. Never expose auth tokens.
   try{const [m,s]=await Promise.all([fetch(raw+'manifests/manifest.csv',{cache:'no-store'}),fetch(raw+'state/post_state.json',{cache:'no-store'})]);if(!m.ok||!s.ok)throw Error();setEntries(toReelEntries(parseCsv(await m.text()).rows,await s.json()));setReady(false);setError('')}
   catch{setError('Could not load your reels. Try refreshing.');setReady(false)}
  }finally{setLoading(false)}
 }
 useEffect(()=>{void refresh()},[]);
 function field<K extends keyof Form>(key:K,value:Form[K]){setForm(old=>({...old,[key]:value}))}
 function reset(){setEditing(null);setFile(null);setUploadedId('');setForm(fresh());setProgress(0);setAdvanced(false);if(fileInput.current)fileInput.current.value=''}
 function selectFile(next:File|null){setFile(next);setUploadedId('');setProgress(0);setMessage('')}
 function edit(entry:ReelEntry){
  setEditing(entry);setFile(null);setUploadedId('');setProgress(0);setForm({caption:entry.caption,hashtags:entry.hashtags,scheduledAt:localDate(new Date(entry.scheduledAt)),platforms:entry.platforms.map(x=>x.platform),instagramCaption:entry.instagramCaption,tiktokCaption:entry.tiktokCaption,youtubeTitle:entry.youtubeTitle,youtubeDescription:entry.youtubeDescription,youtubePrivacy:entry.youtubePrivacy,nativeSchedule:false});setAdvanced(false);setError('');setMessage('');if(fileInput.current)fileInput.current.value='';formRef.current?.scrollIntoView({behavior:'smooth',block:'start'})
 }
 async function upload(video:File){
  if(uploadedId)return uploadedId;
  if(video.size>1024*1024*1024)throw Error('Choose a video up to 1 GB.');
  const start=await jsonApi('/api/reels/uploads','POST',{filename:video.name,size:video.size});
  const count=Math.ceil(video.size/start.chunkSize);
  for(let part=1;part<=count;part++){
   const chunk=video.slice((part-1)*start.chunkSize,part*start.chunkSize);
   let ok=false;
   for(let retry=0;retry<3&&!ok;retry++){
    try{const r=await api('/api/reels/uploads/'+start.id+'/parts/'+part,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:chunk});if(!r.ok)throw Error((await r.json()).error||'Upload interrupted');ok=true}
    catch(e){if(retry===2)throw e;await new Promise(resolve=>setTimeout(resolve,600*(retry+1)))}
   }
   setProgress(Math.round(part/count*100));
  }
  await jsonApi('/api/reels/uploads/'+start.id+'/complete','POST',{});
  setUploadedId(start.id);return start.id;
 }
 async function save(e:React.FormEvent){
  e.preventDefault();if(!ready||busy)return;setError('');setMessage('');setBusy(true);
  try{
   if(!form.platforms.length)throw Error('Select at least one platform.');
   const date=new Date(form.scheduledAt);if(!Number.isFinite(date.getTime())||date.getTime()<Date.now()+30_000)throw Error('Choose a future publication time.');
   if(!editing&&!file&&!uploadedId)throw Error('Choose a video first.');
   const id=file?await upload(file):uploadedId;
   const payload={...form,nativeSchedule:!editing&&nativeAvailable&&form.nativeSchedule,scheduledAt:date.toISOString(),...(id?{uploadId:id}:{}),...(editing?{id:editing.id}:{})};
   await jsonApi(editing?'/api/reels/edit':'/api/reels/schedule','POST',payload);
   setMessage(editing?'Scheduled reel updated.':'Video uploaded and scheduled.');reset();await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Could not save reel.')}
  finally{setBusy(false)}
 }
 async function hold(entry:ReelEntry){
  if(!window.confirm('Put this scheduled reel on hold? It will not publish until you reschedule it.'))return;
  setBusy(true);setError('');try{await jsonApi('/api/reels/edit','POST',{id:entry.id,hold:true});setMessage('Reel put on hold.');await refresh()}catch(e){setError(e instanceof Error?e.message:'Could not hold reel.')}finally{setBusy(false)}
 }
 const upcoming=entries.filter(e=>e.status==='ready'||e.status==='hold').sort((a,b)=>Date.parse(a.scheduledAt)-Date.parse(b.scheduledAt));
 const history=entries.filter(e=>e.status!=='ready'&&e.status!=='hold');
 const isEditable=(e:ReelEntry)=>!e.nativeSchedule&&(e.status==='hold'||(e.status==='ready'&&Date.parse(e.scheduledAt)>Date.now()+5*60000));
 const renderReel=(entry:ReelEntry)=><article className="reel-item" key={entry.id}>
   <div className="reel-item-heading"><div><h3>{entry.caption||entry.file}</h3><p className="reel-meta">{fmt(entry.scheduledAt)} · {entry.file}</p></div><span className={'reel-state state-'+entry.status}>{entry.status==='ready'?'Queued':entry.status==='hold'?'On hold':entry.status}</span></div>
   <div className="reel-platforms">{entry.platforms.map(p=><div className="reel-platform" key={p.platform}><span>{name(p.platform)}</span>{p.url&&p.status==='published'?<a href={p.url} target="_blank" rel="noreferrer" className="reel-platform-status published">Published ↗</a>:<span className={'reel-platform-status '+p.status}>{({published:'Published',recorded:'Recorded success',pending:'Processing',failed:'Failed',hold:'On hold',scheduled:'Queued','platform-scheduled':'Scheduled on platform'}[p.status]||p.status)}</span>}{p.error&&p.status==='failed'&&<details className="reel-error-detail"><summary>Details</summary><span>{p.error}</span></details>}</div>)}</div>
   {entry.nativeSchedule&&entry.status==='ready'&&<p className="reel-meta">Advance scheduling · locked to prevent duplicate or outdated posts.</p>}
   {ready&&isEditable(entry)&&<div className="reel-actions"><button className="plain" disabled={busy} onClick={()=>edit(entry)}>Edit / replace</button>{entry.status==='ready'&&<button className="plain" disabled={busy} onClick={()=>void hold(entry)}>Hold</button>}</div>}
  </article>;
 return <div className="reels-page"><div className="intro"><h1>Reels</h1><p>Upload, schedule and track your videos.</p></div>
 <div className="reel-overview"><div><span>Queued</span><strong>{upcoming.filter(e=>e.status==='ready').length}</strong></div><div><span>On hold</span><strong>{upcoming.filter(e=>e.status==='hold').length}</strong></div><button className="plain" onClick={()=>void refresh()} disabled={loading||busy}>{loading?'Refreshing…':'Refresh'}</button></div>
 {!ready&&!loading&&<div className="reel-notice">Upload setup isn't connected yet. You can still view your queue and publishing history. Use your existing uploader until the Cloudflare configuration is complete.</div>}
 {message&&<div role="status" className="reel-notice success">{message}</div>}{error&&<div role="alert" className="reel-notice failure">{error}</div>}
 <div className="reels-layout"><section className="reel-panel" ref={formRef}><div className="section-heading"><h2>{editing?'Edit scheduled reel':'Schedule a reel'}</h2>{editing&&<button className="plain" onClick={reset} disabled={busy}>Cancel</button>}</div>
 <form className="reel-form" onSubmit={save}>
 <label className="reel-upload"><span>{editing?'Replace video (optional)':'Video'}</span><input ref={fileInput} type="file" accept="video/mp4,video/quicktime,video/x-m4v,.mp4,.mov,.m4v" onChange={e=>selectFile(e.currentTarget.files?.[0]||null)} disabled={!ready||busy}/>{file?<strong>{file.name} · {(file.size/1e6).toFixed(1)} MB</strong>:<small>{editing?'Keep the original or choose a replacement.':'MP4 or MOV, up to 1 GB'}</small>}</label>
 {busy&&file&&<div className="reel-progress"><progress max={100} value={progress}/><span>{progress}% uploaded</span></div>}
 <label>Caption<textarea required value={form.caption} onChange={e=>field('caption',e.target.value)} maxLength={2200} rows={3} disabled={!ready||busy}/></label>
 <label>Hashtags<input type="text" value={form.hashtags} onChange={e=>field('hashtags',e.target.value)} placeholder="#travel #boston" disabled={!ready||busy}/></label>
 <fieldset disabled={!ready||busy}><legend>Publish to</legend><div className="reel-platform-choice">{platforms.map(p=><label key={p}><input type="checkbox" checked={form.platforms.includes(p)} onChange={e=>field('platforms',e.target.checked?[...form.platforms,p]:form.platforms.filter(x=>x!==p))}/>{name(p)}</label>)}</div></fieldset>
 <label>Scheduled date & time<input type="datetime-local" required value={form.scheduledAt} onChange={e=>field('scheduledAt',e.target.value)} disabled={!ready||busy}/><small>Time zone: {tz}</small></label>
 {!editing&&nativeAvailable&&<label className="reel-advanced"><span><input type="checkbox" checked={form.nativeSchedule} onChange={e=>field('nativeSchedule',e.target.checked)} disabled={!ready||busy}/> Schedule directly with platforms</span><small>Recommended for accuracy. This locks dashboard editing and holding; turn off if you need to edit later.</small></label>}
 <button type="button" className="plain reel-advanced" onClick={()=>setAdvanced(!advanced)} disabled={!ready||busy}>{advanced?'Hide':'Show'} platform-specific captions</button>
 {advanced&&<div className="reel-advanced-fields"><label>Instagram caption<textarea rows={2} value={form.instagramCaption} onChange={e=>field('instagramCaption',e.target.value)} placeholder="Uses default caption if blank"/></label><label>TikTok caption<textarea rows={2} value={form.tiktokCaption} onChange={e=>field('tiktokCaption',e.target.value)} placeholder="Uses default caption if blank"/></label><label>YouTube title<input maxLength={100} value={form.youtubeTitle} onChange={e=>field('youtubeTitle',e.target.value)}/></label><label>YouTube description<textarea rows={2} value={form.youtubeDescription} onChange={e=>field('youtubeDescription',e.target.value)}/></label><label>YouTube privacy<select value={form.youtubePrivacy} onChange={e=>field('youtubePrivacy',e.target.value)}><option value="public">Public</option><option value="unlisted">Unlisted</option><option value="private">Private</option></select></label></div>}
 <button className="reel-primary" disabled={!ready||busy}>{busy?'Working…':editing?'Save changes':'Upload & schedule'}</button>
 </form></section><section className="reel-panel"><div className="section-heading"><h2>Publishing queue</h2><span className="task-count">{upcoming.length}</span></div>{loading&&entries.length===0?<p className="empty">Loading your reels…</p>:upcoming.length?upcoming.map(renderReel):<p className="empty">No upcoming reels.</p>}</section></div>
 <section className="reel-panel reel-history"><div className="section-heading"><h2>Publishing history</h2><button className="plain" onClick={()=>setShowHistory(!showHistory)}>{showHistory?'Show recent':'Show all'}</button></div>{(showHistory?history:history.slice(0,12)).map(renderReel)}{!history.length&&<p className="empty">No publishing history.</p>}</section></div>
}
