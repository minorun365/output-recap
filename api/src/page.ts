// 結果のページ（/r/<id>）。X のクローラーに、結果ごとの題とカード画像を読ませる。
import { APP_NAME, YEAR, countParts, type Counts } from '../../shared.js';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const summary = (c: Counts) => countParts(c).join('、');

export function resultPage(site: string, id: string, c: Counts, say?: string, handle?: string, word?: string): string {
  const who = handle && /^[A-Za-z0-9_]{1,15}$/.test(handle) ? `<span>@${handle} さんの</span>` : '';
  const title = APP_NAME; // タブとカードの題はアプリ名だけ。縦棒で説明をつなげない
  const desc = say ? `${summary(c)}。${say}` : `${summary(c)}。`;
  const img = `${site}/og/${id}.png`;
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#0369a1">
<meta property="og:type" content="website">
<meta property="og:locale" content="ja_JP">
<meta property="og:site_name" content="${APP_NAME}">
<meta property="og:url" content="${site}/r/${id}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(desc)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${img}">
<meta name="twitter:image:alt" content="${esc(desc)}">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif;color:#1c2b34;background:#0369a1;font-feature-settings:"palt" 1;-webkit-text-size-adjust:100%}
#page{min-height:100dvh;background:#f4fafc;display:flex;flex-direction:column}
.top{padding:calc(12px + env(safe-area-inset-top)) 20px 14px;background:linear-gradient(180deg,#0369a1 0%,rgba(3,105,161,0) 100%),linear-gradient(115deg,#0369a1,#0891b2 55%,#22d3ee);color:#fff}
.top a{display:block;min-height:30px;line-height:30px;font-size:17px;font-weight:800;letter-spacing:.01em;color:#fff;text-decoration:none}
main{flex:1;padding:24px 20px calc(28px + env(safe-area-inset-bottom))}
h1{font-size:22px;line-height:1.4;font-weight:800}
h1 span{display:block;font-size:15px;font-weight:700;color:#5b6b75}
img{display:block;width:100%;height:auto;aspect-ratio:1200/630;border-radius:12px;border:1px solid #dbe8ee;margin-top:16px;background:#fff}
.say{display:flex;gap:26px;align-items:center;margin-top:24px}
.say img{width:84px;aspect-ratio:3/4;margin:0;border:0;border-radius:0;background:none;flex:none}
.say p{position:relative;flex:1;min-width:0;font-size:17px;font-weight:700;line-height:1.7;padding:16px 20px;border-radius:22px;background:#cfeef7;overflow-wrap:anywhere}
.say p::before{content:"";position:absolute;left:-21px;top:24px;width:24px;height:28px;background:#cfeef7;clip-path:polygon(100% 0,0 45%,100% 100%)}
.me{margin-top:28px;padding:24px 20px;border-radius:16px;background:#fff;border:1px solid #dbe8ee}
.me h2{font-size:18px;line-height:1.45;font-weight:800}
.me p{font-size:15px;color:#5b6b75;margin-top:8px;line-height:1.7}
.me a.btn{display:flex;align-items:center;justify-content:center;height:54px;margin-top:18px;border-radius:14px;background:#0891b2;color:#fff;font-size:17px;font-weight:800;text-decoration:none}
.me small{display:block;margin-top:12px;font-size:12px;line-height:1.6;color:#5b6b75;text-align:center}
.me small a{color:#0779a0}
@media(min-width:700px){
body{background:linear-gradient(140deg,#dff1fb 0%,#f4fafc 45%,#d5f5fa 100%) fixed;padding:36px 0}
#page{width:640px;min-height:0;margin:0 auto;border-radius:28px;overflow:hidden;box-shadow:0 30px 70px rgba(3,105,161,.2),0 2px 8px rgba(3,105,161,.08)}
.top{padding:24px 44px 20px}.top a{font-size:19px}
main{padding:32px 44px 44px}h1{font-size:26px}
.me{padding:28px 28px}
}
</style>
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
