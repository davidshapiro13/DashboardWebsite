import React, {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import {dailyIdeas} from './dailyIdeas';
import {factGenres,personGenres,normalizeLearning} from './learning';
import {dailyFact} from './dailyFacts';
import {DailyPerson} from './DailyPerson';
import {LearningTopics} from './LearningTopics';
import {Auth,useStored,useLogout} from './Auth';
import {api} from './api';
import {Notifications} from './Notifications';
import {ResearchRequests} from './ResearchRequests';
import {Reels} from './Reels';

import {addDailyOccurrences,type Task} from './recurringTasks';
type Goal={id:string;title:string;period:'week'|'month';key:string;done:boolean};
type Idea={id:string;title:string;category:'travel'|'marketing';description:string;url?:string;status:'new'|'saved'|'dismissed';completedAt?:string};
type ResearchedEdition={date:string;marketing:{title:string;description:string;url:string};travel:{title:string;description:string;url:string};fact:{title:string;body:string;url:string};updatedAt:string};
type Page='today'|'planner'|'goals'|'discoveries'|'requests'|'topics'|'notifications'|'reels'|'archive';
const pages:Page[]=['today','planner','goals','discoveries','requests','topics','notifications','reels','archive'];
const currentPage=():Page=>{const value=location.hash.slice(1) as Page;return pages.includes(value)?value:'today'};
const id=()=>crypto.randomUUID();
const dateKey=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const shift=(d:Date,n:number)=>{const next=new Date(d);next.setDate(next.getDate()+n);return next};
const weekStart=(d:Date)=>dateKey(shift(d,-((d.getDay()+6)%7)));
const longDate=new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'});
const shortDate=new Intl.DateTimeFormat(undefined,{weekday:'long',month:'short',day:'numeric'});
function useLocalStored<T,>(key:string,initial:T){
 const [value,setValue]=useState<T>(()=>{try{return JSON.parse(localStorage.getItem(key)||'null')??initial}catch{return initial}});
 function update(updater:(old:T)=>T){setValue(old=>{const next=updater(old);try{localStorage.setItem(key,JSON.stringify(next))}catch{alert('Could not save to this browser. Export your data before closing.')}return next})}
 return [value,update] as const;
}
function App(){
 const logout=useLogout();
 const [now,setNow]=useState(new Date());
 useEffect(()=>{const timer=setInterval(()=>setNow(new Date()),60000);return()=>clearInterval(timer)},[]);
 const today=dateKey(now),tomorrow=dateKey(shift(now,1));
 const [taskRecords,setTasks]=useStored<Task[]>('dashboard.tasks.v1',[]);
 const tasks=taskRecords.filter(t=>t.kind!=='daily-template'&&!t.skipped);
 const routines=taskRecords.filter(t=>t.kind==='daily-template');
 useEffect(()=>{if(addDailyOccurrences(taskRecords,today)!==taskRecords)setTasks(old=>addDailyOccurrences(old,today));},[taskRecords,today]);
 const [goals,setGoals]=useStored<Goal[]>('dashboard.goals.v1',[]);
 const [ideas,setIdeas]=useStored<Idea[]>('dashboard.ideas.v1',[]);
 const [filter,setFilter]=useState<'new'|'saved'|'dismissed'|'completed'>('new');
 const [page,setPage]=useState<Page>(currentPage);
 const [menuOpen,setMenuOpen]=useState(false);
 const [notes,setNotes]=useStored<Record<string,string>>('dashboard.edition-notes.v1',{});
 const [storedLearning,setLearning]=useLocalStored<unknown>('dashboard.learning.v1',null);
 const learning=normalizeLearning(storedLearning);
 const allFactTopics=learning.fact.length===factGenres.length;
 const [noteOpen,setNoteOpen]=useState(false);
 useEffect(()=>{const update=()=>{setPage(currentPage());window.scrollTo({top:0,behavior:'instant'})};window.addEventListener('hashchange',update);return()=>window.removeEventListener('hashchange',update)},[]);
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
 const [edition,setEdition]=useState<ResearchedEdition|null>(null);
 const [feedDate,setFeedDate]=useState<string|null>(null);
 const [feedState,setFeedState]=useState<'loading'|'ready'|'unavailable'>('loading');
 useEffect(()=>{let active=true;const refresh=async()=>{try{const response=await api('/api/daily',{cache:'no-store'});if(!response.ok)throw new Error('Feed unavailable');const data=await response.json();if(active){setEdition(data.edition??null);setFeedDate(data.date);setFeedState('ready')}}catch{if(active)setFeedState('unavailable')}};void refresh();const timer=setInterval(refresh,60000);return()=>{active=false;clearInterval(timer)}},[]);
 const live=edition!==null&&edition.date===feedDate;
 const fact=live&&allFactTopics?edition.fact:dailyFact(today,learning.fact);
 const daily:Idea[]=(live?(['marketing','travel'] as const).map(category=>({...edition[category],category,id:'daily-live-'+category+'-'+edition.date,status:'new' as const})):dailyIdeas(today)).map(i=>ideas.find(x=>x.id===i.id)??i);
 const visibleDaily=daily.filter(i=>i.status!=='dismissed');
 const filteredIdeas=(filter==='new'?[...daily,...ideas.filter(i=>!daily.some(d=>d.id===i.id)&&!i.id.startsWith('daily-'))]:ideas).filter(i=>filter==='completed'?!!i.completedAt:i.status===filter&&(filter==='dismissed'||!i.completedAt)).sort((a,b)=>filter==='completed'?(b.completedAt??'').localeCompare(a.completedAt??''):0);
 const updateIdea=(i:Idea,status:Idea['status'])=>setIdeas(p=>[...p.filter(x=>x.id!==i.id),{...i,status}]);
 function exportData(){const url=URL.createObjectURL(new Blob([JSON.stringify({tasks:taskRecords,goals,ideas,notes,learning},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='dashboard-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 function row(t:Task, movable=false){return <li key={t.id} className={t.done?'completed':''}>
   <label className="check"><input type="checkbox" checked={t.done} onChange={e=>changeTask(t.id,{done:e.target.checked})}/><span className="sr-only">{t.done?'Mark incomplete':'Complete'} {t.title}</span></label>
   {editId===t.id?<form className="inline-edit" onSubmit={e=>{e.preventDefault();if(editText.trim())changeTask(t.id,{title:editText.trim()});setEditId(null)}}><input autoFocus aria-label="Edit task" value={editText} onChange={e=>setEditText(e.target.value)}/><button>Save</button></form>:<button className="task-text" onClick={()=>changeTask(t.id,{done:!t.done})}>{t.title}</button>}
   <details className="task-menu" onClick={e=>{if((e.target as HTMLElement).tagName==='BUTTON')e.currentTarget.open=false}}><summary aria-label={'Options for '+t.title}>···</summary><div className="menu-list">
   <button onClick={()=>{setEditId(t.id);setEditText(t.title)}}>Edit</button>{movable&&<><button onClick={()=>moveTask(t,-1)}>Move up</button><button onClick={()=>moveTask(t,1)}>Move down</button></>}
   <button onClick={()=>changeTask(t.id,{date:t.date===today?tomorrow:today})}>Move to {t.date===today?'tomorrow':'today'}</button>
   <button onClick={()=>setTasks(p=>t.routineId?p.map(x=>x.id===t.id?{...x,skipped:true}:x):p.filter(x=>x.id!==t.id))}>Delete</button></div></details></li>}
 function goalPanel(period:Goal['period'],heading:string,editable=false){const items=goals.filter(g=>g.period===period&&g.key===goalKey(period));const count=items.filter(g=>g.done).length;return <section className={'goal-panel'+(period==='month'?' monthly-guidance':'')}><div className="goal-heading"><h3>{heading}</h3>{period==='week'&&<span>{count} / {items.length}</span>}</div>{period==='month'?<p className="guidance-note">Your guiding lights for the month.</p>:<div className="progress"><span style={{width:(items.length?count/items.length*100:0)+'%'}}/></div>}<ul className="goal-list">{items.map(g=><li key={g.id}>{period==='month'?<span className="guiding-goal"><span aria-hidden="true">✦</span>{g.title}</span>:<label><input type="checkbox" checked={g.done} onChange={e=>setGoals(p=>p.map(x=>x.id===g.id?{...x,done:e.target.checked}:x))}/><span className={g.done?'struck':''}>{g.title}</span></label>}{editable&&<><button className="plain" aria-label={'Edit '+g.title} onClick={()=>{const title=prompt('Edit goal',g.title)?.trim();if(title)setGoals(p=>p.map(x=>x.id===g.id?{...x,title}:x))}}>Edit</button><button className="plain" aria-label={'Delete '+g.title} onClick={()=>setGoals(p=>p.filter(x=>x.id!==g.id))}>×</button></>}</li>)}</ul>{!items.length&&<p className="empty">Choose a few big priorities for {period==='month'?'the month':'the week'} in Planner.</p>}{editable?<AddForm placeholder={period==='month'?"Add a monthly goal":"Add a weekly goal"} onAdd={title=>setGoals(p=>[...p,{id:id(),title,period,key:goalKey(period),done:false}])}/>:<a className="section-link" href="#planner">Manage in Planner →</a>}</section>}
 const pastDates=Array.from(new Set([...tasks.map(t=>t.date),...Object.keys(notes)])).filter(d=>d<today).sort().reverse();
 const recentWins=tasks.filter(t=>t.done&&t.date>=dateKey(shift(now,-6))&&t.date<=today);
 const nextTasks=tomorrowTasks.filter(t=>!t.done);
 const headings:Record<Page,string>={today:'Today',planner:'Planner',goals:'Goals',discoveries:'Discoveries',requests:'Requests',topics:'Learning topics',notifications:'Reminders',reels:'Reels',archive:'Archive'};
 const link=(p:Page,label:string)=> <a className="section-link" href={'#'+p}>{label}</a>;
 const casting=<div className="casting"><h3>Daily casting check</h3><div className="casting-links"><a href="https://www.backstage.com/" target="_blank" rel="noreferrer">Backstage</a><a href="https://actorsaccess.com/" target="_blank" rel="noreferrer">Actors Access</a></div>{!todayTasks.some(t=>t.title==='Check casting opportunities')&&<button className="plain add-casting" onClick={()=>addTask('Check casting opportunities',today)}>+ Add to today's agenda</button>}</div>;
 const todayPlan=<><div className="rubric"><span>Today</span><span className="quiet">{done.length}/{todayTasks.length} done</span></div><h2>Today's agenda</h2>{overdue.length>0&&<div className="rollover"><span>{overdue.length} unfinished from earlier</span><button onClick={()=>setTasks(p=>p.map(t=>!t.kind&&!t.skipped&&!t.done&&t.date<today?{...t,date:today}:t))}>Carry forward</button></div>}<ul className="task-list">{pending.map(t=>row(t,true))}</ul>{!pending.length&&<p className="empty">No unfinished tasks.</p>}<AddForm placeholder="Add to today's agenda" onAdd={title=>addTask(title,today)}/>{done.length>0&&<div className="completed-box"><button className="plain" onClick={()=>setCompleted(!completed)}>{completed?'Hide':'Show'} {done.length} completed {done.length===1?'task':'tasks'}</button>{completed&&<ul className="task-list">{done.map(t=>row(t))}</ul>}</div>}</>;
 const tomorrowPlan=<><div className="rubric"><span>Tomorrow</span><span className="quiet">{shortDate.format(shift(now,1))}</span></div><h2>Tomorrow's agenda</h2><ul className="task-list">{tomorrowTasks.map(t=>row(t))}</ul>{!tomorrowTasks.length&&<p className="empty">Nothing planned yet.</p>}<AddForm placeholder="Add something for tomorrow" onAdd={title=>addTask(title,tomorrow)}/></>;
 function renderIdea(i:Idea,compact=false){const added=todayTasks.some(t=>t.title===i.title);return <article className={'feature '+i.category+(compact?' compact-idea':'')} key={i.id}><div className="idea-category"><span className="idea-symbol" aria-hidden="true">{i.category==='travel'?<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="m22 2-7 20-4-9-9-4 20-7Z"/><path d="M22 2 11 13"/></svg>:<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 10v4h4l10 5V5L7 10H3Z"/><path d="m7 14 2 6h3l-2-5M20 9v6"/></svg>}</span><span>{i.category==='travel'?'Travel opportunity':'Marketing idea'}</span></div><h2>{i.title}</h2><p>{i.description}</p>{i.url&&<a className="idea-source" href={i.url} target="_blank" rel="noreferrer">Explore opportunity</a>}<div className="article-actions"><button className="complete-idea" aria-pressed={!!i.completedAt} onClick={()=>setIdeas(p=>[...p.filter(x=>x.id!==i.id),{...i,completedAt:i.completedAt?undefined:new Date().toISOString()}])}>{i.completedAt?'Completed ✓ · Undo':'Mark completed'}</button><button onClick={()=>updateIdea(i,i.status==='saved'?'new':'saved')}>{i.status==='saved'?'Saved ✓':'Save'}</button><button onClick={()=>updateIdea(i,i.status==='dismissed'?'new':'dismissed')}>{i.status==='dismissed'?'Restore':'Dismiss'}</button><button disabled={added} onClick={()=>{addTask(i.title,today);updateIdea(i,'saved')}}>{added?'Added ✓':'+ Add to tasks'}</button></div>{i.completedAt&&<p className="completion-date">Completed {shortDate.format(new Date(i.completedAt))}</p>}</article>}
 return <div className="dashboard"><aside className="sidebar"><a href="#today" className="brand"><span className="brand-mark">DS</span><span>David’s Dashboard</span></a><button type="button" className="menu-toggle" aria-expanded={menuOpen} aria-controls="section-nav" aria-label={menuOpen?'Close menu':'Open menu'} onClick={()=>setMenuOpen(!menuOpen)}><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d={menuOpen?'M6 6l12 12M18 6 6 18':'M4 7h16M4 12h16M4 17h16'}/></svg></button><nav id="section-nav" aria-label="Sections" className={'section-nav'+(menuOpen?' open':'')} onKeyDown={e=>{if(e.key==='Escape')setMenuOpen(false)}}>{pages.map(p=><a key={p} className={page===p?'current':''} aria-current={page===p?'page':undefined} href={'#'+p} onClick={()=>{setMenuOpen(false);if(p==='discoveries')setFilter('new')}}>{headings[p]}</a>)}</nav><div className="sidebar-end"><button onClick={exportData} className="plain">Export data</button><button onClick={logout} className="plain">Sign out</button><span>Private workspace</span></div></aside><div className="workspace"><header className="topbar"><span>{longDate.format(now)}</span><div className="mobile-export"><button onClick={exportData} className="plain">Export</button> · <button onClick={logout} className="plain">Sign out</button></div></header>
 <main>
 {page==='today'&&<><div className="intro"><h1>Good morning, David.</h1><p>What would you like to accomplish today?</p></div>
 <section className="learning-section" aria-labelledby="learning-heading">
 <div className="learning-heading"><h2 id="learning-heading">Today's learning</h2></div>
 <div className="learning-grid"> {fact?<section className="daily-fact" aria-labelledby="fact-heading"><span className="fact-icon" aria-hidden="true"><svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" fill="none"><path d="M4 19V5a2 2 0 0 1 2-2h14v16H6a2 2 0 1 0 0 4h14v-4"/><path d="M8 7h8M8 11h6"/></svg></span><div className="fact-content"><div className="fact-label">Daily fun fact</div><h2 id="fact-heading">{fact.title}</h2><p>{fact.body}</p></div><a className="fact-link" href={fact.url} target="_blank" rel="noreferrer">Read on Wikipedia</a></section>:<section className="daily-fact"><h2>Daily fact paused</h2></section>}
 <DailyPerson date={today} genres={learning.person}/>
</div></section>
 <div className="front-grid"><section className="front-focus"><div className="section-heading"><h2>Today's tasks</h2><span className="task-count">{done.length} / {todayTasks.length} done</span></div><div className="task-progress"><span style={{width:(todayTasks.length?done.length/todayTasks.length*100:0)+'%'}}/></div><ul className="task-list home-tasks">{[...pending,...done].map(t=>row(t,!t.done))}</ul>{!todayTasks.length&&<p className="empty">Nothing on your list yet.</p>}<AddForm placeholder="Add a task" onAdd={title=>addTask(title,today)}/><div className="focus-footer">{link('planner','Open planner')}</div></section>
 <section className="front-story"><div className="section-heading"><h2>Daily discoveries</h2><a className="section-link" href="#discoveries" onClick={()=>setFilter('completed')}>Completed activities ({ideas.filter(i=>i.completedAt).length})</a></div><div className="feed-status">{live?'Researched for '+feedDate:feedState==='loading'?'Checking for today’s research…':'Curated suggestions · awaiting researched update'}</div><div className="daily-pair">{visibleDaily.map(i=>renderIdea(i,true))}{!visibleDaily.length&&<p className="empty">No more ideas today.</p>}{daily.some(i=>i.status==='dismissed')&&<a className="section-link" href="#discoveries" onClick={()=>setFilter('dismissed')}>View dismissed</a>}</div></section></div>
 <div className="monthly-home">{goalPanel('month',now.toLocaleDateString(undefined,{month:'long'})+' goals')}</div>
 <section className="request-shortcut"><div><h2>Research requests</h2><p>Choose what&#39;s researched for a future morning.</p></div><a href="#requests" className="request-primary">+ New request</a></section>
 <section className="front-bottom"><div className="section-heading"><h2>Coming up</h2>{link('planner','Plan ahead')}</div>{nextTasks.length>0?<ul className="horizon-list">{nextTasks.slice(0,3).map(t=><li key={t.id}>{t.title}</li>)}</ul>:<p className="muted-home">No tasks scheduled for tomorrow yet.</p>}<div className="horizon-date"><span>Tomorrow · {shortDate.format(shift(now,1))}</span><a href="#goals">Weekly &amp; monthly goals</a></div></section>
 <div className="extras">{casting}<section className="wins"><h3>Recent wins</h3>{recentWins.length?<><p>{recentWins.length} {recentWins.length===1?'task':'tasks'} completed in the past 7 days.</p><ul>{recentWins.slice(-2).map(t=><li key={t.id}>{t.title}</li>)}</ul></>:<p>Your completed tasks will appear here.</p>}<button className="plain" onClick={()=>setNoteOpen(!noteOpen)}>{noteOpen?'Close daily note':notes[today]?'Edit daily note':'+ Write a daily note'}</button>{noteOpen&&<textarea aria-label="Daily note" placeholder="Something memorable about today…" value={notes[today]??''} onChange={e=>setNotes(n=>({...n,[today]:e.target.value}))}/>}</section></div>
 </>}
 {page==='planner'&&<><div className="intro"><h1>Planner</h1><p>Make room for today and prepare for tomorrow.</p></div><div className="planner-grid"><section className="planner-column">{todayPlan}</section><section className="planner-column">{tomorrowPlan}</section></div><section className="recurring-panel"><div className="section-heading"><h2>Daily defaults</h2><span className="task-count">{routines.filter(t=>t.active!==false).length} active</span></div><p className="recurring-help">Added to today’s list when you open the dashboard. Pause or remove to stop future repeats.</p><ul className="goal-list">{routines.map(r=><li key={r.id}><span className="routine-title">{r.title}{r.active===false&&<small>Paused</small>}</span><button className="plain" onClick={()=>changeTask(r.id,{active:r.active===false})}>{r.active===false?'Resume':'Pause'}</button><button className="plain" aria-label={'Edit daily default '+r.title} onClick={()=>{const title=prompt('Edit daily default',r.title)?.trim();if(title)changeTask(r.id,{title})}}>Edit</button><button className="plain" aria-label={'Remove daily default '+r.title} onClick={()=>setTasks(p=>p.filter(t=>t.id!==r.id))}>Remove</button></li>)}</ul><AddForm placeholder="Add a daily default" onAdd={title=>setTasks(p=>[...p,{id:id(),title,date:today,done:false,kind:'daily-template',active:true}])}/></section><div className="goal-grid planner-goals">{goalPanel('week','This week',true)}{goalPanel('month','This month · big priorities',true)}</div><div className="planner-casting">{casting}</div></>}
 {page==='goals'&&<><div className="intro"><h1>Goals</h1><p>Set your intentions for this week and this month.</p></div><div className="goal-grid">{goalPanel('week','This week')}{goalPanel('month','This month')}</div><div className="page-tail">{link('archive','Review past goals')}</div></>}
 {page==='discoveries'&&<><div className="intro"><h1>Discoveries</h1><p>One way to market your work and one travel opportunity every day.</p></div><div className="tabs" aria-label="Discovery filters">{(['new','saved','completed','dismissed'] as const).map(s=><button key={s} className={filter===s?'active':''} aria-pressed={filter===s} onClick={()=>setFilter(s)}>{s==='new'?'Today':s}</button>)}</div><div className="discovery-grid">{filteredIdeas.length?filteredIdeas.map(i=>renderIdea(i)):<section className="discovery-page"><p className="empty">No {filter==='new'?'new':filter} discoveries yet.</p></section>}</div>{filter==='new'&&<p className="discovery-note">{live?'Researched for '+feedDate+'. Open the source links to confirm details before acting.':'Curated suggestions for inspiration. Availability and eligibility are not live-verified.'}</p>}</>}
 {page==='topics'&&<LearningTopics value={learning} onChange={next=>setLearning(()=>next)}/>}
 {page==='notifications'&&<Notifications tasks={taskRecords} onAdd={(title,date)=>setTasks(p=>[{id:id(),title,date,done:false,reminder:true},...p])} onChange={changeTask} onDelete={taskId=>setTasks(p=>p.filter(t=>t.id!==taskId))}/>}
 {page==='reels'&&<Reels/>}
 {page==='requests'&&<ResearchRequests/>}
 {page==='archive'&&<><div className="intro"><h1>History</h1><p>Your completed tasks, earlier plans and daily notes.</p></div>{pastDates.length?pastDates.map(d=><section key={d} className="archive"><div className="rubric"><span>{longDate.format(new Date(d+'T12:00:00'))}</span></div>{notes[d]&&<p className="note-display">{notes[d]}</p>}<ul className="task-list">{tasks.filter(t=>t.date===d).map(t=><li key={t.id}><span>{t.done?'✓':'○'}</span><span>{t.title}</span></li>)}</ul></section>):<div className="archive"><p className="empty">No history yet. Earlier tasks and notes will appear here.</p></div>}<section className="archive"><h2>Past goals</h2>{goals.filter(g=>g.key!==goalKey(g.period)).map(g=><p key={g.id}>{g.period==='month'?'✦':g.done?'✓':'○'} {g.title} · {g.key}</p>)}{!goals.some(g=>g.key!==goalKey(g.period))&&<p className="empty">Your earlier weekly and monthly goals will appear here.</p>}</section></>}
 </main><footer><span>David’s Dashboard</span><span>Private · your changes are saved to your account.</span></footer></div></div>
}
function AddForm({placeholder,onAdd}:{placeholder:string;onAdd:(s:string)=>void}){const [text,setText]=useState(''),[open,setOpen]=useState(false);const close=()=>{setText('');setOpen(false)};return open?<form className="add subtle-add" onSubmit={e=>{e.preventDefault();if(text.trim()){onAdd(text.trim());close()}}} onKeyDown={e=>{if(e.key==='Escape')close()}}><input autoFocus aria-label={placeholder} placeholder={placeholder+'…'} value={text} onChange={e=>setText(e.target.value)}/><button disabled={!text.trim()} type="submit">Add</button><button type="button" className="cancel-add" aria-label="Cancel" onClick={close}>×</button></form>:<button className="add-trigger" type="button" onClick={()=>setOpen(true)}><span aria-hidden="true">+</span>{placeholder}</button>}
createRoot(document.getElementById('root')!).render(<Auth><App/></Auth>);

