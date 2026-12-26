import {factGenres, personGenres, type LearningPreferences} from './learning';

export function LearningTopics({value,onChange}:{value:LearningPreferences;onChange:(next:LearningPreferences)=>void}){
 function group<K extends keyof LearningPreferences>(kind:K,title:string,options:readonly LearningPreferences[K][number][]){
  const selected=value[kind] as readonly string[];
  const update=(topics:readonly string[])=>onChange({...value,[kind]:topics});
  return <fieldset className="topic-group"><legend>{title}</legend>
   <div className="topic-toolbar"><span>{selected.length} of {options.length} selected</span><div><button className="plain" disabled={selected.length===options.length} onClick={()=>update([...options])}>Select all</button><button className="plain" disabled={!selected.length} onClick={()=>update([])}>Clear all</button></div></div>
   <div className="topic-options">{options.map(topic=><label key={topic} className={selected.includes(topic)?'selected':''}><input type="checkbox" checked={selected.includes(topic)} onChange={e=>update(e.target.checked?[...selected,topic]:selected.filter(t=>t!==topic))}/><span>{topic}</span></label>)}</div>
   {!selected.length&&<p className="topic-paused" role="status">{kind==='fact'?'Daily facts are':'Daily people are'} paused. Select a topic to resume.</p>}
  </fieldset>;
 }
 return <><div className="intro"><h1>Learning topics</h1><p>Choose everything you’re curious about. Daily picks rotate through your selected topics.</p></div><div className="topic-groups">{group('fact','Fact topics',factGenres)}{group('person','People topics',personGenres)}</div><div className="topics-footer"><p>Changes save automatically in this browser and apply immediately.</p><a className="section-link" href="#today">Back to today's learning →</a></div></>;
}
