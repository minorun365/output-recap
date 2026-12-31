// カード画像（1200×630）。Satori で SVG にし、resvg で PNG にする。
// 外側の余白は上下左右とも 72px。いちばん多い種類を左の青い面に大きく出し、残りを右のタイルに並べる。0の種類は出さない。
// X が題を重ねる左下（x<460・y>530）には文字を置かない（青い面の数字の下端は y=520 前後。scripts/card-margins.py で測る）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import satori from 'satori';
import { Resvg, initWasm } from '@resvg/resvg-wasm';
import { CATEGORIES, YEAR, type CardExtra, type Counts } from '../../shared.js';

const here = (f: string) => fileURLToPath(new URL(f, import.meta.url));
let ready: Promise<void> | undefined;
let fonts: { name: string; data: Buffer; weight: 700 | 900; style: 'normal' }[] | undefined;
function setup() {
  ready ??= initWasm(readFileSync(here('./resvg.wasm')));
  fonts ??= [
    { name: 'Noto Sans JP', data: readFileSync(here('./fonts/NotoSansJP-Bold.ttf')), weight: 700, style: 'normal' },
    { name: 'Noto Sans JP', data: readFileSync(here('./fonts/NotoSansJP-Black.ttf')), weight: 900, style: 'normal' },
  ];
  return ready;
}

type Node = ReactElement<{ style?: Record<string, unknown>; children?: unknown }>;
// Satori の箱は既定で余白を幅の外に足すので、幅と高さに余白を含める指定にそろえる
const h = (style: Record<string, unknown>, ...children: unknown[]): Node => ({
  type: 'div',
  key: null,
  props: {
    style: { display: 'flex', flexShrink: 0, boxSizing: 'border-box', ...style },
    children: children.length === 1 ? children[0] : children,
  },
});

export const INK = '#12303f';
export const M = 72; // 外側の余白
const WIDTH = 1200;
const HEIGHT = 630;
const INNER = WIDTH - M * 2;
const PANEL_HEIGHT = 392;
const BLUE = 'linear-gradient(135deg,#0369a1 0%,#0891b2 60%,#1cc5dc 100%)';
const ACCENT = '#0779a0';
const MUTED = '#48606d';
const SHADOW = '0 10px 26px rgba(8,100,130,0.10)';

/** カードに出す種類。1件以上あるものを、多い順に並べる */
type Shown = { id: keyof Counts; label: string; unit: string; n: number };
const num = (n: number, size: number, unit: string, usize: number, color: string, ucolor = color) =>
  h(
    { alignItems: 'flex-end' },
    h({ fontSize: size, fontWeight: 900, lineHeight: 0.8, letterSpacing: -size * 0.03, color }, String(n)),
    h(
      {
        fontSize: usize,
        fontWeight: 700,
        lineHeight: 1,
        marginLeft: usize * 0.2,
        marginBottom: size * 0.01,
        color: ucolor,
      },
      unit,
    ),
  );

/** 題を3行に収まる長さで切る。英数字は全角の半分強の幅で数える */
export function fitTitle(t: string, max = 34): string {
  let w = 0;
  let out = '';
  for (const ch of t.trim()) {
    const cw = /[\x20-\x7e]/.test(ch) ? 0.56 : 1;
    if (w + cw > max) return out.trimEnd() + '…';
    w += cw;
    out += ch;
  }
  return out;
}

