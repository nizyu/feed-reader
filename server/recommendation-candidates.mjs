const dayInMilliseconds = 86_400_000;

export function buildCandidates(articles, { now, maxCandidates }) {
  const recent = articles.filter(({ published }) =>
    Number.isFinite(published) && published >= now - dayInMilliseconds && published <= now)
    .sort((a, b) => b.published - a.published);
  const unique = new Map();
  for (const article of recent) {
    const key = article.entryKey ?? article.url;
    if (!unique.has(key)) unique.set(key, article);
  }
  return [...unique.values()].slice(0, maxCandidates)
    .map((article, index) => ({ ...article, id: String(index + 1) }));
}
