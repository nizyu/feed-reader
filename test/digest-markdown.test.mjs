import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseHTML } from 'linkedom';
import { DigestMarkdown, normalizeDigestMarkdown } from '../digest-markdown.mjs';

function render(description) {
  const html = renderToStaticMarkup(createElement(DigestMarkdown, { description }));
  const { document } = parseHTML('<html><body>' + html + '</body></html>');
  return document.querySelector('.digest-description');
}

test('digest renders Markdown section headings, emphasis, lists and inline code', () => {
  const root = render('概要には**重要な変更**があります。\n\n### 解決方法\n\n- `spiceterm` を更新\n- 再起動\n\n1. 確認\n2. 記録');
  assert.equal(root.querySelector('h5').textContent, '解決方法');
  assert.equal(root.querySelector('strong').textContent, '重要な変更');
  assert.equal(root.querySelector('code').textContent, 'spiceterm');
  assert.equal(root.querySelectorAll('ul > li').length, 2);
  assert.equal(root.querySelectorAll('ol > li').length, 2);
  assert.equal(root.querySelectorAll('h1,h2,h3,h4,h6').length, 0);
});

test('existing summaries retain prose and render known labels and Japanese bullets', () => {
  const root = render('新機能を公開しました。\n\n技術解説\n背景・課題：従来は手動。\n解決方法：\n・自動化する。\n・検査する。\n\n運用上の示唆：検証する。\nURL: https://example.com/path');
  assert.equal(root.querySelector('h5').textContent, '技術解説');
  assert.deepEqual([...root.querySelectorAll('strong')].map(node => node.textContent), ['背景・課題：', '運用上の示唆：']);
  assert.equal(root.querySelectorAll('ul > li').length, 2);
  assert.match(root.textContent, /URL: https:\/\/example.com\/path/);
  assert.match(root.textContent, /従来は手動。/);
});

test('plain-text history remains readable and code fences are not rewritten', () => {
  assert.equal(render('過去の要約です。\n次の行です。').querySelector('p').textContent, '過去の要約です。\n次の行です。');
  const fenced = '```text\n課題：コード例\n・変更しない\n```';
  assert.equal(normalizeDigestMarkdown(fenced), fenced);
  assert.equal(render(fenced).querySelector('pre code').textContent, '課題：コード例\n・変更しない\n');
});

test('untrusted HTML, URLs and remote images cannot produce active markup', () => {
  const root = render('**安全な強調**\n\n<script>alert(1)</script>\n\n<img src="https://example.com/tracker" onerror="alert(1)">\n\n[外部リンク](https://example.com) [危険](javascript:alert(1)) ![追跡画像](https://example.com/tracker.png)\n\n<https://example.com>');
  assert.equal(root.querySelector('strong').textContent, '安全な強調');
  assert.equal(root.querySelectorAll('script,img,a,iframe,svg,[onerror],[href],[src]').length, 0);
  assert.match(root.textContent, /外部リンク/);
  assert.match(root.textContent, /危険/);
});
