// 監視ダッシュボードの集計。表から読んだ利用の記録（events.ts の Ev）を、画面に出す数へまとめる。
// ここは AWS を呼ばない（tests/report.test.ts で確かめる）。
import { CATEGORY_IDS, type Counts } from '../../../shared.js';
import type { Ev } from '../events.js';

export type Row = Ev & { d: string; s: string };
export type Audience = 'general' | 'owner' | 'test' | 'all';
export const AUDIENCES: [Audience, string][] = [
  ['general', '一般'],
  ['owner', '本人'],
  ['test', '動作テスト'],
  ['all', 'すべて'],
];

export function audienceOf(r: Row): Exclude<Audience, 'all'> {
  return r.t ? 'test' : r.o ? 'owner' : 'general';
}
export const pick = (rows: Row[], u: Audience) => (u === 'all' ? rows : rows.filter((r) => audienceOf(r) === u));

const zero = (): Counts => ({ talk: 0, blog: 0, book: 0, host: 0 });
const ok = (r: Row) => (r.status ?? 500) < 400;
// 人の数は「日付＋その日の回線の印」で数える（日をまたいだ同じ人は別に数える）
const who = (r: Row) => `${r.d}#${r.v ?? r.s}`;
const median = (a: number[]) => {
  if (!a.length) return 0;
  const b = [...a].sort((x, y) => x - y),
    m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
};

export type SourceStat = { src: string; calls: number; found: number; items: number; cached: number; failed: number };
export type Bucket = { key: string; users: number; collect: number; cand: number; result: number; view: number };
export type Report = {
  users: number;
  funnel: { collect: number; cand: number; result: number; manual: number };
  sources: SourceStat[];
  searches: number;
  say: { calls: number; failed: number; bedrock: number };
  results: {
    count: number;
    sum: Counts;
    total: number[];
    medianTotal: number;
    withHandle: number;
    withWord: number;
    kinds: Record<number, number>;
    extra: { top: number; months: number };
  };
  views: { people: number; x: number; bot: number; og: number };
  handoff: { made: number; claimed: number };
  google: { saved: number; loaded: number };
  errors: { e: string; status: number; code: string; n: number }[];
  ms: Record<string, { n: number; p50: number; p90: number }>;
  buckets: Bucket[];
  recent: { at: string; id: string; k: Counts; handle: boolean }[];
};

