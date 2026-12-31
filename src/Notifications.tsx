import {useEffect,useState} from 'react';
import {jsonApi} from './api';
import type {Task} from './recurringTasks';
const easternToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dateLabel=(date:string)=>new Date(date+'T12:00:00').toLocaleDateString(undefined,{weekday:'short',month:'long',day:'numeric',year:'numeric'});
type ReminderProps={tasks:Task[];onAdd:(title:string,date:string)=>void;onChange:(id:string,patch:Partial<Task>)=>void;onDelete:(id:string)=>void};

type Config={configured:boolean;publicKey:string|null};
function keyBytes(value:string){const raw=atob(value.replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
export function Notifications({tasks,onAdd,onChange,onDelete}:ReminderProps){
 const [title,setTitle]=useState(''),[date,setDate]=useState(easternToday),[editing,setEditing]=useState<string|null>(null);
 const reminders=tasks.filter(t=>t.reminder&&!t.skipped).sort((a,b)=>Number(a.done)-Number(b.done)||a.date.localeCompare(b.date));
 const reset=()=>{setTitle('');setDate(easternToday());setEditing(null)};
 const [config,setConfig]=useState<Config|null>(null),[enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[ready,setReady]=useState(false);
 const supported=typeof window!=='undefined'&&window.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
 const ios=/iPad|iPhone|iPod/.test(navigator.userAgent);
 const installed=matchMedia('(display-mode: standalone)').matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;
 async function registration(){return navigator.serviceWorker.register(new URL('./sw.js',document.baseURI),{updateViaCache:'none'}).then(()=>navigator.serviceWorker.ready)}
 async function refresh(){
  setReady(false);setMessage('');
  try{
   const result=await jsonApi('/api/push');setConfig(result);
   if(supported){const sub=await (await registration()).pushManager.getSubscription();if(sub){const state=await jsonApi('/api/push','POST',{action:'status',subscription:sub.toJSON()});setEnabled(state.enabled)}}
  }catch{setMessage('Could not load notification settings.');}finally{setReady(true)}
 }
 useEffect(()=>{void refresh()},[]);
 async function enable(){
  if(!supported||!config?.publicKey)return;
  setBusy(true);setMessage('');
  try{
   const permission=await Notification.requestPermission();
   if(permission!=='granted'){setMessage('Notifications weren’t allowed. You can change this in your iPhone notification settings.');return}
   const reg=await registration();
   const sub=await reg.pushManager.getSubscription()??await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(config.publicKey)});
   await jsonApi('/api/push','POST',{action:'subscribe',subscription:sub.toJSON()});setEnabled(true);setMessage('Reminders enabled on this device.');
  }catch{setMessage('Could not enable reminders. Check your connection and try again.');}finally{setBusy(false)}
 }
 async function action(name:'test'|'unsubscribe'){
  setBusy(true);setMessage('');
  try{const sub=await (await registration()).pushManager.getSubscription();if(!sub){setEnabled(false);setMessage('Enable reminders again on this device.');return}
   await jsonApi('/api/push','POST',{action:name,subscription:sub.toJSON()});
   if(name==='unsubscribe'){setEnabled(false);await sub.unsubscribe();setMessage('Reminders disabled on this device.')}else setMessage('Test accepted for delivery. Check your notifications; Focus settings may silence it.');
  }catch{setMessage('Could not update reminders. Please try again.');}finally{setBusy(false)}
 }
 return <><div className="intro"><h1>Reminders</h1><p>Set a date for something you don’t want to forget.</p></div>
 <section className="notification-card dated-reminders" aria-labelledby="reminders-heading">
 <div className="section-heading"><h2 id="reminders-heading">Scheduled reminders</h2><span className="task-count">{reminders.filter(t=>!t.done).length} pending</span></div>
 <form className="request-form reminder-form" onSubmit={e=>{e.preventDefault();if(!title.trim()||!date||date<easternToday())return;if(editing)onChange(editing,{title:title.trim(),date});else onAdd(title.trim(),date);reset()}}>
 <div><label htmlFor="reminder-title">Reminder</label><input id="reminder-title" value={title} onChange={e=>setTitle(e.target.value)} placeholder="What should I remind you about?" maxLength={180} required/></div>
 <div className="request-form-footer"><div><label htmlFor="reminder-date">Date (Eastern time)</label><input id="reminder-date" type="date" min={easternToday()} value={date} onChange={e=>setDate(e.target.value)} required/></div><button className="request-primary" disabled={!title.trim()||!date||date<easternToday()}>{editing?'Save reminder':'Add reminder'}</button>{editing&&<button type="button" className="plain" onClick={reset}>Cancel</button>}</div>
 </form>
 <ul className="task-list reminder-list">{reminders.map(t=><li key={t.id} className={t.done?'completed':''}><label className="check"><input type="checkbox" checked={t.done} onChange={e=>onChange(t.id,{done:e.target.checked})}/><span className="sr-only">{t.done?'Mark incomplete':'Complete'} {t.title}</span></label><div className="reminder-detail"><span className="task-text">{t.title}</span><small>{dateLabel(t.date)} · 9 PM ET{!t.done&&t.date<easternToday()?' · Past due':''}</small></div><button className="plain" onClick={()=>{setEditing(t.id);setTitle(t.title);setDate(t.date)}}>Edit</button><button className="plain" aria-label={'Delete reminder '+t.title} onClick={()=>{if(editing===t.id)reset();onDelete(t.id)}}>Remove</button></li>)}</ul>
 {!reminders.length&&<p className="empty">No scheduled reminders yet.</p>}
 <p className="notification-note">Reminders appear in your tasks on their date. If unfinished, they’re included in the 9 PM Eastern push on enabled devices, even when the dashboard is closed.</p></section>
 <section className="notification-card"><h2>Nightly reminder</h2><p className="reminder-time">9:00 PM · Eastern time</p><p>Only if today’s tasks are unfinished. Daily defaults count even if you haven’t opened the dashboard.</p>
 {ios&&!installed&&<div className="install-help"><h3>On your iPhone</h3><ol><li>Open this dashboard in Safari.</li><li>Tap Share, then <strong>Add to Home Screen</strong>.</li><li>Open it from your Home Screen, sign in, and return to Notifications.</li></ol></div>}
 {!supported&&<p className="notification-note">Use the Home Screen app on iOS 16.4 or later. Notifications require a secure HTTPS connection.</p>}
 {ready&&config&&!config.configured&&<p className="notification-note">The notification service is still being configured.</p>}
 <div className="article-actions">{enabled?<><button onClick={()=>void action('test')} disabled={busy}>Send test notification</button><button onClick={()=>void action('unsubscribe')} disabled={busy}>Disable on this device</button></>:<button onClick={()=>void enable()} disabled={busy||!ready||!config?.configured||!supported||(ios&&!installed)}>{busy?'Enabling…':'Enable on this device'}</button>}{!config&&ready&&<button onClick={()=>void refresh()}>Retry</button>}</div>
 <p className="notification-note">{enabled?'Enabled on this device. ':''}Task names may appear on your Lock Screen. No SMS or paid notification service.</p><p role="status" className="request-message">{message}</p></section></>;
}

