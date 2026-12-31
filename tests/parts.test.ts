import { describe, expect, it } from 'vitest';
import { countParts } from '../shared';

describe('countParts', () => {
  it('0件の種類は出さない', () => {
    expect(countParts({ talk: 24, blog: 28, book: 0, host: 0 })).toEqual(['登壇 24件', 'ブログ 28本']);
    expect(countParts({ talk: 0, blog: 3, book: 1, host: 2 })).toEqual(['ブログ 3本', '書籍 1冊', 'イベント主催 2回']);
  });
  it('全部0のときは登壇0件だけを出す', () => {
    expect(countParts({ talk: 0, blog: 0, book: 0, host: 0 })).toEqual(['登壇 0件']);
  });
});

describe('fitTitle', () => {
  it('長い題は3行に収まる長さで切る', async () => {
    const { fitTitle } = await import('../api/src/card');
    expect(fitTitle('短い題')).toBe('短い題');
    const long = fitTitle('あ'.repeat(60));
    expect(long.endsWith('…')).toBe(true);
    expect(long.length).toBeLessThanOrEqual(41);
  });
});
