import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {DigestMarkdown} from './digest-markdown.mjs';
import {articleAction, browserActionId, defaultExternalActions, normalizeExternalActions, runBrowserAction} from './external-actions.mjs';
import type {ActionId, BrowserActionResult} from './external-actions.mjs';

type Feed={showDescription?:boolean,digestFilterDescription?:string,name:string,url:string};
type Item={evidence?:string,description?:string,source?:string,title:string,link:string,date:number};
type Section=Feed & {items:Item[],updated?:number,error?:string};
const dailyFeedUrl='/summaries/daily.xml';
const digestDay = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'full', timeZone: 'Asia/Tokyo' });
const digestTime = new Intl.DateTimeFormat('ja-JP', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Tokyo',
});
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
      const date=Date.parse(node.querySelector('published,updated,pubDate')?.textContent||'')
        || (feed.url === dailyFeedUrl ? updated : undefined) || 0;
      const source = feed.url === dailyFeedUrl
        ? node.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'source')[0]?.textContent?.trim()
        : undefined;
      return [{
        title:node.querySelector('title')?.textContent?.trim()||link.href,
        link:link.href,
        date,
        source,
        evidence: feed.url === dailyFeedUrl
          ? node.getElementsByTagNameNS('https://github.com/nizyu/feed-reader/ns', 'evidence')[0]?.textContent ?? undefined
          : undefined,
        description:feed.showDescription ? node.querySelector('description,summary')?.textContent?.trim() : undefined,
      }];
    }catch{return []}
  });
  return { items, updated };
}
function articleHash(url: string) {
  return '#articles/' + encodeURIComponent(url);
}

function snapshotIsStale(feed: Section, now: number) {
  const hours = feed.url === dailyFeedUrl ? 14 : 2;
  return feed.updated !== undefined && now - feed.updated >= hours * 60 * 60 * 1000;
}

