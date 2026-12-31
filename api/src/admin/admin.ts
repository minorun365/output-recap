// 監視ダッシュボード（/admin/）。CloudFront の /admin* がこの関数 URL へ中継する。
// ログインは ADMIN_POOL_ID に渡した管理者用の Cognito ユーザープールを使い、アプリクライアント matome-taro-admin で入る。
// ページ側でも id_token のメールアドレスを ADMIN_EMAIL と照合し、署名つきの cookie（7日・HttpOnly・Path=/admin）を置く。
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { LambdaFunctionURLEvent, LambdaFunctionURLResult } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { BatchGetCommand, DynamoDBDocumentClient, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { CognitoIdentityProviderClient, ListUserPoolClientsCommand } from '@aws-sdk/client-cognito-identity-provider';
import { OWNER_COOKIE, isOwner, ownerToken } from '../events.js';
import { AUDIENCES, PERIODS, days, pick, range, summarize, type Audience, type Period, type Report, type Row } from './report.js';
import { PRICE, YEN, price, total, usage, type Cost } from './cost.js';
import { bar, bars, chart, esc, folds, message, nums, pair, section, settings, shell, table, yenText, type Cell, type Fold } from './ui.js';

const SALT = process.env.HASH_SALT ?? '';
const BASE = `${process.env.SITE_URL ?? ''}/admin/`;
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL ?? '').toLowerCase();
const POOL = process.env.ADMIN_POOL_ID ?? '';
const POOL_REGION = POOL.split('_')[0];
const AUTH = process.env.ADMIN_AUTH_DOMAIN ?? '';
const CLIENT_NAME = 'matome-taro-admin';
const EVENTS = process.env.EVENTS_TABLE ?? '';
const MAIN = process.env.TABLE ?? '';
// 計測を始めた日（これより前の記録は無い）
const SINCE = process.env.MEASURE_SINCE ?? '2026-12-21';
const SESSION_DAYS = 7;

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const KEY = createHash('sha256').update(`${SALT}:admin-session`).digest();
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const sign = (p: object) => { const body = b64(JSON.stringify(p)); return `${body}.${createHmac('sha256', KEY).update(body).digest('base64url')}`; };
function verify(v: string | undefined): Record<string, any> | undefined {
  const [body, sig] = (v ?? '').split('.');
  if (!body || !sig || SALT.length < 16) return undefined;
  const want = Buffer.from(createHmac('sha256', KEY).update(body).digest('base64url')), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return undefined;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.exp > Date.now() / 1000 ? p : undefined; } catch { return undefined; }
}
const cookieOf = (e: LambdaFunctionURLEvent, name: string) => (e.cookies ?? []).map((c) => c.trim()).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
const setCookie = (name: string, value: string, maxAge: number, path = '/admin') => `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
const redirect = (location: string, cookies: string[] = []): LambdaFunctionURLResult => ({ statusCode: 302, headers: { location, 'cache-control': 'no-store' }, cookies, body: '' });
const page = (body: string, status = 200): LambdaFunctionURLResult => ({ statusCode: status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }, body });

let clientId: string | undefined;
async function client(): Promise<string> {
  if (clientId) return clientId;
  const r = await new CognitoIdentityProviderClient({ region: POOL_REGION }).send(new ListUserPoolClientsCommand({ UserPoolId: POOL, MaxResults: 60 }));
  const id = r.UserPoolClients?.find((c) => c.ClientName === CLIENT_NAME)?.ClientId;
  if (!id) throw new Error('admin client not found');
  return (clientId = id);
}

async function login(): Promise<LambdaFunctionURLResult> {
  const state = b64(randomBytes(24)), verifier = b64(randomBytes(48));
  const challenge = b64(createHash('sha256').update(verifier).digest());
  const q = new URLSearchParams({ response_type: 'code', client_id: await client(), redirect_uri: `${BASE}callback`, scope: 'openid email',
    state, code_challenge: challenge, code_challenge_method: 'S256', lang: 'ja' });
  return redirect(`${AUTH}/oauth2/authorize?${q}`, [setCookie('mt_login', sign({ state, verifier, exp: Date.now() / 1000 + 600 }), 600)]);
}
async function callback(e: LambdaFunctionURLEvent): Promise<LambdaFunctionURLResult> {
  const q = e.queryStringParameters ?? {};
  const pending = verify(cookieOf(e, 'mt_login'));
  if (!pending || !q.code || q.state !== pending.state) return page(shell(NAME, message('ログインをやり直してください。', '/admin/login', 'ログイン')), 400);
  const res = await fetch(`${AUTH}/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: await client(), code: q.code, redirect_uri: `${BASE}callback`, code_verifier: pending.verifier }) });
  if (!res.ok) return page(shell(NAME, message('ログインをやり直してください。', '/admin/login', 'ログイン')), 400);
  // トークンは Cognito から TLS で直接受け取ったものなので、中身を読んで照合する
  const t = (await res.json()) as { id_token?: string };
  let c: Record<string, any> = {};
  try { c = JSON.parse(Buffer.from(String(t.id_token).split('.')[1], 'base64url').toString()); } catch { /* 下で断る */ }
  if (c.iss !== `https://cognito-idp.${POOL_REGION}.amazonaws.com/${POOL}` || c.aud !== (await client()) || !c.email_verified || String(c.email ?? '').toLowerCase() !== ADMIN_EMAIL) {
    console.log(JSON.stringify({ login: 'denied' }));
    return page(shell(NAME, message('このページを見られるのは管理者だけです。', '/admin/logout', 'ログアウト')), 403);
  }
  console.log(JSON.stringify({ login: 'ok' }));
  return redirect(BASE, [setCookie('mt_admin', sign({ ok: 1, exp: Date.now() / 1000 + SESSION_DAYS * 86400 }), SESSION_DAYS * 86400), setCookie('mt_login', '', 0)]);
}

