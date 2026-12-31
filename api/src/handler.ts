// CloudFront の後ろの関数 URL で受ける入口。/api/*・/r/*・/og/* だけがここへ来る。
import type { LambdaFunctionURLEvent, LambdaFunctionURLResult } from 'aws-lambda';
import { SOURCES, type CardExtra, type Counts, type Item, type Months, type SourceId } from '../../shared.js';
import { collect, normalize, qiitaTop, usesSearch, InputError, UpstreamError } from './sources.js';
import { search } from './brave.js';
import { byGroup, byPerson, KeyError, QueueError } from './connpass.js';
import { says, sign, verified } from './say.js';
import { png } from './card.js';
import { resultPage } from './page.js';
import * as store from './store.js';
import { isTester } from './tester.js';
import { AUTH, LoginError, authorizeUrl, subject } from './login.js';
import { record, visitor, uaClass, isOwner, type Ev } from './events.js';

const SITE = process.env.SITE_URL ?? '';
const ORIGINS = new Set([SITE, ...(process.env.EXTRA_ORIGINS ?? '').split(',').filter(Boolean)]);
const DAY = 86400;
// 1つの IP が1日に使える回数と、全体の1日の上限。費用がかかるのは検索と一言（1回 約1円）。connpass は順番待ちの送り直しも1回と数える
// 値は見本。利用者の数と予算に合わせて決める
const LIMITS = { collect: 100, search: 10, connpass: 50, cand: 30, say: 10, result: 10, handoff: 10, claim: 10, login: 10 };
const GLOBAL = { search: 1000, say: 500 };
// Google アカウントで預けた続きを置いておく日数（結果のページと同じ）
const KEEP_DAYS = 400;

// connpass の順番を待てる長さ。CloudFront は30秒で打ち切るので、その手前で画面に返して送り直してもらう
const CONNPASS_WAIT_MS = 18_000;

class Http extends Error { constructor(readonly status: number, readonly code: string, message: string, readonly wait?: number) { super(message); } }
const json = (status: number, body: unknown, cache = 'no-store'): LambdaFunctionURLResult => ({
  statusCode: status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache, 'x-content-type-options': 'nosniff' }, body: JSON.stringify(body),
});
const image = (buf: Buffer, cache: string): LambdaFunctionURLResult => ({
  statusCode: 200, headers: { 'content-type': 'image/png', 'cache-control': cache }, body: buf.toString('base64'), isBase64Encoded: true,
});

const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 999;
function counts(v: unknown): Counts {
  const c = v as Counts;
  if (!c || ![c.talk, c.blog, c.book, c.host].every(isCount)) throw new Http(400, 'bad_input', '件数の形が正しくありません。');
  return { talk: c.talk, blog: c.blog, book: c.book, host: c.host };
}
const HANDLE = /^[A-Za-z0-9_]{1,15}$/;

// 通しの検査からの呼び出しか（Lambda は1度に1件しか処理しないので、呼び出しごとに入れ替える）
let tester = false;
// この呼び出しの記録（監視ダッシュボード用）。route の中で中身を足し、handler の最後に1行だけ書く
let ev: Ev | undefined;
async function limit(kind: keyof typeof LIMITS, ip: string, by = 1) {
  if (tester) return;
  if (!(await store.allow(`${kind}#${ip}#${store.today()}`, LIMITS[kind], DAY, by))) throw new Http(429, 'per_ip', '今日の利用回数の上限に達しました。明日もう一度お試しください。');
}
async function globalLimit(kind: keyof typeof GLOBAL, by = 1) {
  if (!(await store.allow(`all#${kind}#${store.today()}`, GLOBAL[kind], DAY, by))) throw new Http(429, 'busy', '今日はたくさん使われていて、この機能を止めています。件数は手で入れられます。');
}

// says と say は、件数だけで一言を作っていた頃（2026-12-20 まで）の保存分にだけ入っていて、カード画像に描く。
// いまの一言は word に入れ、結果のページにだけ載せる
type Saved = { c: Counts; says?: string[]; handle?: string } & CardExtra;
type Result = { c: Counts; say?: string; word?: string; handle?: string } & CardExtra;
// 月ごとの件数。種類ごとに12個の整数だけを受け取る
function months(v: unknown): Months | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: Months = {};
  for (const k of ['talk', 'blog', 'book', 'host'] as const) {
    const a = (v as Record<string, unknown>)[k];
    if (Array.isArray(a) && a.length === 12 && a.every(isCount)) out[k] = a as number[];
  }
  return Object.keys(out).length ? out : undefined;
}

