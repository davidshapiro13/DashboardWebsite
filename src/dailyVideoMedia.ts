// Render the recording locally: no raw footage or title leaves the device until Publish.
const mimeTypes=['video/mp4;codecs=avc1.420034,mp4a.40.2','video/mp4;codecs=avc1,mp4a.40.2','video/mp4'];
export function mp4Type(){return typeof MediaRecorder==='undefined'?'':mimeTypes.find(t=>MediaRecorder.isTypeSupported(t))||''}
export function cameraType(){return mp4Type()||(['video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t))||'')}
export function capture(stream:MediaStream,type:string){
 const recorder=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:2_800_000,audioBitsPerSecond:128_000});
 const chunks:Blob[]=[];
 const done=new Promise<Blob>((resolve,reject)=>{recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};recorder.onerror=()=>reject(Error('Recording failed.'));recorder.onstop=()=>resolve(new Blob(chunks,{type:recorder.mimeType.split(';')[0]}))});
 return {recorder,done};
}
export function drawFrame(ctx:CanvasRenderingContext2D,video:HTMLVideoElement,caption:string){
 const w=ctx.canvas.width,h=ctx.canvas.height;
 ctx.fillStyle='#111';ctx.fillRect(0,0,w,h);
 if(video.videoWidth&&video.videoHeight){const scale=Math.max(w/video.videoWidth,h/video.videoHeight),vw=video.videoWidth*scale,vh=video.videoHeight*scale;ctx.drawImage(video,(w-vw)/2,(h-vh)/2,vw,vh)}
 if(!caption.trim())return;
 ctx.font='bold 42px Arial, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
 const lines:string[]=[];let line='';
 for(const word of caption.trim().split(/\s+/)){if(line&&ctx.measureText(line+' '+word).width>w-100){lines.push(line);line=word}else line+=(line?' ':'')+word}
 if(line)lines.push(line);
 const height=lines.length*52+32,y=115;
 ctx.fillStyle='rgba(0,0,0,.75)';ctx.beginPath();ctx.roundRect(28,y,w-56,height,24);ctx.fill();
 ctx.fillStyle='#fff';lines.forEach((l,i)=>ctx.fillText(l,w/2,y+16+26+i*52,w-100));
}
export async function renderVideo(source:Blob,caption:string){
 const type=mp4Type();
 if(!type)throw Error('This browser cannot export MP4. Try current Chrome or Safari on a supported device.');
 const url=URL.createObjectURL(source),video=document.createElement('video');
 video.src=url;video.playsInline=true;video.preload='auto';
 const canvas=document.createElement('canvas');canvas.width=720;canvas.height=1280;
 const ctx=canvas.getContext('2d')!;const audio=new AudioContext();let stream:MediaStream|undefined;let timer=0;let rec:MediaRecorder|undefined;
 try{
  await audio.resume();
  if(video.readyState<2)await new Promise<void>((res,rej)=>{video.onloadeddata=()=>res();video.onerror=()=>rej(Error('Could not open recording.'))});
  if(Number.isFinite(video.duration)&&video.duration>91)throw Error('Choose a video up to 90 seconds.');
  if(!canvas.captureStream)throw Error('Video caption export is not supported in this browser.');
  const src=audio.createMediaElementSource(video),dest=audio.createMediaStreamDestination();src.connect(dest);
  stream=canvas.captureStream(30);dest.stream.getAudioTracks().forEach(t=>stream!.addTrack(t));
  drawFrame(ctx,video,caption);
  const recording=capture(stream,type);rec=recording.recorder;
  const ended=new Promise<void>((res,rej)=>{video.onended=()=>res();video.onerror=()=>rej(Error('Video rendering failed.'));timer=window.setTimeout(()=>rej(Error('Video exceeds 90 seconds or stalled.')),100000)});
  const frames=window.setInterval(()=>drawFrame(ctx,video,caption),1000/30);
  try{rec.start();await video.play();await ended;rec.stop();return await recording.done}finally{clearInterval(frames)}
 }finally{clearTimeout(timer);if(rec&&rec.state!=='inactive')rec.stop();video.pause();stream?.getTracks().forEach(t=>t.stop());await audio.close();URL.revokeObjectURL(url)}
}
