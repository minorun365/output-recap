import { describe, expect, it } from 'vitest';
import { accept, asks, cardExtra, counts, defaults, guess, initial } from '../web/src/state';
import type { Item } from '../shared';

const item = (id: string, kind: Item['kind']): Item => ({
  id,
  kind,
  title: id,
  url: `https://example.com/${id}`,
  from: 'x',
});

describe('件数', () => {
  it('ブログ・書籍・スライドは最初から数え、イベントは本人が選ぶまで数えない', () => {
    const items = [item('b', 'blog'), item('k', 'book'), item('s', 'slide'), item('e', 'event')];
    const s = { ...initial(), items, picks: defaults(items, {}) };
    expect(counts(s)).toEqual({ talk: 1, blog: 1, book: 1, host: 0 });
  });
  it('登壇と主催が重なる回は両方に数え、手で足した分も入る', () => {
    const items = [item('e', 'event')];
    const s = {
      ...initial(),
      items,
      picks: { e: { talk: true, host: true } },
      extra: { talk: 2, blog: 0, book: 0, host: 1 },
    };
    expect(counts(s)).toEqual({ talk: 3, blog: 0, book: 0, host: 2 });
  });
  it('集め直しても、本人が外した選択を戻さない', () => {
    const items = [item('b', 'blog')];
    expect(defaults(items, { b: { on: false } })).toEqual({ b: { on: false } });
  });
});
describe('別の端末から受け取った状態', () => {
  it('形の違うものは使わない', () => {
    expect(accept(null)).toBeUndefined();
    expect(accept({ v: 2, items: [], picks: {} })).toBeUndefined();
    expect(accept({ v: 1, items: 'x', picks: {} })).toBeUndefined();
    expect(accept({ ...initial(), step: 2 })?.step).toBe(1);
  });
});

describe('最初に聞く順番', () => {
  const none = { talk: false, blog: false, book: false, host: false };
  it('選んだ種類に要る質問だけを並べる', () => {
    expect(asks({ ...none, blog: true })).toEqual([0, 1]);
    expect(asks({ ...none, book: true, host: true })).toEqual([0, 2, 3]);
    expect(asks({ talk: true, blog: true, book: true, host: true })).toEqual([0, 1, 2, 3]);
  });
  it('よく使うIDは、選んだ種類の媒体にだけ当てはめる', () => {
    expect(Object.keys(guess({ ...none, blog: true }, 'me', {})).sort()).toEqual(['hatena', 'note', 'qiita', 'zenn']);
    expect(guess({ ...none, blog: true }, 'me', {}).hatena).toBe('me.hatenablog.com');
    expect(guess({ ...none, talk: true, book: true }, 'me', { book: ' 山田太郎 ', group: 'x' })).toEqual({
      speakerdeck: 'me',
      docswell: 'me',
      connpass: 'me',
      book: '山田太郎',
    });
  });
});

describe('種類が2つの人のカードに足す中身', () => {
  const at = (id: string, kind: Item['kind'], date: string, likes?: number): Item => ({
    ...item(id, kind),
    date,
    likes,
  });
  it('月ごとに数え、いいね数がいちばん多い記事の URL を返す', () => {
    const items = [
      at('b1', 'blog', '2026-03-02', 5),
      at('b2', 'blog', '2026-03-20', 12),
      at('s1', 'slide', '2026-10-01'),
    ];
    const s = { ...initial(), items, picks: defaults(items, {}) };
    const x = cardExtra(s);
    expect(x.months?.blog?.[2]).toBe(2);
    expect(x.months?.talk?.[9]).toBe(1);
    expect(x.top).toBe('https://example.com/b2');
  });
  it('外した記事は数えず、種類が3つ以上なら何も足さない', () => {
    const items = [at('b1', 'blog', '2026-03-02', 5), at('s1', 'slide', '2026-10-01')];
    const s = { ...initial(), items, picks: { ...defaults(items, {}), b1: {} } };
    expect(cardExtra(s).top).toBeUndefined();
    const three = {
      ...initial(),
      items: [at('b1', 'blog', '2026-03-02', 5), at('s1', 'slide', '2026-10-01'), at('k', 'book', '2026-05-01')],
    };
    expect(cardExtra({ ...three, picks: defaults(three.items, {}) })).toEqual({});
  });
});
