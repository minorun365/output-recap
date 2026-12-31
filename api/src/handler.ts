// CloudFront の後ろの関数 URL で受ける入口。/api/*・/r/*・/og/* だけがここへ来る。
import type { LambdaFunctionURLEvent } from 'aws-lambda';
import { QueueError } from './connpass.js';
import type { Context, Route } from './context.js';
import { isOwner, record, uaClass, visitor } from './events.js';
import { HttpError, badInput, json, notFound, type Reply } from './http.js';
import { LoginError } from './login.js';
import { isOwnOrigin } from './origins.js';
import { collectRoutes } from './routes/collect.js';
import { handoffRoutes } from './routes/handoff.js';
import { resultRoutes } from './routes/result.js';
import { InputError, UpstreamError } from './sources.js';
import * as store from './store.js';
import { isTester } from './tester.js';

const MAX_BODY = 300_000;
const ROUTES: Route[] = [...collectRoutes, ...resultRoutes, ...handoffRoutes];

function readBody(event: LambdaFunctionURLEvent): Record<string, unknown> {
  // よその画面からの送信は受けない（WAF でも同じ規則で断る）
  if (!isOwnOrigin(event.headers.origin)) throw new HttpError(403, 'forbidden', 'このアプリの画面から送ってください。');
  const raw = event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : (event.body ?? '');
  if (raw.length > MAX_BODY) throw new HttpError(413, 'bad_input', '送る内容が大きすぎます。');
  try {
    return JSON.parse(raw || '{}') ?? {};
  } catch {
    throw badInput('送る内容の形が正しくありません。');
  }
}

function dispatch(method: string, ctx: Context): Promise<Reply> {
  for (const route of ROUTES) {
    if (route.method !== method) continue;
    if (route.path === ctx.path) return route.handle(ctx);
    const match = route.path instanceof RegExp ? route.path.exec(ctx.path) : null;
    if (match) {
      ctx.id = match[1] ?? '';
      return route.handle(ctx);
    }
  }
  throw notFound();
}

function toHttpError(e: unknown): HttpError {
  if (e instanceof HttpError) return e;
  if (e instanceof InputError) return badInput(e.message);
  if (e instanceof QueueError)
    return new HttpError(503, 'queue', 'connpassが混み合っています。少し待ってからもう一度お試しください。', e.wait);
  if (e instanceof LoginError)
    return new HttpError(400, 'login', 'Googleログインを確かめられませんでした。もう一度お試しください。');
  if (e instanceof UpstreamError)
    return e.status === 404
      ? new HttpError(404, 'no_user', 'このIDは見つかりませんでした。入力を確かめてください。')
      : new HttpError(502, 'upstream', 'いまこの媒体から取得できません。少し待つか、件数を手で入れてください。');
  return new HttpError(500, 'error', 'うまく処理できませんでした。少し待ってからもう一度お試しください。');
}

export async function handler(event: LambdaFunctionURLEvent): Promise<Reply> {
  const { method, sourceIp } = event.requestContext.http;
  const started = Date.now();
  // CloudFront が付ける送信元。ログと回数の鍵にはハッシュだけを使う
  const address = (event.headers['cloudfront-viewer-address'] ?? sourceIp ?? '').replace(/:\d+$/, '');
  const ctx: Context = {
    path: event.rawPath,
    id: '',
    body: {},
    ip: store.hash(address),
    tester: isTester(event.headers['x-matome-test']),
  };
  let reply: Reply;
  try {
    if (method === 'POST') ctx.body = readBody(event);
    reply = await dispatch(method, ctx);
  } catch (e) {
    const err = toHttpError(e);
    console.log(
      JSON.stringify({
        route: ctx.path.replace(/[A-Za-z0-9_-]{6,}/g, ':id'),
        method,
        status: err.status,
        code: err.code,
        ip: ctx.ip,
        ms: Date.now() - started,
        ...(err.status >= 500 ? { detail: `${(e as Error).name}: ${String((e as Error).message).slice(0, 300)}` } : {}),
      }),
    );
    // 順番待ちの送り直しは、取れたときの1回だけを数える
    if (err.code === 'queue') ctx.event = undefined;
    if (ctx.event) ctx.event.code = err.code;
    reply = json(err.status, { error: err.code, message: err.message, ...(err.wait ? { wait: err.wait } : {}) });
  }
  // 知らない道（探りに来たクローラーなど）は event が無いので数えない
  if (ctx.event) {
    const day = store.today();
    await record(
      {
        ...ctx.event,
        v: visitor(ctx.ip, day),
        status: reply.statusCode,
        ms: Date.now() - started,
        ...(ctx.tester ? { t: 1 } : {}),
        ...(isOwner(event.cookies) ? { o: 1 } : {}),
        ua: uaClass(event.headers['user-agent']),
      },
      started,
    );
  }
  return reply;
}
