import { describe, expect, it } from 'vitest';
import { InputError, jstDay, normalize } from '../api/src/sources';

describe('normalize', () => {
  it('ID だけ・@付き・URL のどれでも ID を取る', () => {
    expect(normalize('qiita', ' minorun365 ')).toBe('minorun365');
    expect(normalize('note', '@minorun365')).toBe('minorun365');
    expect(normalize('zenn', 'https://zenn.dev/minorun365')).toBe('minorun365');
    expect(normalize('speakerdeck', 'speakerdeck.com/minorun365/')).toBe('minorun365');
    expect(normalize('docswell', 'https://www.docswell.com/user/minorun365?x=1')).toBe('minorun365');
  });
  it('はてなブログは決まったドメインだけを通す', () => {
    expect(normalize('hatena', 'https://Example.hatenablog.com/entry/1')).toBe('example.hatenablog.com');
    expect(() => normalize('hatena', 'example.com')).toThrow(InputError);
    expect(() => normalize('hatena', '169.254.169.254')).toThrow(InputError);
  });
  it('グループは先頭の英数字だけにする', () => {
    expect(normalize('group', 'https://jawsug.connpass.com/event/1/')).toBe('jawsug');
    expect(() => normalize('group', 'a.b')).toThrow(InputError);
  });
  it('URL やパスに割り込む文字を通さない', () => {
    for (const bad of ['../etc', 'a b', 'a%2Fb', 'a"b', '', 'x'.repeat(41)])
      expect(() => normalize('qiita', bad)).toThrow(InputError);
  });
  it('著者名は制御文字と引用符を除き、短すぎるものを断る', () => {
    expect(normalize('book', ' 御田　稔 ')).toBe('御田 稔');
    expect(normalize('book', '山田"太郎<')).toBe('山田太郎');
    expect(() => normalize('book', 'a')).toThrow(InputError);
  });
});

describe('jstDay', () => {
  it('UTC の年末は JST では翌年になる', () => {
    expect(jstDay('2026-12-31T15:00:00Z')).toBe('2027-01-01');
    expect(jstDay('2026-05-28T06:58:09-04:00')).toBe('2026-05-28');
    expect(jstDay('3 days ago')).toBeUndefined();
  });
});