// 種類が2つの人の左の2枚。数字を縦の中央に置き、Xが題を重ねる左下（y>530）に文字を入れない
function pair(shown: Shown[], width: number, ns: number) {
  return h(
    { width, height: PANEL_HEIGHT, flexDirection: 'column', justifyContent: 'space-between' },
    ...shown.map((x, i) =>
      h(
        {
          height: 186,
          borderRadius: 28,
          padding: '0 34px',
          alignItems: 'center',
          justifyContent: 'space-between',
          color: i ? INK : '#fff',
          backgroundColor: i ? '#fff' : undefined,
          backgroundImage: i ? undefined : BLUE,
          boxShadow: '0 10px 26px rgba(8,100,130,0.12)',
        },
        h({ fontSize: x.label.length >= 5 ? 24 : 30, fontWeight: 900, lineHeight: 1, marginRight: 16 }, x.label),
        num(
          x.n,
          x.n >= 100 ? ns * (width < 450 && x.label.length >= 5 ? 0.6 : 0.72) : ns,
          x.unit,
          30,
          i ? ACCENT : '#fff',
          i ? INK : '#fff',
        ),
      ),
    ),
  );
}
// いいねがいちばん多い記事
function topPanel(t: NonNullable<CardExtra['top']>, width: number) {
  return h(
    {
      width,
      height: PANEL_HEIGHT,
      borderRadius: 28,
      backgroundColor: '#fff',
      padding: '34px 40px 36px',
      flexDirection: 'column',
      justifyContent: 'space-between',
      boxShadow: SHADOW,
    },
    h({ fontSize: 26, fontWeight: 900, lineHeight: 1, color: MUTED }, 'いちばん読まれた記事'),
    h({ fontSize: 34, fontWeight: 900, lineHeight: 1.45, color: INK }, fitTitle(t.title)),
    h(
      { alignItems: 'flex-end' },
      num(t.likes, 72, 'いいね', 28, ACCENT, INK),
      h({ fontSize: 24, fontWeight: 700, color: MUTED, marginLeft: 16, marginBottom: 4, lineHeight: 1 }, t.from),
    ),
  );
}
const at = (months: number[], i: number) => months[i] ?? 0;
// 月ごとの活動。多い種類を濃い色で下に、少ない種類を明るい色で上に積む
function monthPanel(shown: Shown[], months: NonNullable<CardExtra['months']>, width: number) {
  const a = months[shown[0].id] ?? [];
  const b = months[shown[1].id] ?? [];
  const max = Math.max(1, ...Array.from({ length: 12 }, (_, i) => at(a, i) + at(b, i)));
  const inner = width - 72;
  const bw = Math.floor((inner - 11 * 10) / 12);
  const unit = 236 / max;
  const C1 = '#0369a1';
  const C2 = '#22b5d3';
  const legend = (c: string, l: string) =>
    h(
      { alignItems: 'center', marginLeft: 22 },
      h({ width: 18, height: 18, borderRadius: 4, backgroundColor: c, marginRight: 8 }),
      h({ fontSize: 22, fontWeight: 700, color: MUTED, lineHeight: 1 }, l),
    );
  return h(
    {
      width,
      height: PANEL_HEIGHT,
      borderRadius: 28,
      backgroundColor: '#fff',
      padding: '30px 36px 28px',
      flexDirection: 'column',
      justifyContent: 'space-between',
      boxShadow: SHADOW,
    },
    h(
      { justifyContent: 'space-between', alignItems: 'center' },
      h({ fontSize: 30, fontWeight: 900, lineHeight: 1 }, '月ごとの活動'),
      h({}, legend(C1, shown[0].label), legend(C2, shown[1].label)),
    ),
    h(
      { flexDirection: 'column', width: inner },
      h(
        { alignItems: 'flex-end', justifyContent: 'space-between', height: 236 },
        ...Array.from({ length: 12 }, (_, i) =>
          h(
            { flexDirection: 'column', width: bw, justifyContent: 'flex-end' },
            h({ height: at(b, i) * unit, backgroundColor: C2, borderRadius: '6px 6px 0 0' }),
            h({ height: at(a, i) * unit, backgroundColor: C1, borderRadius: at(b, i) ? 0 : '6px 6px 0 0' }),
          ),
        ),
      ),
      h(
        { justifyContent: 'space-between', marginTop: 10 },
        ...Array.from({ length: 12 }, (_, i) =>
          h(
            { width: bw, justifyContent: 'center', fontSize: 20, fontWeight: 700, color: MUTED, lineHeight: 1 },
            String(i + 1),
          ),
        ),
      ),
    ),
  );
}

