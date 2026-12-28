// Notifications only: no fetch handler or cached HTML, so deployments stay fresh.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
 let data={};try{data=event.data?.json()??{}}catch{}
 event.waitUntil(self.registration.showNotification(data.title||'David’s Dashboard',{
  body:data.body||'Open your dashboard to check today’s tasks.',
  icon:new URL('icons/icon-192.png',self.registration.scope).href,
  badge:new URL('icons/icon-192.png',self.registration.scope).href,
  tag:data.tag||'dashboard-reminder',
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const url=new URL('./#today',self.registration.scope).href;
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients=>{
  const existing=clients.find(c=>new URL(c.url).origin===self.location.origin);
  if(existing){await existing.navigate(url);return existing.focus()}
  return self.clients.openWindow(url);
 }));
});
