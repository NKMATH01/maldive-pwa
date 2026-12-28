'use strict';
const scope = self.registration.scope;
const prefix = 'maldive-shell:' + scope + ':';
const version = prefix + '980309f237e38a5a';
const assets = ['./style.css','./app.js','./commands.js','./manifest.webmanifest','./icons/app-192.png','./icons/app-512.png'];
const entry = new URL('./',scope).href;
const index = new URL('./index.html',scope).href;
const allowed = new Set([entry,...assets.map(p=>new URL(p,scope).href)]);
self.addEventListener('install', ev=>{
  // One canonical start page. Do not cache redirects to an external site or sign-in screen.
  ev.waitUntil(caches.open(version).then(c=>c.addAll([...allowed].map(url=>new Request(url,{cache:'reload',redirect:'error'})))));
});
self.addEventListener('activate',ev=>{
  ev.waitUntil((async()=>{
    const old=(await caches.keys()).filter(k=>k.startsWith(prefix)&&k!==version);
    await Promise.all(old.map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',ev=>{
  const r=ev.request;
  if(r.method!=='GET') return;
  let key=r.url;
  if (r.mode==='navigate') {
    const url=new URL(r.url);url.search='';url.hash='';
    if (url.href===entry || url.href===index) key=entry;
  }
  if(!allowed.has(key)) return;
  ev.respondWith(caches.open(version).then(c=>c.match(key)).then(found=>found||fetch(r)));
});