/** いちばん多い種類。青い面に大きく出す */
function mainPanel({ label, n, unit }: Shown, width: number, height: number) {
  return h(
    {
      width,
      height,
      borderRadius: 32,
      padding: '40px 48px 60px',
      flexDirection: 'column',
      justifyContent: 'space-between',
      color: '#fff',
      backgroundImage: BLUE,
      boxShadow: '0 20px 44px rgba(3,105,161,0.28)',
    },
    h({ fontSize: 38, fontWeight: 900, lineHeight: 1 }, label),
    num(n, n >= 1000 ? 130 : n >= 100 ? 170 : 200, unit, 48, '#fff'),
  );
}
/** 2番目からの種類を縦に並べる */
function tiles(rest: Shown[], width: number, height: number) {
  const gap = 20;
  // 「イベント主催」の6文字と並ぶので、3桁以上があるときは全タイルの数字を小さくして間を空ける
  const most = Math.max(...rest.map(({ n }) => n));
  const byCount = rest.length >= 3 ? 76 : rest.length === 2 ? 104 : 132;
  const size = Math.min(byCount, most >= 1000 ? 68 : most >= 100 ? 92 : 132);
  return h(
    { flexDirection: 'column', width, justifyContent: 'space-between' },
    ...rest.map(({ label, n, unit }) =>
      h(
        {
          height: (height - gap * (rest.length - 1)) / rest.length,
          borderRadius: 26,
          backgroundColor: '#fff',
          padding: '0 48px',
          alignItems: 'center',
          justifyContent: 'space-between',
          boxShadow: SHADOW,
        },
        h({ fontSize: 32, fontWeight: 900, lineHeight: 1 }, label),
        num(n, size, unit, 30, ACCENT, INK),
      ),
    ),
  );
}
function heading(handle?: string, say?: string) {
  return h(
    { flexDirection: 'column' },
    h(
      { justifyContent: 'space-between', alignItems: 'flex-end', height: 46 },
      h({ fontSize: 46, fontWeight: 900, lineHeight: 1 }, `${YEAR}年のアウトプット`),
      handle ? h({ fontSize: 28, fontWeight: 700, color: MUTED, lineHeight: 1 }, `@${handle}`) : h({}),
    ),
    say
      ? h({ marginTop: 20, height: 36, fontSize: 34, fontWeight: 700, lineHeight: 1.05, color: '#2c4958' }, say)
      : h({}),
  );
}
const hasMonths = (shown: Shown[], months: CardExtra['months']) =>
  shown.some(({ id }) => months?.[id]?.some((n) => n > 0));

/** 件数の面。種類が2つのときは、いいね数の分かる記事があればその記事を、無ければ月ごとの活動を右に出す */
function panels(shown: Shown[], extra: CardExtra, height: number) {
  const row = (...children: Node[]) => h({ height, justifyContent: 'space-between' }, ...children);
  if (shown.length === 2 && extra.top) return row(pair(shown, 520, 120), topPanel(extra.top, INNER - 544));
  if (shown.length === 2 && extra.months && hasMonths(shown, extra.months))
    return row(pair(shown, 380, 100), monthPanel(shown, extra.months, INNER - 404));
  const [top, ...rest] = shown;
  if (!rest.length) return row(mainPanel(top, INNER, height), h({}));
  return row(mainPanel(top, 520, height), tiles(rest, INNER - 544, height));
}

/** say は件数だけで一言を作っていた頃の結果のページにだけ渡る。そのときは面を低くして、右の面の差し替えもしない */
export function tree(counts: Counts, handle?: string, say?: string, extra: CardExtra = {}): Node {
  const all = CATEGORIES.map((category) => ({ ...category, n: counts[category.id] }));
  const shown = all.filter(({ n }) => n > 0).toSorted((a, b) => b.n - a.n);
  return h(
    {
      width: WIDTH,
      height: HEIGHT,
      position: 'relative',
      backgroundColor: '#eef7fa',
      color: INK,
      fontFamily: 'Noto Sans JP',
    },
    h(
      {
        position: 'absolute',
        left: M,
        top: M,
        width: INNER,
        height: HEIGHT - M * 2,
        flexDirection: 'column',
        justifyContent: 'space-between',
      },
      heading(handle, say),
      // 全部0件のときも形が崩れないよう、登壇を0件で出す
      panels(shown.length ? shown : all.slice(0, 1), say ? {} : extra, say ? 348 : PANEL_HEIGHT),
    ),
  );
}

export async function svg(counts: Counts, handle?: string, say?: string, extra?: CardExtra): Promise<string> {
  await setup();
  return satori(tree(counts, handle, say, extra), { width: WIDTH, height: HEIGHT, fonts: fonts! });
}
export async function png(counts: Counts, handle?: string, say?: string, extra?: CardExtra): Promise<Buffer> {
  const image = new Resvg(await svg(counts, handle, say, extra), { fitTo: { mode: 'width', value: WIDTH } });
  return Buffer.from(image.render().asPng());
}
