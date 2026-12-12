import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';

type Feed={id?:string,name:string,url:string};
type Item={title:string,link:string,date:number};
type Section=Feed & {items:Item[],error?:string};
const db=openDB('personal-feed-reader',1,{upgrade(db){db.createObjectStore('library')}});
function parse(xml:string,base:string):Item[]{
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(!['rss','RDF','feed'].includes(doc.documentElement.localName)||doc.querySelector('parsererror')) throw Error();
  return Array.from(doc.querySelectorAll('item,entry')).flatMap(node=>{
    const atom=node.localName==='entry';
    const raw=atom?node.querySelector('link[rel="alternate"],link:not([rel])')?.getAttribute('href'):node.querySelector('link')?.textContent;
    if(!raw?.trim()) return [];
    try{
      const link=new URL(raw.trim(),base);
      if(!['https:','http:'].includes(link.protocol)) return [];
      const date=Date.parse(node.querySelector('published,updated,pubDate')?.textContent||'')||0;
      return [{title:node.querySelector('title')?.textContent?.trim()||link.href,link:link.href,date}];
    }catch{return []}
  });
}
function App(){
  const [sections,setSections]=useState<Section[]>([]),[busy,setBusy]=useState(true),[notice,setNotice]=useState(''),[source,select]=useState('');
  async function refresh(){
    setBusy(true);setNotice('');
    let saved:Section[]=[];
    try{
      try{saved=(await (await db).get('library','sections'))||[];setSections(saved)}catch{}
      const cfg=await fetch('/feeds.json',{cache:'no-store',signal:AbortSignal.timeout(12000)});
      if(!cfg.ok) throw Error();
      const feeds:Feed[]=await cfg.json();
      if(!Array.isArray(feeds)||!feeds.every(f=>typeof f?.url==='string'&&typeof f.name==='string')) throw Error();
      const result=await Promise.all(feeds.map(async f=>{
        try{
          const res=await fetch(f.id ? `/api/feeds/${encodeURIComponent(f.id)}` : f.url,{signal:AbortSignal.timeout(12000)});
          if(!res.ok) throw Error();
          return {...f,items:parse(await res.text(),res.headers.get("Content-Location") || res.url)};
        }catch{return {...f,items:saved.find(s=>s.url===f.url)?.items||[],error:'取得できませんでした'}}
      }));
      setSections(result);
      if(!result.some(s=>s.url===source)) select('');
      try{await (await db).put('library',result,'sections')}catch{setNotice('この端末に一覧を保存できませんでした。')}
    }catch{setNotice('購読設定を取得できませんでした。保存済みの記事があれば表示します。')}
    finally{setBusy(false)}
  }
  useEffect(()=>{void refresh()},[]);
  const items=sections.filter(s=>!source||s.url===source).flatMap(s=>s.items.map(i=>({...i,source:s.name}))).sort((a,b)=>b.date-a.date);
  return <main><header><h1>読む棚</h1><button disabled={busy} onClick={refresh}>{busy?'更新中…':'更新'}</button></header><nav><label>購読先　<select value={source} onChange={e=>select(e.target.value)}><option value="">すべて</option>{sections.map(s=><option key={s.url} value={s.url}>{s.name}</option>)}</select></label><small>{items.length} 件</small></nav><div role="status">{notice}{sections.filter(s=>s.error).map(s=><div key={s.url}>{s.name}：{s.error}</div>)}</div>{items.map((i,n)=><article key={n}><small>{i.source}　{i.date?new Date(i.date).toLocaleDateString('ja-JP'):''}</small><a href={i.link} target="_blank" rel="noreferrer">{i.title}</a></article>)}{!busy&&!items.length&&<p>表示する記事がありません。</p>}</main>
}
createRoot(document.getElementById('root')!).render(<App/>);
if(location.protocol==='https:'||location.hostname==='localhost') window.addEventListener('load',()=>{if('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(()=>{})});