// ---- データ --------------------------------------------------------------------
const jstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
async function rowsOf(day: string): Promise<Row[]> {
  const out: Row[] = [];
  let start: Record<string, any> | undefined;
  do {
    const r = await ddb.send(new QueryCommand({ TableName: EVENTS, KeyConditionExpression: 'd = :d', ExpressionAttributeValues: { ':d': day }, ExclusiveStartKey: start }));
    out.push(...((r.Items ?? []) as Row[]));
    start = r.LastEvaluatedKey;
  } while (start);
  return out;
}
async function load(list: string[]): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; i < list.length; i += 10) out.push(...(await Promise.all(list.slice(i, i + 10).map(rowsOf))).flat());
  return out;
}
/** 結果の番号から、カードに入れたXの名前を引く（結果のページに公開している値） */
async function handles(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const keys = [...new Set(ids.filter(Boolean))].slice(0, 100).map((id) => ({ pk: `result#${id}` }));
  if (!keys.length) return out;
  const r = await ddb.send(new BatchGetCommand({ RequestItems: { [MAIN]: { Keys: keys, ProjectionExpression: 'pk, v.handle' } } }));
  for (const it of r.Responses?.[MAIN] ?? []) if (it.v?.handle) out[String(it.pk).slice(7)] = it.v.handle;
  return out;
}
const startOf = (d: string) => new Date(`${d}T00:00:00+09:00`);

type View = { p: Period; d: string; u: Audience; label: string; list: string[]; prev?: string; next?: string; report: Report; all: Report;
  cost: Cost; hours: number; pace: number; names: Record<string, string>; owner: boolean; since: string };

