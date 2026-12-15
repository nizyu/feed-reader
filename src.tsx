import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';

type Feed={showDescription?:boolean,digestFilterDescription?:string,name:string,url:string};
type Item={description?:string,source?:string,title:string,link:string,date:number};
type Section=Feed & {items:Item[],updated?:number,error?:string};
const dailyFeedUrl='/summaries/daily.xml';
const db=openDB('personal-feed-reader',1,{upgrade(db){db.createObjectStore('library')}});
function parse(xml:string,base:string,feed:Feed){
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(!['rss','RDF','feed'].includes(doc.documentElement.localName)||doc.querySelector('parsererror')) throw Error();
  const updated = Date.parse(doc.querySelector('lastBuildDate')?.textContent ?? '') || undefined;
  const items = Array.from(doc.querySelectorAll('item,entry')).flatMap(node=>{
    const atom=node.localName==='entry';
    const raw=atom?node.querySelector('link[rel="alternate"],link:not([rel])')?.getAttribute('href'):node.querySelector('link')?.textContent;
    if(!raw?.trim()) return [];
    try{
      const link=new URL(raw.trim(),base);
      if(!['https:','http:'].includes(link.protocol)) return [];
      const date=Date.parse(node.querySelector('published,updated,pubDate')?.textContent||'')||0;
      const source = feed.url === dailyFeedUrl
        ? node.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'source')[0]?.textContent?.trim()
        : undefined;
      return [{
        title:node.querySelector('title')?.textContent?.trim()||link.href,
        link:link.href,
        date,
        source,
        description:feed.showDescription ? node.querySelector('description,summary')?.textContent?.trim() : undefined,
      }];
    }catch{return []}
  });
  return { items, updated };
}
function chatGptArticleUrl(articleUrl: string) {
  const url = new URL('https://chatgpt.com/');
  const prompt = [
    '次の記事を読み、要点を日本語で3つ以内にまとめてください。',
    '記事を読めない場合は、その旨を伝えてください。',
    articleUrl,
  ].join('\n');
  url.searchParams.set('q', prompt);
  return url.href;
}

function articleHash(url = '') {
  return '#articles' + (url ? '/' + encodeURIComponent(url) : '');
}

function snapshotIsStale(feed: Section, now: number) {
  const hours = feed.url === dailyFeedUrl ? 14 : 2;
  return feed.updated !== undefined && now - feed.updated >= hours * 60 * 60 * 1000;
}

function App(){
  const [sections,setSections]=useState<Section[]>([]),[busy,setBusy]=useState(true),[notice,setNotice]=useState('');
  const [now, setNow] = useState(Date.now);
  const [view, setView] = useState(() => window.location.hash);
  const articleHeading = useRef<HTMLHeadingElement>(null);
  const feedHeading = useRef<HTMLHeadingElement>(null);
  async function loadSnapshots(){
    let saved:Section[]=[];
    try{
      try{saved=(await (await db).get('library','sections'))||[];setSections(saved)}catch{}
      const cfg=await fetch('/feeds.json',{cache:'no-store',signal:AbortSignal.timeout(12000)});
      if(!cfg.ok) throw Error();
      const feeds:Feed[]=await cfg.json();
      if(!Array.isArray(feeds)||!feeds.every(f=>typeof f?.url==='string'&&typeof f.name==='string')) throw Error();
      const result=await Promise.all(feeds.map(async f=>{
        try{
          const res=await fetch(f.url,{cache:'no-store',signal:AbortSignal.timeout(12000)});
          if(!res.ok) throw Error();
          return {...f,...parse(await res.text(),res.url,f)};
        }catch{
          const cached = saved.find(s=>s.url===f.url);
          return {...f,items:cached?.items||[],updated:cached?.updated,error:'取得できませんでした'};
        }
      }));
      setSections(result);
      try{await (await db).put('library',result,'sections')}catch{setNotice('この端末に一覧を保存できませんでした。')}
    }catch{setNotice('購読設定を取得できませんでした。保存済みの記事があれば表示します。')}
    finally{setBusy(false)}
  }
  useEffect(()=>{void loadSnapshots()},[]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    function navigate() {
      setView(window.location.hash);
      if (!window.matchMedia('(max-width: 640px)').matches) return;
      requestAnimationFrame(() => {
        const heading = window.location.hash.startsWith('#articles')
          ? articleHeading.current
          : feedHeading.current;
        heading?.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      });
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  const activeFeed = sections.find(feed => articleHash(feed.url) === view);
  const digestFilterDescription = typeof activeFeed?.digestFilterDescription === 'string'
    ? activeFeed.digestFilterDescription.trim()
    : '';
  const visibleFeeds = activeFeed ? [activeFeed] : sections;
  const showingArticles = view === articleHash() || view.startsWith('#articles/');
  const items = visibleFeeds
    .flatMap(feed => feed.items.map(item => ({ ...item, source: item.source || feed.name })))
    .sort((a, b) => b.date - a.date);

  return (
    <main>
      <header className="page-header">
        <h1>読む棚</h1>
      </header>
      <div className="reader" data-view={showingArticles ? 'articles' : 'feeds'}>
        <nav className="feed-pane" aria-labelledby="feeds-heading">
          <h2 id="feeds-heading" ref={feedHeading} tabIndex={-1}>購読先</h2>
          <ul className="feed-list">
            <li><a href={articleHash()} aria-current={!activeFeed ? 'page' : undefined}>すべての記事</a></li>
            {sections.map(feed => (
              <li key={feed.url}>
                <a href={articleHash(feed.url)} aria-current={activeFeed === feed ? 'page' : undefined}>
                  {feed.name}
                  {snapshotIsStale(feed, now) && <small>（前回分）</small>}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="feed-status" role="status">
          {notice}
          {sections.filter(feed => feed.error).map(feed => (
            <div key={feed.url}>{feed.name}：{feed.error}</div>
          ))}
        </div>
        <section className="articles-pane" aria-labelledby="articles-heading">
          <a className="back-to-feeds" href="#">‹ 購読先に戻る</a>
          <div className="articles-header">
            <h2 id="articles-heading" ref={articleHeading} tabIndex={-1}>{activeFeed?.name ?? 'すべての記事'}</h2>
            <small>{items.length} 件</small>
          </div>
          {activeFeed?.updated && (
            <small>
              最終更新 {new Date(activeFeed.updated).toLocaleString('ja-JP')}
              {snapshotIsStale(activeFeed, now) && '・前回分を表示中'}
            </small>
          )}
          {digestFilterDescription && (
            <section className="digest-filter" aria-labelledby="digest-filter-heading">
              <h3 id="digest-filter-heading">ダイジェストの選出条件</h3>
              <p>{digestFilterDescription}</p>
            </section>
          )}
          {items.map((item, index) => (
            <article key={index}>
              <small>{item.source}　{item.date ? new Date(item.date).toLocaleDateString('ja-JP') : ''}</small>
              <a className="article-title" href={item.link} target="_blank" rel="noreferrer">{item.title}</a>
              {item.description && <p className="article-description">{item.description}</p>}
              <a className="article-chat" href={chatGptArticleUrl(item.link)} target="_blank" rel="noopener noreferrer">
                ChatGPTで要約・質問
              </a>
            </article>
          ))}
          {!busy && !items.length && <p>表示する記事がありません。</p>}
        </section>
      </div>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App/>);
if(location.protocol==='https:'||location.hostname==='localhost') window.addEventListener('load',()=>{if('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(()=>{})});
