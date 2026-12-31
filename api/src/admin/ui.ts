// 監視ダッシュボードの見た目。白い地に数字とグラフを先に出し、細かい表は details に畳む。
// 画面に JavaScript は使わない。
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const FAV = "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2032%2032%22%3E%3Crect%20width%3D%2232%22%20height%3D%2232%22%20rx%3D%227%22%20fill%3D%22%23c55a11%22%2F%3E%3Cpath%20d%3D%22M8%2024V17M16%2024V8M24%2024V12%22%20fill%3D%22none%22%20stroke%3D%22white%22%20stroke-width%3D%224%22%20stroke-linecap%3D%22round%22%2F%3E%3C%2Fsvg%3E";
const CSS = `*{box-sizing:border-box}body{--ink:#0b0d0e;--sub:#5f686c;--hair:rgba(11,13,14,.1);--soft:#f1f3f4;--bar:#d9dfe2;--now:#1492b8;--red:#c8322b;margin:0;background:#fff;color:var(--ink);font:16px/1.6 -apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP",sans-serif;font-variant-numeric:tabular-nums;-webkit-text-size-adjust:100%}
.wrap{max-width:1200px;margin:0 auto;padding:40px 32px 80px}a{color:inherit}h1,h2{margin:0;font-weight:600}h1{font-size:32px;line-height:1.3}h2{font-size:20px;margin-bottom:16px}
summary{cursor:pointer;list-style:none}summary::-webkit-details-marker{display:none}summary:focus-visible,a:focus-visible{outline:2px solid var(--now);outline-offset:2px;border-radius:8px}
.chev::after{content:"";flex:none;display:inline-block;width:7px;height:7px;margin:0 4px 3px 12px;border-right:1.6px solid var(--sub);border-bottom:1.6px solid var(--sub);transform:rotate(45deg)}details[open]>.chev::after{margin-bottom:-2px;transform:rotate(-135deg)}
.top{display:flex;align-items:center;justify-content:space-between;gap:24px;margin-bottom:24px}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:12px 24px;margin-bottom:40px}
.seg{display:flex;background:var(--soft);border-radius:12px;padding:4px}.seg a{padding:6px 16px;border-radius:8px;font-size:15px;font-weight:500;color:var(--sub);text-decoration:none;white-space:nowrap}.seg a.on{background:#fff;color:var(--ink);font-weight:600}
.nav{display:flex;align-items:center;gap:4px;font-weight:600}.nav a,.nav i{width:40px;font-style:normal;font-weight:400;font-size:22px;line-height:40px;text-align:center;text-decoration:none;color:var(--sub);border-radius:8px}.nav i{opacity:.3}.nav a:hover{background:var(--soft)}
.menu{position:relative}.bar .menu{margin-left:auto}.menu summary{display:flex;align-items:center;justify-content:space-between;padding:9px 12px 9px 16px;border-radius:12px;font-size:15px;white-space:nowrap}.bar .menu summary{background:var(--soft)}.top .menu summary{color:var(--sub);padding-right:8px;margin-right:-8px}
.menu div{position:absolute;z-index:5;right:0;top:calc(100% + 6px);min-width:100%;padding:6px;background:#fff;border-radius:12px;box-shadow:0 0 0 1px var(--hair),0 8px 24px rgba(11,13,14,.12)}.menu div>*{display:block;padding:9px 14px;border-radius:8px;font-size:15px;text-decoration:none;white-space:nowrap}.menu div>span{color:var(--sub)}.menu a:hover,.menu a.on{background:var(--soft)}.menu a.on{font-weight:600}
.nums{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:32px;margin-bottom:56px}.n span{display:block;color:var(--sub);font-size:15px}.n strong{font-size:40px;font-weight:600;line-height:1.3;white-space:nowrap}.n small{font-size:17px;font-weight:500;margin-left:3px}
section{margin-bottom:56px}.g2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 64px}
.plot{display:flex;align-items:flex-end;height:200px;gap:6px}.plot.many{gap:2px}.c{flex:1;min-width:0;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center}.c i{width:100%;background:var(--bar);border-radius:4px 4px 0 0}.c.now i{background:var(--now)}.c em{font-style:normal;font-weight:600;font-size:15px;white-space:nowrap}
.ax{position:relative;height:24px;margin-top:6px;color:var(--sub);font-size:14px}.ax span{position:absolute;transform:translateX(-50%);white-space:nowrap}
.b{display:grid;grid-template-columns:9em 1fr 3.5em;gap:16px;align-items:center;padding:7px 0}.b u{display:block;height:10px;border-radius:5px;background:var(--bar)}.b b{text-align:right;font-weight:500}
.tw{max-width:860px;overflow-x:auto}table{width:100%;border-collapse:collapse}th{font-weight:400;font-size:15px;color:var(--sub)}th,td{padding:9px 0 9px 16px;text-align:right;white-space:nowrap}th:first-child,td:first-child{padding-left:0;text-align:left}tr.sum td{font-weight:600;border-top:1px solid var(--hair)}.ng{color:var(--red)}
.folds{border-top:1px solid var(--hair)}.fold{border-bottom:1px solid var(--hair)}.fold>summary{display:flex;align-items:center;padding:16px 0}.fold b{font-weight:600}.fold summary span{margin-left:auto;padding-left:16px;color:var(--sub);text-align:right}.fold>div{max-width:720px;padding:0 0 24px}
.note{color:var(--sub);font-size:14px;margin:12px 0 0}.empty{color:var(--sub);margin:0}.btn{display:inline-block;background:var(--ink);color:#fff;border-radius:12px;padding:10px 20px;text-decoration:none;font-weight:600}
@media(max-width:700px){.wrap{padding:20px 18px 48px}h1{font-size:24px}.top{margin-bottom:16px;gap:12px}.bar{margin-bottom:28px}.seg,.nav,.bar .menu{width:100%}.seg a{flex:1;text-align:center;padding:6px 4px}.nav{justify-content:space-between}.nums{grid-template-columns:repeat(2,minmax(0,1fr));gap:20px 16px;margin-bottom:40px}.n strong{font-size:32px}.g2{grid-template-columns:minmax(0,1fr)}section{margin-bottom:40px}.plot{height:150px;gap:3px}.plot.many{gap:1px}.c em{font-size:12px}.ax{font-size:12px}th,td{padding-left:10px}.fold>summary{flex-wrap:wrap;position:relative;padding-right:28px}.fold summary span{width:100%;margin:0;padding:0;text-align:left;font-size:15px}.fold>summary::after{position:absolute;right:2px;top:26px}}`;

