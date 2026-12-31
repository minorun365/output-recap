import { CATEGORY_IDS, type CardExtra, type Counts, type Months } from '../../../shared.js';
import { png } from '../card.js';
import type { Route } from '../context.js';
import { HttpError, badInput, image, json, notFound, redirect } from '../http.js';
import { limitGlobal, limitPerIp } from '../limits.js';
import { resultPage } from '../page.js';
import { says, verified } from '../say.js';
import { qiitaTop } from '../sources.js';
import * as store from '../store.js';

const DAY = 86_400;
const RESULT_TTL = 400 * DAY;
const SITE = process.env.SITE_URL ?? '';
const HANDLE = /^[A-Za-z0-9_]{1,15}$/;

type Card = { c: Counts; handle?: string } & CardExtra;
// word は結果のページに載せる一言。say は件数だけで一言を作っていた頃の保存分にだけ入っていて、カード画像に描く
type Result = Card & { word?: string; say?: string };

const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 999;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function parseCounts(value: unknown): Counts {
  if (!isRecord(value) || !CATEGORY_IDS.every((k) => isCount(value[k]))) throw badInput('件数の形が正しくありません。');
  const { talk, blog, book, host } = value as Counts;
  if (talk + blog + book + host === 0) throw badInput('1件以上を選んでください。');
  return { talk, blog, book, host };
}

function parseHandle(value: unknown): string | undefined {
  if (!value) return undefined;
  const handle = String(value).replace(/^@/, '');
  if (!HANDLE.test(handle)) throw badInput('Xのユーザー名は英数字と _ の15文字までで入れてください。');
  return handle;
}

/** 月ごとの件数。種類ごとに12個の整数だけを受け取る */
function parseMonths(value: unknown): Months | undefined {
  if (!isRecord(value)) return undefined;
  const months: Months = {};
  for (const k of CATEGORY_IDS) {
    const list = value[k];
    if (Array.isArray(list) && list.length === 12 && list.every(isCount)) months[k] = list;
  }
  return Object.keys(months).length ? months : undefined;
}

export const resultRoutes: Route[] = [
  // カード画像の下見を作る。/api/say は、開いたままの古い画面のために残した別名
  {
    method: 'POST',
    path: /^\/api\/(?:cand|say)$/,
    async handle(ctx) {
      ctx.event = { e: 'cand' };
      const counts = parseCounts(ctx.body.counts);
      const handle = parseHandle(ctx.body.handle);
      await limitPerIp(ctx, 'cand');

      // いいね最多の記事は URL だけを受け取り、題といいね数は Qiita に聞き直す。確かめられなければ月ごとの活動を出す
      const { top: url } = ctx.body;
      const top = typeof url === 'string' ? await qiitaTop(url).catch(() => undefined) : undefined;
      const months = parseMonths(ctx.body.months);
      const candId = store.newId(9);
      await store.put(`cand#${candId}`, { c: counts, handle, months, top } satisfies Card, DAY);
      ctx.event = {
        e: 'cand',
        k: counts,
        ...(handle ? { handle: 1 } : {}),
        extra: top ? 'top' : months ? 'months' : undefined,
      };
      return json(200, { candId, says: [] });
    },
  },
  {
    method: 'GET',
    path: /^\/api\/card\/([A-Za-z0-9_-]{6,20})(?:\/[0-2])?\.png$/,
    async handle(ctx) {
      ctx.event = { e: 'card' };
      const card = await store.get<Card>(`cand#${ctx.id}`);
      if (!card) throw notFound();
      return image(await png(card.c, card.handle, undefined, card), 'public, max-age=86400, immutable');
    },
  },
  // 結果のページに載せる一言の候補を作る
  {
    method: 'POST',
    path: '/api/comment',
    async handle(ctx) {
      ctx.event = { e: 'say' };
      const works = verified(ctx.body.items);
      if (!works.length) throw badInput('一言を作る材料がありません。');
      await limitPerIp(ctx, 'say');
      await limitGlobal('say');

      const made = await says(works).catch((e: Error) => {
        console.log(JSON.stringify({ route: 'comment', failed: e.name, detail: String(e.message).slice(0, 300) }));
        return undefined;
      });
      ctx.event = { e: 'say', n: made?.says.length ?? 0, ...made?.usage };
      if (!made?.says.length) throw new HttpError(502, 'upstream', '一言を作れませんでした。');
      const sayId = store.newId(9);
      await store.put(`say#${sayId}`, made.says, DAY);
      return json(200, { sayId, says: made.says });
    },
  },
  {
    method: 'POST',
    path: '/api/result',
    async handle(ctx) {
      ctx.event = { e: 'result' };
      const { candId, sayId, say } = ctx.body;
      const expired = badInput('もう一度「次へ」からやり直してください。');
      const card = await store.get<Card>(`cand#${String(candId ?? '')}`);
      if (!card) throw expired;
      // 一言は、サーバーが作った候補の番号でだけ選べる
      const word = sayId ? (await store.get<string[]>(`say#${String(sayId)}`))?.[Number(say)] : undefined;
      if (sayId && !word) throw expired;
      await limitPerIp(ctx, 'result');

      const id = store.newId(8);
      const { c, handle, months, top } = card;
      await store.put(`result#${id}`, { c, handle, months, top, word } satisfies Result, RESULT_TTL);
      ctx.event = { e: 'result', id, k: c, ...(word ? { word: 1 } : {}), ...(handle ? { handle: 1 } : {}) };
      return json(200, { id, url: `${SITE}/r/${id}` });
    },
  },
  {
    method: 'GET',
    path: /^\/r\/([A-Za-z0-9_-]{6,20})\/?$/,
    async handle(ctx) {
      ctx.event = { e: 'view', id: ctx.id };
      const result = await store.get<Result>(`result#${ctx.id}`);
      if (!result) return redirect('/');
      return {
        statusCode: 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'public, max-age=300',
          'x-content-type-options': 'nosniff',
          'x-robots-tag': 'noindex',
        },
        body: resultPage(SITE, ctx.id, result.c, result.say, result.handle, result.word),
      };
    },
  },
  {
    method: 'GET',
    path: /^\/og\/([A-Za-z0-9_-]{6,20})\.png$/,
    async handle(ctx) {
      ctx.event = { e: 'og', id: ctx.id };
      const result = await store.get<Result>(`result#${ctx.id}`);
      if (!result) throw notFound();
      return image(await png(result.c, result.handle, result.say, result), 'public, max-age=31536000, immutable');
    },
  },
];