async function route(method: string, path: string, body: any, ip: string): Promise<LambdaFunctionURLResult> {
  if (method === 'POST' && path === '/api/collect') {
    const source = body?.source as SourceId;
    if (!SOURCES.some((s) => s.id === source)) throw new Http(400, 'bad_input', '対応していない媒体です。');
    ev = { e: 'collect', src: source };
    const id = normalize(source, String(body?.id ?? ''));
    await limit('collect', ip);
    // connpass は公式 API で集める。キーが無い・止められたときだけ、下の Web 検索に回る
    if (source === 'connpass' || source === 'group') {
      const host = source === 'connpass' && body?.host === true;
      const apiKey = `cache#${source}#api${host ? '#host' : ''}#${store.hash(id)}`;
      try {
        const had = await store.get<Item[]>(apiKey);
        if (!had) await limit('connpass', ip);
        const deadline = Date.now() + CONNPASS_WAIT_MS;
        const items = had ?? await (source === 'connpass' ? byPerson(id, host, deadline) : byGroup(id, deadline));
        if (!had) await store.put(apiKey, items, DAY);
        console.log(JSON.stringify({ route: 'collect', source, via: 'api', n: items.length, cached: !!had }));
        ev = { e: 'collect', src: source, n: items.length, ...(had ? { cached: 1 } : {}) };
        return json(200, { items: sign(source, items) });
      } catch (e) {
        if (!(e instanceof KeyError)) throw e;
        console.log(JSON.stringify({ route: 'collect', source, via: 'search', reason: e.message }));
      }
    }
    const key = `cache#${source}#${store.hash(id)}`;
    let items = await store.get<Item[]>(key);
    const cached = !!items;
    if (!items) {
      if (usesSearch(source)) { await limit('search', ip); await globalLimit('search', 2); }
      items = await collect(source, id, search);
      if (usesSearch(source)) ev = { ...ev, e: 'collect', searches: 2 };
      // 検索は費用がかかるので1日、フィードは10分使い回す
      await store.put(key, items, usesSearch(source) ? DAY : 600);
    }
    console.log(JSON.stringify({ route: 'collect', source, n: items.length, cached }));
    ev = { ...ev, e: 'collect', src: source, n: items.length, ...(cached ? { cached: 1 } : {}) };
    return json(200, { items: sign(source, items) });
  }
  // カード画像の下見を作る。/api/say は、開いたままの古い画面のために残した別名
  if (method === 'POST' && (path === '/api/cand' || path === '/api/say')) {
    ev = { e: 'cand' };
    const c = counts(body?.counts);
    const handle = body?.handle ? String(body.handle).replace(/^@/, '') : undefined;
    if (handle !== undefined && !HANDLE.test(handle)) throw new Http(400, 'bad_input', 'Xのユーザー名は英数字と _ の15文字までで入れてください。');
    if (c.talk + c.blog + c.book + c.host === 0) throw new Http(400, 'bad_input', '1件以上を選んでください。');
    await limit('cand', ip);
    // いいね最多の記事は、画面から URL だけを受け取り、題といいね数は Qiita に聞き直す。確かめられなければ月ごとの活動に回す
    const top = typeof body?.top === 'string' ? await qiitaTop(body.top).catch(() => undefined) : undefined;
    const candId = store.newId(9);
    const mo = months(body?.months);
    await store.put(`cand#${candId}`, { c, handle, months: mo, top } satisfies Saved, DAY);
    ev = { e: 'cand', k: c, ...(handle ? { handle: 1 } : {}), extra: top ? 'top' : mo ? 'months' : undefined };
    return json(200, { candId, says: [] });
  }
  // 結果のページに載せる一言の候補を作る。/api/say は古い画面が使うので、別の名前にする
  if (method === 'POST' && path === '/api/comment') {
    ev = { e: 'say' };
    const works = verified(body?.items);
    if (!works.length) throw new Http(400, 'bad_input', '一言を作る材料がありません。');
    await limit('say', ip); await globalLimit('say');
    const r = await says(works).catch((e) => { console.log(JSON.stringify({ route: 'comment', failed: (e as Error).name, detail: String((e as Error).message).slice(0, 300) })); return undefined; });
    ev = { e: 'say', n: r?.says.length ?? 0, ...r?.usage };
    if (!r?.says.length) throw new Http(502, 'upstream', '一言を作れませんでした。');
    const sayId = store.newId(9);
    await store.put(`say#${sayId}`, r.says, DAY);
    return json(200, { sayId, says: r.says });
  }
  // できあがりの画面で見せる下見の画像
  let m = /^\/api\/card\/([A-Za-z0-9_-]{6,20})(?:\/[0-2])?\.png$/.exec(path);
  if (method === 'GET' && m) {
    ev = { e: 'card' };
    const s = await store.get<Saved>(`cand#${m[1]}`);
    if (!s) throw new Http(404, 'not_found', '見つかりません。');
    return image(await png(s.c, s.handle, undefined, s), 'public, max-age=86400, immutable');
  }
  if (method === 'POST' && path === '/api/result') {
    ev = { e: 'result' };
    const s = await store.get<Saved>(`cand#${String(body?.candId ?? '')}`);
    if (!s) throw new Http(400, 'bad_input', 'もう一度「次へ」からやり直してください。');
    // 一言は、サーバーが作った候補の番号でだけ選べる
    const list = body?.sayId ? await store.get<string[]>(`say#${String(body.sayId)}`) : undefined;
    const word = list?.[Number(body?.say)];
    if (body?.sayId && !word) throw new Http(400, 'bad_input', 'もう一度「次へ」からやり直してください。');
    await limit('result', ip);
    const id = store.newId(8);
    await store.put(`result#${id}`, { c: s.c, handle: s.handle, months: s.months, top: s.top, word } satisfies Result, 400 * DAY);
    ev = { e: 'result', id, k: s.c, ...(word ? { word: 1 } : {}), ...(s.handle ? { handle: 1 } : {}) };
    return json(200, { id, url: `${SITE}/r/${id}` });
  }
  m = /^\/r\/([A-Za-z0-9_-]{6,20})\/?$/.exec(path);
  if (method === 'GET' && m) {
    ev = { e: 'view', id: m[1] };
    const r = await store.get<Result>(`result#${m[1]}`);
    if (!r) return { statusCode: 302, headers: { location: '/', 'cache-control': 'no-store' }, body: '' };
    return { statusCode: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex' }, body: resultPage(SITE, m[1], r.c, r.say, r.handle, r.word) };
  }
  m = /^\/og\/([A-Za-z0-9_-]{6,20})\.png$/.exec(path);
  if (method === 'GET' && m) {
    ev = { e: 'og', id: m[1] };
    const r = await store.get<Result>(`result#${m[1]}`);
    if (!r) throw new Http(404, 'not_found', '見つかりません。');
    return image(await png(r.c, r.handle, r.say, r), 'public, max-age=31536000, immutable');
  }
  // 続きを別の端末へ渡す6桁の合言葉（10分・1回だけ）
  if (method === 'POST' && path === '/api/handoff') {
    ev = { e: 'handoff' };
    const state = JSON.stringify(body?.state ?? null);
    if (state.length < 2 || state.length > 250_000) throw new Http(400, 'bad_input', '引き継ぐ内容が大きすぎます。');
    await limit('handoff', ip);
    for (let i = 0; i < 5; i++) {
      const code = store.code6();
      if (await store.put(`handoff#${code}`, state, 600, true)) return json(200, { code, minutes: 10 });
    }
    throw new Http(503, 'busy', '混み合っています。少し待ってからもう一度お試しください。');
  }
  if (method === 'POST' && path === '/api/handoff/claim') {
    ev = { e: 'claim' };
    const code = String(body?.code ?? '').normalize('NFKC').replace(/\D/g, '');
    if (code.length !== 6) throw new Http(400, 'bad_input', '合言葉は6桁の数字です。');
    if (!(await store.allow(`claim#${ip}`, LIMITS.claim, 600))) throw new Http(429, 'per_ip', '入力の回数が多すぎます。10分ほど待ってからお試しください。');
    const state = await store.get<string>(`handoff#${code}`);
    if (!state) throw new Http(404, 'not_found', '合言葉が違うか、期限（10分）が切れています。');
    await store.del(`handoff#${code}`);
    ev = { e: 'claim', ok: 1 };
    return json(200, { state: JSON.parse(state) });
  }
  // Google ログイン：続きを Google アカウントにひも付けて預ける・引く。ログインした状態は持たず、1回ごとに Google を通す
  if (method === 'POST' && (path === '/api/login/url' || path === '/api/keep')) {
    ev = { e: path === '/api/keep' ? 'keep' : 'login' };
    if (!AUTH.client) throw new Http(503, 'off', 'Googleログインはいま使えません。合言葉をお使いください。');
    const redirect = String(body?.redirect ?? '');
    if (!redirect.endsWith('/') || !ORIGINS.has(redirect.slice(0, -1))) throw new Http(400, 'bad_input', 'このアプリの画面から送ってください。');
    await limit('login', ip);
    if (path === '/api/login/url') return json(200, { url: authorizeUrl(String(body?.challenge ?? ''), String(body?.state ?? ''), redirect) });
    const save = body?.state !== undefined;
    if (save) ev = { e: 'keep', save: 1 };
    const state = save ? JSON.stringify(body.state) : '';
    if (save && (state.length < 2 || state.length > 250_000)) throw new Http(400, 'bad_input', '保存する内容が大きすぎます。');
    const key = `keep#${store.hash(await subject(String(body?.code ?? ''), String(body?.verifier ?? ''), redirect))}`;
    if (save) { await store.put(key, state, KEEP_DAYS * DAY); return json(200, { saved: true, days: KEEP_DAYS }); }
    const kept = await store.get<string>(key);
    if (!kept) throw new Http(404, 'not_found', 'このGoogleアカウントで保存した続きはありません。');
    ev = { e: 'keep', ok: 1 };
    return json(200, { state: JSON.parse(kept) });
  }
  throw new Http(404, 'not_found', '見つかりません。');
}

export async function handler(event: LambdaFunctionURLEvent): Promise<LambdaFunctionURLResult> {
  const method = event.requestContext.http.method;
  const path = event.rawPath;
  const started = Date.now();
  // CloudFront が付ける送信元。ログと回数の鍵にはハッシュだけを使う
  const ip = store.hash((event.headers['cloudfront-viewer-address'] ?? event.requestContext.http.sourceIp ?? '').replace(/:\d+$/, ''));
  tester = isTester(event.headers['x-matome-test']);
  ev = undefined;
  let status = 500;
  try {
    let body: unknown;
    if (method === 'POST') {
      // よそのページからの送信は受けない（WAF でも同じ規則で断る）
      if (!ORIGINS.has(event.headers.origin ?? '')) throw new Http(403, 'forbidden', 'このアプリの画面から送ってください。');
      const raw = event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : event.body ?? '';
      if (raw.length > 300_000) throw new Http(413, 'bad_input', '送る内容が大きすぎます。');
      try { body = JSON.parse(raw || '{}'); } catch { throw new Http(400, 'bad_input', '送る内容の形が正しくありません。'); }
    }
    const res = await route(method, path, body, ip);
    status = typeof res === 'string' ? 200 : res.statusCode ?? 200;
    return res;
  } catch (e) {
    const err = e instanceof Http ? e
      : e instanceof InputError ? new Http(400, 'bad_input', e.message)
      : e instanceof QueueError ? new Http(503, 'queue', 'connpassが混み合っています。少し待ってからもう一度お試しください。', e.wait)
      : e instanceof LoginError ? new Http(400, 'login', 'Googleログインを確かめられませんでした。もう一度お試しください。')
      : e instanceof UpstreamError ? (e.status === 404 ? new Http(404, 'no_user', 'このIDは見つかりませんでした。入力を確かめてください。') : new Http(502, 'upstream', 'いまこの媒体から取得できません。少し待つか、件数を手で入れてください。'))
      : new Http(500, 'error', 'うまく処理できませんでした。少し待ってからもう一度お試しください。');
    console.log(JSON.stringify({ route: path.replace(/[A-Za-z0-9_-]{6,}/g, ':id'), method, status: err.status, code: err.code, ip, ms: Date.now() - started,
      ...(err.status >= 500 ? { detail: `${(e as Error).name}: ${String((e as Error).message).slice(0, 300)}` } : {}) }));
    status = err.status;
    const cur = ev as Ev | undefined;
    // 順番待ちの送り直しは、取れたときの1回だけを数える
    if (cur) ev = err.code === 'queue' ? undefined : { ...cur, code: err.code };
    return json(err.status, { error: err.code, message: err.message, ...(err.wait ? { wait: err.wait } : {}) });
  } finally {
    // 知らない道（探りに来たクローラーなど）は数えない
    const cur = ev as Ev | undefined;
    if (cur) {
      const day = store.today();
      await record({ ...cur, v: visitor(ip, day), status, ms: Date.now() - started,
        ...(tester ? { t: 1 } : {}), ...(isOwner(event.cookies) ? { o: 1 } : {}), ua: uaClass(event.headers['user-agent']) }, started);
    }
  }
}
