// Ordered, built-in action IDs. Only these public values may come from config.yaml.
export const defaultExternalActions = Object.freeze(['chatgpt', 'raindrop', 'hatena']);

export function normalizeExternalActions(value) {
  if (value == null) return [...defaultExternalActions];
  if (!Array.isArray(value) || value.some(id => !defaultExternalActions.includes(id))
      || new Set(value).size !== value.length) {
    throw new Error('externalActions must be a list of unique supported action IDs.');
  }
  return [...value];
}

function linkWithParams(base, params) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.href;
}

export function articleAction(id, { link, title }) {
  switch (id) {
    case 'chatgpt':
      return {
        id, label: 'ChatGPT', title: 'ChatGPTで要約・質問',
        href: linkWithParams('https://chatgpt.com/', {
          q: [
            '次の記事を読み、要点を日本語で3つ以内にまとめてください。',
            '記事を読めない場合は、その旨を伝えてください。',
            link,
          ].join('\n'),
        }),
      };
    case 'raindrop':
      return {
        id, label: 'Raindrop.io', title: 'Raindrop.ioに保存',
        href: linkWithParams('https://app.raindrop.io/add', { link, title }),
      };
    case 'hatena':
      return {
        id, label: 'はてな', title: 'はてなブックマークに追加',
        href: linkWithParams('https://b.hatena.ne.jp/entry/panel/', { url: link, btitle: title }),
      };
    default:
      throw new Error('Unsupported external action.');
  }
}

function articleShareData({ link, title, description }) {
  return { url: link, title, ...(description ? { text: description } : {}) };
}

// Browser-native sharing is independent of the external service configuration.
export function browserActionId(article, browser) {
  try {
    if (typeof browser.share === 'function'
        && (!browser.canShare || browser.canShare(articleShareData(article)))) return 'share';
  } catch {
    // Some environments expose the API but cannot share this payload.
  }
  return 'copy';
}

// Call directly from a click so Web Share and Clipboard retain user activation.
// Cancellation is not a failure; never copy to the clipboard on cancellation.
export async function runBrowserAction(id, article, browser) {
  const { link } = article;
  if (id === 'share' && browserActionId(article, browser) === 'share') {
    try {
      await browser.share(articleShareData(article));
      return 'shared';
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    if (browser.clipboard?.writeText) {
      await browser.clipboard.writeText(link);
      return 'copied';
    }
  } catch {
    // A blocked or unavailable clipboard still permits manual selection.
  }
  return 'manual';
}
