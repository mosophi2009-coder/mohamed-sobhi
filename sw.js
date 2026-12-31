// يخلّي الموقع والقرآن والأذكار يشتغلوا من غير نت
const APP='app-v3', DATA='quran-v1';
const FULL='https://api.alquran.cloud/v1/quran/quran-uthmani';
const CLEAN='https://api.alquran.cloud/v1/quran/quran-simple-clean';
const FONTS=['https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Aref+Ruqaa:wght@400;700&family=Cairo:wght@400;600;700;800&display=swap',
  'https://fonts.googleapis.com/css2?family=Amiri+Quran&display=swap'];

self.addEventListener('install',e=>{e.waitUntil(caches.open(APP).then(c=>c.add('/')).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys()
  .then(k=>Promise.all(k.filter(x=>x!==APP&&x!==DATA).map(x=>caches.delete(x))))
  .then(()=>self.clients.claim()));});

async function save(cacheName,url){
  const c=await caches.open(cacheName);let r=await c.match(url);
  if(!r){r=await fetch(url);if(!r.ok)throw Error(url);await c.put(url,r.clone());}
  return r;
}
async function prefetch(){
  await save(DATA,FULL);
  await save(DATA,CLEAN);
  for(const url of FONTS){
    const css=await (await save(APP,url)).text();
    await Promise.all([...css.matchAll(/url\((https:[^)]+)\)/g)].map(m=>save(APP,m[1])));
  }
}
self.addEventListener('message',e=>{
  if(e.data!=='prefetch')return;
  e.waitUntil(prefetch().then(()=>e.source.postMessage('offline-ready')).catch(err=>console.warn('prefetch',err)));
});

let surahs;
async function fullQuran(){
  if(surahs)return surahs;
  const r=await (await caches.open(DATA)).match(FULL);
  if(r)surahs=(await r.json()).data.surahs;
  return surahs;
}
// بحث في الآيات من النسخة المحفوظة (من غير تشكيل)
const norm=t=>t.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').trim();
let cleanSurahs;
async function search(request,word){
  if(!cleanSurahs){const r=await (await caches.open(DATA)).match(CLEAN);if(r)cleanSurahs=(await r.json()).data.surahs;}
  if(!cleanSurahs)return networkFirst(request,APP);
  const q=norm(word),matches=cleanSurahs.flatMap(s=>s.ayahs.filter(a=>norm(a.text).includes(q)).map(a=>({numberInSurah:a.numberInSurah,text:a.text,surah:info(s)})));
  return json({count:matches.length,matches});
}
const json=data=>new Response(JSON.stringify({code:200,data}),{headers:{'Content-Type':'application/json'}});
const info=s=>({number:s.number,name:s.name,englishName:s.englishName,numberOfAyahs:s.ayahs.length});

// يرد على طلبات المصحف من النسخة المحفوظة
async function quran(request,path){
  const found=path.match(/^\/v1\/search\/([^/]+)\/all\/quran-simple-clean$/);
  if(found)return search(request,decodeURIComponent(found[1]));
  const q=await fullQuran();
  if(q){
    let m;
    if(path==='/v1/surah')return json(q.map(info));
    if((m=path.match(/^\/v1\/surah\/(\d+)\/quran-uthmani$/))&&q[m[1]-1])return json({...info(q[m[1]-1]),ayahs:q[m[1]-1].ayahs});
    if((m=path.match(/^\/v1\/page\/(\d+)\/quran-uthmani$/))){
      const ayahs=q.flatMap(s=>s.ayahs.filter(a=>a.page===+m[1]).map(a=>({...a,surah:info(s)})));
      if(ayahs.length)return json({number:+m[1],ayahs});
    }
    if((m=path.match(/^\/v1\/ayah\/(\d+):(\d+)\/quran-uthmani$/))){
      const s=q[m[1]-1],a=s&&s.ayahs[m[2]-1];if(a)return json({...a,surah:info(s)});
    }
  }
  return networkFirst(request,APP);
}
async function networkFirst(request,cacheName,fallback){
  const c=await caches.open(cacheName);
  try{const r=await fetch(request);if(r.ok)await c.put(request,r.clone());return r;}
  catch(err){const r=await c.match(request)||(fallback&&await c.match(fallback));if(r)return r;throw err;}
}
self.addEventListener('fetch',e=>{
  const req=e.request;if(req.method!=='GET')return;
  const u=new URL(req.url);
  if(u.origin===location.origin)e.respondWith(networkFirst(req,APP,req.mode==='navigate'?'/':null));
  else if(u.hostname==='api.alquran.cloud'){if(!u.pathname.startsWith('/v1/quran/'))e.respondWith(quran(req,u.pathname));}
  else if(u.hostname.startsWith('fonts.'))e.respondWith(caches.match(req.url).then(r=>r||networkFirst(req,APP)));
  else if(u.pathname.includes('hadith'))e.respondWith(networkFirst(req,APP)); // الكتب اللي اتفتحت قبل كده
});