export const shell = (name: string, body: string, settings = '') => `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>監視ダッシュボード</title><link rel="icon" href="${FAV}"><style>${CSS}</style></head><body><div class="wrap">
<header class="top"><h1>${esc(name)}</h1>${settings}</header>${body}</div></body></html>`;
export const message = (text: string, href: string, btn: string) => `<p>${esc(text)}</p><a class="btn" href="${href}">${esc(btn)}</a>`;

export type Item = { label: string; href?: string; on?: boolean };
/** 押すと候補が開くメニュー。href の無い行は説明として出す */
export const menu = (label: string, items: Item[]) => `<details class="menu"><summary class="chev">${esc(label)}</summary><div>${items.map((x) => (x.href
  ? `<a href="${esc(x.href)}"${x.on ? ' class="on" aria-current="true"' : ''}>${esc(x.label)}</a>` : `<span>${esc(x.label)}</span>`)).join('')}</div></details>`;
export const settings = (owner: boolean) => menu('設定', [
  ...(owner ? [{ label: 'この端末は本人として記録中' }, { label: '本人の記録を外す', href: '/admin/owner?off=1' }] : [{ label: 'この端末を本人として記録', href: '/admin/owner' }]),
  { label: 'ログアウト', href: '/admin/logout' }]);
/** 期間のボタン、対象の期間、利用者の選択 */
export function bar(periods: Item[], label: string, prev: string | undefined, next: string | undefined, audiences: Item[]): string {
  const arrow = (href: string | undefined, s: string, name: string) => (href ? `<a href="${esc(href)}" aria-label="${name}の期間">${s}</a>` : `<i aria-hidden="true">${s}</i>`);
  return `<div class="bar"><div class="seg">${periods.map((x) => `<a href="${esc(x.href)}"${x.on ? ' class="on" aria-current="true"' : ''}>${esc(x.label)}</a>`).join('')}</div>
<div class="nav">${arrow(prev, '‹', '前')}<span>${esc(label)}</span>${arrow(next, '›', '次')}</div>${menu(audiences.find((x) => x.on)?.label ?? '', audiences)}</div>`;
}

