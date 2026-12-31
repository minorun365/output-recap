// 結果のページ（/r/<id>）。X のクローラーに、結果ごとの題とカード画像を読ませる。
import { APP_NAME, YEAR, countParts, type Counts } from '../../shared.js';
import { CSS } from './page-style.js';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const summary = (c: Counts) => countParts(c).join('、');

export function resultPage(site: string, id: string, c: Counts, say?: string, handle?: string, word?: string): string {
  const who = handle && /^[A-Za-z0-9_]{1,15}$/.test(handle) ? `<span>@${handle} さんの</span>` : '';
  const desc = say ? `${summary(c)}。${say}` : `${summary(c)}。`;
  const img = `${site}/og/${id}.png`;
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${APP_NAME}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#0369a1">
<meta property="og:type" content="website">
<meta property="og:locale" content="ja_JP">
<meta property="og:site_name" content="${APP_NAME}">
<meta property="og:url" content="${site}/r/${id}">
<meta property="og:title" content="${APP_NAME}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(desc)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${APP_NAME}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${img}">
<meta name="twitter:image:alt" content="${esc(desc)}">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>${CSS}</style>
</head>
<body>
<div id="page">
<div class="top"><a href="/"># ${APP_NAME}</a></div>
<main>
<h1>${who}${YEAR}年のアウトプット</h1>
<img src="/og/${id}.png" width="1200" height="630" alt="${esc(desc)}">
${word ? `<div class="say"><img src="/chara/idea.webp" width="300" height="400" alt=""><p>${esc(word)}</p></div>\n` : ''}<div class="me">
<h2>あなたの${YEAR}年もまとめませんか？</h2>
<p>QiitaやSpeaker DeckなどのIDを入れると、登壇・ブログ・書籍・イベント主催の数を集めて画像にします。ログイン不要、無料です。</p>
<a class="btn" href="/#start">自分もまとめてみる</a>
<small>はじめると、<a href="/terms.html">利用規約とプライバシーポリシー</a>に同意したことになります</small>
</div>
</main>
</div>
</body>
</html>`;
}
