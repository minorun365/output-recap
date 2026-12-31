// 画面の状態。途中の入力と選択はこのブラウザの保存領域にだけ置き、サーバーへは送らない
// （別の端末へ渡すときだけ、6桁の合言葉と引き換えに10分間サーバーに置く）。
import {
  CATEGORY_IDS,
  SOURCES,
  YEAR,
  type Candidate,
  type Comment,
  type Counts,
  type Item,
  type Months,
  type SourceId,
} from '../../shared';

// none＝そのIDでは見つからなかった、off＝本人が外した
export type Run = { status: 'idle' | 'run' | 'done' | 'none' | 'off' | 'error'; n?: number; msg?: string };
export type Kinds = { talk: boolean; blog: boolean; book: boolean; host: boolean };
export type Pick = { talk?: boolean; host?: boolean; on?: boolean };
/** 最初の画面で聞くこと。番号は保存した状態に入るので変えない */
export const ASK = { kinds: 0, id: 1, author: 2, group: 3, eachId: 9 } as const;
export type Question = (typeof ASK)[keyof typeof ASK];
export type State = {
  v: 1;
  step: 1 | 2 | 3 | 4;
  tab: 'talk' | 'blog' | 'book';
  // 最初の画面でいま聞いていること（ASK）
  sub: Question;
  kinds: Kinds;
  mainId: string;
  handle: string;
  inputs: Partial<Record<SourceId, string>>;
  runs: Partial<Record<SourceId, Run>>;
  items: Item[];
  picks: Record<string, Pick>;
  extra: Counts;
  cand?: Candidate & { key: string };
  say: number;
  // 結果のページに載せる一言。say は候補の番号、mute は載せない
  comment?: Comment & { key: string };
  mute?: boolean;
};
const KEY = 'matome-taro:v1';
export const initial = (): State => ({
  v: 1,
  step: 1,
  tab: 'talk',
  sub: 0,
  kinds: { talk: false, blog: false, book: false, host: false },
  mainId: '',
  handle: '',
  inputs: {},
  runs: {},
  items: [],
  picks: {},
  extra: { talk: 0, blog: 0, book: 0, host: 0 },
  say: 0,
});

