import { describe, expect, it } from 'vitest';
import { days, pick, range, summarize, type Row } from '../api/src/admin/report';
import { isOwner, ownerToken, uaClass, visitor } from '../api/src/events';
import { price } from '../api/src/admin/cost';

const k = (talk: number, blog: number, book = 0, host = 0) => ({ talk, blog, book, host });
let n = 0;
const row = (v: string, e: string, extra: Partial<Row> = {}): Row => ({
  d: '2026-12-21',
  s: `10:00:00.${String(n++).padStart(3, '0')}#x`,
  v,
  e,
  status: 200,
  ...extra,
});

describe('summarize', () => {
  const rows = [
    row('a', 'collect', { src: 'qiita', n: 10 }),
    row('a', 'collect', { src: 'connpass', n: 0, searches: 2 }),
    row('a', 'cand', { k: k(3, 10) }),
    row('a', 'result', { id: 'r1', k: k(3, 10), handle: 1 }),
    row('b', 'cand', { k: k(1, 0) }),
    row('c', 'collect', { src: 'qiita', status: 429, code: 'per_ip' }),
    row('d', 'view', { id: 'r1' }),
    row('e', 'og', { id: 'r1', ua: 'x' }),
    row('t', 'result', { id: 'r2', k: k(1, 1), t: 1 }),
  ];
  const r = summarize(pick(rows, 'general'), 'hour');
  it('人数は回線の数で、クローラーは数えない', () => expect(r.users).toBe(4));
  it('集めずに下見へ進んだ人は、数を手で入れた人に数える', () =>
    expect(r.funnel).toEqual({ collect: 1, cand: 2, result: 1, manual: 1 }));
  it('媒体ごとの見つかった数・失敗・検索の回数', () => {
    expect(r.sources.find((s) => s.src === 'qiita')).toMatchObject({ calls: 2, found: 1, items: 10, failed: 1 });
    expect(r.searches).toBe(2);
  });
  it('動作テストの記録は一般に入らない', () => {
    expect(r.results.count).toBe(1);
    expect(summarize(pick(rows, 'test'), 'hour').results.count).toBe(1);
    expect(summarize(pick(rows, 'all'), 'hour').results.count).toBe(2);
  });
  it('閲覧は人とXのクローラーを分ける', () => expect(r.views).toMatchObject({ people: 1, x: 1 }));
  it('エラーは理由ごとに数える', () => expect(r.errors).toEqual([{ e: 'collect', status: 429, code: 'per_ip', n: 1 }]));
});

describe('一言', () => {
  it('回数・失敗・載せた人を数え、費用に入れる', () => {
    const r = summarize(
      [
        row('a', 'say', { n: 4, tin: 1000, tout: 300, via: 'bedrock' }),
        row('b', 'say', { n: 0, status: 502, code: 'upstream' }),
        row('a', 'result', { id: 'r1', k: k(1, 0), word: 1 }),
      ],
      'hour',
    );
    expect(r.say).toEqual({ calls: 2, failed: 1, bedrock: 1 });
    expect(r.results.withWord).toBe(1);
    const u = { lambdaMs: {}, lambdaReq: 0, ddbRead: 0, ddbWrite: 0, cfReq: 0, cfBytes: 0 };
    expect(price(u, 0, 0, { tin: 1000, tout: 300 }).claude).toBeCloseTo(0.005);
  });
});

describe('range', () => {
  it('週は月曜始まりで、計測の前と今日より後は含めない', () => {
    expect(range('week', '2026-12-23', '2026-12-23', '2026-12-21')).toEqual({
      from: '2026-12-21',
      to: '2026-12-23',
      prev: undefined,
      next: undefined,
    });
    expect(range('week', '2027-01-07', '2027-01-20', '2026-12-21')).toMatchObject({
      from: '2027-01-04',
      to: '2027-01-10',
      prev: '2026-12-28',
      next: '2027-01-11',
    });
  });
  it('月と日', () => {
    expect(range('month', '2027-02-10', '2027-03-05', '2026-12-21')).toMatchObject({
      from: '2027-02-01',
      to: '2027-02-28',
      next: '2027-03-01',
    });
    expect(range('day', '2026-12-21', '2026-12-22', '2026-12-21')).toMatchObject({
      prev: undefined,
      next: '2026-12-22',
    });
  });
  it('日の一覧', () =>
    expect(days('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']));
});

describe('events', () => {
  it('回線の印は日が変わると別の値になる', () =>
    expect(visitor('ip', '2026-12-21')).not.toBe(visitor('ip', '2026-12-22')));
  it('User-Agent はXのクローラーかどうかだけを見る', () => {
    expect(uaClass('Twitterbot/1.0')).toBe('x');
    expect(uaClass('Slackbot-LinkExpanding 1.0')).toBe('bot');
    expect(uaClass('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBeUndefined();
  });
  it('本人の印は同じ鍵で作ったものだけを認める', () => {
    const salt = 'x'.repeat(20);
    const t = ownerToken(salt);
    expect(isOwner([`a=b`, `mt_owner=${t}`], salt)).toBe(true);
    expect(isOwner([`mt_owner=${t}`], 'y'.repeat(20))).toBe(false);
    expect(isOwner([`mt_owner=${t}x`], salt)).toBe(false);
    expect(isOwner(undefined, salt)).toBe(false);
  });
});

describe('price', () => {
  it('WAF の月額は時間で割り、検索は回数×単価', () => {
    const c = price(
      { lambdaMs: { 'matome-taro-api': 1000 }, lambdaReq: 0, ddbRead: 0, ddbWrite: 0, cfReq: 0, cfBytes: 0 },
      1000,
      730,
    );
    expect(c.waf).toBeCloseTo(12);
    expect(c.brave).toBeCloseTo(5);
    expect(c.lambda).toBeCloseTo(2 * 0.0000133334);
  });
});
