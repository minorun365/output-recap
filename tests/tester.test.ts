import { describe, expect, it } from 'vitest';
import { isTester, testKey } from '../api/src/tester';

describe('検査用の鍵', () => {
  const salt = 'a'.repeat(32);
  it('salt から作った鍵だけを通す', () => {
    expect(isTester(testKey(salt), salt)).toBe(true);
    expect(isTester(testKey('b'.repeat(32)), salt)).toBe(false);
    expect(isTester('', salt)).toBe(false);
    expect(isTester(undefined, salt)).toBe(false);
  });
  it('salt が短い環境では、正しい鍵でも通さない', () => {
    expect(isTester(testKey('dev'), 'dev')).toBe(false);
  });
});
