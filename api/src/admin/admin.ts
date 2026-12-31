// 監視ダッシュボード（/admin/）。CloudFront の /admin* がこの関数 URL へ中継する。
import type { LambdaFunctionURLEvent } from 'aws-lambda';
import { OWNER_COOKIE, ownerToken } from '../events.js';
import { redirect, type Reply } from '../http.js';
import { callback, isSignedIn, login, logout, setCookie } from './auth.js';
import { PRICE, YEN, total } from './cost.js';
import { BASE, notice, page } from './respond.js';
import { html } from './screen.js';
import { view } from './view.js';

export async function handler(e: LambdaFunctionURLEvent): Promise<Reply> {
  // 画面のリンクは /admin/ から始まる絶対パスで書く。末尾の / が無い /admin で開かれたら /admin/ へ送り直す
  if (e.rawPath === '/admin') return redirect(BASE);
  const path = e.rawPath.replace(/^\/admin/, '') || '/';
  try {
    // 関数 URL は CloudFront の署名付きの呼び出しだけを受ける（app-stack.ts）
    if (path === '/login') return await login();
    if (path === '/callback') return await callback(e);
    if (path === '/logout') return await logout();
    if (!isSignedIn(e)) return notice(401, 'ログインしてください。', '/admin/login', 'ログイン');
    if (path === '/owner') {
      const off = e.queryStringParameters?.off;
      return redirect(BASE, [setCookie(OWNER_COOKIE, off ? '' : ownerToken(), off ? 0 : 400 * 86400, '/')]);
    }
    if (path !== '/') return redirect(BASE);
    const v = await view(e);
    if (e.queryStringParameters?.format === 'json') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
        body: JSON.stringify({
          period: v.p,
          day: v.d,
          audience: v.u,
          label: v.label,
          since: v.since,
          cost_usd: v.cost,
          total_usd: total(v.cost),
          pace_usd: v.pace,
          yen_per_usd: YEN,
          prices: PRICE,
          report: v.report,
        }),
      };
    }
    return page(html(v));
  } catch (err) {
    console.log(
      JSON.stringify({
        admin: 'error',
        path,
        detail: `${(err as Error).name}: ${String((err as Error).message).slice(0, 300)}`,
      }),
    );
    return notice(500, 'うまく読めませんでした。少し待ってから開き直してください。', BASE, '開き直す');
  }
}
