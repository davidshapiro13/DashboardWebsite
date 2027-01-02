import React,{useEffect,useRef,useState} from 'react';
import {api,jsonApi} from './api';
import {capture,cameraType,renderVideo} from './dailyVideoMedia';
import {useDailyCloud,DailyVideoCloudPanel} from './DailyVideoCloud';
const nativeCamera=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
type Account={platform:string;name:string;accountId:string};
type Entry={id:string;day:string;title:string;status:string;results:{platform:string;status:string;url:string|null}[]};
type ArchiveEntry={id:string;day:string;title:string;filename:string;size:number};
type DirectoryHandle={getFileHandle:(name:string,options:{create:boolean})=>Promise<{createWritable:()=>Promise<WritableStream>}>};
const directoryPicker=(window as unknown as {showDirectoryPicker?:()=>Promise<DirectoryHandle>}).showDirectoryPicker;
function downloadBlob(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)}
type Data={ready:boolean;accounts:Account[];pendingAccounts?:Account[];pendingYouTube?:Account|null;history:Entry[];archive?:ArchiveEntry[];archiveReady?:boolean;day:string;error:string};
const label=(p:string)=>({instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube'}[p]||p);
function useUrl(blob:Blob|null){const [url,setUrl]=useState('');useEffect(()=>{if(!blob){setUrl('');return}const next=URL.createObjectURL(blob);setUrl(next);return()=>URL.revokeObjectURL(next)},[blob]);return url}
export function DailyVideo(){
 const [data,setData]=useState<Data|null>(null),[source,setSource]=useState<Blob|null>(null),[output,setOutput]=useState<Blob|null>(null),[overlay,setOverlay]=useState(''),[caption,setCaption]=useState(''),[title,setTitle]=useState(''),[camera,setCamera]=useState(false),[recording,setRecording]=useState(false),[busy,setBusy]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[elapsed,setElapsed]=useState(0),[consent,setConsent]=useState(false),[madeForKids,setMadeForKids]=useState(''),[downloading,setDownloading]=useState(''),[archiveMonth,setArchiveMonth]=useState('all');
 const live=useRef<HTMLVideoElement>(null),stream=useRef<MediaStream|null>(null),recorder=useRef<MediaRecorder|null>(null),timer=useRef<number>(0),attempt=useRef(''),mounted=useRef(true);
 const sourceUrl=useUrl(source),outputUrl=useUrl(output);
 const model=useDailyCloud(),[activeId,setActiveId]=useState(''),cloudPublish=useRef(''),cloudVersion=useRef(0);
 const active=model.cloud.drafts.find(d=>d.id===activeId);
 const cloudMode=model.cloud.ready;
 const canQueue=!!active&&['saved','failed','rendered','queued','rendering'].includes(active.state);
 function stopCamera(){stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;setCamera(false)}
 async function refresh(){try{setData(await jsonApi('/api/daily-video'))}catch{setData(null)}}
 useEffect(()=>{mounted.current=true;void refresh();const interval=setInterval(()=>void refresh(),30000);return()=>{mounted.current=false;clearInterval(interval);clearInterval(timer.current);if(recorder.current?.state==='recording')recorder.current.stop();stream.current?.getTracks().forEach(t=>t.stop())}},[]);
 useEffect(()=>{if(camera&&live.current)live.current.srcObject=stream.current},[camera]);
 function replace(blob:Blob){const id=crypto.randomUUID();setActiveId(id);setSource(blob);setOutput(null);setConsent(false);attempt.current='';cloudPublish.current='';setError('');setMessage('');model.remember(blob,id)}
 function restoreLocal(d:{id:string;blob:Blob}){setActiveId(d.id);setSource(d.blob);setOutput(null);setConsent(false);attempt.current='';cloudPublish.current='';setError('');setMessage('Recovered the original from this device.')}
 function selectDraft(d:{id:string;overlay:string}){setActiveId(d.id);setSource(null);setOutput(null);setConsent(false);attempt.current='';cloudPublish.current='';setOverlay(d.overlay);setError('');setMessage('Selected the saved original.')}
 async function previewDraft(d:{id:string;overlay:string;updated:number}){if(busy)return;setBusy('Loading saved cloud render…');setError('');try{const blob=await model.preview(d.id);setActiveId(d.id);setSource(null);setOutput(blob);setConsent(false);attempt.current=d.id;cloudPublish.current=d.id;cloudVersion.current=d.updated;setOverlay(d.overlay);setMessage('Cloud-rendered MP4 is saved. Review it before publishing.')}catch(e){setError(e instanceof Error?e.message:'Could not open saved render.')}finally{setBusy('')}}
 async function openCamera(){setError('');try{
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')throw Error('Camera recording is unavailable in this browser. Upload an existing clip instead.');
  const next=await navigator.mediaDevices.getUserMedia({audio:true,video:{facingMode:'user',width:{ideal:720},height:{ideal:1280},aspectRatio:{ideal:9/16}}});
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
 function useOriginal(){
  if(!source)return;
  setError('');setMessage('');setConsent(false);
  if(cloudMode&&(!active||active.state==='uploading')){setError('Wait until the original has been backed up before publishing.');return}
  cloudPublish.current='';
  if(source.type!=='video/mp4'){setError('Direct posting requires an MP4 file. Save this original and convert it to MP4, or post it manually.');return}
  if(!source.size||source.size>45*1024*1024){setError('Direct posting requires a nonempty MP4 up to 45 MiB. Save the original and compress it separately, or post it manually.');return}
  setOutput(source);attempt.current=crypto.randomUUID();setMessage('Using the original MP4. No on-screen text or re-encoding will be applied. Review it before publishing.');
 }
 function saveOriginal(){
  if(!source)return;
  const ext=source.type==='video/quicktime'?'mov':source.type==='video/webm'?'webm':'mp4';
  const name=source instanceof File?source.name:'daily-video-original.'+ext;
  const file=new File([source],name,{type:source.type});
  if(navigator.canShare?.({files:[file]})){
   navigator.share({files:[file]}).catch(e=>{if(e?.name!=='AbortError')downloadBlob(source,name)});
  }else downloadBlob(source,name);
 }
 async function prepare(){
 if(cloudMode){
  if(!canQueue)return;
  setBusy('Queuing cloud render…');setError('');setConsent(false);setOutput(null);attempt.current='';cloudPublish.current='';
  try{await model.queue(activeId,overlay);setMessage('Original safely stored. The cloud is rendering; you can close this page now.')}catch(e){setError(e instanceof Error?e.message:'Could not queue render.')}finally{setBusy('')}return;
 }
 if(nativeCamera){setError('Cloud rendering is not connected yet. Save the original or use a compatible MP4 without rendering.');return}
 if(!source)return;setBusy('Rendering preview…');setError('');setConsent(false);cloudPublish.current='';
 try{const blob=await renderVideo(source,overlay);if(blob.size>45*1024*1024)throw Error('Rendered video exceeds 45 MiB. Record a shorter clip.');setOutput(blob);attempt.current=crypto.randomUUID()}catch(e){setError(e instanceof Error?e.message:'Could not render video.')}finally{setBusy('')}}
 async function publish(e:React.FormEvent){e.preventDefault();if(!output||!consent||!data?.ready||busy)return;
  setBusy('Uploading and submitting…');setError('');setMessage('');
  try{const f=new FormData();f.set('id',attempt.current);if(cloudPublish.current===attempt.current){f.set('cloudDraft','yes');f.set('cloudVersion',String(cloudVersion.current))}else f.set('video',output,'daily-video.mp4');f.set('title',title);f.set('caption',caption);f.set('targets',JSON.stringify(data.accounts));f.set('consent','yes');f.set('madeForKids',madeForKids);const r=await api('/api/daily-video/publish',{method:'POST',body:f});const result=await r.json();if(!r.ok||!result.ok)throw Error(result.error||'Publishing failed.');setMessage(result.message||'Submitted. Check each platform below for confirmed publication.');setConsent(false);setSource(null);setOutput(null);setOverlay('');setCaption('');setTitle('');setMadeForKids('');attempt.current='';cloudPublish.current='';setActiveId('');void model.refresh()}catch(e){setError((e instanceof Error?e.message:'Publishing failed.')+' Check history before attempting another submission.')}finally{setBusy('');await refresh()}}
 async function fetchArchived(entry:ArchiveEntry){const response=await api('/api/daily-video/archive/'+entry.id);if(!response.ok||!response.body)throw Error('Could not download '+entry.filename);return response}
 async function downloadOne(entry:ArchiveEntry){if(downloading)return;setDownloading(entry.id);setError('');try{const r=await fetchArchived(entry);downloadBlob(await r.blob(),entry.filename)}catch(e){setError(e instanceof Error?e.message:'Download failed.')}finally{setDownloading('')}}
 async function removeArchived(entry:ArchiveEntry){if(!confirm('Have you downloaded and verified this MP4? Removing this backup does not remove your published posts.'))return;try{await jsonApi('/api/daily-video/archive/'+entry.id+'/delete','POST',{confirmDownloaded:true});await refresh();await model.refresh()}catch(e){setError(e instanceof Error?e.message:'Could not delete archive.')}}
 async function downloadAll(){if(!directoryPicker||downloading||!data?.archive?.length)return;setError('');try{
  const folder=await directoryPicker.call(window);const entries=data.archive;
  for(let i=0;i<entries.length;i++){const entry=entries[i];setDownloading('Saving '+(i+1)+' of '+entries.length+'…');const response=await fetchArchived(entry);const file=await folder.getFileHandle(entry.filename,{create:true});const writable=await file.createWritable();await response.body!.pipeTo(writable)}
  setMessage('All '+entries.length+' archived videos saved to your chosen folder.');
 }catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))setError(e instanceof Error?e.message:'Bulk download failed.')}finally{setDownloading('')}}
 const archive=data?.archive||[],months=[...new Set(archive.map(a=>a.day.slice(0,7)))],filteredArchive=archiveMonth==='all'?archive:archive.filter(a=>a.day.startsWith(archiveMonth));
 const history=data?.history||[],days=new Set(history.filter(h=>h.status==='published').map(h=>h.day));
 const today=data?.day||'';const dayOfYear=today.startsWith('2027-')?Math.floor((Date.parse(today+'T00:00:00Z')-Date.UTC(2027,0,1))/86400000)+1:null;let streak=0;if(today){const date=new Date(today+'T12:00:00Z');if(!days.has(today))date.setUTCDate(date.getUTCDate()-1);while(days.has(date.toISOString().slice(0,10))){streak++;date.setUTCDate(date.getUTCDate()-1)}}
 return <div className="daily-video"><div className="intro"><h1>Daily video</h1><p>One take. One day at a time.</p></div>
 <div className="reel-overview daily-overview"><div><span>Day of 2027</span><strong>{dayOfYear===null?'—':dayOfYear}</strong></div><div><span>Days published</span><strong>{days.size}</strong></div><div><span>Daily streak</span><strong>{streak}</strong></div><div><span>Today</span><strong>{days.has(today)?'Done':'Not yet'}</strong></div></div>
 {!data?.ready&&<p className="reel-notice">{data?.error||'Publishing is locked until the separate accounts are connected.'} You can record and prepare a preview now.</p>}
 {error&&<div role="alert" className="reel-notice failure">{error}</div>}{message&&<div role="status" className="reel-notice success">{message}</div>}
 <div className="reels-layout"><section className="reel-panel"><h2>Record</h2>
 <div className="daily-video-frame">{camera?<video ref={live} autoPlay muted playsInline/>:(outputUrl||sourceUrl)?<video src={outputUrl||sourceUrl} controls playsInline key={outputUrl||sourceUrl}/>:<div className="daily-camera-placeholder"><span>●</span><p>Ready when you are.</p></div>}</div>
 <div className="daily-video-controls">{camera?recording?<button className="reel-primary" onClick={()=>recorder.current?.stop()}>Stop recording · {elapsed}s</button>:<><button className="reel-primary" onClick={start}>Start recording</button><button className="plain" onClick={stopCamera}>Close camera</button></>:<>{nativeCamera?<label className="reel-primary daily-upload-label">{source?'Record another (iPhone camera)':'Record with iPhone camera'}<input type="file" accept="video/*" capture="user" disabled={!!busy} onChange={e=>{const f=e.target.files?.[0];if(f)replace(f);e.target.value=''}}/></label>:<button className="reel-primary" disabled={!!busy} onClick={()=>void openCamera()}>{source?'Record again':'Open camera'}</button>}<label className="plain daily-upload-label">Upload clip<input type="file" accept="video/*" disabled={!!busy} onChange={e=>{const f=e.target.files?.[0];if(f)replace(f);e.target.value=''}}/></label></>}</div>
 {source&&!camera&&<button type="button" className="plain" disabled={!!busy} onClick={saveOriginal}>Save original video</button>}
 <p className="reel-meta">Hold your phone upright for a portrait video · 90 seconds max. Originals are backed up privately; cloud rendering preserves the full picture. Nothing is publicly posted until you approve.</p></section>
 <section className="reel-panel"><h2>Prepare &amp; publish</h2><form className="reel-form" onSubmit={publish}>
 <label>On-screen text<input maxLength={100} value={overlay} disabled={!!busy} onChange={e=>{setOverlay(e.target.value);setOutput(null);setConsent(false)}} placeholder="Text at the top of the video"/></label>
 <label>Video title<input required maxLength={100} value={title} disabled={!!busy} onChange={e=>{setTitle(e.target.value);setConsent(false)}} placeholder="Video title / YouTube Shorts title"/></label>
 <label>Post caption<textarea maxLength={2200} rows={4} value={caption} disabled={!!busy} onChange={e=>{setCaption(e.target.value);setConsent(false)}} placeholder="Description and hashtags"/></label>
 <button type="button" className="reel-primary" disabled={(cloudMode?!canQueue:(!source||nativeCamera))||camera||!!busy} onClick={()=>void prepare()}>{cloudMode?'Render in cloud':output?'Render again':'Render captioned preview'}</button>
 <button type="button" className="plain" disabled={!source||camera||!!busy} onClick={useOriginal}>Use original MP4 (skip rendering)</button>
 {busy&&<p role="status">{busy}</p>}{output&&<><p className="reel-meta">Preview is ready in the player. Watch it before publishing.</p><button type="button" className="plain" onClick={()=>downloadBlob(output,'daily-video-preview.mp4')}>Download preview MP4</button></>}
 {data?.pendingAccounts?.length===2&&<div className="reel-notice"><strong>Confirm your separate publishing accounts</strong><p>Check that both handles belong to your new channel, not your existing accounts.</p>{data.pendingAccounts.map(a=><p key={a.platform}>{label(a.platform)}: {a.name}</p>)}<button type="button" className="reel-primary" disabled={!!busy} onClick={()=>void confirmAccounts()}>Confirm and lock these two accounts</button></div>}
 {data?.pendingYouTube&&<div className="reel-notice"><strong>Confirm your separate YouTube channel</strong><p>{data.pendingYouTube.name}</p><button type="button" className="reel-primary" disabled={!!busy} onClick={()=>void confirmYouTube()}>Confirm and lock this YouTube channel</button></div>}
 <div className="daily-destinations">{['instagram','tiktok','youtube'].map(p=><div key={p}><strong>{label(p)}</strong><span>{data?.accounts.find(a=>a.platform===p)?.name||(p==='youtube'?'Separate setup pending':'Not connected')}</span></div>)}</div>
 {data?.accounts.some(a=>a.platform==='youtube')&&<label>YouTube audience<select value={madeForKids} required disabled={!!busy} onChange={e=>{setMadeForKids(e.target.value);setConsent(false)}}><option value="">Choose audience</option><option value="no">Not made for kids</option><option value="yes">Made for kids</option></select></label>}
 <label className="daily-consent"><input type="checkbox" checked={consent} disabled={!output||!data?.ready||!!busy} onChange={e=>setConsent(e.target.checked)}/> I reviewed the finished preview and authorize public posting to the displayed connected accounts.</label>
 <button className="reel-primary" disabled={!data?.ready||!output||!consent||!title.trim()||!!busy||(data?.accounts.some(a=>a.platform==='youtube')&&!madeForKids)}>{data?.accounts.some(a=>a.platform==='youtube')?'Publish to all three':'Publish to Instagram & TikTok'}</button></form></section></div>
 <DailyVideoCloudPanel model={model} activeId={activeId} onSelect={selectDraft} onRestore={restoreLocal} onPreview={previewDraft} onError={setError} busy={!!busy||camera}/>
 <section className="reel-panel reel-history"><div className="section-heading"><h2>Private video archive ({archive.length})</h2>{directoryPicker&&archive.length>0&&<button className="plain" disabled={!!downloading} onClick={()=>void downloadAll()}>Download all to folder</button>}</div>
 <p className="reel-meta">{data?.archiveReady?'Final MP4s are preserved privately, including takes whose publication fails.':'Private storage is not ready.'} {archive.length>0&&((archive.reduce((sum,a)=>sum+a.size,0)/1048576).toFixed(1)+' MB saved.')}</p>
 {downloading&&<p role="status">{downloading.length===36?'Downloading video…':downloading}</p>}
 {archive.length>0?<><label className="daily-archive-filter">Month <select value={archiveMonth} onChange={e=>setArchiveMonth(e.target.value)}><option value="all">All months</option>{months.map(m=><option key={m}>{m}</option>)}</select></label>{filteredArchive.map(a=><article className="reel-item daily-archive-item" key={a.id}><div><h3>{a.title}</h3><p className="reel-meta">{a.day} · {(a.size/1048576).toFixed(1)} MB</p></div><button className="plain" disabled={!!downloading} onClick={()=>void downloadOne(a)}>Download MP4</button>{!model.cloud.drafts.some(d=>d.id===a.id)&&<button className="plain" disabled={!!downloading} onClick={()=>void removeArchived(a)}>Remove backup</button>}</article>)}</>:<p className="empty">No saved videos yet.</p>}</section>
 <section className="reel-panel reel-history"><div className="section-heading"><h2>Private publishing history</h2><button className="plain" onClick={()=>void refresh()}>Refresh</button></div>{history.length?history.map(h=><article key={h.id} className="reel-item"><div className="reel-item-heading"><div><h3>{h.title}</h3><p className="reel-meta">{h.day}</p></div><span className="reel-state">{h.status}</span></div>{h.results.map(p=><div className="reel-platform" key={p.platform}><span>{label(p.platform)}</span>{p.url&&p.status==='published'?<a href={p.url} rel="noreferrer" target="_blank">Published ↗</a>:<span>{p.status}</span>}</div>)}</article>):<p className="empty">No daily videos yet.</p>}</section></div>
}

