import React,{useEffect,useRef,useState} from 'react';
import {api,jsonApi} from './api';
const root='/api/daily-video/cloud';
type Draft={id:string;day:string;filename:string;mime:string;source_size:number;output_size:number;state:string;overlay:string;error:string;updated:number};
type Status={ready:boolean;used:number;cap:number;chunk:number;sourceMax:number;drafts:Draft[]};
type LocalDraft={id:string;blob:Blob;filename:string;created:number};
const initial:Status={ready:false,used:0,cap:0,chunk:8*1024*1024,sourceMax:300*1024*1024,drafts:[]};
const size=(n:number)=>(n/1024/1024).toFixed(1)+' MiB';
function db():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const request=indexedDB.open('daily-video-originals',1);request.onupgradeneeded=()=>request.result.createObjectStore('takes',{keyPath:'id'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})}
async function localWrite(record:LocalDraft|null,id:string){const conn=await db();try{await new Promise<void>((resolve,reject)=>{const tx=conn.transaction('takes','readwrite');const store=tx.objectStore('takes');if(record)store.put(record);else store.delete(id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{conn.close()}}
async function localRead():Promise<LocalDraft[]>{const conn=await db();try{return await new Promise((resolve,reject)=>{const req=conn.transaction('takes').objectStore('takes').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}finally{conn.close()}}
export function useDailyCloud(){
 const [cloud,setCloud]=useState(initial),[pending,setPending]=useState<LocalDraft[]>([]),[progress,setProgress]=useState(''),[error,setError]=useState(''),[retry,setRetry]=useState(0),[loaded,setLoaded]=useState(false);
 const working=useRef(false),mounted=useRef(true),failed=useRef(false);
 async function refresh(){try{const status=await jsonApi(root);if(mounted.current)setCloud(status)}catch{/* old backend or offline: keep local drafts */}}
 useEffect(()=>{mounted.current=true;void localRead().then(list=>{if(mounted.current)setPending(old=>[...list.filter(a=>!old.some(b=>a.id===b.id)),...old])}).catch(()=>{if(mounted.current)setError('Local draft recovery is unavailable. Save a copy before closing the app.')}).finally(()=>{if(mounted.current)setLoaded(true)});void refresh();const timer=window.setInterval(()=>void refresh(),5000);return()=>{mounted.current=false;clearInterval(timer)}},[]);
 function remember(blob:Blob,id:string){
  const name=blob instanceof File?blob.name:'daily-video-original.'+(blob.type==='video/quicktime'?'mov':blob.type==='video/webm'?'webm':'mp4');
  const mime=blob.type||(/\.mov$/i.test(name)?'video/quicktime':/\.webm$/i.test(name)?'video/webm':'video/mp4');
  const record={id,blob:blob.type?blob:new Blob([blob],{type:mime}),filename:name,created:Date.now()};
  failed.current=false;setProgress('Saving original on this device…');
  void localWrite(record,id).catch(()=>{if(mounted.current)setError('Local backup failed. Keep this page open until the cloud confirms your original.')}).finally(()=>{if(mounted.current){setPending(list=>list.some(d=>d.id===record.id)?list:[...list,record]);setProgress('')}});
 }
 async function upload(record:LocalDraft){
  working.current=true;setError('');setProgress('Backing up original…');
  try{
   const start=await jsonApi(root+'/begin','POST',{id:record.id,size:record.blob.size,mime:record.blob.type,filename:record.filename});
   if(start.draft.state==='uploading'){
    const chunk=Number(start.chunk),completed=new Set<number>(start.parts),count=Math.ceil(record.blob.size/chunk);
    for(let i=1;i<=count;i++){if(!mounted.current)return;if(completed.has(i))continue;
     const body=record.blob.slice((i-1)*chunk,Math.min(i*chunk,record.blob.size));
     const response=await api(root+'/'+record.id+'/part/'+i,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body});
     if(!response.ok){const result=await response.json();throw Error(result.error||'Upload failed.')}
     if(mounted.current)setProgress('Backing up original… '+Math.round(i/count*100)+'%');
    }
    await jsonApi(root+'/'+record.id+'/complete','POST',{});
   }
   // Cloud confirmation precedes deletion of the temporary local draft.
   await localWrite(null,record.id).catch(()=>{});
   if(mounted.current){setProgress('');setPending(list=>list.filter(x=>x.id!==record.id));await refresh()}
  }catch(e){failed.current=true;if(mounted.current){setError(e instanceof Error?e.message:'Backup failed. Original retained locally.');setProgress('')}}
  finally{working.current=false;if(mounted.current)setRetry(n=>n+1)}
 }
 useEffect(()=>{if(cloud.ready&&pending.length&&!working.current&&!failed.current&&loaded)void upload(pending[0]);},[cloud.ready,pending,retry,loaded]);
 function retryUpload(){failed.current=false;setError('');setRetry(n=>n+1)}
 async function queue(id:string,overlay:string){await jsonApi(root+'/'+id+'/queue','POST',{overlay});await refresh()}
 async function preview(id:string){const r=await api(root+'/'+id+'/preview');if(!r.ok)throw Error('Saved render unavailable.');return r.blob()}
 async function remove(id:string){await jsonApi(root+'/'+id+'/delete','POST',{confirmDownloaded:true});await refresh()}
 return {cloud,pending,progress,error,remember,refresh,retryUpload,queue,preview,remove};
}
type CloudHook=ReturnType<typeof useDailyCloud>;
type DirectoryHandle={getFileHandle:(name:string,options:{create:boolean})=>Promise<{createWritable:()=>Promise<WritableStream>}>};
const picker=(window as unknown as {showDirectoryPicker?:()=>Promise<DirectoryHandle>}).showDirectoryPicker;
export function DailyVideoCloudPanel({model,activeId,onSelect,onRestore,onPreview,onError,busy}:{model:CloudHook;activeId:string;onSelect:(draft:Draft)=>void;onRestore:(draft:LocalDraft)=>void;onPreview:(draft:Draft)=>Promise<void>;onError:(message:string)=>void;busy:boolean}){
 const {cloud,pending,progress,error}=model;const [downloading,setDownloading]=useState('');
 const ready=cloud.drafts.filter(d=>d.state==='rendered'),capRatio=cloud.cap?Math.min(100,Math.round(cloud.used/cloud.cap*100)):0;
 async function response(d:Draft,kind:'original'|'preview'){const r=await api(root+'/'+d.id+'/'+kind);if(!r.ok||!r.body)throw Error('Could not download saved file.');return r}
 const filename=(d:Draft,kind:'original'|'preview')=>kind==='original'?d.day+'-'+d.id.slice(0,8)+'-'+d.filename:d.day+'-'+d.id.slice(0,8)+'-captioned.mp4';
 async function download(d:Draft,kind:'original'|'preview'){if(downloading)return;setDownloading(d.id);try{const r=await response(d,kind),blob=await r.blob(),a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=filename(d,kind);a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)}catch(e){onError(e instanceof Error?e.message:'Download failed.')}finally{setDownloading('')}}
 async function downloadAll(){if(!picker||downloading)return;try{const folder=await picker.call(window);setDownloading('all');for(const d of cloud.drafts.filter(x=>x.state!=='uploading'))for(const kind of (d.state==='rendered'?['original','preview']:['original']) as ('original'|'preview')[]){const r=await response(d,kind);const file=await folder.getFileHandle(filename(d,kind),{create:true});await r.body!.pipeTo(await file.createWritable())}}catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))onError(e instanceof Error?e.message:'Could not save the folder.')}finally{setDownloading('')}}
 async function remove(d:Draft){if(!confirm('Have you downloaded and verified the original'+(d.output_size?' and captioned MP4':'')+'? This permanently removes the private cloud copies, but does not delete published posts.'))return;setDownloading(d.id);try{await model.remove(d.id)}catch(e){onError(e instanceof Error?e.message:'Could not remove stored copy.')}finally{setDownloading('')}}
 return <section className="reel-panel reel-history"><div className="section-heading"><h2>Originals & cloud renders</h2>{picker&&cloud.drafts.length>0&&<button className="plain" disabled={!!downloading} onClick={()=>void downloadAll()}>Download all to folder</button>}</div>
 {!cloud.ready&&<p className="reel-meta">Cloud rendering is not connected yet. Your new recordings are backed up on this device when storage permits.</p>}
 {cloud.ready&&<><p className="reel-meta">{size(cloud.used)} reserved of {size(cloud.cap)} storage limit. Uploads stop at the limit; download and remove older copies.</p><progress max={100} value={capRatio} style={{width:'100%',height:'8px'}}/></>}
 {progress&&<p role="status">{progress} — keep this page open until saved.</p>}
 {error&&<div className="reel-notice failure">{error} {cloud.ready&&pending.length>0&&<button type="button" className="plain" onClick={model.retryUpload}>Resume backup</button>}</div>}
 {pending.map(d=><article className="reel-item" key={d.id}><div><strong>Local backup awaiting upload</strong><p className="reel-meta">{d.filename} · {size(d.blob.size)}</p></div><button type="button" className="plain" disabled={busy} onClick={()=>onRestore(d)}>Restore take</button></article>)}
 {cloud.drafts.map(d=><article key={d.id} className="reel-item"><div className="reel-item-heading"><div><h3>{d.day}</h3><p className="reel-meta">{size(d.source_size)} original{d.output_size?' · '+size(d.output_size)+' captioned':''}</p></div><span className="reel-state">{d.state==='saved'?'Original backed up':d.state}</span></div>{d.error&&<p className="reel-meta">{d.error}</p>}<div className="daily-video-controls">{d.state!=='uploading'&&<button type="button" className="plain" disabled={!!downloading} onClick={()=>void download(d,'original')}>Original</button>}{d.state==='rendered'?<><button type="button" className="plain" disabled={!!downloading} onClick={()=>void download(d,'preview')}>Captioned MP4</button><button type="button" className="reel-primary" disabled={busy} onClick={()=>void onPreview(d)}>Preview / publish</button></>:<button type="button" className="plain" disabled={busy||d.id===activeId} onClick={()=>onSelect(d)}>{d.id===activeId?'Selected':'Select take'}</button>}{!['rendering','queued','saving'].includes(d.state)&&<button type="button" className="plain" disabled={!!downloading||busy} onClick={()=>void remove(d)}>Remove backup</button>}</div></article>)}
 {!cloud.drafts.length&&!pending.length&&<p className="empty">No saved originals yet.</p>}
 {ready.length>0&&<p className="reel-meta">Cloud-rendered videos remain private until you approve publishing.</p>}
 </section>
}
