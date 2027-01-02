import React,{useEffect,useRef,useState} from 'react';
import {api,jsonApi} from './api';
import {capture,cameraType,renderVideo} from './dailyVideoMedia';
type Account={platform:string;name:string;accountId:string};
type Entry={id:string;day:string;title:string;status:string;results:{platform:string;status:string;url:string|null}[]};
type Data={ready:boolean;accounts:Account[];pendingAccounts?:Account[];pendingYouTube?:Account|null;history:Entry[];day:string;error:string};
const label=(p:string)=>({instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube'}[p]||p);
function useUrl(blob:Blob|null){const [url,setUrl]=useState('');useEffect(()=>{if(!blob){setUrl('');return}const next=URL.createObjectURL(blob);setUrl(next);return()=>URL.revokeObjectURL(next)},[blob]);return url}
export function DailyVideo(){
 const [data,setData]=useState<Data|null>(null),[source,setSource]=useState<Blob|null>(null),[output,setOutput]=useState<Blob|null>(null),[overlay,setOverlay]=useState(''),[caption,setCaption]=useState(''),[title,setTitle]=useState(''),[camera,setCamera]=useState(false),[recording,setRecording]=useState(false),[busy,setBusy]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[elapsed,setElapsed]=useState(0),[consent,setConsent]=useState(false),[madeForKids,setMadeForKids]=useState('');
 const live=useRef<HTMLVideoElement>(null),stream=useRef<MediaStream|null>(null),recorder=useRef<MediaRecorder|null>(null),timer=useRef<number>(0),attempt=useRef(''),mounted=useRef(true);
 const sourceUrl=useUrl(source),outputUrl=useUrl(output);
 function stopCamera(){stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;setCamera(false)}
 async function refresh(){try{setData(await jsonApi('/api/daily-video'))}catch{setData(null)}}
 useEffect(()=>{mounted.current=true;void refresh();const interval=setInterval(()=>void refresh(),30000);return()=>{mounted.current=false;clearInterval(interval);clearInterval(timer.current);if(recorder.current?.state==='recording')recorder.current.stop();stream.current?.getTracks().forEach(t=>t.stop())}},[]);
 useEffect(()=>{if(camera&&live.current)live.current.srcObject=stream.current},[camera]);
 function replace(blob:Blob){setSource(blob);setOutput(null);setConsent(false);attempt.current='';setError('');setMessage('')}
 async function openCamera(){setError('');try{
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')throw Error('Camera recording is unavailable in this browser. Upload an existing clip instead.');
  const next=await navigator.mediaDevices.getUserMedia({audio:true,video:{facingMode:'user',width:{ideal:720},height:{ideal:1280}}});
  if(!mounted.current){next.getTracks().forEach(t=>t.stop());return}
  stream.current=next;setCamera(true);
 }catch(e){setError(e instanceof Error?e.message:'Could not open camera. Check permissions.')}}
 async function confirmAccounts(){
  if(!data?.pendingAccounts?.length||busy)return;
  setBusy('Confirming accounts…');setError('');
  try{await jsonApi('/api/daily-video/confirm-accounts','POST',{confirm:true,accounts:data.pendingAccounts});await refresh()}catch(e){setError(e instanceof Error?e.message:'Could not confirm accounts.')}finally{setBusy('')}
 }
 async function confirmYouTube(){
  if(!data?.pendingYouTube||busy)return;
  setBusy('Confirming YouTube…');setError('');
  try{await jsonApi('/api/daily-video/confirm-youtube','POST',{confirm:true,account:data.pendingYouTube});await refresh()}catch(e){setError(e instanceof Error?e.message:'Could not confirm YouTube.')}finally{setBusy('')}
 }
 function start(){if(!stream.current)return;try{
  const type=cameraType();if(!type)throw Error('Recording format is not supported.');
  const r=capture(stream.current,type);recorder.current=r.recorder;r.recorder.start(1000);setElapsed(0);setRecording(true);const started=Date.now();
  timer.current=window.setInterval(()=>{const n=Math.floor((Date.now()-started)/1000);setElapsed(n);if(n>=90&&r.recorder.state==='recording')r.recorder.stop()},250);
  void r.done.then(blob=>{if(mounted.current)replace(blob)}).catch(e=>setError(e.message)).finally(()=>{clearInterval(timer.current);if(mounted.current){setRecording(false);stopCamera()}});
 }catch(e){setError(e instanceof Error?e.message:'Could not start recording.')}}
 async function prepare(){if(!source)return;setBusy('Rendering preview…');setError('');setConsent(false);
 try{const blob=await renderVideo(source,overlay);if(blob.size>45*1024*1024)throw Error('Rendered video exceeds 45 MiB. Record a shorter clip.');setOutput(blob);attempt.current=crypto.randomUUID()}catch(e){setError(e instanceof Error?e.message:'Could not render video.')}finally{setBusy('')}}
 async function publish(e:React.FormEvent){e.preventDefault();if(!output||!consent||!data?.ready||busy)return;
  setBusy('Uploading and submitting…');setError('');setMessage('');
  try{const f=new FormData();f.set('id',attempt.current);f.set('video',output,'daily-video.mp4');f.set('title',title);f.set('caption',caption);f.set('targets',JSON.stringify(data.accounts));f.set('consent','yes');f.set('madeForKids',madeForKids);const r=await api('/api/daily-video/publish',{method:'POST',body:f});const result=await r.json();if(!r.ok||!result.ok)throw Error(result.error||'Publishing failed.');setMessage(result.message||'Submitted. Check each platform below for confirmed publication.');setConsent(false);setSource(null);setOutput(null);setOverlay('');setCaption('');setTitle('');setMadeForKids('');attempt.current=''}catch(e){setError((e instanceof Error?e.message:'Publishing failed.')+' Check history before attempting another submission.')}finally{setBusy('');await refresh()}}
 const history=data?.history||[],days=new Set(history.filter(h=>h.status==='published').map(h=>h.day));
 const today=data?.day||'';let streak=0;if(today){const date=new Date(today+'T12:00:00Z');if(!days.has(today))date.setUTCDate(date.getUTCDate()-1);while(days.has(date.toISOString().slice(0,10))){streak++;date.setUTCDate(date.getUTCDate()-1)}}
 return <div className="daily-video"><div className="intro"><h1>Daily video</h1><p>One take. One day at a time.</p></div>
 <div className="reel-overview"><div><span>Days published</span><strong>{days.size}</strong></div><div><span>Daily streak</span><strong>{streak}</strong></div><div><span>Today</span><strong>{days.has(today)?'Done':'Not yet'}</strong></div></div>
 {!data?.ready&&<p className="reel-notice">{data?.error||'Publishing is locked until the separate accounts are connected.'} You can record and prepare a preview now.</p>}
 {error&&<div role="alert" className="reel-notice failure">{error}</div>}{message&&<div role="status" className="reel-notice success">{message}</div>}
 <div className="reels-layout"><section className="reel-panel"><h2>Record</h2>
 <div className="daily-video-frame">{camera?<video ref={live} autoPlay muted playsInline/>:sourceUrl?<video src={outputUrl||sourceUrl} controls playsInline key={outputUrl||sourceUrl}/>:<div className="daily-camera-placeholder"><span>●</span><p>Ready when you are.</p></div>}</div>
 <div className="daily-video-controls">{camera?recording?<button className="reel-primary" onClick={()=>recorder.current?.stop()}>Stop recording · {elapsed}s</button>:<><button className="reel-primary" onClick={start}>Start recording</button><button className="plain" onClick={stopCamera}>Close camera</button></>:<><button className="reel-primary" disabled={!!busy} onClick={()=>void openCamera()}>{source?'Record again':'Open camera'}</button><label className="plain daily-upload-label">Upload clip<input type="file" accept="video/*" disabled={!!busy} onChange={e=>{const f=e.target.files?.[0];if(f)replace(f);e.target.value=''}}/></label></>}</div>
 <p className="reel-meta">Vertical video · 90 seconds max. The camera and preview stay on your device until you publish.</p></section>
 <section className="reel-panel"><h2>Prepare &amp; publish</h2><form className="reel-form" onSubmit={publish}>
 <label>On-screen text<input maxLength={100} value={overlay} disabled={!!busy} onChange={e=>{setOverlay(e.target.value);setOutput(null);setConsent(false)}} placeholder="Text at the top of the video"/></label>
 <label>Video title<input required maxLength={100} value={title} disabled={!!busy} onChange={e=>{setTitle(e.target.value);setConsent(false)}} placeholder="Video title / YouTube Shorts title"/></label>
 <label>Post caption<textarea maxLength={2200} rows={4} value={caption} disabled={!!busy} onChange={e=>{setCaption(e.target.value);setConsent(false)}} placeholder="Description and hashtags"/></label>
 <button type="button" className="reel-primary" disabled={!source||camera||!!busy} onClick={()=>void prepare()}>{output?'Render again':'Render captioned preview'}</button>
 {busy&&<p role="status">{busy}</p>}{output&&<p className="reel-meta">Preview is ready in the player. Watch it before publishing.</p>}
 {data?.pendingAccounts?.length===2&&<div className="reel-notice"><strong>Confirm your separate publishing accounts</strong><p>Check that both handles belong to your new channel, not your existing accounts.</p>{data.pendingAccounts.map(a=><p key={a.platform}>{label(a.platform)}: {a.name}</p>)}<button type="button" className="reel-primary" disabled={!!busy} onClick={()=>void confirmAccounts()}>Confirm and lock these two accounts</button></div>}
 {data?.pendingYouTube&&<div className="reel-notice"><strong>Confirm your separate YouTube channel</strong><p>{data.pendingYouTube.name}</p><button type="button" className="reel-primary" disabled={!!busy} onClick={()=>void confirmYouTube()}>Confirm and lock this YouTube channel</button></div>}
 <div className="daily-destinations">{['instagram','tiktok','youtube'].map(p=><div key={p}><strong>{label(p)}</strong><span>{data?.accounts.find(a=>a.platform===p)?.name||(p==='youtube'?'Separate setup pending':'Not connected')}</span></div>)}</div>
 {data?.accounts.some(a=>a.platform==='youtube')&&<label>YouTube audience<select value={madeForKids} required disabled={!!busy} onChange={e=>{setMadeForKids(e.target.value);setConsent(false)}}><option value="">Choose audience</option><option value="no">Not made for kids</option><option value="yes">Made for kids</option></select></label>}
 <label className="daily-consent"><input type="checkbox" checked={consent} disabled={!output||!data?.ready||!!busy} onChange={e=>setConsent(e.target.checked)}/> I reviewed the finished preview and authorize public posting to the displayed connected accounts.</label>
 <button className="reel-primary" disabled={!data?.ready||!output||!consent||!title.trim()||!!busy||(data?.accounts.some(a=>a.platform==='youtube')&&!madeForKids)}>{data?.accounts.some(a=>a.platform==='youtube')?'Publish to all three':'Publish to Instagram & TikTok'}</button></form></section></div>
 <section className="reel-panel reel-history"><div className="section-heading"><h2>Private publishing history</h2><button className="plain" onClick={()=>void refresh()}>Refresh</button></div>{history.length?history.map(h=><article key={h.id} className="reel-item"><div className="reel-item-heading"><div><h3>{h.title}</h3><p className="reel-meta">{h.day}</p></div><span className="reel-state">{h.status}</span></div>{h.results.map(p=><div className="reel-platform" key={p.platform}><span>{label(p.platform)}</span>{p.url&&p.status==='published'?<a href={p.url} rel="noreferrer" target="_blank">Published ↗</a>:<span>{p.status}</span>}</div>)}</article>):<p className="empty">No daily videos yet.</p>}</section></div>
}
