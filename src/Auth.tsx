import React,{createContext,useContext,useEffect,useRef,useState} from 'react';
import {api,getToken,setToken,jsonApi} from './api';
type State=Record<string,unknown>;
type Model={data:State;update:(key:string,fn:(old:unknown)=>unknown,initial:unknown)=>void;logout:()=>Promise<void>};
const DataContext=createContext<Model|null>(null);
export function useStored<T,>(key:string,initial:T){
 const context=useContext(DataContext)!;
 const name=key==='dashboard.edition-notes.v1'?'notes':key.split('.')[1];
 return [(context.data[name]??initial) as T,(fn:(old:T)=>T)=>context.update(name,old=>fn(old as T),initial)] as const;
}
export function useLogout(){return useContext(DataContext)!.logout}
export function Auth({children}:{children:React.ReactNode}){
 const [ready,setReady]=useState(false),[loading,setLoading]=useState(!!getToken()),[password,setPassword]=useState(''),[error,setError]=useState(''),[sync,setSync]=useState(''),[data,setData]=useState<State>({});
 const current=useRef<State>({}),revisions=useRef<Record<string,number>>({}),pending=useRef(new Map<string,unknown>()),busy=useRef(false),failed=useRef(false);
 async function load(){const result=await jsonApi('/api/state');current.current=result.data;revisions.current=result.revisions;setData(result.data);setReady(true)}
 useEffect(()=>{const expire=()=>{setReady(false);setError('Your session expired. Sign in again.');setLoading(false)};window.addEventListener('dashboard-session-expired',expire);if(getToken())load().catch(e=>{setError(e.message);setToken('')}).finally(()=>setLoading(false));return()=>window.removeEventListener('dashboard-session-expired',expire)},[]);
 async function login(e:React.FormEvent){e.preventDefault();if(loading||!password)return;setLoading(true);setError('');try{const result=await jsonApi('/api/login','POST',{password});setToken(result.token);setPassword('');await load()}catch(e){setToken('');setError(e instanceof Error?e.message:'Unable to sign in.')}finally{setLoading(false)}}
 async function flush(){
  if(busy.current||failed.current)return;busy.current=true;setSync('Saving…');
  try{while(pending.current.size){const [key,value]=pending.current.entries().next().value as [string,unknown];pending.current.delete(key);try{const result=await jsonApi('/api/state','PUT',{key,value,revision:revisions.current[key]??0});revisions.current[key]=result.revision}catch(e){if(!pending.current.has(key))pending.current.set(key,value);throw e}}setSync('')}
  catch(e){failed.current=true;setSync(e instanceof Error?e.message:'Unable to save changes.')}
  finally{busy.current=false}
 }
 function update(key:string,fn:(old:unknown)=>unknown,initial:unknown){const value=fn(current.current[key]??initial);current.current={...current.current,[key]:value};setData(current.current);pending.current.set(key,value);void flush()}
 async function logout(){if(busy.current||pending.current.size){setSync('Please save or export your unsaved changes before signing out.');return}try{await api('/api/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})}finally{setToken('');setReady(false);setData({});current.current={};}}
 if(!ready)return <div className="login-page"><section className="login-card"><span className="brand-mark">DS</span><h1>David’s Dashboard</h1><p>Your personal workspace.</p><form onSubmit={login}><label htmlFor="password">Password</label><input id="password" type="password" value={password} required autoComplete="current-password" onChange={e=>setPassword(e.target.value)} /><button disabled={loading||!password}>{loading?'Checking…':'Unlock dashboard'}</button></form>{error&&<p role="alert" className="login-error">{error}</p>}</section></div>;
 return <DataContext.Provider value={{data,update,logout}}>{sync&&<div role="status" className="sync-notice">{sync}{failed.current&&<button onClick={()=>{failed.current=false;void flush()}}>Retry saving</button>}</div>}{children}</DataContext.Provider>;
}
