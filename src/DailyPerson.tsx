import {useState} from 'react';
import people from './dailyPeople.json';

import {dailyPick, personGenres, type PersonGenre} from './learning';

export function personForDate(date:string,genres:readonly PersonGenre[]=personGenres){
 const pool=people.filter(p=>genres.includes(p.genre as PersonGenre));
 return pool.length?dailyPick(pool,date):null;
}
export function DailyPerson({date,genres=personGenres}:{date:string;genres?:readonly PersonGenre[]}){
 const person=personForDate(date,genres);
 const [failedImage,setFailedImage]=useState('');
 if(!person)return <section className="daily-person"><div><h2>Daily person paused</h2></div></section>;
 return <section className="daily-person" aria-labelledby="person-heading">
  <figure>
   {failedImage===person.image?<div className="portrait-placeholder" role="img" aria-label={'Portrait unavailable for '+person.name}>{person.name.split(' ').map(n=>n[0]).join('')}</div>:<img src={person.image} alt={'Portrait of '+person.name} onError={()=>setFailedImage(person.image)} width="180" height="216"/>}
   <figcaption><a href={person.imageSource} target="_blank" rel="noreferrer">Portrait &amp; credits ↗</a></figcaption>
  </figure>
  <div className="person-content"><div className="fact-label">Daily person</div><h2 id="person-heading">{person.name}</h2><span className="person-field">{person.field}</span><p>{person.body}</p><a className="section-link" href={person.url} target="_blank" rel="noreferrer">Read on Wikipedia</a></div>
 </section>;
}
