import { join } from 'node:path';
import { siteDirectory } from './work-paths.mjs';
import {readdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const files=['/','/style.css','/manifest.webmanifest','/icon192.png','/icon512.png',...(await readdir(join(siteDirectory, 'assets'))).map(f=>'/assets/'+f)];
await writeFile(join(siteDirectory, 'sw.js'),`
const cacheName='reader-'+${JSON.stringify(randomUUID())};
const paths=${JSON.stringify(files)};
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(paths))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('reader-')&&k!==cacheName).map(k=>caches.delete(k))))));
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url);
  if(e.request.method!=='GET'||url.origin!==location.origin||!paths.includes(url.pathname)) return;
  e.respondWith(fetch(e.request).catch(()=>caches.open(cacheName).then(c=>c.match(url.pathname))));
});
`);