async function view(e: LambdaFunctionURLEvent): Promise<View> {
  const q = e.queryStringParameters ?? {};
  const today = jstToday();
  const p = (PERIODS.some(([k]) => k === q.p) ? q.p : 'day') as Period;
  const u = (AUDIENCES.some(([k]) => k === q.u) ? q.u : 'general') as Audience;
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(q.d ?? '') && q.d! <= today ? (q.d! < SINCE ? SINCE : q.d!) : today;
  const r = range(p, anchor, today, SINCE);
  const list = days(r.from, r.to);
  // 月額のペースは、表示の期間にかかわらず直近7日（計測を始めて7日たつまでは始めた日から）で出す
  const paceDays = days(days(SINCE, today).length > 7 ? new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86400_000).toISOString().slice(0, 10) : SINCE, today);
  const need = [...new Set([...list, ...paceDays])];
  const all = await load(need);
  const inList = all.filter((x) => list.includes(x.d));
  const now = new Date();
  const end = startOf(r.to).getTime() + 86400_000 > now.getTime() ? now : new Date(startOf(r.to).getTime() + 86400_000);
  const start = startOf(r.from);
  const paceStart = startOf(paceDays[0]);
  const [u1, u2] = await Promise.all([usage(start, end), usage(paceStart, now)]);
  const hours = Math.max(0, (end.getTime() - start.getTime()) / 3600_000);
  const searches = (rows: Row[]) => rows.reduce((a, x) => a + (x.searches ?? 0), 0);
  const tokens = (rows: Row[]) => ({ tin: rows.reduce((a, x) => a + (x.tin ?? 0), 0), tout: rows.reduce((a, x) => a + (x.tout ?? 0), 0) });
  const recent = all.filter((x) => paceDays.includes(x.d));
  const cost = price(u1, searches(inList), hours, tokens(inList));
  const paceHours = (now.getTime() - paceStart.getTime()) / 3600_000;
  const pace = paceHours > 0 ? (total(price(u2, searches(recent), paceHours, tokens(recent))) / paceHours) * 24 * 30 : 0;
  const report = summarize(pick(inList, u), p === 'day' ? 'hour' : 'day');
  return { p, d: anchor, u, label: label(p, r.from, r.to), list, prev: r.prev, next: r.next, report, all: summarize(inList, 'day'), cost, hours, pace,
    names: await handles(report.recent.map((x) => x.id)), owner: isOwner(e.cookies), since: SINCE };
}

