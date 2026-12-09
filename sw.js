const CACHE='kashaff-v31';
const OTA_META='kashaff-ota-meta';
const OTA_MANIFEST='https://raw.githubusercontent.com/GR-A01/mid1/feature/interactive-ai-coach/ota-manifest.json';
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(k=>k.startsWith('kashaff-')&&k!==CACHE&&k!==OTA_META&&!k.startsWith('kashaff-ota-stage-')).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
async function checkOta(){
 const response=await fetch(OTA_MANIFEST,{cache:'no-store'});
 if(!response.ok)throw new Error('تعذر الوصول إلى ملف التحديثات ('+response.status+') عبر '+OTA_MANIFEST);
 const manifest=await response.json();
 if(!manifest.version||!Array.isArray(manifest.files)||!manifest.files.length)throw new Error('ملف التحديث غير صالح.');
 const meta=await caches.open(OTA_META);
 const versionKey=new URL('__ota_version__',self.registration.scope).href;
 const previous=await meta.match(versionKey);
 const oldVersion=previous?await previous.text():'';
 if(oldVersion===manifest.version)return {ok:true,updated:false,version:manifest.version};
 const manifestKey=new URL('__ota_manifest__',self.registration.scope).href;
 const oldManifestResponse=await meta.match(manifestKey);
 const oldManifest=oldManifestResponse?await oldManifestResponse.json():null;
 const oldByPath=new Map((oldManifest?.files||[]).map(file=>[file.path,file.sha256]));
 const previousCache=oldVersion?await caches.open('kashaff-ota-stage-'+oldVersion.replace(/[^a-zA-Z0-9_-]/g,'_')):null;
 const stageName='kashaff-ota-stage-'+manifest.version.replace(/[^a-zA-Z0-9_-]/g,'_');
 const stage=await caches.open(stageName);
 const staged=[];
 for(const file of manifest.files){
  if(typeof file.path!=='string'||file.path.startsWith('/')||file.path.includes('..')||!/^([\w./-]+)$/.test(file.path))throw new Error('مسار ملف غير آمن.');
  const key=new URL(file.path,self.registration.scope).href;
  if(previousCache&&oldByPath.get(file.path)===file.sha256){
   const unchanged=await previousCache.match(key);
   if(unchanged){staged.push({path:file.path,response:unchanged.clone()});continue;}
  }
  const assetUrl=new URL(file.path,OTA_MANIFEST);
  if(assetUrl.origin!==new URL(OTA_MANIFEST).origin)throw new Error('مصدر ملف غير مسموح.');
  const asset=await fetch(assetUrl.href,{cache:'no-store'});
  if(!asset.ok)throw new Error('فشل تنزيل '+file.path);
  const bytes=await asset.arrayBuffer();
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
  if(digest!==file.sha256)throw new Error('فشل التحقق من سلامة '+file.path);
  staged.push({path:file.path,response:new Response(bytes,{status:200,headers:{'Content-Type':file.contentType||'application/octet-stream','Cache-Control':'no-store'}})});
 }
 // Stage only after every file has passed integrity verification.
 for(const item of staged){
  const key=new URL(item.path,self.registration.scope).href;
  await stage.put(key,item.response);
  if(item.path==='index.html')await stage.put(new URL('./',self.registration.scope).href,item.response.clone());
 }
 // Commit the active version pointer only after every verified file is stored.
 await meta.put(manifestKey,new Response(JSON.stringify(manifest),{headers:{'Content-Type':'application/json'}}));
 await meta.put(versionKey,new Response(manifest.version));
 return {ok:true,updated:true,version:manifest.version};
}
self.addEventListener('message',event=>{
 if(event.data?.type!=='KASHAFF_OTA_CHECK')return;
 const port=event.ports&&event.ports[0];
 event.waitUntil(checkOta().then(result=>port&&port.postMessage(result)).catch(error=>port&&port.postMessage({ok:false,error:error.message})));
});
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url);
 if(url.origin!==location.origin)return;
 event.respondWith((async()=>{
  const meta=await caches.open(OTA_META);
  const active=await meta.match(new URL('__ota_version__',self.registration.scope).href);
  if(active){
   const version=await active.text();
   const ota=await caches.open('kashaff-ota-stage-'+version.replace(/[^a-zA-Z0-9_-]/g,'_'));
   const override=await ota.match(event.request,{ignoreSearch:true});
   if(override)return override;
  }
  const cache=await caches.open(CACHE);
  const isPage=event.request.mode==='navigate'||url.pathname.endsWith('/index.html')||url.pathname.endsWith('/');
  if(isPage){
   try{const response=await fetch(event.request,{cache:'no-store'});if(response.ok)cache.put(event.request,response.clone());return response}
   catch(error){return (await cache.match(event.request))||(await cache.match('./index.html'))||Response.error()}
  }
  const cached=await cache.match(event.request);
  if(cached)return cached;
  try{const response=await fetch(event.request);if(response.ok)cache.put(event.request,response.clone());return response}
  catch(error){return Response.error()}
 })());
});
