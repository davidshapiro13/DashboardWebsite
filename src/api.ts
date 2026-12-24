const config=(window as Window & {DASHBOARD_API_URL?:string}).DASHBOARD_API_URL;
const base=config?.replace(/\/$/,'')||'';
let token='';
const persistent=location.hostname==='dashboard.davidsshapiro.com';
export function getToken(){if(token)return token;try{return persistent?localStorage.getItem('dashboard.session.v2')||'':''}catch{return ''}}
export function setToken(v:string){token=v;try{if(persistent){if(v)localStorage.setItem('dashboard.session.v2',v);else localStorage.removeItem('dashboard.session.v2')}}catch{/* current session still works */}}
export async function api(path:string,init:RequestInit={}){
 if(!base)throw new Error('The independent dashboard backend is not connected yet.');
 const headers=new Headers(init.headers);const saved=getToken();if(saved&&path!=='/api/login')headers.set('Authorization','Bearer '+saved);
 const r=await fetch(base+path,{...init,headers,cache:'no-store',credentials:'omit'});
 if(r.status===401&&path!=='/api/login'){setToken('');window.dispatchEvent(new Event('dashboard-session-expired'))}
 return r;
}
export async function jsonApi(path:string,method='GET',body?:unknown){const r=await api(path,{method,headers:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const data=await r.json();if(!r.ok)throw new Error(data.error||'Request failed');return data}