// ---- 画面 --------------------------------------------------------------------
const W = ['日', '月', '火', '水', '木', '金', '土'];
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}（${W[new Date(`${d}T00:00:00Z`).getUTCDay()]}）`;
function label(p: Period, from: string, to: string): string {
  if (p === 'day') return md(from);
  if (p === 'month') return `${from.slice(0, 4)}年${Number(from.slice(5, 7))}月`;
  return `${md(from)}〜${md(to)}`;
}
const yen = (n: number) => yenText(n * YEN);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '−');
const SRC: Record<string, string> = { qiita: 'Qiita', zenn: 'Zenn', note: 'note', hatena: 'はてなブログ', speakerdeck: 'Speaker Deck', docswell: 'Docswell', connpass: 'connpass', group: 'connpassグループ', book: '書籍' };
const EV: Record<string, string> = { collect: '媒体から集める', cand: 'カードの下見', say: '一言を作る', card: 'カード画像', result: 'Xに投稿', view: '結果のページ', og: '結果のカード画像', handoff: '合言葉を作る', claim: '合言葉で開く', login: 'Googleログイン', keep: 'Googleに保存・読み出し' };

const CODE: Record<string, string> = { per_ip: '回線ごとの上限', busy: '混雑の上限', no_user: 'IDが見つからない', upstream: '媒体側の失敗' };
const NAME = 'アウトプットまとめ太郎';
const WORD: Record<Period, string> = { day: 'この日', week: 'この週', month: 'この月', all: '全期間' };

function html(v: View): string {
  const link = (o: Partial<{ p: Period; d: string; u: Audience }>) => `?${new URLSearchParams({ p: o.p ?? v.p, d: o.d ?? v.d, u: o.u ?? v.u })}`;
  const move = (d?: string) => (d && v.p !== 'all' ? link({ d }) : undefined);
  const r = v.report, c = v.cost, sumCost = total(c), byHour = v.p === 'day', by = byHour ? '1時間ごと' : '1日ごと', at = byHour ? '時台' : '日';
  const when = (k: string) => (byHour ? `${Number(k.slice(-2))}時台` : md(k));
  const sec = (ms: number) => `${(ms / 1000).toFixed(1)}秒`;
  const big = (n: number): [string, string] => { const s = yen(n); return s.endsWith('未満') ? [s, ''] : [s.slice(0, -1), '円']; };
  const failed = (n: number): Cell => (n ? { ng: n } : n);
  const controls = bar(PERIODS.map(([k, l]) => ({ label: l, href: link({ p: k }), on: k === v.p })), v.label, move(v.prev), move(v.next),
    AUDIENCES.map(([k, l]) => ({ label: l, href: link({ u: k }), on: k === v.u })));
  const none = '−';
  const errorTable = table(['操作', '理由', '状態', '回数'], r.errors.map((e) => [EV[e.e] ?? e.e, CODE[e.code] ?? e.code, e.status, e.n]));
  const speed = Object.entries(r.ms);
  const costs: [string, number][] = [['WAF', c.waf], [`Web検索 Brave ${v.all.searches}回`, c.brave], [`一言 Claude ${v.all.say.calls}回`, c.claude], ['Lambda', c.lambda], ['CloudFront', c.cloudfront], ['DynamoDB', c.dynamodb]];
  const list: Fold[] = [
    ['最近の結果', `${r.recent.length}件`, table(['時刻', 'Xの名前', '登壇', 'ブログ', '書籍', '主催', ''], r.recent.map((x) => [`${byHour ? '' : `${md(x.at.slice(0, 10))} `}${x.at.slice(11)}`,
      v.names[x.id] ? `@${v.names[x.id]}` : none, x.k.talk, x.k.blog, x.k.book, x.k.host, { html: `<a href="/r/${esc(x.id)}" target="_blank" rel="noopener">開く</a>` }]))],
    ['作られた結果', `${r.results.count}件、閲覧 ${r.views.people}回`, table([], [['結果のページの閲覧', `${r.views.people}回`], ['件数の合計の中央値', `${r.results.medianTotal}件`],
      ...([['登壇', 'talk'], ['ブログ', 'blog'], ['書籍', 'book'], ['イベント主催', 'host']] as const).map(([l, k]): Cell[] => [`${l}の合計`, `${r.results.sum[k]}件`]),
      ...[1, 2, 3, 4].map((n): Cell[] => [`${n}種類が載ったカード`, `${r.results.kinds[n] ?? 0}件`]), ['Xの名前を入れた', pct(r.results.withHandle, r.results.count)], ['一言を載せた', pct(r.results.withWord, r.results.count)],
      ['一言を作った', `${r.say.calls}回（失敗 ${r.say.failed}、Bedrock ${r.say.bedrock}）`],
      ['下見で右の面に「いいね最多」', `${r.results.extra.top}回`], ['下見で右の面に「月ごと」', `${r.results.extra.months}回`]])],
    [`${by}の数`, `${r.buckets.length}${byHour ? '時間' : '日'}分の記録`, table([at, '利用者', '集める', '下見', '投稿', '閲覧'], r.buckets.map((b) => [when(b.key), b.users, b.collect, b.cand, b.result, b.view]))],
    ['費用の内訳', costs.filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([l, n]) => `${l.split(' ')[0]} ${yen(n)}`).join('、') || '0円', table([], costs.map(([l, n]) => [l, yen(n)]), ['合計', yen(sumCost)]),
      `すべての利用の費用です。使用量×定価の概算で、無料枠は引かず、ログ・S3・Cognito は含みません。月額の予測は直近7日の平均×30日、1ドル${YEN}円で計算しています。`],
    ['媒体の候補と使い回し', `Web検索 ${r.searches}回`, table(['媒体', '候補', '使い回し'], r.sources.map((s) => [SRC[s.src] ?? s.src, s.items, s.cached])),
      'connpass は公式APIで集め、APIキーが使えないときだけ1回の取得で2回検索します。'],
    ['かかった時間', speed[0] ? `${EV[speed[0][0]] ?? speed[0][0]} ${sec(speed[0][1].p50)}` : none, table(['操作', '回数', '中央値', '遅い1割'], speed.map(([k, x]) => [EV[k] ?? k, x.n, sec(x.p50), sec(x.p90)])), '使い回した分は除いています。'],
    ['ほかの機能', `別の端末へ ${r.handoff.made}回`, table([], [['合言葉を作った', `${r.handoff.made}回`], ['合言葉で開いた', `${r.handoff.claimed}回`], ['Googleに保存', `${r.google.saved}回`], ['Googleから読み出し', `${r.google.loaded}回`],
      ['結果のカード画像の描画', `${r.views.og}回`], ['Xのクローラー', `${r.views.x}回`], ['ほかのクローラー', `${r.views.bot}回`]])],
  ];
  if (!r.errors.length) list.push(['エラー', 'ありません', errorTable]);
  return shell(NAME, `${controls}${nums([['利用者', String(r.users), '人'], ['Xに投稿', String(r.results.count), '件'], [`${WORD[v.p]}の費用`, ...big(sumCost)], ['月額の予測', ...big(v.pace)]])}
