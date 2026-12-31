import { describe, expect, it } from 'vitest';
import { byGroup, byPerson, KeyError, QueueError, type Deps } from '../api/src/connpass';
import { defaults, merge } from '../web/src/state';
import type { Item } from '../shared';

const ev = (id: number, day = '2026-05-10', o = {}) => ({
  id,
  title: `回${id}`,
  url: `https://jawsug.connpass.com/event/${id}/`,
  started_at: `${day}T19:00:00+09:00`,
  open_status: 'close',
  owner_nickname: 'x',
  ...o,
});
function fake(
  reply: (url: string) => { status?: number; events?: unknown[]; available?: number },
  slots: { ok: boolean; waitMs: number }[] = [],
) {
  const urls: string[] = [];
  const saved = new Map<string, any>();
  const slept: number[] = [];
  const d: Deps = {
    key: async () => 'k',
    slot: async () => slots.shift() ?? { ok: true, waitMs: 0 },
    load: async (p) => saved.get(p),
    save: async (p, v) => saved.set(p, v),
    now: () => 0,
    sleep: async (ms) => slept.push(ms),
    fetch: (async (u: string) => {
      urls.push(u);
      const r = reply(u);
      const e = r.events ?? [];
      return new Response(
        JSON.stringify({ results_returned: e.length, results_available: r.available ?? e.length, events: e }),
        { status: r.status ?? 200 },
      );
    }) as unknown as typeof fetch,
  };
  return { d, urls, saved, slept };
}

describe('connpass API', () => {
  it('登壇と主催を引き、両方に出る回は1件にまとめる', async () => {
    const f = fake((u) => ({
      events: u.includes('presenter_events') ? [ev(1), ev(2, '2025-12-31')] : [ev(1), ev(3, '2026-06-01')],
    }));
    const r = await byPerson('me', true, 1000, f.d);
    expect(r.map((x) => [x.id, x.roles])).toEqual([
      ['connpass:3', { host: true }],
      ['connpass:1', { talk: true, host: true }],
    ]);
    expect(f.urls[1]).toContain('owner_nickname=me&ym=202601,202602');
  });
  it('主催を頼まれなければ1回だけ呼び、中止の回は外す', async () => {
    const f = fake(() => ({ events: [ev(1), ev(2, '2026-05-11', { open_status: 'cancelled' })] }));
    expect((await byPerson('me', false, 1000, f.d)).map((x) => x.id)).toEqual(['connpass:1']);
    expect(f.urls.length).toBe(1);
  });
  it('100件を超えたら次のページを読み、順番待ちで止まっても続きから始める', async () => {
    const first = Array.from({ length: 100 }, (_, i) => ev(i + 1));
    const f = fake(
      (u) => (u.endsWith('start=1') ? { events: first, available: 101 } : { events: [ev(101)], available: 101 }),
      [
        { ok: true, waitMs: 500 },
        { ok: false, waitMs: 20_000 },
      ],
    );
    await expect(byPerson('me', false, 1000, f.d)).rejects.toMatchObject({ wait: 20 });
    expect(f.slept).toEqual([500]);
    expect((await byPerson('me', false, 1000, f.d)).length).toBe(101);
    expect(f.urls.length).toBe(2);
  });
  it('キーが止められたら KeyError、429 は待ち、いない人は 404', async () => {
    await expect(byGroup('jawsug', 1000, fake(() => ({ status: 401 })).d)).rejects.toBeInstanceOf(KeyError);
    await expect(byGroup('jawsug', 1000, fake(() => ({ status: 429 })).d)).rejects.toBeInstanceOf(QueueError);
    await expect(byPerson('nobody', false, 1000, fake(() => ({ status: 404 })).d)).rejects.toMatchObject({
      status: 404,
    });
  });
  it('使わない項目（説明・主催者の名前）を保存しない', async () => {
    const f = fake(() => ({ events: [ev(1)] }));
    const [x] = await byGroup('jawsug', 1000, f.d);
    expect(x.roles).toBeUndefined();
    expect(JSON.stringify([...f.saved.values()])).not.toContain('owner_nickname');
  });
});

describe('画面への取り込み', () => {
  const g: Item = { id: 'connpass:1', kind: 'event', title: 'a', url: 'u', from: 'connpass' };
  it('グループの結果が先に来ても、あとから分かった役割が選ばれる', () => {
    const a = merge([], [g], 'group');
    const p = defaults(a, {});
    const b = merge(a, [{ ...g, roles: { talk: true } }], 'connpass');
    expect(b.length).toBe(1);
    expect(defaults(b, p)).toEqual({ 'connpass:1': { talk: true } });
  });
  it('本人が外した役割は、集め直しても戻さない', () => {
    const b = merge([], [{ ...g, roles: { talk: true } }], 'connpass');
    expect(defaults(b, { 'connpass:1': { talk: false } })).toEqual({ 'connpass:1': { talk: false } });
  });
});

describe('同じ登壇のスライドとイベント', () => {
  const ev = (id: string, date: string): Item => ({
    id,
    kind: 'event',
    title: id,
    url: 'https://connpass.com/event/1/',
    date,
    from: 'connpass',
    roles: { talk: true },
  });
  const sl = (id: string, date: string): Item => ({
    id,
    kind: 'slide',
    title: id,
    url: 'https://speakerdeck.com/a/b',
    date,
    from: 'Speaker Deck',
  });
  it('同じ日を先に、次に翌日を1対1で組にしてスライドを外す（集めた順は問わない）', () => {
    const slides = [sl('s1', '2026-09-15'), sl('s2', '2026-07-14'), sl('s3', '2026-02-14')];
    const events = [ev('e0', '2026-09-14'), ev('e1', '2026-09-15'), ev('e2', '2026-07-13')];
    const want = {
      s1: { talk: false },
      s2: { talk: false },
      s3: { talk: true },
      e0: { talk: true },
      e1: { talk: true },
      e2: { talk: true },
    };
    expect(defaults([...slides, ...events], defaults(slides, {}))).toEqual(want);
    expect(defaults([...events, ...slides], defaults(events, {}))).toEqual(want);
  });
  it('本人が選び直したスライドは、次に集めたときも外さない', () => {
    const all = [sl('s1', '2026-09-15'), ev('e1', '2026-09-15')];
    expect(defaults(all, { ...defaults(all, {}), s1: { talk: true } }).s1).toEqual({ talk: true });
  });
});
