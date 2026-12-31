// 監視ダッシュボードのログイン。
// ログインは ADMIN_POOL_ID に渡した管理者用の Cognito ユーザープールを使い、アプリクライアント matome-taro-admin で入る。
// ページ側でも id_token のメールアドレスを ADMIN_EMAIL と照合し、署名つきの cookie（7日・HttpOnly・Path=/admin）を置く。
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { CognitoIdentityProviderClient, ListUserPoolClientsCommand } from '@aws-sdk/client-cognito-identity-provider';
import type { LambdaFunctionURLEvent } from 'aws-lambda';
import { redirect, type Reply } from '../http.js';
import { BASE, notice } from './respond.js';

const SALT = process.env.HASH_SALT ?? '';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL ?? '').toLowerCase();
const POOL = process.env.ADMIN_POOL_ID ?? '';
const POOL_REGION = POOL.split('_')[0];
const AUTH = process.env.ADMIN_AUTH_DOMAIN ?? '';
const CLIENT_NAME = 'matome-taro-admin';
const SESSION_DAYS = 7;

const KEY = createHash('sha256').update(`${SALT}:admin-session`).digest();
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const sign = (p: object) => {
  const body = b64(JSON.stringify(p));
  return `${body}.${createHmac('sha256', KEY).update(body).digest('base64url')}`;
};
type Signed = { exp: number; state?: string; verifier?: string };
function verify(v: string | undefined): Signed | undefined {
  const [body, sig] = (v ?? '').split('.');
  if (!body || !sig || SALT.length < 16) return undefined;
  const want = Buffer.from(createHmac('sha256', KEY).update(body).digest('base64url'));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return undefined;
  try {
    const p: Signed = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() / 1000 ? p : undefined;
  } catch {
    return undefined;
  }
}
export const cookieOf = (e: LambdaFunctionURLEvent, name: string) =>
  (e.cookies ?? [])
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
export const setCookie = (name: string, value: string, maxAge: number, path = '/admin') =>
  `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
let clientId: string | undefined;
async function client(): Promise<string> {
  if (clientId) return clientId;
  const r = await new CognitoIdentityProviderClient({ region: POOL_REGION }).send(
    new ListUserPoolClientsCommand({ UserPoolId: POOL, MaxResults: 60 }),
  );
  const id = r.UserPoolClients?.find((c) => c.ClientName === CLIENT_NAME)?.ClientId;
  if (!id) throw new Error('admin client not found');
  return (clientId = id);
}

export async function login(): Promise<Reply> {
  const state = b64(randomBytes(24));
  const verifier = b64(randomBytes(48));
  const challenge = b64(createHash('sha256').update(verifier).digest());
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: await client(),
    redirect_uri: `${BASE}callback`,
    scope: 'openid email',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    lang: 'ja',
  });
  return redirect(`${AUTH}/oauth2/authorize?${q}`, [
    setCookie('mt_login', sign({ state, verifier, exp: Date.now() / 1000 + 600 }), 600),
  ]);
}
export async function callback(e: LambdaFunctionURLEvent): Promise<Reply> {
  const q = e.queryStringParameters ?? {};
  const pending = verify(cookieOf(e, 'mt_login'));
  if (!pending?.verifier || !q.code || q.state !== pending.state)
    return notice(400, 'ログインをやり直してください。', '/admin/login', 'ログイン');
  const res = await fetch(`${AUTH}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: await client(),
      code: q.code,
      redirect_uri: `${BASE}callback`,
      code_verifier: pending.verifier,
    }),
  });
  if (!res.ok) return notice(400, 'ログインをやり直してください。', '/admin/login', 'ログイン');
  // トークンは Cognito から TLS で直接受け取ったものなので、中身を読んで照合する
  const t = (await res.json()) as { id_token?: string };
  let c: { iss?: string; aud?: string; email?: string; email_verified?: boolean } = {};
  try {
    c = JSON.parse(Buffer.from(String(t.id_token).split('.')[1], 'base64url').toString());
  } catch {
    /* 下で断る */
  }
  if (
    c.iss !== `https://cognito-idp.${POOL_REGION}.amazonaws.com/${POOL}` ||
    c.aud !== (await client()) ||
    !c.email_verified ||
    String(c.email ?? '').toLowerCase() !== ADMIN_EMAIL
  ) {
    console.log(JSON.stringify({ login: 'denied' }));
    return notice(403, 'このページを見られるのは管理者だけです。', '/admin/logout', 'ログアウト');
  }
  console.log(JSON.stringify({ login: 'ok' }));
  return redirect(BASE, [
    setCookie('mt_admin', sign({ ok: 1, exp: Date.now() / 1000 + SESSION_DAYS * 86400 }), SESSION_DAYS * 86400),
    setCookie('mt_login', '', 0),
  ]);
}

export const isSignedIn = (e: LambdaFunctionURLEvent) => !!verify(cookieOf(e, 'mt_admin'));
export async function logout(): Promise<Reply> {
  const q = new URLSearchParams({ client_id: await client(), logout_uri: BASE });
  return redirect(`${AUTH}/logout?${q}`, [setCookie('mt_admin', '', 0)]);
}
