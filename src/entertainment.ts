export const entertainmentPrefix='[daily-entertainment:v1] ';
export type EntertainmentRequest={id:string;question:string;dueDate:string;status:'pending'|'completed'|'cancelled'|'archived';result?:string|null;sources:{title:string;url:string}[];createdAt:string};
export type Preferences={version:string;interests:string};
export const defaultPreferences:Preferences={version:'default',interests:''};
export function preferencesOf(item:EntertainmentRequest):Preferences|null{
 if(!item.question.startsWith(entertainmentPrefix))return null;
 try{const p=JSON.parse(item.question.slice(entertainmentPrefix.length));return typeof p.version==='string'&&typeof p.interests==='string'?p:null}catch{return null}
}
export function currentPreferences(items:EntertainmentRequest[]):Preferences{
 const newest=items.filter(i=>preferencesOf(i)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];
 return newest?preferencesOf(newest)!:defaultPreferences;
}
export function datesFrom(date:string,count=14){return Array.from({length:count},(_,i)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+i);return d.toISOString().slice(0,10)})}
export function queuePlan(items:EntertainmentRequest[],today:string,prefs:Preferences){
 const own=items.filter(i=>preferencesOf(i));
 const days=datesFrom(today);
 const create=days.filter(date=>!own.some(i=>i.dueDate===date&&(i.status==='completed'||i.status==='pending'&&preferencesOf(i)?.version===prefs.version)));
 const cancel=own.filter(i=>i.status==='pending'&&(i.dueDate<today||preferencesOf(i)?.version!==prefs.version)).map(i=>i.id);
 return {create,cancel};
}
export async function scheduledId(date:string,version:string){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('daily-entertainment-v1:'+date+':'+version));
 const h=Array.from(new Uint8Array(bytes).slice(0,16),b=>b.toString(16).padStart(2,'0')).join('');
 return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}
export type Recommendation={title:string;type:'Movie'|'TV show'|'Book';year:string;description:string};
export function recommendationOf(item?:EntertainmentRequest):Recommendation|null{
 if(!item?.result)return null;
 try{const r=JSON.parse(item.result);return ['Movie','TV show','Book'].includes(r.type)&&typeof r.title==='string'&&typeof r.year==='string'&&typeof r.description==='string'?r:null}catch{return null}
}
const fallback:Recommendation[]=[
 {title:'The Station Agent',type:'Movie',year:'2003',description:'A small, quietly funny film about unexpected friendship and finding connection in unlikely places.'},
 {title:'Detectorists',type:'TV show',year:'2014–2022',description:'A gentle British comedy about friendship, everyday life and the thrill of searching for buried treasure.'},
 {title:'A Walk in the Woods',type:'Book',year:'1998',description:'Bill Bryson’s humorous account of attempting the Appalachian Trail combines travel, history and personal misadventure.'},
 {title:'Hunt for the Wilderpeople',type:'Movie',year:'2016',description:'An offbeat New Zealand adventure about an unlikely pair on the run in the bush.'},
 {title:'Somebody Somewhere',type:'TV show',year:'2022–2024',description:'A warm character-driven comedy-drama about finding community and a sense of belonging in Kansas.'},
 {title:'The Lincoln Highway',type:'Book',year:'2021',description:'Amor Towles follows four young men on a road trip where plans go spectacularly awry.'},
 {title:'The Farewell',type:'Movie',year:'2019',description:'A funny, tender family drama about a young woman traveling to China and navigating competing cultural expectations.'}
];
export function curatedPick(date:string){return fallback[Math.floor(Date.parse(date+'T00:00:00Z')/86400000)%fallback.length]??fallback[0]}