${section(`${by}の利用者`, chart(byHour, v.list, r.buckets.map((b) => ({ key: b.key, n: b.users })), '人'))}
${r.errors.length ? section('エラー', errorTable) : ''}
${pair(section('どこまで進んだか', bars([['媒体から集めた', r.funnel.collect], ['数を手で入れた', r.funnel.manual], ['カードの下見', r.funnel.cand], ['Xに投稿', r.funnel.result]], '人')),
    section('媒体ごと', table(['媒体', '回数', '見つかった', '失敗'], r.sources.map((s) => [SRC[s.src] ?? s.src, s.calls, s.found, failed(s.failed)]))))}
${folds(list)}
<p class="note">計測は ${md(v.since)}から。費用はすべての利用、ほかの数字は「${esc(AUDIENCES.find(([k]) => k === v.u)![1])}」の利用です。人数は回線ごとに1日単位で数えます。</p>`, settings(v.owner));
}

export async function handler(e: LambdaFunctionURLEvent): Promise<LambdaFunctionURLResult> {
  // 画面のリンクは /admin/ から始まる絶対パスで書く。末尾の / が無い /admin で開かれたら /admin/ へ送り直す
  if (e.rawPath === '/admin') return redirect(BASE);
  const path = e.rawPath.replace(/^\/admin/, '') || '/';
  try {
    // 関数 URL は CloudFront の署名付きの呼び出しだけを受ける（app-stack.ts）
    if (path === '/login') return await login();
    if (path === '/callback') return await callback(e);
    if (path === '/logout') {
      const q = new URLSearchParams({ client_id: await client(), logout_uri: BASE });
      return redirect(`${AUTH}/logout?${q}`, [setCookie('mt_admin', '', 0)]);
    }
    if (!verify(cookieOf(e, 'mt_admin'))) return page(shell(NAME, message('ログインしてください。', '/admin/login', 'ログイン')), 401);
    if (path === '/owner') {
      const off = e.queryStringParameters?.off;
      return redirect(BASE, [setCookie(OWNER_COOKIE, off ? '' : ownerToken(), off ? 0 : 400 * 86400, '/')]);
    }
    if (path !== '/') return redirect(BASE);
    const v = await view(e);
    if (e.queryStringParameters?.format === 'json') {
      return { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
        body: JSON.stringify({ period: v.p, day: v.d, audience: v.u, label: v.label, since: v.since, cost_usd: v.cost, total_usd: total(v.cost), pace_usd: v.pace, yen_per_usd: YEN, prices: PRICE, report: v.report }) };
    }
    return page(html(v));
  } catch (err) {
    console.log(JSON.stringify({ admin: 'error', path, detail: `${(err as Error).name}: ${String((err as Error).message).slice(0, 300)}` }));
    return page(shell(NAME, message('うまく読めませんでした。少し待ってから開き直してください。', BASE, '開き直す')), 500);
  }
}
