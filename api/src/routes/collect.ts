import { SOURCES, type Item, type SourceId } from '../../../shared.js';
import { search } from '../brave.js';
import { KeyError, byGroup, byPerson } from '../connpass.js';
import type { Context, Route } from '../context.js';
import { badInput, json } from '../http.js';
import { limitGlobal, limitPerIp } from '../limits.js';
import { sign } from '../say.js';
import { collect, normalize, usesSearch } from '../sources.js';
import * as store from '../store.js';

// 検索は費用がかかるので1日、フィードは10分使い回す
const SEARCH_TTL = 86_400;
const FEED_TTL = 600;
// connpass の順番を待てる長さ。CloudFront は30秒で打ち切るので、その手前で画面に返して送り直してもらう
const CONNPASS_WAIT_MS = 18_000;
// 1回の収集で行う Web 検索の回数
const SEARCHES = 2;

const isSource = (value: unknown): value is SourceId => SOURCES.some((source) => source.id === value);

async function fromConnpass(ctx: Context, source: 'connpass' | 'group', id: string) {
  const host = source === 'connpass' && ctx.body.host === true;
  const key = `cache#${source}#api${host ? '#host' : ''}#${store.hash(id)}`;
  const saved = await store.get<Item[]>(key);
  if (saved) return { items: saved, cached: true };

  await limitPerIp(ctx, 'connpass');
  const deadline = Date.now() + CONNPASS_WAIT_MS;
  const items = source === 'connpass' ? await byPerson(id, host, deadline) : await byGroup(id, deadline);
  await store.put(key, items, SEARCH_TTL);
  return { items, cached: false };
}

async function fromFeedOrSearch(ctx: Context, source: SourceId, id: string) {
  const key = `cache#${source}#${store.hash(id)}`;
  const saved = await store.get<Item[]>(key);
  if (saved) return { items: saved, cached: true };

  const searching = usesSearch(source);
  if (searching) {
    await limitPerIp(ctx, 'search');
    await limitGlobal('search', SEARCHES);
  }
  const items = await collect(source, id, search);
  if (searching) ctx.event = { e: 'collect', src: source, searches: SEARCHES };
  await store.put(key, items, searching ? SEARCH_TTL : FEED_TTL);
  return { items, cached: false };
}

/** connpass は公式 API で集める。キーが無い・止められたときだけ Web 検索に切り替える */
async function gather(ctx: Context, source: SourceId, id: string) {
  if (source !== 'connpass' && source !== 'group') return { ...(await fromFeedOrSearch(ctx, source, id)), via: 'feed' };
  try {
    return { ...(await fromConnpass(ctx, source, id)), via: 'api' };
  } catch (e) {
    if (!(e instanceof KeyError)) throw e;
    console.log(JSON.stringify({ route: 'collect', source, via: 'search', reason: e.message }));
    return { ...(await fromFeedOrSearch(ctx, source, id)), via: 'search' };
  }
}

export const collectRoutes: Route[] = [
  {
    method: 'POST',
    path: '/api/collect',
    async handle(ctx) {
      const { source } = ctx.body;
      if (!isSource(source)) throw badInput('対応していない媒体です。');
      ctx.event = { e: 'collect', src: source };
      const id = normalize(source, String(ctx.body.id ?? ''));
      await limitPerIp(ctx, 'collect');

      const { items, cached, via } = await gather(ctx, source, id);
      console.log(JSON.stringify({ route: 'collect', source, via, n: items.length, cached }));
      ctx.event = { ...ctx.event, n: items.length, ...(cached ? { cached: 1 } : {}) };
      return json(200, { items: sign(source, items) });
    },
  },
];
