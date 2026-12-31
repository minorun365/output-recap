import type { LambdaFunctionURLEvent } from 'aws-lambda';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SITE = 'https://app.example.com';
const { rows, rates, events } = vi.hoisted(() => {
  process.env.SITE_URL = 'https://app.example.com';
  return {
    rows: new Map<string, unknown>(),
    rates: new Map<string, number>(),
    events: [] as Record<string, unknown>[],
  };
});

vi.mock('../api/src/store', async (original) => ({
  ...(await original<typeof import('../api/src/store')>()),
  get: async (key: string) => rows.get(key),
  put: async (key: string, value: unknown, _ttl: number, onlyNew = false) => {
    if (onlyNew && rows.has(key)) return false;
    rows.set(key, value);
    return true;
  },
  del: async (key: string) => rows.delete(key),
  allow: async (key: string, limit: number, _window: number, by = 1) => {
    rates.set(key, (rates.get(key) ?? 0) + by);
    return rates.get(key)! <= limit;
  },
}));
vi.mock('../api/src/events', async (original) => ({
  ...(await original<typeof import('../api/src/events')>()),
  record: async (event: Record<string, unknown>) => void events.push(event),
}));
vi.mock('../api/src/card', () => ({ png: async () => Buffer.from('png') }));
vi.mock('../api/src/llm', () => ({
  generate: async () => ({
    text: '["逆引きのDNSだけで記事1本いけるんですか！","社内Wikiの移行、最後どうなったのか気になります"]',
    usage: { tin: 10, tout: 5, via: 'api' },
  }),
}));

const { handler } = await import('../api/src/handler');
const { sign } = await import('../api/src/say');

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const event = {
    rawPath: path,
    headers: { origin: SITE, 'cloudfront-viewer-address': '192.0.2.1:50000', ...headers },
    requestContext: { http: { method, sourceIp: '192.0.2.1' } },
    body: typeof body === 'string' ? body : JSON.stringify(body ?? {}),
    isBase64Encoded: false,
  } as unknown as LambdaFunctionURLEvent;
  const res = await handler(event);
  const isJson = String(res.headers?.['content-type']).startsWith('application/json');
  return {
    status: res.statusCode,
    headers: res.headers,
    body: res.body ?? '',
    json: isJson ? JSON.parse(res.body!) : undefined,
  };
}
const post = (path: string, body?: unknown, headers?: Record<string, string>) => call('POST', path, body, headers);
const COUNTS = { talk: 2, blog: 3, book: 0, host: 0 };

