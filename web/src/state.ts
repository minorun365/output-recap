// 画面の状態。途中の入力と選択はこのブラウザの保存領域にだけ置き、サーバーへは送らない
// （別の端末へ渡すときだけ、6桁の合言葉と引き換えに10分間サーバーに置く）。
import { SOURCES, YEAR, type Candidate, type Comment, type Counts, type Item, type Months, type SourceId } from '../../shared';

// none＝そのIDでは見つからなかった、off＝本人が外した
export type Run = { status: 'idle' | 'run' | 'done' | 'none' | 'off' | 'error'; n?: number; msg?: string };
export type Kinds = { talk: boolean; blog: boolean; book: boolean; host: boolean };
export type Pick = { talk?: boolean; host?: boolean; on?: boolean };
export type State = {
  v: 1; step: 1 | 2 | 3 | 4; tab: 'talk' | 'blog' | 'book';
  // 最初の画面の中の順番：0 種類を選ぶ、1 IDを1つ、2 著者名、3 グループ、9 媒体ごとに入れる
  sub: 0 | 1 | 2 | 3 | 9; kinds: Kinds; mainId: string;
  handle: string; inputs: Partial<Record<SourceId, string>>; runs: Partial<Record<SourceId, Run>>;
  items: Item[]; picks: Record<string, Pick>; extra: Counts;
  cand?: Candidate & { key: string }; say: number;
  // 結果のページに載せる一言。say は候補の番号、mute は載せない
  comment?: Comment & { key: string }; mute?: boolean;
};
const KEY = 'matome-taro:v1';
export const initial = (): State => ({ v: 1, step: 1, tab: 'talk', sub: 0, kinds: { talk: false, blog: false, book: false, host: false }, mainId: '', handle: '', inputs: {}, runs: {}, items: [], picks: {}, extra: { talk: 0, blog: 0, book: 0, host: 0 }, say: 0 });

export function load(): State {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s?.v === 1) {
      // 集めている途中で閉じたときは、入力の画面からやり直す
      if (s.step === 2) s.step = 1;
      return { ...initial(), ...s };
    }
  } catch { /* 保存領域が使えない設定でも動かす */ }
  return initial();
}
export function save(s: State) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 同上 */ }
}
/** 別の端末から受け取った状態。形を確かめてから使う */
export function accept(v: unknown): State | undefined {
  const s = v as State;
  if (!s || s.v !== 1 || !Array.isArray(s.items) || typeof s.picks !== 'object') return undefined;
  return { ...initial(), ...s, step: s.step === 2 ? 1 : s.step };
}

