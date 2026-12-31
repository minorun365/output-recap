import { describe, expect, it } from 'vitest';
import { LoginError, authorizeUrl, subjectOf } from '../api/src/login';

const token = (p: object) => `x.${Buffer.from(JSON.stringify(p)).toString('base64url')}.y`;
const ok = { aud: 'client1', token_use: 'id', sub: 'a1b2c3d4-0000', exp: Math.floor(Date.now() / 1000) + 60 };

describe('subjectOf', () => {
  it('このアプリ宛ての ID トークンから利用者の番号を返す', () =>
    expect(subjectOf(token(ok), 'client1')).toBe('a1b2c3d4-0000'));
  it('宛先の違うトークン・期限切れ・アクセストークン・壊れた文字列は断る', () => {
    for (const t of [
      token({ ...ok, aud: 'other' }),
      token({ ...ok, exp: 1 }),
      token({ ...ok, token_use: 'access' }),
      token({ ...ok, sub: undefined }),
      'abc',
      undefined,
    ])
      expect(() => subjectOf(t, 'client1')).toThrow(LoginError);
  });
});
describe('authorizeUrl', () => {
  const ch = 'A'.repeat(43),
    st = 'b'.repeat(22);
  it('Google へ直接回し、openid だけを求める', () => {
    const [head, query] = authorizeUrl(ch, st, 'https://example.com/').split('?');
    expect(head.endsWith('/oauth2/authorize')).toBe(true);
    expect(Object.fromEntries(new URLSearchParams(query))).toMatchObject({
      identity_provider: 'Google',
      scope: 'openid',
      response_type: 'code',
      code_challenge_method: 'S256',
      state: st,
      redirect_uri: 'https://example.com/',
    });
  });
  it('形の違う challenge と state は断る', () => {
    expect(() => authorizeUrl('short', st, 'https://example.com/')).toThrow(LoginError);
    expect(() => authorizeUrl(ch, 'a b', 'https://example.com/')).toThrow(LoginError);
  });
});
