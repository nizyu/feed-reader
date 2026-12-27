import { createElement } from 'react';
import Markdown from 'react-markdown';

// Existing digest entries predate Markdown instructions. Only recognize known
// labels at the start of a line, not arbitrary colon-separated prose or URLs.
const labels = [
  '機能追加・アップデート', 'セキュリティ・廃止・破壊的変更', '技術解説', '運用事例・検証', 'リリースノート',
  '変更内容', '従来との違い', '活用場面・対象範囲', '問題・変更内容', '影響範囲', '必要な対応・期限',
  '背景・課題', '解決方法', '成立条件・制約', '課題', '採用した手法', '結果・教訓',
  '主な変更点', '利用者への影響', '運用上の示唆',
];
const legacyLabel = new RegExp('^(' + labels.join('|') + ')(?:[：:]\\s*(.*))?$');

export function normalizeDigestMarkdown(description) {
  let fence;
  return description.replace(/\r\n?/g, '\n').split('\n').map(line => {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length
        && !line.slice(marker[0].length).trim()) fence = undefined;
      return line;
    }
    if (marker) {
      fence = marker[1];
      return line;
    }
    // Normalize the Japanese bullet used in earlier generated summaries.
    if (/^・\s*\S/.test(line)) return line.replace(/^・\s*/, '- ');
    const match = legacyLabel.exec(line.trimEnd());
    if (!match) return line;
    const [, label, content] = match;
    return content ? '\n**' + label + '：** ' + content : '##### ' + label;
  }).join('\n');
}

// CommonMark cannot close a strong span after Japanese closing punctuation
// when prose follows immediately (e.g. **「重要」**です). Repair only paired
// literal markers in paragraph text, never escaped Markdown or code.
function repairJapaneseStrong() {
  return (tree, file) => {
    const source = String(file.value);
    function visit(node) {
      if (!Array.isArray(node.children)) return;
      if (node.type === 'paragraph') {
        node.children = node.children.flatMap(child => {
          if (child.type !== 'text' || !child.position ||
            source.slice(child.position.start.offset, child.position.end.offset) !== child.value) return [child];
          const matches = [...child.value.matchAll(/(?<!\*)\*\*([^*\n]+?[）】」』〉》])\*\*(?!\*)(?=[\p{L}\p{N}])/gu)];
          if (!matches.length) return [child];
          const nodes = [];
          let offset = 0;
          for (const match of matches) {
            if (match.index > offset) nodes.push({ type: 'text', value: child.value.slice(offset, match.index) });
            nodes.push({ type: 'strong', children: [{ type: 'text', value: match[1] }] });
            offset = match.index + match[0].length;
          }
          if (offset < child.value.length) nodes.push({ type: 'text', value: child.value.slice(offset) });
          return nodes;
        });
      } else {
        node.children.forEach(visit);
      }
    }
    visit(tree);
  };
}

const sectionHeading = ({ children }) => createElement('h5', null, children);
const components = Object.fromEntries(
  ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map(tag => [tag, sectionHeading])
);

// Model-generated text and source articles are untrusted. Never enable raw
// HTML parsing. Do not create links or images (including automatic URLs)
// from summaries: the original article link is already rendered separately.
const allowedElements = [
  'p', 'strong', 'em', 'code', 'pre', 'ul', 'ol', 'li', 'br',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
];

export function DigestMarkdown({ description }) {
  return createElement('div', { className: 'digest-description' },
    createElement(Markdown, {
      allowedElements,
      remarkPlugins: [repairJapaneseStrong],
      unwrapDisallowed: true,
      urlTransform: () => '',
      components,
      children: normalizeDigestMarkdown(description),
    }));
}
