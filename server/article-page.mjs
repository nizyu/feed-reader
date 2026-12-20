import { lookup } from 'node:dns';
import { isIP } from 'node:net';
import { Agent, fetch } from 'undici';
import ipaddr from 'ipaddr.js';
import { parseHTML } from 'linkedom';
import { Defuddle } from 'defuddle/node';
import { fetchFeed } from './fetch-feed.mjs';

const dispatcher = new Agent({
  connect: {
    lookup(hostname, options, callback) {
      lookup(hostname, { ...options, all: true }, (error, addresses) => {
        if (error) return callback(error);
        if (!addresses.length || addresses.some(({ address }) => ipaddr.process(address).range() !== 'unicast')) {
          return callback(new Error('Article address is not public'));
        }
        if (options.all) return callback(null, addresses);
        callback(null, addresses[0].address, addresses[0].family);
      });
    },
  },
});

export const defaultArticleFetchTimeoutMs = 10_000;

export async function fetchArticleText(value, timeoutMs = defaultArticleFetchTimeoutMs) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
      isIP(url.hostname.replace(/^\[|\]$/g, ''))) {
    throw new Error('Unsupported article URL');
  }
  const { body } = await fetchFeed(url, {
    followRedirects: false, timeoutMs, maxResponseBytes: 1_000_000,
    fetcher: (target, options) => fetch(target, { ...options, dispatcher }),
  });
  return body.toString('utf8');
}

export async function readArticlePage(url, fetchText = fetchArticleText) {
  const { document } = parseHTML(await fetchText(url));
  const { content } = await Defuddle(document, url, {
    markdown: true, useAsync: false, removeImages: true, includeReplies: false,
  });
  return content;
}
