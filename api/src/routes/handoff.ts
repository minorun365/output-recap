// 途中の状態を別の端末へ渡す。6桁の合言葉（10分・1回だけ）か、Google アカウントで預ける。
import type { Context, Route } from '../context.js';
import { HttpError, badInput, json, notFound } from '../http.js';
import { limitClaims, limitPerIp } from '../limits.js';
import { AUTH, authorizeUrl, subject } from '../login.js';
import { isOwnOrigin } from '../origins.js';
import * as store from '../store.js';

const CODE_TTL = 600;
const KEEP_DAYS = 400;
const MAX_STATE = 250_000;

function serialize(state: unknown, tooLarge: string): string {
  const text = JSON.stringify(state ?? null);
  if (text.length > MAX_STATE) throw badInput(tooLarge);
  return text;
}

/** Google ログインが使えることと、戻り先が自分の画面であることを確かめて、戻り先を返す */
async function loginRedirect(ctx: Context): Promise<string> {
  if (!AUTH.client) throw new HttpError(503, 'off', 'Googleログインはいま使えません。合言葉をお使いください。');
  const redirect = String(ctx.body.redirect ?? '');
  if (!redirect.endsWith('/') || !isOwnOrigin(redirect.slice(0, -1)))
    throw badInput('このアプリの画面から送ってください。');
  await limitPerIp(ctx, 'login');
  return redirect;
}

export const handoffRoutes: Route[] = [
  {
    method: 'POST',
    path: '/api/handoff',
    async handle(ctx) {
      ctx.event = { e: 'handoff' };
      const state = serialize(ctx.body.state, '引き継ぐ内容が大きすぎます。');
      await limitPerIp(ctx, 'handoff');
      // 使用中の番号に当たったら、別の番号で試す
      for (let i = 0; i < 5; i++) {
        const code = store.code6();
        if (await store.put(`handoff#${code}`, state, CODE_TTL, true)) return json(200, { code, minutes: 10 });
      }
      throw new HttpError(503, 'busy', '混み合っています。少し待ってからもう一度お試しください。');
    },
  },
  {
    method: 'POST',
    path: '/api/handoff/claim',
    async handle(ctx) {
      ctx.event = { e: 'claim' };
      const code = String(ctx.body.code ?? '')
        .normalize('NFKC')
        .replace(/\D/g, '');
      if (code.length !== 6) throw badInput('合言葉は6桁の数字です。');
      await limitClaims(ctx);
      const state = await store.get<string>(`handoff#${code}`);
      if (!state) throw notFound('合言葉が違うか、期限（10分）が切れています。');
      await store.del(`handoff#${code}`);
      ctx.event = { e: 'claim', ok: 1 };
      return json(200, { state: JSON.parse(state) });
    },
  },
  {
    method: 'POST',
    path: '/api/login/url',
    async handle(ctx) {
      ctx.event = { e: 'login' };
      const redirect = await loginRedirect(ctx);
      return json(200, {
        url: authorizeUrl(String(ctx.body.challenge ?? ''), String(ctx.body.state ?? ''), redirect),
      });
    },
  },
  // Google アカウントにひも付けて預ける（state があるとき）・引く。ログインした状態は持たず、1回ごとに Google を通す
  {
    method: 'POST',
    path: '/api/keep',
    async handle(ctx) {
      ctx.event = { e: 'keep' };
      const redirect = await loginRedirect(ctx);
      const saving = ctx.body.state !== undefined;
      if (saving) ctx.event = { e: 'keep', save: 1 };
      const state = saving ? serialize(ctx.body.state, '保存する内容が大きすぎます。') : '';
      const user = await subject(String(ctx.body.code ?? ''), String(ctx.body.verifier ?? ''), redirect);
      const key = `keep#${store.hash(user)}`;
      if (saving) {
        await store.put(key, state, KEEP_DAYS * 86_400);
        return json(200, { saved: true, days: KEEP_DAYS });
      }
      const kept = await store.get<string>(key);
      if (!kept) throw notFound('このGoogleアカウントで保存した続きはありません。');
      ctx.event = { e: 'keep', ok: 1 };
      return json(200, { state: JSON.parse(kept) });
    },
  },
];
