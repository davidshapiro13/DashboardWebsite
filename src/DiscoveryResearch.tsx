import React,{useEffect,useRef,useState} from 'react';
import {jsonApi} from './api';
import {entertainmentPrefix,preferencesOf,datesFrom,scheduledId,recommendationOf,curatedPick,type EntertainmentRequest,type Preferences} from './entertainment';

export const categories=['learning','marketing','travel','social','entertainment'] as const;
export type Category=typeof categories[number];
export const categoryNames:Record<Category,string>={learning:"Today's Learning",marketing:'Marketing',travel:'Travel',social:'Boston social ideas',entertainment:'Movies, TV & books'};
const prefix=(category:Category)=>category==='entertainment'?entertainmentPrefix:'[daily-discovery:v1:'+category+'] ';
export const isDailyRequest=(question:string)=>question.startsWith(entertainmentPrefix)||question.startsWith('[daily-discovery:v1:');
const defaultEntertainment='Unconventional comedy, Nathan Fielder-style humor, character-driven independent films, travel and adventure, first-person fiction and suspenseful novels.';
function prefsOf(item:EntertainmentRequest,category:Category):Preferences|null{
 if(category==='entertainment')return preferencesOf(item);
 if(!item.question.startsWith(prefix(category)))return null;
 try{const p=JSON.parse(item.question.slice(prefix(category).length));return typeof p.version==='string'&&typeof p.interests==='string'?p:null}catch{return null}
}
function current(items:EntertainmentRequest[],category:Category):Preferences|null{
 const latest=items.filter(i=>prefsOf(i,category)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];
 const p=latest?prefsOf(latest,category):null;
 if(category==='entertainment'&&(!p||(p.version==='default'&&!p.interests)))return {version:'default-v2',interests:defaultEntertainment};
 return p;
}
export const east=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
type Queue={today:string;requests:EntertainmentRequest[]};
const load=()=>jsonApi('/api/requests') as Promise<Queue>;
const send=(payload:Record<string,unknown>)=>jsonApi('/api/requests','POST',payload);
export function categoryPlan(items:EntertainmentRequest[],today:string,category:Category,p:Preferences){
 const own=items.filter(i=>prefsOf(i,category));
 const days=datesFrom(today,category==='entertainment'?14:7);
 return {create:days.filter(date=>!own.some(i=>i.dueDate===date&&(i.status==='completed'||i.status==='pending'&&prefsOf(i,category)?.version===p.version))),cancel:own.filter(i=>i.status==='pending'&&(i.dueDate<today||prefsOf(i,category)?.version!==p.version)).map(i=>i.id)};
}
async function reconcile(q:Queue,category:Category,p:Preferences){
 const plan=categoryPlan(q.requests,q.today,category,p);
 const question=prefix(category)+JSON.stringify(p);
 if(question.length>1200)throw Error('Preferences are too long.');
 for(const date of plan.create)await send({action:'create',id:await scheduledId(date,category==='entertainment'?p.version:category+':'+p.version),question,dueDate:date});
 for(const id of plan.cancel)await send({action:'hide',id});
 return plan.create.length+plan.cancel.length>0;
}
export type Pick={title:string;description:string;url?:string;type?:string;year?:string;researched?:boolean};
export function pickFor(items:EntertainmentRequest[],date:string,category:Category):Pick|null{
 const todays=items.filter(i=>i.dueDate===date&&i.status==='completed'&&prefsOf(i,category)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
 for(const i of todays){
  try{const p=category==='entertainment'?recommendationOf(i):JSON.parse(i.result||'null');if(!p||typeof p.title!=='string'||typeof p.description!=='string')continue;const url=i.sources?.find(s=>s.url.startsWith('https://'))?.url;return {...p,url,researched:true}}catch{}
 }
 return null;
}
export function useDiscoveryResearch(){
 const [queue,setQueue]=useState<Queue>({today:east(),requests:[]}),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 async function refresh(){
  if(lock.current)return;lock.current=true;setBusy(true);
  try{let q=await load();setQueue(q);setReady(true);let changed=false;for(const c of categories){const p=current(q.requests,c);if(p&&await reconcile(q,c,p))changed=true}if(changed)q=await load();setQueue(q);setError('')}catch{setError('Could not sync the recommendation queue.')}finally{lock.current=false;setBusy(false)}
 }
 useEffect(()=>{void refresh();const timer=setInterval(refresh,60000);return()=>clearInterval(timer)},[]);
 async function save(category:Category,interests:string){
  if(lock.current)throw Error('Sync in progress. Try again in a moment.');lock.current=true;setBusy(true);
  try{const q=await load();await reconcile(q,category,{version:crypto.randomUUID(),interests:interests.trim()});setQueue(await load());setError('')}finally{lock.current=false;setBusy(false)}
 }
 return {ready,busy,error,refresh,save,queue,preferences:(c:Category)=>current(queue.requests,c)?.interests??'',pick:(c:Category)=>pickFor(queue.requests,queue.today,c),entertainment:pickFor(queue.requests,queue.today,'entertainment')||curatedPick(queue.today)};
}
export type DiscoveryModel=ReturnType<typeof useDiscoveryResearch>;
export function DiscoveryControls({category,model}:{category:Category;model:DiscoveryModel}){
 const saved=model.preferences(category),[draft,setDraft]=useState(saved),[dirty,setDirty]=useState(false),[saving,setSaving]=useState(false),[message,setMessage]=useState(''),[question,setQuestion]=useState(''),[due,setDue]=useState(()=>datesFrom(east(),2)[1]),[requesting,setRequesting]=useState(false),[requestMessage,setRequestMessage]=useState(''),[requestId,setRequestId]=useState(()=>crypto.randomUUID());
 useEffect(()=>{if(!dirty)setDraft(saved)},[saved,dirty]);
 async function save(e:React.FormEvent){e.preventDefault();setSaving(true);setMessage('');try{await model.save(category,draft);setDirty(false);setMessage('Saved for upcoming daily research.')}catch(e){setMessage(e instanceof Error?e.message:'Could not save preferences.')}finally{setSaving(false)}}
 async function request(e:React.FormEvent){e.preventDefault();if(!question.trim())return;setRequesting(true);setRequestMessage('');try{await send({action:'create',id:requestId,question:'['+categoryNames[category]+'] '+question.trim(),dueDate:due});setQuestion('');setRequestId(crypto.randomUUID());setRequestMessage('Request scheduled.');window.dispatchEvent(new Event('research-requests-changed'))}catch(e){setRequestMessage(e instanceof Error?e.message:'Could not schedule request.')}finally{setRequesting(false)}}
 return <div className="discovery-controls"><details><summary>Search preferences</summary><form className="request-form" onSubmit={save}><label htmlFor={'pref-'+category}>{category==='entertainment'?'What are you in the mood for?':'What should future suggestions focus on?'}</label><textarea id={'pref-'+category} rows={3} maxLength={450} placeholder="Topics, interests, constraints or things to avoid…" value={draft} disabled={!model.ready||saving} onChange={e=>{setDirty(true);setDraft(e.target.value)}}/><button className="request-primary" disabled={!model.ready||model.busy||saving||draft.trim()===saved}>{saving?'Saving…':'Save preferences'}</button><p role="status" className="request-message">{message}</p></form></details><details><summary>Request specific research</summary><form className="request-form" onSubmit={request}><label htmlFor={'request-'+category}>What would you like researched?</label><textarea id={'request-'+category} rows={3} maxLength={1100} required value={question} onChange={e=>setQuestion(e.target.value)}/><label htmlFor={'date-'+category}>Research date</label><input id={'date-'+category} type="date" min={east()} value={due} required onChange={e=>setDue(e.target.value)}/><button className="request-primary" disabled={requesting||!question.trim()||due<east()}>{requesting?'Scheduling…':'Schedule request'}</button><p role="status" className="request-message">{requestMessage}</p></form></details></div>
}
