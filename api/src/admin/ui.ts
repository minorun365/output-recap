// 監視ダッシュボードの見た目。白い地に数字とグラフを先に出し、細かい表は details に畳む。
// 画面に JavaScript は使わない。
import { jstIso } from '../time.js';
import { CSS } from './style.js';

export const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const FAV =
  'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2032%2032%22%3E%3Crect%20width%3D%2232%22%20height%3D%2232%22%20rx%3D%227%22%20fill%3D%22%23c55a11%22%2F%3E%3Cpath%20d%3D%22M8%2024V17M16%2024V8M24%2024V12%22%20fill%3D%22none%22%20stroke%3D%22white%22%20stroke-width%3D%224%22%20stroke-linecap%3D%22round%22%2F%3E%3C%2Fsvg%3E';

export const shell = (
  name: string,
  body: string,
  settings = '',
) => `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>監視ダッシュボード</title><link rel="icon" href="${FAV}"><style>${CSS}</style></head><body><div class="wrap">
<header class="top"><h1>${esc(name)}</h1>${settings}</header>${body}</div></body></html>`;
export const message = (text: string, href: string, btn: string) =>
  `<p>${esc(text)}</p><a class="btn" href="${href}">${esc(btn)}</a>`;

export type Item = { label: string; href?: string; on?: boolean };
/** 押すと候補が開くメニュー。href の無い行は説明として出す */
export const menu = (label: string, items: Item[]) =>
  `<details class="menu"><summary class="chev">${esc(label)}</summary><div>${items
    .map((x) =>
      x.href
        ? `<a href="${esc(x.href)}"${x.on ? ' class="on" aria-current="true"' : ''}>${esc(x.label)}</a>`
        : `<span>${esc(x.label)}</span>`,
    )
    .join('')}</div></details>`;
export const settings = (owner: boolean) =>
  menu('設定', [
    ...(owner
      ? [{ label: 'この端末は本人として記録中' }, { label: '本人の記録を外す', href: '/admin/owner?off=1' }]
      : [{ label: 'この端末を本人として記録', href: '/admin/owner' }]),
    { label: 'ログアウト', href: '/admin/logout' },
  ]);
/** 期間のボタン、対象の期間、利用者の選択 */
export function bar(
  periods: Item[],
  label: string,
  prev: string | undefined,
  next: string | undefined,
  audiences: Item[],
): string {
  const arrow = (href: string | undefined, s: string, name: string) =>
    href ? `<a href="${esc(href)}" aria-label="${name}の期間">${s}</a>` : `<i aria-hidden="true">${s}</i>`;
  const buttons = periods.map(
    (x) => `<a href="${esc(x.href)}"${x.on ? ' class="on" aria-current="true"' : ''}>${esc(x.label)}</a>`,
  );
  return `<div class="bar">
<div class="seg">${buttons.join('')}</div>
<div class="nav">${arrow(prev, '‹', '前')}<span>${esc(label)}</span>${arrow(next, '›', '次')}</div>
${menu(audiences.find((x) => x.on)?.label ?? '', audiences)}
</div>`;
}

export function nums(list: [label: string, value: string, unit: string][]): string {
  const items = list.map(
    ([label, value, unit]) =>
      `<div class="n"><span>${esc(label)}</span><strong>${esc(value)}<small>${esc(unit)}</small></strong></div>`,
  );
  return `<div class="nums">${items.join('')}</div>`;
}
export const section = (title: string, body: string) => `<section><h2>${esc(title)}</h2>${body}</section>`;
export const pair = (a: string, b: string) => `<div class="g2">${a}${b}</div>`;
const note = (s: string) => (s ? `<p class="note">${esc(s)}</p>` : '');
export type Fold = [title: string, summary: string, body: string, note?: string];
export function folds(list: Fold[]): string {
  const items = list.map(
    ([title, summary, body, text]) => `<details class="fold">
<summary class="chev"><b>${esc(title)}</b><span>${esc(summary)}</span></summary>
<div>${body}${note(text ?? '')}</div>
</details>`,
  );
  return `<div class="folds">${items.join('')}</div>`;
}

export type Cell = string | number | { html: string } | { ng: string | number };
const cell = (x: Cell) =>
  typeof x !== 'object' ? `<td>${esc(x)}</td>` : 'ng' in x ? `<td class="ng">${esc(x.ng)}</td>` : `<td>${x.html}</td>`;
const tr = (cells: Cell[], className = '') =>
  `<tr${className && ` class="${className}"`}>${cells.map(cell).join('')}</tr>`;
export function table(heads: string[], rows: Cell[][], sum?: Cell[]): string {
  if (!rows.length) return '<p class="empty">この期間はありません。</p>';
  const head = heads.length ? `<thead><tr>${heads.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead>` : '';
  const body = rows.map((row) => tr(row)).join('') + (sum ? tr(sum, 'sum') : '');
  return `<div class="tw"><table>${head}<tbody>${body}</tbody></table></div>`;
}
export function bars(rows: [string, number][], unit: string): string {
  const max = Math.max(1, ...rows.map((x) => x[1]));
  return rows
    .map(
      ([l, n]) =>
        `<div class="b"><span>${esc(l)}</span><u style="width:${(n / max) * 100}%"></u><b>${n}${unit}</b></div>`,
    )
    .join('');
}

/** 棒グラフ。1日なら0〜23時、複数日なら日ごと。いまの時刻（今日）の棒だけ色を変え、最大といまに数を書く */
export function chart(
  byHour: boolean,
  list: string[],
  buckets: { key: string; n: number }[],
  unit: string,
  now = new Date(),
): string {
  const jst = jstIso(now.getTime());
  const keys = byHour ? Array.from({ length: 24 }, (_, h) => `${list[0]} ${String(h).padStart(2, '0')}`) : list;
  const current = byHour ? `${jst.slice(0, 10)} ${jst.slice(11, 13)}` : jst.slice(0, 10);
  const name = (k: string) =>
    byHour ? `${Number(k.slice(-2))}時` : `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`;
  const got = new Map(buckets.map((b) => [b.key, b.n]));
  const values = keys.map((k) => got.get(k) ?? 0);
  const max = Math.max(1, ...values);
  const peak = values.indexOf(Math.max(...values));
  const every = Math.max(1, Math.ceil(keys.length / (byHour ? 4 : 7)));

  const column = (k: string, i: number) => {
    const n = values[i];
    const isNow = k === current;
    const count = n && (i === peak || isNow) ? `<em>${n}</em>` : '';
    const height = n ? Math.max(3, (n / max) * 85) : 1;
    return `<div class="c${isNow ? ' now' : ''}" title="${esc(`${name(k)} ${n}${unit}`)}">${count}<i style="height:${height}%"></i></div>`;
  };
  const tick = (k: string, i: number) =>
    i % every ? '' : `<span style="left:${((i + 0.5) / keys.length) * 100}%">${name(k)}</span>`;
  const summary = keys.map((k, i) => `${name(k)} ${values[i]}${unit}`).join('、');
  return `<div class="plot${keys.length > 40 ? ' many' : ''}" role="img" aria-label="${esc(summary)}">
${keys.map(column).join('')}
</div>
<div class="ax" aria-hidden="true">${keys.map(tick).join('')}</div>`;
}

/** 1円に満たない費用を0円と書かない */
export const yenText = (n: number) => (n > 0 && n < 0.5 ? '1円未満' : `${Math.round(n).toLocaleString('ja-JP')}円`);
