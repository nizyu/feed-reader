const dayInMilliseconds = 86_400_000;

export function buildCandidates(articles, { now, maxCandidates, counts, isPreviouslyRecommended = () => false }) {
  const recent = articles.filter(({ published }) =>
    Number.isFinite(published) && published >= now - dayInMilliseconds && published <= now)
    .sort((a, b) => b.published - a.published);
  const unique = new Map();
  for (const article of recent) {
    const key = article.entryKey ?? article.url;
    if (!unique.has(key)) unique.set(key, article);
  }
  const deduplicated = [...unique.values()];
  const alreadyRecommended = [];
  const eligible = deduplicated.filter(article => {
    if (!isPreviouslyRecommended(article)) return true;
    alreadyRecommended.push(article);
    return false;
  });
  const candidates = eligible.slice(0, maxCandidates);
  if (counts) {
    for (const [stage, entries] of Object.entries({ snapshot: articles, recent, deduplicated, alreadyRecommended, candidates })) {
      for (const { feedId } of entries) {
        const feed = counts[feedId ?? '(unknown)'] ??= { snapshot: 0, recent: 0, deduplicated: 0, alreadyRecommended: 0, candidates: 0 };
        feed[stage]++;
      }
    }
  }
  return candidates.map((article, index) => ({ ...article, id: String(index + 1) }));
}