function ArticleActions({ item, actions }: { item: Item, actions: ActionId[] }) {
  const [result, setResult] = useState<BrowserActionResult | null>(null);
  const browserAction = browserActionId(item, navigator);
  const browserLabel = browserAction === 'share' ? '記事を共有' : '記事のURLをコピー';

  async function handleAction(id: 'share' | 'copy') {
    setResult(null);
    setResult(await runBrowserAction(id, item, navigator));
  }

  return (
    <>
      <div className="article-actions" role="group" aria-label={item.title + 'の記事操作'}>
        {actions.map(id => {
          const action = articleAction(id, item);
          return (
            <a key={id} className="article-action" aria-label={action.title + '：' + item.title} title={action.title}
              href={action.href} target="_blank" rel="noopener noreferrer">{action.label}</a>
          );
        })}
        <button type="button" className="article-action article-browser-action"
          aria-label={browserLabel + '：' + item.title} title={browserLabel}
          onClick={() => void handleAction(browserAction)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {browserAction === 'share' ? (
              <>
                <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
                <path d="m8.7 10.5 6.6-4M8.7 13.5l6.6 4"/>
              </>
            ) : (
              <>
                <rect x="8" y="8" width="13" height="13" rx="2"/>
                <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>
              </>
            )}
          </svg>
        </button>
      </div>
      <div className="article-action-status" role="status">
        {result === 'copied' && 'URLをコピーしました。'}
        {result === 'manual' && '自動でコピーできませんでした。次のURLを手動でコピーしてください。'}
      </div>
      {result === 'manual' && (
        <input className="article-copy-url" aria-label="コピーする記事URL" readOnly value={item.link}
          onFocus={event => event.currentTarget.select()} />
      )}
    </>
  );
}

function ArticleCard({ item, dateLabel, actions, digest = false }: { item: Item, dateLabel: string, actions: ActionId[], digest?: boolean }) {
  const title = <a className="article-title" href={item.link} target="_blank" rel="noreferrer">{item.title}</a>;
  return (
    <article>
      <small>{item.source}{dateLabel && '　' + dateLabel}{item.evidence === 'body' && ' · 本文を参照'}{item.evidence === 'feed' && ' · RSS抜粋を参照'}</small>
      {digest ? <h4 className="digest-article-title">{title}</h4> : title}
      {item.description && (digest ? <DigestMarkdown description={item.description} />
        : <p className="article-description">{item.description}</p>)}
      <ArticleActions item={item} actions={actions} />
    </article>
  );
}

function App(){
  const [sections,setSections]=useState<Section[]>([]),[busy,setBusy]=useState(true),[notice,setNotice]=useState('');
  const [actions, setActions] = useState<ActionId[]>([]);
  const [actionNotice, setActionNotice] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    async function loadActions() {
      try {
        const response = await fetch('/external-actions.json', {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        // An older static deployment may not have this manifest (S3 can return 403 for missing objects).
        if (response.status === 404 || response.status === 403) {
          setActions([...defaultExternalActions]);
          return;
        }
        if (!response.ok) throw Error();
        const value = await response.json();
        if (!Array.isArray(value)) throw Error();
        setActions(normalizeExternalActions(value));
      } catch {
        if (!controller.signal.aborted) setActionNotice('記事操作の設定を取得できませんでした。');
      }
    }
    void loadActions();
    return () => controller.abort();
  }, []);
  const [now, setNow] = useState(Date.now);
  const [view, setView] = useState(() => window.location.hash);
  const articleHeading = useRef<HTMLHeadingElement>(null);
  const feedHeading = useRef<HTMLElement>(null);
  const [snapshots, setSnapshots] = useState<Record<string, Section>>({});
  useEffect(() => {
    const controller = new AbortController();
    async function loadFeeds() {
      try {
        const cfg = await fetch('/feeds.json', {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        if (!cfg.ok) throw Error();
        const feeds: Feed[] = await cfg.json();
        if (!Array.isArray(feeds) || !feeds.every(f => typeof f?.url === 'string' && typeof f.name === 'string')) throw Error();
        setSections(feeds.map(feed => ({ ...feed, items: [] })));
      } catch {
        if (!controller.signal.aborted) setNotice('購読設定を取得できませんでした。接続を確認して再読み込みしてください。');
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void loadFeeds();
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    function navigate() {
      setView(window.location.hash);
      if (!window.matchMedia('(max-width: 640px)').matches) return;
      requestAnimationFrame(() => {
        const heading = window.location.hash !== '#feeds'
          ? articleHeading.current
          : feedHeading.current;
        heading?.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      });
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  const feeds = sections.map(feed => snapshots[feed.url] ?? feed);
  const digest = feeds.find(feed => feed.url === dailyFeedUrl);
  const subscriptions = feeds.filter(feed => feed.url !== dailyFeedUrl);
  const selectedFeed = feeds.find(feed => articleHash(feed.url) === view);
  const activeFeed = selectedFeed ?? digest ?? subscriptions[0];
  const pendingFeed = sections.find(feed => feed.url === activeFeed?.url && !snapshots[feed.url]);
  useEffect(() => {
    if (!pendingFeed) return;
    const feed = pendingFeed;
    const controller = new AbortController();
    async function loadSnapshot() {
      let snapshot: Section;
      try {
        const res = await fetch(feed.url, {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        if (!res.ok) throw Error();
        snapshot = { ...feed, ...parse(await res.text(), res.url, feed) };
      } catch {
        snapshot = { ...feed, error: '取得できませんでした' };
      }
      if (!controller.signal.aborted) setSnapshots(previous => ({ ...previous, [feed.url]: snapshot }));
    }
    void loadSnapshot();
    return () => controller.abort();
  }, [pendingFeed]);
  const digestFilterDescription = typeof activeFeed?.digestFilterDescription === 'string'
    ? activeFeed.digestFilterDescription.trim()
    : '';
  const viewingDigest = activeFeed?.url === dailyFeedUrl;
  const items = activeFeed
    ? activeFeed.items.map(item => ({ ...item, source: item.source || activeFeed.name })).sort((a, b) => b.date - a.date)
    : [];
  const digestGroups = new Map<string, Item[]>();
  if (viewingDigest) {
    for (const item of items) {
      const day = item.date ? digestDay.format(item.date) : '日時不明';
      const group = digestGroups.get(day);
      if (group) group.push(item);
      else digestGroups.set(day, [item]);
    }
  }

  return (
    <main>
      <header className="page-header">
        <h1>feed-reader</h1>
      </header>
      <div className="reader" data-view={view === '#feeds' ? 'feeds' : 'articles'}>
        <nav className="feed-pane" aria-label="フィードメニュー" ref={feedHeading} tabIndex={-1}>
          {digest && (
            <a className="digest-menu-link" href={articleHash(digest.url)} aria-current={activeFeed === digest ? 'page' : undefined}>
              {digest.name}
              {snapshotIsStale(digest, now) && <small>（前回分）</small>}
            </a>
          )}
          <h2>購読先</h2>
          <ul className="feed-list">
            {subscriptions.map(feed => (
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
          {actionNotice && <div>{actionNotice}</div>}
          {activeFeed?.error && (
            <div>{activeFeed.name}：{activeFeed.error}</div>
          )}
        </div>
        <section className="articles-pane" aria-labelledby="articles-heading">
          <a className="back-to-feeds" href="#feeds">‹ 購読先一覧</a>
          <div className="articles-header">
            <h2 id="articles-heading" ref={articleHeading} tabIndex={-1}>{activeFeed?.name ?? '記事'}</h2>
            {activeFeed && !pendingFeed && !activeFeed.error && <small>{items.length} 件</small>}
          </div>
          {activeFeed?.updated && (
            <small>
              最終更新 {new Date(activeFeed.updated).toLocaleString('ja-JP', viewingDigest ? { timeZone: 'Asia/Tokyo' } : undefined)}
              {snapshotIsStale(activeFeed, now) && '・前回分を表示中'}
            </small>
          )}
          {digestFilterDescription && (
            <section className="digest-filter" aria-labelledby="digest-filter-heading">
              <h3 id="digest-filter-heading">ダイジェストの選出条件</h3>
              <p>{digestFilterDescription}</p>
            </section>
          )}
          {viewingDigest ? Array.from(digestGroups, ([day, entries]) => (
            <section key={day} className="digest-day">
              <h3>{day}</h3>
              {entries.map((item, index) => (
                <ArticleCard key={activeFeed!.url + ":" + item.link + ":" + index} item={item} actions={actions} digest dateLabel={item.date ? digestTime.format(item.date) : ''} />
              ))}
            </section>
          )) : items.map((item, index) => (
            <ArticleCard key={activeFeed!.url + ":" + item.link + ":" + index} item={item} actions={actions} dateLabel={item.date ? new Date(item.date).toLocaleDateString('ja-JP') : ''} />
          ))}
          {(busy || pendingFeed) && <p role="status">読み込み中…</p>}
          {!busy && !pendingFeed && !notice && !activeFeed?.error && !items.length && <p>表示する記事がありません。</p>}
        </section>
      </div>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App/>);
if(location.protocol==='https:'||location.hostname==='localhost') window.addEventListener('load',()=>{if('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(()=>{})});
