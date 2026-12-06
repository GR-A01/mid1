import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { extname, join, relative, sep } from 'node:path';
const roots=['index.html','ai-worker.js','manifest.json','pieces','engines'];
const files=[];
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'};
async function add(path){
 const stat=await import('node:fs/promises').then(fs=>fs.stat(path));
 if(stat.isDirectory()){for(const name of await readdir(path))await add(join(path,name));return;}
 const data=await readFile(path);
 files.push({path:path.split(sep).join('/'),sha256:createHash('sha256').update(data).digest('hex'),contentType:mime[extname(path).toLowerCase()]||'application/octet-stream'});
}
for(const root of roots)await add(root);
const version=process.env.GITHUB_SHA||createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0,16);
await writeFile('ota-manifest.json',JSON.stringify({version,files},null,2)+'\n');
console.log('Generated OTA manifest '+version+' with '+files.length+' integrity-checked files.');