export function load(): State {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s?.v === 1) {
      // 集めている途中で閉じたときは、入力の画面からやり直す
      if (s.step === 2) s.step = 1;
      return { ...initial(), ...s };
    }
  } catch {
    /* 保存領域が使えない設定でも動かす */
  }
  return initial();
}
export function save(s: State) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* 同上 */
  }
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
  return [
    ...kept.map((k) => (roles.has(k.id) ? { ...k, roles: { ...k.roles, ...roles.get(k.id) } } : k)),
    ...fresh.filter((x) => !kept.some((k) => k.id === x.id)).map((x) => ({ ...x, src })),
  ];
}
/** 集めた直後の既定：ブログ・書籍・スライドは数える側。イベントは connpass の API で分かった役割を選んだ状態にし、分からないものは本人が選ぶ */
export function defaults(items: Item[], picks: Record<string, Pick>): Record<string, Pick> {
  const out = { ...picks };
  const fresh = new Set<string>();
  // イベントの {} は、まだ本人が触っていない印（押すと true か false が入る）
  for (const it of items)
    if (!(it.id in out) || (it.roles && !Object.keys(out[it.id]).length)) {
      out[it.id] = it.kind === 'event' ? { ...it.roles } : it.kind === 'slide' ? { talk: true } : { on: true };
      fresh.add(it.id);
    }
  // 同じ登壇のスライドとイベントを2回数えない。公開日が開催日と同じか翌日のスライドを1対1で組にし、スライドを外す。
  // 今回新しく入ったものが絡む組だけにして、本人が選び直したものは戻さない
  const talks = items.filter((x) => x.kind === 'event' && x.roles?.talk && x.date && out[x.id].talk);
  const slides = items.filter((x) => x.kind === 'slide' && x.date);
  const paired = new Set<string>();
  for (const gap of [0, 1])
    for (const t of talks) {
      if (paired.has(t.id)) continue;
      const s = slides.find((x) => !paired.has(x.id) && Date.parse(x.date!) - Date.parse(t.date!) === gap * 86_400_000);
      if (!s) continue;
      paired.add(t.id).add(s.id);
      if (fresh.has(t.id) || fresh.has(s.id)) out[s.id] = { ...out[s.id], talk: false };
    }
  return out;
}
/** 選んだ内容から、その候補を数える種類を返す（登壇と主催は両方に数えることがある） */
function countedAs(item: Item, pick: Pick = {}): (keyof Counts)[] {
  if (item.kind === 'blog' || item.kind === 'book') return pick.on ? [item.kind] : [];
  return [...(pick.talk ? ['talk' as const] : []), ...(pick.host ? ['host' as const] : [])];
}
export function counts(s: State): Counts {
  const total = { ...s.extra };
  for (const item of s.items) for (const category of countedAs(item, s.picks[item.id])) total[category]++;
  return total;
}
/** 種類が2つの人のカードに足す中身。月ごとの件数（日付のある選んだ分だけ）と、いいね数のある記事でいちばん多いものの URL */
export function cardExtra(s: State): { months?: Months; top?: string } {
  const total = counts(s);
  if (CATEGORY_IDS.filter((id) => total[id] > 0).length !== 2) return {};
  const months: Months = {};
  let top: Item | undefined;
  for (const item of s.items) {
    const month = item.date?.startsWith(`${YEAR}-`) ? Number(item.date.slice(5, 7)) - 1 : undefined;
    for (const category of countedAs(item, s.picks[item.id])) {
      if (month !== undefined) (months[category] ??= Array<number>(12).fill(0))[month]++;
      if (category === 'blog' && (item.likes ?? 0) > (top?.likes ?? 0)) top = item;
    }
  }
  return { months: Object.keys(months).length ? months : undefined, top: top?.url };
}
export type Work = { src: SourceId; title: string; date: string; sig: string };
export const newestFirst = (a: Item, b: Item) => (b.date ?? '').localeCompare(a.date ?? '');
/** 一言の材料。数えると選んだものだけを、新しい順に渡す（署名の無い、前の版で集めたものは使えない） */
export function works(items: Item[], picks: State['picks']): Work[] {
  return items
    .filter((item) => item.sig && item.src && countedAs(item, picks[item.id]).length > 0)
    .toSorted(newestFirst)
    .slice(0, 150)
    .map((item) => ({ src: item.src!, title: item.title, date: item.date ?? '', sig: item.sig! }));
}
export const filled = (s: State) => SOURCES.filter((x) => (s.inputs[x.id] ?? '').trim());

/** 最初の画面で聞く順番。選んだ種類に要る質問だけを並べる */
export const asks = (k: Kinds): Question[] => [
  ASK.kinds,
  ...(k.talk || k.blog ? [ASK.id] : []),
  ...(k.book ? [ASK.author] : []),
  ...(k.host ? [ASK.group] : []),
];
/** いま聞いている質問。種類を選び直して要らなくなった質問なら、最初に戻す */
export const asking = (s: State): Question =>
  s.sub === ASK.eachId || asks(s.kinds).includes(s.sub) ? s.sub : ASK.kinds;

/** 上の進捗バー（%）。質問に答えるたびに大きく進んで見えるよう、質問に20〜60%、探す画面に60〜84%を割り当てる */
export function progress(s: State): number {
  if (s.step === 3) return 92;
  if (s.step === 4) return 100;
  if (s.step === 2) {
    const targets = filled(s);
    const running = targets.filter((t) => s.runs[t.id]?.status === 'run').length;
    return 60 + (targets.length ? 1 - running / targets.length : 1) * 24;
  }
  if (s.sub === ASK.eachId) return 50;
  const order = asks(s.kinds);
  return 20 + (order.indexOf(asking(s)) / order.length) * 40;
}
/** よく使うIDを、選んだ種類の媒体へ当てはめる（はてなブログは ID.hatenablog.com を試す） */
export function guess(k: Kinds, id: string, inputs: State['inputs']): State['inputs'] {
  const out: State['inputs'] = {};
  if (id && k.blog) Object.assign(out, { qiita: id, zenn: id, note: id, hatena: `${id}.hatenablog.com` });
  if (id && k.talk) Object.assign(out, { speakerdeck: id, docswell: id, connpass: id });
  if (k.book && inputs.book?.trim()) out.book = inputs.book.trim();
  if (k.host && inputs.group?.trim()) out.group = inputs.group.trim();
  return out;
}
