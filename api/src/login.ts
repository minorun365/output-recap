// Google ログイン（Cognito 経由）。画面が受け取った引換券（code）を、ここで利用者の番号に替える。
// トークンは Cognito から直接もらってその場で捨てる。ブラウザにもデータベースにも置かない。
export const AUTH = { domain: process.env.AUTH_DOMAIN ?? '', client: process.env.AUTH_CLIENT_ID ?? '' };
export class LoginError extends Error {}

const B64 = /^[A-Za-z0-9_-]+$/;
/** Google のログイン画面へ送る URL。Cognito のログイン画面は挟まず、Google へそのまま回す */
export function authorizeUrl(challenge: string, state: string, redirect: string): string {
  if (!B64.test(challenge) || challenge.length !== 43 || !B64.test(state) || state.length < 16 || state.length > 64)
    throw new LoginError('bad challenge');
  return `https://${AUTH.domain}/oauth2/authorize?${new URLSearchParams({
    identity_provider: 'Google',
    response_type: 'code',
    client_id: AUTH.client,
    redirect_uri: redirect,
    scope: 'openid',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })}`;
}
/** ID トークンの中身から利用者の番号を取り出す。Cognito から TLS で直接受け取ったものなので、署名は確かめ直さない */
export function subjectOf(idToken: unknown, client = AUTH.client): string {
  try {
    const p = JSON.parse(Buffer.from(String(idToken).split('.')[1] ?? '', 'base64url').toString());
    if (
      p.aud === client &&
      p.token_use === 'id' &&
      typeof p.sub === 'string' &&
      p.sub.length >= 8 &&
      p.exp * 1000 > Date.now()
    )
      return p.sub;
  } catch {
    /* 下で断る */
  }
  throw new LoginError('bad token');
}
export async function subject(code: string, verifier: string, redirect: string): Promise<string> {
  if (!B64.test(verifier) || verifier.length < 43 || verifier.length > 128 || !/^[\w.~-]{8,200}$/.test(code))
    throw new LoginError('bad code');
  const res = await fetch(`https://${AUTH.domain}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: AUTH.client,
      code,
      redirect_uri: redirect,
      code_verifier: verifier,
    }),
  });
  if (!res.ok) throw new LoginError(`token ${res.status}`);
  return subjectOf(((await res.json()) as { id_token?: string }).id_token);
}
