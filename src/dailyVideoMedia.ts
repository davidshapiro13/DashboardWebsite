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
 if(video.videoWidth&&video.videoHeight){const scale=Math.min(w/video.videoWidth,h/video.videoHeight),vw=video.videoWidth*scale,vh=video.videoHeight*scale;ctx.drawImage(video,(w-vw)/2,(h-vh)/2,vw,vh)}
 if(!caption.trim())return;
 ctx.font='bold 42px Arial, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
 const lines:string[]=[];let line='';
 for(const word of caption.trim().split(/\s+/)){if(line&&ctx.measureText(line+' '+word).width>w-100){lines.push(line);line=word}else line+=(line?' ':'')+word}
 if(line)lines.push(line);
 const height=lines.length*52+32,y=115;
 ctx.fillStyle='rgba(0,0,0,.75)';ctx.beginPath();ctx.roundRect(28,y,w-56,height,16);ctx.fill();
 ctx.fillStyle='#fff';lines.forEach((l,i)=>ctx.fillText(l,w/2,y+16+26+i*52,w-100));
}
export async function renderVideo(source:Blob,caption:string){
 const type=mp4Type();
 if(!type)throw Error('This browser cannot export MP4. Try current Chrome or Safari on a supported device.');
 if(document.hidden)throw Error('Keep this page open while rendering.');
 const url=URL.createObjectURL(source),video=document.createElement('video');
 video.src=url;video.playsInline=true;video.preload='auto';
 const canvas=document.createElement('canvas');canvas.width=720;canvas.height=1280;
 const ctx=canvas.getContext('2d')!;const audio=new AudioContext();let stream:MediaStream|undefined;let timer=0;let watchdog=0;let callback=0;let rec:MediaRecorder|undefined;let active=false;
 // Attach the decoder and drawing surface to avoid detached-media throttling on mobile.
 for(const element of [video,canvas]){Object.assign(element.style,{position:'fixed',top:'0',left:'0',width:'2px',height:'2px',opacity:'0.01',pointerEvents:'none'});element.setAttribute('aria-hidden','true');document.body.appendChild(element)}
 try{
  await audio.resume();
  if(video.readyState<2)await new Promise<void>((resolve,reject)=>{video.onloadeddata=()=>resolve();video.onerror=()=>reject(Error('Could not open recording.'));timer=window.setTimeout(()=>reject(Error('Could not load recording.')),15000)});
  clearTimeout(timer);
  if(Number.isFinite(video.duration)&&video.duration>91)throw Error('Choose a video up to 90 seconds.');
  if(!canvas.captureStream)throw Error('Video caption export is not supported in this browser.');
  const src=audio.createMediaElementSource(video),dest=audio.createMediaStreamDestination();src.connect(dest);
  stream=canvas.captureStream(30);dest.stream.getAudioTracks().forEach(t=>stream!.addTrack(t));
  const frameTrack=stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  const paint=()=>{drawFrame(ctx,video,caption);frameTrack.requestFrame?.()};
  paint();
  const recording=capture(stream,type);rec=recording.recorder;
  let lastMediaTime=0,lastPaintTime=-1;
  const hasFrameCallback=typeof video.requestVideoFrameCallback==='function';
  const ended=new Promise<void>((resolve,reject)=>{
   video.onended=()=>resolve();video.onerror=()=>reject(Error('Video rendering failed.'));
   timer=window.setTimeout(()=>reject(Error('Video exceeds 90 seconds or stalled.')),100000);
   const rejectStall=()=>reject(Error('Video frames stopped updating. Keep this page open and try rendering again.'));
   watchdog=window.setInterval(()=>{
    if(document.hidden)reject(Error('Keep this page open while rendering, then try again.'));
    else if(hasFrameCallback&&!video.paused&&!video.ended&&video.currentTime-lastMediaTime>2)rejectStall();
   },500);
   active=true;
   if(hasFrameCallback){
    const frame=(_now:number,metadata:VideoFrameCallbackMetadata)=>{
     if(!active)return;
     try{lastMediaTime=metadata.mediaTime;if(lastPaintTime<0||metadata.mediaTime-lastPaintTime>=0.031){paint();lastPaintTime=metadata.mediaTime}callback=video.requestVideoFrameCallback(frame)}catch(e){reject(e)}
    };
    callback=video.requestVideoFrameCallback(frame);
   }else{
    const frame=()=>{if(!active)return;try{if(video.readyState>=2)paint();callback=requestAnimationFrame(frame)}catch(e){reject(e)}};
    callback=requestAnimationFrame(frame);
   }
  });
  // Observe render failures immediately, even before playback starts.
  void ended.catch(()=>{});void recording.done.catch(()=>{});
  rec.start();await video.play();await ended;paint();rec.stop();return await recording.done;
 }finally{
  active=false;clearTimeout(timer);clearInterval(watchdog);
  if(typeof video.cancelVideoFrameCallback==='function')video.cancelVideoFrameCallback(callback);else cancelAnimationFrame(callback);
  if(rec&&rec.state!=='inactive')rec.stop();video.pause();stream?.getTracks().forEach(t=>t.stop());video.remove();canvas.remove();await audio.close();URL.revokeObjectURL(url);
 }
}

