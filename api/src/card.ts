// カード画像（1200×630）。Satori で SVG にし、resvg で PNG にする。
// 外側の余白は上下左右とも 72px。いちばん多い種類を左の青い面に大きく出し、残りを右のタイルに並べる。0の種類は出さない。
// X が題を重ねる左下（x<460・y>530）には文字を置かない（青い面の数字の下端は y=520 前後。scripts/card-margins.py で測る）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import satori from 'satori';
import { Resvg, initWasm } from '@resvg/resvg-wasm';
import { YEAR, type CardExtra, type Counts } from '../../shared.js';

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

type Node = { type: string; props: { style?: Record<string, unknown>; children?: unknown } };
// Satori の箱は既定で余白を幅の外に足すので、幅と高さに余白を含める指定にそろえる
const h = (style: Record<string, unknown>, ...children: unknown[]): Node => ({ type: 'div', props: { style: { display: 'flex', flexShrink: 0, boxSizing: 'border-box', ...style }, children: children.length === 1 ? children[0] : children } });

export const INK = '#12303f';
export const M = 72; // 外側の余白
const ALL: [keyof Counts, string, string][] = [['talk', '登壇', '件'], ['blog', 'ブログ', '本'], ['book', '書籍', '冊'], ['host', 'イベント主催', '回']];
const num = (n: number, size: number, unit: string, usize: number, color: string, ucolor = color) => h({ alignItems: 'flex-end' },
  h({ fontSize: size, fontWeight: 900, lineHeight: 0.8, letterSpacing: -size * 0.03, color }, String(n)),
  h({ fontSize: usize, fontWeight: 700, lineHeight: 1, marginLeft: usize * 0.2, marginBottom: size * 0.01, color: ucolor }, unit));

const BLUE = 'linear-gradient(135deg,#0369a1 0%,#0891b2 60%,#1cc5dc 100%)';
const MUT = '#48606d';
/** 題を3行に収まる長さで切る。英数字は全角の半分強の幅で数える */
export function fitTitle(t: string, max = 34): string {
  let w = 0, out = '';
  for (const ch of t.trim()) {
    const cw = /[\x20-\x7e]/.test(ch) ? 0.56 : 1;
    if (w + cw > max) return out.trimEnd() + '…';
    w += cw; out += ch;
  }
  return out;
}

// 種類が2つの人の左の2枚。数字を縦の中央に置き、Xが題を重ねる左下（y>530）に文字を入れない
function pair(cs: { l: string; u: string; n: number }[], width: number, ns: number) {
  return h({ width, height: 392, flexDirection: 'column', justifyContent: 'space-between' },
    ...cs.map((x, i) => h({ height: 186, borderRadius: 28, padding: '0 34px', alignItems: 'center', justifyContent: 'space-between', color: i ? INK : '#fff',
      backgroundColor: i ? '#fff' : undefined, backgroundImage: i ? undefined : BLUE, boxShadow: '0 10px 26px rgba(8,100,130,0.12)' },
      h({ fontSize: x.l.length >= 5 ? 24 : 30, fontWeight: 900, lineHeight: 1, marginRight: 16 }, x.l),
      num(x.n, x.n >= 100 ? ns * (width < 450 && x.l.length >= 5 ? 0.6 : 0.72) : ns, x.u, 30, i ? '#0779a0' : '#fff', i ? INK : '#fff'))));
}
// いいねがいちばん多い記事
function topPanel(t: NonNullable<CardExtra['top']>, width: number) {
  return h({ width, height: 392, borderRadius: 28, backgroundColor: '#fff', padding: '34px 40px 36px', flexDirection: 'column', justifyContent: 'space-between', boxShadow: '0 10px 26px rgba(8,100,130,0.10)' },
    h({ fontSize: 26, fontWeight: 900, lineHeight: 1, color: MUT }, 'いちばん読まれた記事'),
    h({ fontSize: 34, fontWeight: 900, lineHeight: 1.45, color: INK }, fitTitle(t.title)),
    h({ alignItems: 'flex-end' }, num(t.likes, 72, 'いいね', 28, '#0779a0', INK), h({ fontSize: 24, fontWeight: 700, color: MUT, marginLeft: 16, marginBottom: 4, lineHeight: 1 }, t.from)));
}
// 月ごとの活動。多い種類を濃い色で下に、少ない種類を明るい色で上に積む
function monthPanel(cs: { k: keyof Counts; l: string }[], months: NonNullable<CardExtra['months']>, width: number) {
  const a = months[cs[0].k] ?? [], b = months[cs[1].k] ?? [];
  const at = (arr: number[], i: number) => arr[i] ?? 0;
  const max = Math.max(1, ...Array.from({ length: 12 }, (_, i) => at(a, i) + at(b, i)));
  const inner = width - 72, bw = Math.floor((inner - 11 * 10) / 12), unit = 236 / max;
  const C1 = '#0369a1', C2 = '#22b5d3';
  const legend = (c: string, l: string) => h({ alignItems: 'center', marginLeft: 22 }, h({ width: 18, height: 18, borderRadius: 4, backgroundColor: c, marginRight: 8 }), h({ fontSize: 22, fontWeight: 700, color: MUT, lineHeight: 1 }, l));
  return h({ width, height: 392, borderRadius: 28, backgroundColor: '#fff', padding: '30px 36px 28px', flexDirection: 'column', justifyContent: 'space-between', boxShadow: '0 10px 26px rgba(8,100,130,0.10)' },
    h({ justifyContent: 'space-between', alignItems: 'center' }, h({ fontSize: 30, fontWeight: 900, lineHeight: 1 }, '月ごとの活動'), h({}, legend(C1, cs[0].l), legend(C2, cs[1].l))),
    h({ flexDirection: 'column', width: inner },
      h({ alignItems: 'flex-end', justifyContent: 'space-between', height: 236 },
        ...Array.from({ length: 12 }, (_, i) => h({ flexDirection: 'column', width: bw, justifyContent: 'flex-end' },
          h({ height: at(b, i) * unit, backgroundColor: C2, borderRadius: '6px 6px 0 0' }),
          h({ height: at(a, i) * unit, backgroundColor: C1, borderRadius: at(b, i) ? 0 : '6px 6px 0 0' })))),
      h({ justifyContent: 'space-between', marginTop: 10 },
        ...Array.from({ length: 12 }, (_, i) => h({ width: bw, justifyContent: 'center', fontSize: 20, fontWeight: 700, color: MUT, lineHeight: 1 }, String(i + 1))))));
}