/** rows：期間内の記録。by は表の行の区切り（1日なら時台、複数日なら日付） */
export function summarize(rows: Row[], by: 'hour' | 'day'): Report {
  const set = (f: (r: Row) => boolean) => new Set(rows.filter(f).map(who));
  const collectUsers = set((r) => r.e === 'collect' && ok(r));
  const candUsers = set((r) => r.e === 'cand' && ok(r));
  const resultUsers = set((r) => r.e === 'result' && ok(r));
  // 媒体から集めずに下見まで進んだ人＝数を自分で入れた人
  const manual = [...candUsers].filter((u) => !collectUsers.has(u)).length;
  // 結果のページを開いたクローラーは人の数に入れない
  const people = rows.filter((r) => (r.e !== 'view' && r.e !== 'og') || !r.ua);

  const srcMap = new Map<string, SourceStat>();
  for (const r of rows.filter((r) => r.e === 'collect' && r.src)) {
    const s = srcMap.get(r.src!) ?? { src: r.src!, calls: 0, found: 0, items: 0, cached: 0, failed: 0 };
    s.calls++;
    if (!ok(r)) s.failed++;
    else {
      if ((r.n ?? 0) > 0) s.found++;
      s.items += r.n ?? 0;
    }
    if (r.cached) s.cached++;
    srcMap.set(r.src!, s);
  }

  const made = rows.filter((r) => r.e === 'result' && ok(r) && r.k);
  const sum = zero();
  const kinds: Record<number, number> = {};
  for (const r of made) {
    for (const k of CATEGORY_IDS) sum[k] += r.k![k];
    const n = CATEGORY_IDS.filter((k) => r.k![k] > 0).length;
    kinds[n] = (kinds[n] ?? 0) + 1;
  }
  const total = made.map((r) => CATEGORY_IDS.reduce((a, k) => a + r.k![k], 0));
  const cands = rows.filter((r) => r.e === 'cand' && ok(r));

  const errMap = new Map<string, { e: string; status: number; code: string; n: number }>();
  for (const r of rows.filter((r) => !ok(r) && r.status !== 302)) {
    const key = `${r.e}#${r.status}#${r.code ?? ''}`;
    const x = errMap.get(key) ?? { e: r.e, status: r.status ?? 500, code: r.code ?? '', n: 0 };
    x.n++;
    errMap.set(key, x);
  }

  const ms: Report['ms'] = {};
  for (const e of ['collect', 'cand', 'say', 'card', 'result', 'og']) {
    const a = rows
      .filter((r) => r.e === e && ok(r) && !r.cached && typeof r.ms === 'number')
      .map((r) => r.ms!)
      .sort((x, y) => x - y);
    if (a.length) ms[e] = { n: a.length, p50: median(a), p90: a[Math.min(a.length - 1, Math.floor(a.length * 0.9))] };
  }

  const bmap = new Map<string, { users: Set<string>; collect: number; cand: number; result: number; view: number }>();
  for (const r of rows) {
    const key = by === 'hour' ? `${r.d} ${r.s.slice(0, 2)}` : r.d;
    const b = bmap.get(key) ?? { users: new Set(), collect: 0, cand: 0, result: 0, view: 0 };
    if ((r.e !== 'view' && r.e !== 'og') || !r.ua) b.users.add(who(r));
    if (ok(r)) {
      if (r.e === 'collect') b.collect++;
      if (r.e === 'cand') b.cand++;
      if (r.e === 'result') b.result++;
      if (r.e === 'view' && !r.ua) b.view++;
    }
    bmap.set(key, b);
  }

  return {
    users: new Set(people.map(who)).size,
    funnel: { collect: collectUsers.size, cand: candUsers.size, result: resultUsers.size, manual },
    sources: [...srcMap.values()].sort((a, b) => b.calls - a.calls),
    searches: rows.reduce((a, r) => a + (r.searches ?? 0), 0),
    say: {
      calls: rows.filter((r) => r.e === 'say').length,
      failed: rows.filter((r) => r.e === 'say' && !ok(r)).length,
      bedrock: rows.filter((r) => r.e === 'say' && r.via === 'bedrock').length,
    },
    results: {
      count: made.length,
      sum,
      total,
      medianTotal: median(total),
      withHandle: made.filter((r) => r.handle).length,
      withWord: made.filter((r) => r.word).length,
      kinds,
      extra: {
        top: cands.filter((r) => r.extra === 'top').length,
        months: cands.filter((r) => r.extra === 'months').length,
      },
    },
    views: {
      people: rows.filter((r) => r.e === 'view' && ok(r) && !r.ua).length,
      x: rows.filter((r) => (r.e === 'view' || r.e === 'og') && r.ua === 'x').length,
      bot: rows.filter((r) => (r.e === 'view' || r.e === 'og') && r.ua === 'bot').length,
      og: rows.filter((r) => r.e === 'og' && ok(r)).length,
    },
    handoff: {
      made: rows.filter((r) => r.e === 'handoff' && ok(r)).length,
      claimed: rows.filter((r) => r.e === 'claim' && r.ok).length,
    },
    google: {
      saved: rows.filter((r) => r.e === 'keep' && r.save && ok(r)).length,
      loaded: rows.filter((r) => r.e === 'keep' && r.ok).length,
    },
    errors: [...errMap.values()].sort((a, b) => b.n - a.n),
    ms,
    buckets: [...bmap.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([key, b]) => ({
        key,
        users: b.users.size,
        collect: b.collect,
        cand: b.cand,
        result: b.result,
        view: b.view,
      })),
    recent: made
      .sort((a, b) => (`${a.d}${a.s}` < `${b.d}${b.s}` ? 1 : -1))
      .slice(0, 50)
      .map((r) => ({ at: `${r.d} ${r.s.slice(0, 5)}`, id: r.id ?? '', k: { ...zero(), ...r.k }, handle: !!r.handle })),
  };
}

// ---- 期間 --------------------------------------------------------------------
export type Period = 'day' | 'week' | 'month' | 'all';
export const PERIODS: [Period, string][] = [
  ['day', '日'],
  ['week', '週'],
  ['month', '月'],
  ['all', '全期間'],
];
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/** 期間の最初と最後の日（JST の日付）。週は月曜始まり。since より前と today より後は含めない */
export function range(
  p: Period,
  anchor: string,
  today: string,
  since: string,
): { from: string; to: string; prev?: string; next?: string } {
  let from: string, to: string, prev: string | undefined, next: string | undefined;
  if (p === 'day') {
    from = to = anchor;
    prev = addDays(anchor, -1);
    next = addDays(anchor, 1);
  } else if (p === 'week') {
    const dow = (new Date(`${anchor}T00:00:00Z`).getUTCDay() + 6) % 7;
    from = addDays(anchor, -dow);
    to = addDays(from, 6);
    prev = addDays(from, -7);
    next = addDays(from, 7);
  } else if (p === 'month') {
    from = `${anchor.slice(0, 7)}-01`;
    const [y, m] = anchor.slice(0, 7).split('-').map(Number);
    const nm = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
    to = addDays(nm, -1);
    prev = addDays(from, -1).slice(0, 7) + '-01';
    next = nm;
  } else {
    from = since;
    to = today;
  }
  if (prev && prev < since && (p === 'day' ? prev : addDays(from, -1)) < since) prev = undefined;
  if (next && next > today) next = undefined;
  return { from: from < since ? since : from, to: to > today ? today : to, prev, next };
}
export function days(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}
