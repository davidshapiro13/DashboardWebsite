import {readFile,readdir,mkdir,writeFile,cp} from 'node:fs/promises';
import {resolve} from 'node:path';
const root=process.cwd(),dist=resolve(root,'dist');
const assets={'/':{body:await readFile(resolve(dist,'index.html'),'utf8'),contentType:'text/html; charset=utf-8'}};
assets['/index.html']=assets['/'];
for(const f of await readdir(resolve(dist,'assets'))){
 if(!f.endsWith('.js')&&!f.endsWith('.css'))throw new Error('Unexpected asset: '+f);
 assets['/assets/'+f]={body:await readFile(resolve(dist,'assets',f),'utf8'),contentType:f.endsWith('.js')?'application/javascript; charset=utf-8':'text/css; charset=utf-8'};
}
await mkdir(resolve(dist,'server'),{recursive:true});
await mkdir(resolve(dist,'.openai'),{recursive:true});
await writeFile(resolve(dist,'server/index.js'),'const ASSETS = '+JSON.stringify(assets)+';\n'+await readFile(resolve(root,'worker/index.js'),'utf8'));
await cp(resolve(root,'.openai/hosting.json'),resolve(dist,'.openai/hosting.json'));
await cp(resolve(root,'drizzle'),resolve(dist,'.openai/drizzle'),{recursive:true});
console.log('Built owner-private worker with embedded frontend and migration');
