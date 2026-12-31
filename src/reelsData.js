// CSV used by the existing Python uploader; handle quoted fields and multiline captions.
export function parseCsv(text) {
 const records=[];let row=[],field='',quoted=false;
 for(let i=0;i<text.length;i++){const ch=text[i];
  if(quoted){if(ch==='"'&&text[i+1]==='"'){field+='"';i++}else if(ch==='"')quoted=false;else field+=ch;continue}
  if(ch==='"'&&field===''){quoted=true;continue}
  if(ch===','){row.push(field);field='';continue}
  if(ch==='\r'||ch==='\n'){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(Boolean))records.push(row);row=[];field='';continue}
  field+=ch
 }
 if(quoted)throw Error('Invalid CSV: unfinished quoted field');
 if(field||row.length){row.push(field);records.push(row)}
 const header=records.shift()||[];if(header[0])header[0]=header[0].replace(/^\uFEFF/,'');
 if(!header.includes('video_file')||!header.includes('scheduled_at')||!header.includes('status')||records.some(r=>r.length!==header.length))throw Error('Unexpected manifest format');
 return {header,rows:records.map(r=>Object.fromEntries(header.map((key,i)=>[key,r[i]])))};
}
export function csvLine(header,row){return header.map(k=>{const v=String(row[k]??'');return /[",\r\n]/.test(v)?'"'+v.replaceAll('"','""')+'"':v}).join(',')}
export function rowId(row){return row.video_file+'|'+row.scheduled_at}
export function toReelEntries(rows,state){
 const posts=Object.entries(state?.posts||{});return rows.map(row=>{
  const key=rowId(row);const entry=state?.posts?.[key]||posts.find(([id])=>{const split=id.lastIndexOf('|');return id.slice(0,split)===row.video_file&&Date.parse(id.slice(split+1))===Date.parse(row.scheduled_at)})?.[1];
  const platforms=['instagram','tiktok','youtube'].filter(p=>['true','1','yes','y'].includes(String(row['post_to_'+p]).toLowerCase())).map(p=>{
   const data=entry?.platforms?.[p];return {platform:p,status:data?.pending?(data.scheduled?'platform-scheduled':'pending'):data?.success?(data.external_url?'published':'recorded'):data?'failed':row.status==='hold'?'hold':row.status==='posted'?'recorded':'scheduled',url:typeof data?.external_url==='string'&&/^https:\/\//.test(data.external_url)?data.external_url:null,error:data?.error||null};
  });
  return {id:key,nativeSchedule:row.notes==='native-schedule-v1',file:row.video_file.split('/').at(-1)||row.video_file,caption:row.caption,hashtags:row.hashtags,scheduledAt:row.scheduled_at,status:row.status,platforms,instagramCaption:row.instagram_caption||row.caption,tiktokCaption:row.tiktok_caption||row.caption,youtubeTitle:row.youtube_title||row.caption,youtubeDescription:row.youtube_description||'',youtubePrivacy:row.youtube_privacy||'public'};
 }).sort((a,b)=>Date.parse(b.scheduledAt)-Date.parse(a.scheduledAt))
}
