import React,{useEffect,useRef,useState} from 'react';
import {jsonApi} from './api';
import {entertainmentPrefix,currentPreferences,preferencesOf,queuePlan,scheduledId,curatedPick,recommendationOf,type Preferences,type EntertainmentRequest} from './entertainment';
function easternDate(){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}
type Queue={today:string;requests:EntertainmentRequest[]};
const load=()=>jsonApi('/api/requests') as Promise<Queue>;
const send=(payload:Record<string,unknown>)=>jsonApi('/api/requests','POST',payload);
async function reconcile(queue:Queue,prefs:Preferences){
 const plan=queuePlan(queue.requests,queue.today,prefs);
 const question=entertainmentPrefix+JSON.stringify(prefs);
 for(const date of plan.create)await send({action:'create',id:await scheduledId(date,prefs.version),question,dueDate:date});
 for(const id of plan.cancel)await send({action:'hide',id});
 return plan.create.length+plan.cancel.length>0;
}
export function Entertainment(){
 const [date,setDate]=useState(easternDate),[items,setItems]=useState<EntertainmentRequest[]>([]),[draft,setDraft]=useState(''),[saved,setSaved]=useState(''),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const locked=useRef(false),dirty=useRef(false),initialised=useRef(false);
 function accept(queue:Queue){const p=currentPreferences(queue.requests);setDate(queue.today);setItems(queue.requests.filter(i=>preferencesOf(i)));setSaved(p.interests);if(!dirty.current||!initialised.current)setDraft(p.interests);initialised.current=true;setReady(true)}
 async function refresh(){if(locked.current)return;locked.current=true;try{let q=await load();accept(q);if(await reconcile(q,currentPreferences(q.requests)))q=await load();accept(q);setMessage(m=>m.startsWith('Could not')?'':m)}catch{setMessage('Could not sync recommendations. Retry when connected.')}finally{locked.current=false}}
 useEffect(()=>{void refresh();const t=setInterval(refresh,60000);return()=>clearInterval(t)},[]);
 async function save(e:React.FormEvent){e.preventDefault();if(locked.current||!ready)return;locked.current=true;setBusy(true);setMessage('');try{const q=await load();const next={version:crypto.randomUUID(),interests:draft.trim()};await reconcile(q,next);dirty.current=false;accept(await load());setMessage('Preferences saved. Upcoming recommendations will use them.')}catch{setMessage('Could not save preferences completely. Please retry.')}finally{locked.current=false;setBusy(false)}}
 const todays=items.filter(i=>i.dueDate===date&&i.status==='completed'&&recommendationOf(i)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];
 const pick=recommendationOf(todays)||curatedPick(date);
 const previous=items.filter(i=>i.dueDate<date&&i.status==='completed'&&recommendationOf(i)).sort((a,b)=>b.dueDate.localeCompare(a.dueDate)).slice(0,5);
 return <section className="request-card entertainment-card" aria-labelledby="entertainment-heading"><div className="idea-category"><span className="idea-symbol entertainment-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/></svg></span><span id="entertainment-heading">Daily entertainment pick</span></div><div className="entertainment-meta">{pick.type} · {pick.year} <span>· {todays?'Researched for today':'Curated pick'}</span></div><h2>{pick.title}</h2><p className="entertainment-description">{pick.description}</p>{todays?.sources?.map((source,i)=><a key={i} className="idea-source" href={source.url} target="_blank" rel="noreferrer">{source.title}</a>)}
 <form className="request-form entertainment-preferences" onSubmit={save}><label htmlFor="entertainment-interests">What are you in the mood for?</label><textarea id="entertainment-interests" rows={3} maxLength={450} placeholder="Genres, films or books you love, things to avoid, or something you've already seen…" value={draft} disabled={!ready||busy} onChange={e=>{dirty.current=true;setDraft(e.target.value)}}/><div className="request-form-footer"><span className="request-small">Movies, TV shows and books. Change your preferences anytime.</span><button className="request-primary" disabled={!ready||busy||draft.trim()===saved}>{busy?'Saving…':'Save preferences'}</button></div></form><p role="status" className="request-message">{message||(!ready?'Loading your preferences…':'')}</p>{message.startsWith('Could not')&&<button className="plain" onClick={refresh}>Retry sync</button>}{previous.length>0&&<details className="entertainment-history"><summary>Recent recommendations</summary>{previous.map(i=>{const p=recommendationOf(i)!;return <div key={i.id}><span>{i.dueDate} · {p.type}</span><strong>{p.title}</strong>{i.sources?.[0]&&<a href={i.sources[0].url} target="_blank" rel="noreferrer">Details</a>}</div>})}</details>}</section>
}
