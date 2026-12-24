import React, {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';

type Task={id:string;title:string;date:string;done:boolean};
type Goal={id:string;title:string;period:'week'|'month';key:string;done:boolean};
type Idea={id:string;title:string;category:'travel'|'marketing';description:string;url?:string;status:'new'|'saved'|'dismissed'};
const id=()=>crypto.randomUUID();
const dateKey=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const shift=(d:Date,n:number)=>{const next=new Date(d);next.setDate(next.getDate()+n);return next};
const weekStart=(d:Date)=>dateKey(shift(d,-((d.getDay()+6)%7)));
const longDate=new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'});
const shortDate=new Intl.DateTimeFormat(undefined,{weekday:'long',month:'short',day:'numeric'});
const inboxURL='https://wendel-integration-test.jollycairn256.chatgpt.site';
function useStored<T,>(key:string,initial:T){
 const [value,setValue]=useState<T>(()=>{try{return JSON.parse(localStorage.getItem(key)||'null')??initial}catch{return initial}});
 function update(updater:(old:T)=>T){setValue(old=>{const next=updater(old);try{localStorage.setItem(key,JSON.stringify(next))}catch{alert('Could not save to this browser. Export your data before closing.')}return next})}
 return [value,update] as const;
}
function App(){
 const [now,setNow]=useState(new Date());
 useEffect(()=>{const timer=setInterval(()=>setNow(new Date()),60000);return()=>clearInterval(timer)},[]);
 const today=dateKey(now),tomorrow=dateKey(shift(now,1));
 const [tasks,setTasks]=useStored<Task[]>('dashboard.tasks.v1',[]);
 const [goals,setGoals]=useStored<Goal[]>('dashboard.goals.v1',[]);
 const [ideas,setIdeas]=useStored<Idea[]>('dashboard.ideas.v1',[]);
 const [filter,setFilter]=useState<'new'|'saved'|'dismissed'>('new');
 const [history,setHistory]=useState(false);
 const [completed,setCompleted]=useState(false);
 const [editId,setEditId]=useState<string|null>(null);
 const [editText,setEditText]=useState('');
 const goalKey=(period:Goal['period'])=>period==='week'?weekStart(now):today.slice(0,7);
 const addTask=(title:string,date:string)=>setTasks(p=>[...p,{id:id(),title,date,done:false}]);
 const changeTask=(taskId:string,patch:Partial<Task>)=>setTasks(p=>p.map(t=>t.id===taskId?{...t,...patch}:t));
 const moveTask=(task:Task,delta:number)=>{
  const siblings=tasks.filter(t=>t.date===task.date&&!t.done);
  const index=siblings.findIndex(t=>t.id===task.id),other=siblings[index+delta];
  if(!other)return;
  setTasks(p=>{const next=[...p],a=next.findIndex(t=>t.id===task.id),b=next.findIndex(t=>t.id===other.id);[next[a],next[b]]=[next[b],next[a]];return next});
 };
 const todayTasks=tasks.filter(t=>t.date===today),tomorrowTasks=tasks.filter(t=>t.date===tomorrow);
 const overdue=tasks.filter(t=>!t.done&&t.date<today);
 const pending=todayTasks.filter(t=>!t.done),done=todayTasks.filter(t=>t.done);
 const filteredIdeas=ideas.filter(i=>i.status===filter);
 const updateIdea=(i:Idea,status:Idea['status'])=>setIdeas(p=>p.map(x=>x.id===i.id?{...x,status}:x));
 function exportData(){const url=URL.createObjectURL(new Blob([JSON.stringify({tasks,goals,ideas},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='dashboard-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 function row(t:Task, movable=false){return <li key={t.id} className={t.done?'completed':''}>
   <label className="check"><input type="checkbox" checked={t.done} onChange={e=>changeTask(t.id,{done:e.target.checked})}/><span className="sr-only">{t.done?'Mark incomplete':'Complete'} {t.title}</span></label>
   {editId===t.id?<form className="inline-edit" onSubmit={e=>{e.preventDefault();if(editText.trim())changeTask(t.id,{title:editText.trim()});setEditId(null)}}><input autoFocus aria-label="Edit task" value={editText} onChange={e=>setEditText(e.target.value)}/><button>Save</button></form>:<button className="task-text" onClick={()=>changeTask(t.id,{done:!t.done})}>{t.title}</button>}
   <details className="task-menu"><summary aria-label={'Options for '+t.title}>···</summary><div className="menu-list">
   <button onClick={()=>{setEditId(t.id);setEditText(t.title)}}>Edit</button>{movable&&<><button onClick={()=>moveTask(t,-1)}>Move up</button><button onClick={()=>moveTask(t,1)}>Move down</button></>}
   <button onClick={()=>changeTask(t.id,{date:t.date===today?tomorrow:today})}>Move to {t.date===today?'tomorrow':'today'}</button>
   <button onClick={()=>setTasks(p=>p.filter(x=>x.id!==t.id))}>Delete</button></div></details></li>}
 function goalPanel(period:Goal['period'],heading:string){const items=goals.filter(g=>g.period===period&&g.key===goalKey(period));const count=items.filter(g=>g.done).length;return <section className="goal-panel"><div className="goal-heading"><h3>{heading}</h3><span>{count} / {items.length}</span></div><div className="progress"><span style={{width:(items.length?count/items.length*100:0)+'%'}}/></div><ul className="goal-list">{items.map(g=><li key={g.id}><label><input type="checkbox" checked={g.done} onChange={e=>setGoals(p=>p.map(x=>x.id===g.id?{...x,done:e.target.checked}:x))}/><span className={g.done?'struck':''}>{g.title}</span></label><button className="plain" aria-label={'Edit '+g.title} onClick={()=>{const title=prompt('Edit goal',g.title)?.trim();if(title)setGoals(p=>p.map(x=>x.id===g.id?{...x,title}:x))}}>Edit</button><button className="plain" aria-label={'Delete '+g.title} onClick={()=>setGoals(p=>p.filter(x=>x.id!==g.id))}>×</button></li>)}</ul><AddForm placeholder="Add a goal" onAdd={title=>setGoals(p=>[...p,{id:id(),title,period,key:goalKey(period),done:false}])}/></section>}
 return <div className="edition"><header className="masthead"><div className="edition-line"><span>{longDate.format(now)}</span><button onClick={exportData} className="plain">Export</button></div><div className="masthead-title">The Daily Shapiro<span>.</span></div><div className="subline"><span>Your personal morning edition</span><span>Private workspace</span></div></header>
 <nav aria-label="Sections" className="section-nav"><a href="#wendell">Discoveries</a><a href="#today">Today's agenda</a><a href="#tomorrow">Tomorrow</a><a href="#goals">Goals</a><a href="#acting">Casting</a></nav>
 <main><div className="intro"><h1>Good morning, David.</h1><p>Here's what's worth your attention today.</p></div>
 <div className="morning-grid"><section id="wendell" className="lead"><div className="rubric"><span>Wendell's desk</span><span className="quiet">{ideas.filter(i=>i.status==='new').length} new discoveries</span></div>
 {filter==='new'&&filteredIdeas.length===0?<><div className="feature"><div className="story-label">TRAVEL · Example headline</div><h2>What if your next adventure paid for itself?</h2><p className="deck">Unusual volunteering, creative exchanges, and opportunities to take your camera somewhere new.</p><p>This is a sample of how a researched travel discovery will look when Wendell's live feed is connected.</p><a className="story-link" href={inboxURL} target="_blank" rel="noreferrer">Read Wendell's working test inbox ↗</a></div><div className="secondary-story"><div className="story-label">CREATIVE MARKETING · Example headline</div><h3>Find a new audience for your creative work.</h3><p>Specific leads, collaborations and ways to promote your books and films will appear here.</p></div></>:filteredIdeas.length===0?<p className="empty">No {filter} discoveries yet.</p>:filteredIdeas.map(i=><article className="feature" key={i.id}><div className="story-label">{i.category}</div><h2>{i.title}</h2><p>{i.description}</p>{i.url&&<a className="story-link" href={i.url} target="_blank" rel="noreferrer">Read source ↗</a>}<div className="article-actions"><button onClick={()=>updateIdea(i,'saved')}>Save</button><button onClick={()=>updateIdea(i,'dismissed')}>Dismiss</button><button onClick={()=>{addTask(i.title,today);updateIdea(i,'saved')}}>Add to agenda</button></div></article>)}
 <div className="tabs" aria-label="Discovery filters">{(['new','saved','dismissed'] as const).map(s=><button key={s} className={filter===s?'active':''} onClick={()=>setFilter(s)}>{s}</button>)}</div>
 <p className="preview-note">Preview edition · live discoveries are not synced yet.</p>
 </section><aside id="today" className="agenda"><div className="rubric"><span>Today's agenda</span><span className="quiet">{done.length}/{todayTasks.length} done</span></div><h2>Make it happen.</h2>
 {overdue.length>0&&<div className="rollover"><span>{overdue.length} unfinished from earlier</span><button onClick={()=>setTasks(p=>p.map(t=>!t.done&&t.date<today?{...t,date:today}:t))}>Carry forward</button></div>}
 <ul className="task-list">{pending.map(t=>row(t,true))}</ul>{!pending.length&&<p className="empty">Your day is open. Start with one thing that matters.</p>}<AddForm placeholder="Add to today's agenda" onAdd={title=>addTask(title,today)}/>
 {done.length>0&&<div className="completed-box"><button className="plain" onClick={()=>setCompleted(!completed)}>{completed?'Hide':'Show'} {done.length} completed {done.length===1?'task':'tasks'}</button>{completed&&<ul className="task-list">{done.map(t=>row(t))}</ul>}</div>}
 <div id="acting" className="casting"><h3>Daily casting check</h3><p>Find today's auditions and roles.</p><div className="casting-links"><a href="https://www.backstage.com/" target="_blank" rel="noreferrer">Backstage ↗</a><a href="https://actorsaccess.com/" target="_blank" rel="noreferrer">Actors Access ↗</a></div>{!todayTasks.some(t=>t.title==='Check casting opportunities')&&<button className="plain add-casting" onClick={()=>addTask('Check casting opportunities',today)}>+ Add casting check to agenda</button>}</div>
 </aside></div>
 <section id="tomorrow" className="tomorrow"><div className="rubric"><span>Tomorrow's edition</span><span className="quiet">{shortDate.format(shift(now,1))}</span></div><div className="section-heading"><h2>A look ahead</h2><span>{tomorrowTasks.filter(t=>t.done).length}/{tomorrowTasks.length} done</span></div><ul className="task-list tomorrow-list">{tomorrowTasks.map(t=>row(t))}</ul><AddForm placeholder="Add something for tomorrow" onAdd={title=>addTask(title,tomorrow)}/></section>
 <section id="goals" className="goals"><div className="rubric"><span>The bigger picture</span></div><h2>What's in progress</h2><div className="goal-grid">{goalPanel('week','This week')}{goalPanel('month','This month')}</div></section>
 <section className="history"><button className="plain" onClick={()=>setHistory(!history)}>{history?'Hide':'Show'} past editions</button>{history&&<div className="archive"><h3>Past tasks and goals</h3>{tasks.filter(t=>t.date<today).map(t=><p key={t.id}>{t.done?'✓':'○'} {t.title} · {t.date}</p>)}{goals.filter(g=>g.key!==goalKey(g.period)).map(g=><p key={g.id}>{g.done?'✓':'○'} {g.title} · {g.key}</p>)}{!tasks.some(t=>t.date<today)&&!goals.some(g=>g.key!==goalKey(g.period))&&<p>No past editions yet.</p>}</div>}</section>
 </main><footer><span>The Daily Shapiro</span><span>Prototype · tasks and goals are saved in this browser only.</span></footer></div>
}
function AddForm({placeholder,onAdd}:{placeholder:string;onAdd:(s:string)=>void}){const [text,setText]=useState('');return <form className="add" onSubmit={e=>{e.preventDefault();if(text.trim()){onAdd(text.trim());setText('')}}}><input aria-label={placeholder} placeholder={placeholder} value={text} onChange={e=>setText(e.target.value)}/><button disabled={!text.trim()} type="submit">Add</button></form>}
createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
