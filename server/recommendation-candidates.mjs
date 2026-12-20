const dayInMilliseconds = 86_400_000;

export function buildCandidates(articles, { now, maxCandidates, counts }) {
  const recent = articles.filter(({ published }) =>
    Number.isFinite(published) && published >= now - dayInMilliseconds && published <= now)
    .sort((a, b) => b.published - a.published);
  const unique = new Map();
  for (const article of recent) {
    const key = article.entryKey ?? article.url;
    if (!unique.has(key)) unique.set(key, article);
  }
  const deduplicated = [...unique.values()];
  const candidates = deduplicated.slice(0, maxCandidates);
  if (counts) {
    for (const [stage, entries] of Object.entries({ snapshot: articles, recent, deduplicated, candidates })) {
      for (const { feedId } of entries) {
        const feed = counts[feedId ?? '(unknown)'] ??= { snapshot: 0, recent: 0, deduplicated: 0, candidates: 0 };
        feed[stage]++;
      }
    }
  }
  return candidates.map((article, index) => ({ ...article, id: String(index + 1) }));
}