/** 1つの媒体の結果を今の一覧へ入れる。同じイベントが別の媒体からも来たら1件のまま、分かった役割だけを足す */
export function merge(items: Item[], fresh: Item[], src: SourceId): Item[] {
  const kept = items.filter((x) => x.src !== src);
  const roles = new Map(fresh.filter((x) => x.roles).map((x) => [x.id, x.roles]));
  return [...kept.map((k) => (roles.has(k.id) ? { ...k, roles: { ...k.roles, ...roles.get(k.id) } } : k)),
    ...fresh.filter((x) => !kept.some((k) => k.id === x.id)).map((x) => ({ ...x, src }))];
}
/** 集めた直後の既定：ブログ・書籍・スライドは数える側。イベントは connpass の API で分かった役割を選んだ状態にし、分からないものは本人が選ぶ */
export function defaults(items: Item[], picks: Record<string, Pick>): Record<string, Pick> {
  const out = { ...picks };
  const fresh = new Set<string>();
  // イベントの {} は、まだ本人が触っていない印（押すと true か false が入る）
  for (const it of items) if (!(it.id in out) || (it.roles && !Object.keys(out[it.id]).length)) {
    out[it.id] = it.kind === 'event' ? { ...it.roles } : it.kind === 'slide' ? { talk: true } : { on: true };
    fresh.add(it.id);
  }
  // 同じ登壇のスライドとイベントを2回数えない。公開日が開催日と同じか翌日のスライドを1対1で組にし、スライドを外す。
  // 今回新しく入ったものが絡む組だけにして、本人が選び直したものは戻さない
  const talks = items.filter((x) => x.kind === 'event' && x.roles?.talk && x.date && out[x.id].talk);
  const slides = items.filter((x) => x.kind === 'slide' && x.date);
  const paired = new Set<string>();
  for (const gap of [0, 1]) for (const t of talks) {
    if (paired.has(t.id)) continue;
    const s = slides.find((x) => !paired.has(x.id) && Date.parse(x.date!) - Date.parse(t.date!) === gap * 86_400_000);
    if (!s) continue;
    paired.add(t.id).add(s.id);
    if (fresh.has(t.id) || fresh.has(s.id)) out[s.id] = { ...out[s.id], talk: false };
  }
  return out;
}
export function counts(s: State): Counts {
  const c = { ...s.extra };
  for (const it of s.items) {
    const p = s.picks[it.id] ?? {};
    if (it.kind === 'blog' && p.on) c.blog++;
    if (it.kind === 'book' && p.on) c.book++;
    if ((it.kind === 'slide' || it.kind === 'event') && p.talk) c.talk++;
    if ((it.kind === 'slide' || it.kind === 'event') && p.host) c.host++;
  }
  return c;
}
/** 種類が2つの人のカードに足す中身。月ごとの件数（日付のある選んだ分だけ）と、いいね数のある記事でいちばん多いものの URL */
export function cardExtra(s: State): { months?: Months; top?: string } {
  const c = counts(s);
  if ((['talk', 'blog', 'book', 'host'] as const).filter((k) => c[k] > 0).length !== 2) return {};
  const m: Record<keyof Counts, number[]> = { talk: Array(12).fill(0), blog: Array(12).fill(0), book: Array(12).fill(0), host: Array(12).fill(0) };
  let top: Item | undefined;
  for (const it of s.items) {
    const p = s.picks[it.id] ?? {};
    const mo = it.date?.startsWith(`${YEAR}-`) ? Number(it.date.slice(5, 7)) - 1 : -1;
    const add = (k: keyof Counts) => { if (mo >= 0 && mo < 12) m[k][mo]++; };
    if (it.kind === 'blog' && p.on) { add('blog'); if ((it.likes ?? 0) > 0 && (!top || (it.likes ?? 0) > (top.likes ?? 0))) top = it; }
    if (it.kind === 'book' && p.on) add('book');
    if ((it.kind === 'slide' || it.kind === 'event') && p.talk) add('talk');
    if ((it.kind === 'slide' || it.kind === 'event') && p.host) add('host');
  }
  const months = Object.fromEntries(Object.entries(m).filter(([, a]) => a.some((n) => n > 0))) as Months;
  return { months: Object.keys(months).length ? months : undefined, top: top?.url };
}
/** 一言の材料。数えると選んだものだけを、新しい順に渡す（署名の無い、前の版で集めたものは使えない） */
export function works(s: State): Pick4[] {
  return s.items.filter((it) => { const p = s.picks[it.id] ?? {}; return it.sig && it.src && (p.on || p.talk || p.host); })
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')).slice(0, 150)
    .map((it) => ({ src: it.src!, title: it.title, date: it.date ?? '', sig: it.sig! }));
}
type Pick4 = { src: SourceId; title: string; date: string; sig: string };
export const filled = (s: State) => SOURCES.filter((x) => (s.inputs[x.id] ?? '').trim());

/** 最初の画面で聞く順番。選んだ種類に要る質問だけを並べる */
export const asks = (k: Kinds): State['sub'][] => [0, ...(k.talk || k.blog ? [1 as const] : []), ...(k.book ? [2 as const] : []), ...(k.host ? [3 as const] : [])];
/** よく使うIDを、選んだ種類の媒体へ当てはめる（はてなブログは ID.hatenablog.com を試す） */
export function guess(k: Kinds, id: string, inputs: State['inputs']): State['inputs'] {
  const out: State['inputs'] = {};
  if (id && k.blog) Object.assign(out, { qiita: id, zenn: id, note: id, hatena: `${id}.hatenablog.com` });
  if (id && k.talk) Object.assign(out, { speakerdeck: id, docswell: id, connpass: id });
  if (k.book && inputs.book?.trim()) out.book = inputs.book.trim();
  if (k.host && inputs.group?.trim()) out.group = inputs.group.trim();
  return out;
}
