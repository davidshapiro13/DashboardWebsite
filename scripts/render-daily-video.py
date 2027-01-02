#!/usr/bin/env python3
"""Render a private daily video using FFmpeg. No media or captions go into job logs/artifacts."""
import json, math, os, re, shutil, subprocess, sys, tempfile, urllib.request, uuid
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

LIMIT=45*1024*1024
API="https://david-dashboard-api.david-shirt-shop.workers.dev/api/daily-video/cloud/"
FONT_CANDIDATES=["/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf","/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf","/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]

def run(cmd):
    return subprocess.run(cmd,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=420)

def probe(path):
    data=json.loads(run(["ffprobe","-v","error","-show_streams","-show_format","-of","json",str(path)]).stdout)
    video=next(s for s in data["streams"] if s.get("codec_type")=="video")
    duration=float(data["format"]["duration"])
    if not math.isfinite(duration) or duration<=0: raise ValueError("duration")
    return video,duration

def panel(text,path):
    image=Image.new("RGBA",(720,1280))
    if text.strip():
        font=ImageFont.truetype(next(f for f in FONT_CANDIDATES if Path(f).exists()),42)
        draw=ImageDraw.Draw(image); lines=[]; line=""
        for word in text.split():
            while draw.textlength(word,font=font)>620:
                cut=1
                while cut<len(word) and draw.textlength(word[:cut+1],font=font)<=620: cut+=1
                if line: lines.append(line);line=""
                lines.append(word[:cut]);word=word[cut:]
            candidate=(line+" "+word).strip()
            if line and draw.textlength(candidate,font=font)>620:
                lines.append(line);line=word
            else: line=candidate
        if line: lines.append(line)
        y=115;height=52*len(lines)+32
        draw.rounded_rectangle((28,y,692,y+height),radius=16,fill=(0,0,0,191))
        for idx,line in enumerate(lines):
            box=draw.textbbox((0,0),line,font=font)
            draw.text((360-(box[2]-box[0])/2-box[0],y+16+idx*52+26-(box[3]-box[1])/2-box[1]),line,font=font,fill="white")
    image.save(path)

def render(source,output,overlay):
    src,duration=probe(source)
    if duration>91: raise ValueError("video duration exceeds limit")
    png=output.with_suffix(".png");panel(overlay,png)
    # Auto-rotate using the input's orientation metadata. Fit, never crop.
    vf="[0:v]scale=720:1280:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v];[v][1:v]overlay=0:0,format=yuv420p[out]"
    run(["ffmpeg","-hide_banner","-loglevel","error","-nostdin","-y","-i",str(source),"-i",str(png),"-filter_complex_threads","2","-filter_complex",vf,"-map","[out]","-map","0:a:0?","-c:v","libx264","-preset","veryfast","-b:v","2800k","-maxrate","3300k","-bufsize","5600k","-c:a","aac","-b:a","128k","-movflags","+faststart","-map_metadata","-1",str(output)])
    out,out_duration=probe(output)
    if output.stat().st_size>LIMIT or abs(out_duration-duration)>0.5 or (out.get("width"),out.get("height"),out.get("codec_name"))!=(720,1280,"h264"): raise ValueError("invalid render")
    # Decode every frame. Flag frozen output only if the source wasn't frozen too.
    def frozen(path):
        p=run(["ffmpeg","-hide_banner","-nostats","-v","info","-xerror","-i",str(path),"-an","-vf","scale=180:320,freezedetect=n=-50dB:d=2","-f","null","-"])
        return len(re.findall(rb"lavfi.freezedetect.freeze_start:",p.stderr))
    if frozen(output)>frozen(source): raise ValueError("unexpected frozen video")

def request(job,action,token,lease,method="GET",data=None,content_type=None,length=None):
    headers={"Authorization":"Bearer "+token,"X-Render-Run":lease}
    if content_type: headers["Content-Type"]=content_type
    if length is not None: headers["Content-Length"]=str(length)
    return urllib.request.urlopen(urllib.request.Request(API+job+"/"+action,headers=headers,data=data,method=method),timeout=180)

def main():
    job=os.environ["JOB_ID"];token=os.environ["DAILY_VIDEO_RENDER_SECRET"];lease=str(uuid.uuid4())
    if str(uuid.UUID(job))!=job or not re.fullmatch(r"[A-Za-z0-9_-]{32,256}",token): raise ValueError("invalid job configuration")
    claimed=False
    try:
        with request(job,"claim",token,lease,"POST",json.dumps({"run":lease}).encode(),"application/json") as r: jobdata=json.load(r)
        claimed=True
        with tempfile.TemporaryDirectory() as d:
            source=Path(d)/"original";output=Path(d)/"render.mp4"
            with request(job,"original",token,lease) as r,source.open("wb") as f: shutil.copyfileobj(r,f)
            if source.stat().st_size!=jobdata["size"]: raise ValueError("original size mismatch")
            render(source,output,str(jobdata.get("overlay",""))[:100])
            with output.open("rb") as f,request(job,"result",token,lease,"PUT",f,"video/mp4",output.stat().st_size) as r:
                if not json.load(r).get("ok"): raise ValueError("backup not confirmed")
        print("Video processed and saved privately.")
    except Exception:
        if claimed:
            try:
                with request(job,"failed",token,lease,"POST",b"{}","application/json") as r: r.read()
            except Exception: pass
        # Do not print exceptions, file paths, API responses, captions or media.
        print("Cloud video processing failed; original retained.",file=sys.stderr)
        sys.exit(1)

if __name__=="__main__":
    if len(sys.argv)==5 and sys.argv[1]=="--local":
        render(Path(sys.argv[2]),Path(sys.argv[3]),sys.argv[4])
    else: main()