beforeEach(() => {
  rows.clear();
  rates.clear();
  events.length = 0;
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

describe('受け付け', () => {
  it('よその画面からの送信と、JSON でない本文を断る', async () => {
    expect((await post('/api/cand', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await post('/api/cand', '{')).json.error).toBe('bad_input');
    expect((await post('/api/cand', 'x'.repeat(300_001))).status).toBe(413);
  });
  it('知らない道は 404 で返し、利用の記録に残さない', async () => {
    expect((await call('GET', '/api/unknown')).status).toBe(404);
    expect(events).toEqual([]);
  });
});

describe('媒体から集める', () => {
  it('とってある結果を、署名を付けて返す', async () => {
    const { hash } = await import('../api/src/store');
    const item = { id: 'a', kind: 'blog', title: '題', url: 'https://qiita.com/a', from: 'Qiita' };
    rows.set(`cache#qiita#${hash('someone')}`, [item]);
    const res = await post('/api/collect', { source: 'qiita', id: '@someone' });
    expect(res.json.items).toEqual([{ ...item, sig: expect.any(String) }]);
    expect(events[0]).toMatchObject({ e: 'collect', src: 'qiita', n: 1, cached: 1, status: 200 });
  });
  it('connpass は公式 API の結果の使い回しを先に見る', async () => {
    const { hash } = await import('../api/src/store');
    rows.set(`cache#connpass#api#host#${hash('someone')}`, []);
    expect((await post('/api/collect', { source: 'connpass', id: 'someone', host: true })).json).toEqual({ items: [] });
    expect(events[0]).toMatchObject({ e: 'collect', src: 'connpass', n: 0, cached: 1 });
  });
  it('知らない媒体と、形の違う ID を断る', async () => {
    expect((await post('/api/collect', { source: 'other', id: 'a' })).status).toBe(400);
    expect((await post('/api/collect', { source: 'qiita', id: 'あ' })).status).toBe(400);
    expect(events).toEqual([expect.objectContaining({ e: 'collect', src: 'qiita', code: 'bad_input', status: 400 })]);
  });
});

describe('カードと結果のページ', () => {
  const candidate = async (extra = {}) =>
    (await post('/api/cand', { counts: COUNTS, handle: '@me_1', ...extra })).json.candId as string;

  it('下見から結果のページまで進み、選んだ一言を載せる', async () => {
    const candId = await candidate({ months: { blog: Array(12).fill(1), talk: [1] } });
    expect(rows.get(`cand#${candId}`)).toMatchObject({
      c: COUNTS,
      handle: 'me_1',
      months: { blog: Array(12).fill(1) },
    });
    expect((await call('GET', `/api/card/${candId}.png`)).headers?.['content-type']).toBe('image/png');

    const [item] = sign('qiita', [
      { id: 'a', kind: 'blog', title: '題', url: 'https://qiita.com/a', date: '2026-04-01', from: 'Qiita' },
    ]);
    const say = (
      await post('/api/comment', { items: [{ src: 'qiita', title: item.title, date: item.date, sig: item.sig }] })
    ).json;
    expect(say.says).toHaveLength(2);
    const { id, url } = (await post('/api/result', { candId, sayId: say.sayId, say: 1 })).json;
    expect(url).toBe(`${SITE}/r/${id}`);

    const page = await call('GET', `/r/${id}`);
    expect(page.body).toContain('社内Wikiの移行、最後どうなったのか気になります');
    expect(page.body).toContain('@me_1 さんの');
    expect((await call('GET', `/og/${id}.png`)).headers?.['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(events.map((x) => x.e)).toEqual(['cand', 'card', 'say', 'result', 'view', 'og']);
    expect(events[2]).toMatchObject({ n: 2, tin: 10, tout: 5, via: 'api' });
    expect(events[3]).toMatchObject({ id, k: COUNTS, word: 1, handle: 1 });
  });
  it('0件・数でない件数・長すぎる名前を断る', async () => {
    const zero = { talk: 0, blog: 0, book: 0, host: 0 };
    for (const body of [
      { counts: zero },
      { counts: { ...COUNTS, talk: 1000 } },
      { counts: null },
      { counts: COUNTS, handle: 'a'.repeat(16) },
    ])
      expect((await post('/api/cand', body)).status).toBe(400);
  });
  it('候補に無い一言と、署名の無い材料を断る', async () => {
    const candId = await candidate();
    expect((await post('/api/result', { candId, sayId: 'none', say: 0 })).status).toBe(400);
    expect((await post('/api/result', { candId: 'none' })).status).toBe(400);
    expect((await post('/api/comment', { items: [{ src: 'qiita', title: '題', date: '', sig: 'x' }] })).status).toBe(
      400,
    );
  });
  it('無い結果のページは最初の画面へ送り、無い画像は 404 にする', async () => {
    expect(await call('GET', '/r/abcdefgh')).toMatchObject({ status: 302, headers: { location: '/' } });
    expect((await call('GET', '/og/abcdefgh.png')).status).toBe(404);
    expect((await call('GET', '/api/card/abcdefgh.png')).status).toBe(404);
  });
  it('1日の回数の上限を超えると 429 で断る', async () => {
    let last = await post('/api/cand', { counts: COUNTS });
    for (let i = 0; i < 1000 && last.status === 200; i++) last = await post('/api/cand', { counts: COUNTS });
    expect(last.json.error).toBe('per_ip');
    expect(events.at(-1)).toMatchObject({ e: 'cand', code: 'per_ip', status: 429 });
  });
});

describe('続きを別の端末で開く', () => {
  it('合言葉は1回だけ使える', async () => {
    const { code } = (await post('/api/handoff', { state: { v: 1 } })).json;
    expect(code).toMatch(/^\d{6}$/);
    expect((await post('/api/handoff/claim', { code })).json).toEqual({ state: { v: 1 } });
    expect((await post('/api/handoff/claim', { code })).status).toBe(404);
    expect((await post('/api/handoff/claim', { code: '12' })).status).toBe(400);
  });
  it('大きすぎる内容は預からない', async () => {
    expect((await post('/api/handoff', { state: 'x'.repeat(250_001) })).status).toBe(400);
  });
  it('Google ログインの設定が無ければ 503 を返す', async () => {
    expect((await post('/api/login/url', {})).json.error).toBe('off');
    expect((await post('/api/keep', {})).json.error).toBe('off');
    expect(events.map((x) => x.e)).toEqual(['login', 'keep']);
  });
});