/** say は一言を作っていた頃の結果のページにだけ渡る。無いときは件数の面を大きく取る。
 *  種類が2つのときは、いいね数の分かる記事があればその記事を、無ければ月ごとの活動を右に出す（どちらも無ければ従来の形） */
export function tree(c: Counts, handle?: string, say?: string, extra: CardExtra = {}): Node {
  // 多い順。全部0のときも形が崩れないよう、登壇を0件で出す
  const cs = ALL.filter(([k]) => c[k] > 0).map(([k, l, u]) => ({ k, l, u, n: c[k] })).sort((a, b) => b.n - a.n);
  const [top, ...rest] = cs.length ? cs : [{ k: 'talk' as const, l: '登壇', u: '件', n: 0 }];
  const W = 1200 - M * 2, PH = say ? 348 : 392, GAP = 20;
  const tileH = rest.length ? (PH - GAP * (rest.length - 1)) / rest.length : 0;
  // 右のタイルの数字。「イベント主催」の6文字と並ぶので、3桁以上があるときは全タイルの数字を小さくして間を空ける
  const big = Math.max(0, ...rest.map((x) => x.n));
  const ns = Math.min(rest.length >= 3 ? 76 : rest.length === 2 ? 104 : 132, big >= 1000 ? 68 : big >= 100 ? 92 : 132);
  return h({ width: 1200, height: 630, position: 'relative', backgroundColor: '#eef7fa', color: INK, fontFamily: 'Noto Sans JP' },
    h({ position: 'absolute', left: M, top: M, width: W, height: 630 - M * 2, flexDirection: 'column', justifyContent: 'space-between' },
      h({ flexDirection: 'column' },
        h({ justifyContent: 'space-between', alignItems: 'flex-end', height: 46 },
          h({ fontSize: 46, fontWeight: 900, lineHeight: 1 }, `${YEAR}年のアウトプット`),
          handle ? h({ fontSize: 28, fontWeight: 700, color: '#48606d', lineHeight: 1 }, `@${handle}`) : h({})),
        say ? h({ marginTop: 20, height: 36, fontSize: 34, fontWeight: 700, lineHeight: 1.05, color: '#2c4958' }, say) : h({})),
      !say && cs.length === 2 && extra.top ? h({ height: PH, justifyContent: 'space-between' }, pair(cs, 520, 120), topPanel(extra.top, W - 544))
      : !say && cs.length === 2 && hasMonths(cs, extra.months) ? h({ height: PH, justifyContent: 'space-between' }, pair(cs, 380, 100), monthPanel(cs, extra.months!, W - 404))
      : h({ height: PH, justifyContent: 'space-between' },
        h({ width: rest.length ? 520 : W, height: PH, borderRadius: 32, padding: '40px 48px 60px', flexDirection: 'column', justifyContent: 'space-between', color: '#fff',
          backgroundImage: 'linear-gradient(135deg,#0369a1 0%,#0891b2 60%,#1cc5dc 100%)', boxShadow: '0 20px 44px rgba(3,105,161,0.28)' },
          h({ fontSize: 38, fontWeight: 900, lineHeight: 1 }, top.l),
          num(top.n, top.n >= 1000 ? 130 : top.n >= 100 ? 170 : 200, top.u, 48, '#fff')),
        rest.length ? h({ flexDirection: 'column', width: W - 520 - 24, justifyContent: 'space-between' },
          ...rest.map((x) => h({ height: tileH, borderRadius: 26, backgroundColor: '#fff', padding: '0 48px', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 10px 26px rgba(8,100,130,0.10)' },
            h({ fontSize: 32, fontWeight: 900, lineHeight: 1 }, x.l),
            num(x.n, ns, x.u, 30, '#0779a0', INK)))) : h({}))));
}

const hasMonths = (cs: { k: keyof Counts }[], m?: CardExtra['months']) => !!m && cs.some((x) => (m[x.k] ?? []).some((n) => n > 0));
export async function svg(c: Counts, handle?: string, say?: string, extra?: CardExtra): Promise<string> {
  await setup();
  return satori(tree(c, handle, say, extra) as never, { width: 1200, height: 630, fonts: fonts! });
}
export async function png(c: Counts, handle?: string, say?: string, extra?: CardExtra): Promise<Buffer> {
  const s = await svg(c, handle, say, extra);
  return Buffer.from(new Resvg(s, { fitTo: { mode: 'width', value: 1200 } }).render().asPng());
}