export const nums = (list: [label: string, value: string, unit: string][]) => `<div class="nums">${list.map(([l, v, u]) => `<div class="n"><span>${esc(l)}</span><strong>${esc(v)}<small>${esc(u)}</small></strong></div>`).join('')}</div>`;
export const section = (title: string, body: string) => `<section><h2>${esc(title)}</h2>${body}</section>`;
export const pair = (a: string, b: string) => `<div class="g2">${a}${b}</div>`;
const note = (s: string) => (s ? `<p class="note">${esc(s)}</p>` : '');
export type Fold = [title: string, summary: string, body: string, note?: string];
export const folds = (list: Fold[]) => `<div class="folds">${list.map(([t, s, b, n]) => `<details class="fold"><summary class="chev"><b>${esc(t)}</b><span>${esc(s)}</span></summary><div>${b}${note(n ?? '')}</div></details>`).join('')}</div>`;

export type Cell = string | number | { html: string } | { ng: string | number };
const cell = (x: Cell) => (typeof x !== 'object' ? `<td>${esc(x)}</td>` : 'ng' in x ? `<td class="ng">${esc(x.ng)}</td>` : `<td>${x.html}</td>`);
export const table = (heads: string[], rows: Cell[][], sum?: Cell[]) => (rows.length ? `<div class="tw"><table>${heads.length ? `<thead><tr>${heads.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>` : ''}<tbody>${rows.map((r) => `<tr>${r.map(cell).join('')}</tr>`).join('')}${sum ? `<tr class="sum">${sum.map(cell).join('')}</tr>` : ''}</tbody></table></div>` : '<p class="empty">この期間はありません。</p>');
export function bars(rows: [string, number][], unit: string): string {
  const max = Math.max(1, ...rows.map((x) => x[1]));
  return rows.map(([l, n]) => `<div class="b"><span>${esc(l)}</span><u style="width:${(n / max) * 100}%"></u><b>${n}${unit}</b></div>`).join('');
}

/** 棒グラフ。1日なら0〜23時、複数日なら日ごと。いまの時刻（今日）の棒だけ色を変え、最大といまに数を書く */
export function chart(byHour: boolean, list: string[], buckets: { key: string; n: number }[], unit: string, now = new Date()): string {
  const jst = new Date(now.getTime() + 9 * 3600_000).toISOString();
  const keys = byHour ? Array.from({ length: 24 }, (_, h) => `${list[0]} ${String(h).padStart(2, '0')}`) : list;
  const current = byHour ? `${jst.slice(0, 10)} ${jst.slice(11, 13)}` : jst.slice(0, 10);
  const name = (k: string) => (byHour ? `${Number(k.slice(-2))}時` : `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`);
  const got = new Map(buckets.map((b) => [b.key, b.n]));
  const v = keys.map((k) => got.get(k) ?? 0), max = Math.max(1, ...v), peak = v.indexOf(Math.max(...v));
  const every = Math.max(1, Math.ceil(keys.length / (byHour ? 4 : 7)));
  return `<div class="plot${keys.length > 40 ? ' many' : ''}" role="img" aria-label="${esc(keys.map((k, i) => `${name(k)} ${v[i]}${unit}`).join('、'))}">${keys.map((k, i) => `<div class="c${k === current ? ' now' : ''}" title="${esc(`${name(k)} ${v[i]}${unit}`)}">${v[i] && (i === peak || k === current) ? `<em>${v[i]}</em>` : ''}<i style="height:${v[i] ? Math.max(3, (v[i] / max) * 85) : 1}%"></i></div>`).join('')}</div>
<div class="ax" aria-hidden="true">${keys.map((k, i) => (i % every ? '' : `<span style="left:${((i + 0.5) / keys.length) * 100}%">${name(k)}</span>`)).join('')}</div>`;
}

/** 1円に満たない費用を0円と書かない */
export const yenText = (n: number) => (n > 0 && n < 0.5 ? '1円未満' : `${Math.round(n).toLocaleString('ja-JP')}円`);
