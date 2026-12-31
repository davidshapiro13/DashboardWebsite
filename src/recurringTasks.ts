export type Task={id:string;title:string;date:string;done:boolean;kind?:'daily-template'|'backlog';active?:boolean;routineId?:string;occurrenceDate?:string;skipped?:boolean;reminder?:boolean};

// Templates and their occurrences share the account's existing tasks collection.
// A stable occurrence ID also preserves a day's skip/completion across reloads.
export function addDailyOccurrences(records:Task[],date:string):Task[]{
 const ids=new Set(records.map(t=>t.id));
 const additions=records.filter(t=>t.kind==='daily-template'&&t.active!==false&&t.date<=date)
  .filter(t=>!ids.has('daily:'+t.id+':'+date))
  .map(t=>({id:'daily:'+t.id+':'+date,title:t.title,date,done:false,routineId:t.id,occurrenceDate:date}));
 return additions.length?[...records,...additions]:records;
}


// Unscheduled items are kept away from date-based lists and the nightly push.
export const backlogDate='9999-12-31';
export const isBacklog=(task:Task)=>task.kind==='backlog';
export function scheduleBacklog(records:Task[],taskId:string,date:string):Task[]{
 const task=records.find(t=>t.id===taskId&&isBacklog(t));
 if(!task)return records;
 return [...records.filter(t=>t.id!==taskId),{...task,kind:undefined,date,done:false}];
}
export function deferTask(records:Task[],taskId:string):Task[]{
 return records.map(t=>t.id===taskId&&!t.kind&&!t.done&&!t.routineId&&!t.reminder
  ?{...t,kind:'backlog',date:backlogDate}:t);
}
