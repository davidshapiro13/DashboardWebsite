import {useEffect,useState} from 'react';
import {jsonApi} from './api';
type Config={configured:boolean;publicKey:string|null};
function keyBytes(value:string){const raw=atob(value.replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
export function Notifications(){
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
 return <><div className="intro"><h1>Notifications</h1><p>A nudge when something is still on your list.</p></div><section className="notification-card"><h2>Nightly reminder</h2><p className="reminder-time">9:00 PM · Eastern time</p><p>Only if today’s tasks are unfinished. Daily defaults count even if you haven’t opened the dashboard.</p>
 {ios&&!installed&&<div className="install-help"><h3>On your iPhone</h3><ol><li>Open this dashboard in Safari.</li><li>Tap Share, then <strong>Add to Home Screen</strong>.</li><li>Open it from your Home Screen, sign in, and return to Notifications.</li></ol></div>}
 {!supported&&<p className="notification-note">Use the Home Screen app on iOS 16.4 or later. Notifications require a secure HTTPS connection.</p>}
 {ready&&config&&!config.configured&&<p className="notification-note">The notification service is still being configured.</p>}
 <div className="article-actions">{enabled?<><button onClick={()=>void action('test')} disabled={busy}>Send test notification</button><button onClick={()=>void action('unsubscribe')} disabled={busy}>Disable on this device</button></>:<button onClick={()=>void enable()} disabled={busy||!ready||!config?.configured||!supported||(ios&&!installed)}>{busy?'Enabling…':'Enable on this device'}</button>}{!config&&ready&&<button onClick={()=>void refresh()}>Retry</button>}</div>
 <p className="notification-note">{enabled?'Enabled on this device. ':''}Task names may appear on your Lock Screen. No SMS or paid notification service.</p><p role="status" className="request-message">{message}</p></section></>;
}
