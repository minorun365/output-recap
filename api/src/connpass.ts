// 集めた情報を第三者に見せるサービスで使うには、connpass の運営の事前の承諾が要る（README.md「その他」）。
// connpass の公式 API（v2）。登壇は発表イベント、主催は管理イベント、グループはサブドメインで引く。
// 制限は API キー1つにつき6秒に1回（コミュニティプラン）で、全員の呼び出しが同じ順番待ちに並ぶ。
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { YEAR, type Item } from '../../shared.js';
import { UpstreamError, clean, inYear, jstDay } from './sources.js';
import * as store from './store.js';

const BASE = 'https://connpass.com/api/v2';
const UA = `matome-taro/1.0 (+${process.env.SITE_URL ?? ''})`;
export const EVERY_MS = 6500; // 6秒ちょうどだと通信のゆらぎで 429 になりうるので、少し広げる
const COUNT = 100;
const MAX_PAGES = 5;
const MONTHS = Array.from({ length: 12 }, (_, i) => `${YEAR}${String(i + 1).padStart(2, '0')}`).join(',');

/** 順番が回ってくるまで待ちきれない。画面は wait 秒おいて同じ内容を送り直す */
export class QueueError extends Error {
  constructor(readonly wait: number) {
    super('queue');
  }
}
/** キーが無い・止められた。呼ぶ側は Web 検索に切り替える */
export class KeyError extends Error {}

type Raw = { id: number; title?: string; url?: string; started_at?: string | null; open_status?: string };
type Row = { id: number; title: string; url: string; day?: string };
type Page = { rows: Row[]; returned: number; available: number };
export type Deps = {
  key: () => Promise<string>;
  slot: (maxWaitMs: number) => Promise<{ ok: boolean; waitMs: number }>;
  load: (path: string) => Promise<Page | undefined>;
  save: (path: string, page: Page) => Promise<unknown>;
  now: () => number;
  sleep: (ms: number) => Promise<unknown>;
  fetch: typeof fetch;
};

const ssm = new SSMClient({});
let cached: { key?: string; until: number } | undefined;
async function key(): Promise<string> {
  if (!cached || cached.until < Date.now()) {
    let v: string | undefined;
    try {
      v = (
        await ssm.send(new GetParameterCommand({ Name: process.env.CONNPASS_PARAM!, WithDecryption: true }))
      ).Parameter?.Value?.trim();
    } catch (e) {
      if ((e as Error).name !== 'ParameterNotFound') throw e;
    }
    // 差し替えたキーが5分で行き渡るようにする
    cached = { key: v, until: Date.now() + 300_000 };
  }
  if (!cached.key) throw new KeyError('no key');
  return cached.key;
}
const live: Deps = {
  key,
  slot: (max) => store.slot('connpass', EVERY_MS, max),
  load: (path) => store.get<Page>(`connpass#${store.hash(path)}`),
  save: (path, page) => store.put(`connpass#${store.hash(path)}`, page, 3600),
  now: Date.now,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  fetch: (...a) => fetch(...a),
};

async function page(path: string, deadline: number, d: Deps): Promise<Page> {
  // 取れたページは1時間とっておく。順番待ちで送り直されたときに、続きのページから始められる
  const had = await d.load(path);
  if (had) return had;
  const k = await d.key();
  const s = await d.slot(deadline - d.now());
  if (!s.ok) throw new QueueError(Math.ceil(s.waitMs / 1000));
  if (s.waitMs > 0) await d.sleep(s.waitMs);
  let res: Response;
  try {
    res = await d.fetch(`${BASE}${path}`, {
      headers: { 'x-api-key': k, 'user-agent': UA, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    throw new UpstreamError(`connpass ${(e as Error).name}`);
  }
  if (res.status === 401 || res.status === 403) throw new KeyError(`status ${res.status}`);
  // 429 のときに続けて呼ばない（connpass のヘルプの案内）
  if (res.status === 429) throw new QueueError(15);
  if (!res.ok) throw new UpstreamError(`connpass ${res.status}`, res.status);
  const body = (await res.json()) as { results_returned?: number; results_available?: number; events?: Raw[] };
  const events = body.events ?? [];
  const p: Page = {
    returned: Number(body.results_returned) || events.length,
    available: Number(body.results_available) || 0,
    // 説明文・住所・主催者の名前は使わないので、ここで捨てる
    rows: events
      .filter((e) => e.open_status !== 'cancelled')
      .map((e) => ({
        id: Number(e.id),
        title: clean(String(e.title ?? '')),
        url: String(e.url ?? ''),
        day: jstDay(e.started_at ?? undefined),
      })),
  };
  await d.save(path, p);
  return p;
}
async function all(path: string, deadline: number, d: Deps): Promise<Row[]> {
  const rows: Row[] = [];
  for (let i = 0, start = 1; i < MAX_PAGES; i++) {
    const p = await page(`${path}count=${COUNT}&start=${start}`, deadline, d);
    rows.push(...p.rows);
    start += p.returned;
    if (!p.returned || start > p.available) break;
  }
  return rows.filter(
    (r) => inYear(r.day) && r.title && /^https:\/\/([a-z0-9-]+\.)?connpass\.com\/event\/\d+\/$/.test(r.url),
  );
}
const item = (r: Row, roles?: Item['roles']): Item => ({
  id: `connpass:${r.id}`,
  kind: 'event',
  title: r.title,
  url: r.url,
  date: r.day,
  from: 'connpass',
  ...(roles ? { roles } : {}),
});
const sort = (items: Item[]) => items.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')).slice(0, 300);

/** その人が発表したイベント。host のときは管理しているイベントも合わせ、両方に出る回は1件にまとめる */
export async function byPerson(id: string, host: boolean, deadline: number, d: Deps = live): Promise<Item[]> {
  const out = new Map<number, Item>();
  for (const r of await all(`/users/${encodeURIComponent(id)}/presenter_events/?`, deadline, d))
    out.set(r.id, item(r, { talk: true }));
  if (host) {
    for (const r of await all(`/events/?owner_nickname=${encodeURIComponent(id)}&ym=${MONTHS}&order=2&`, deadline, d)) {
      out.set(r.id, item(r, { ...out.get(r.id)?.roles, host: true }));
    }
  }
  return sort([...out.values()]);
}
/** グループのイベント。その人が登壇・主催したかは分からないので、役割は本人が選ぶ */
export async function byGroup(sub: string, deadline: number, d: Deps = live): Promise<Item[]> {
  return sort(
    (await all(`/events/?subdomain=${encodeURIComponent(sub)}&ym=${MONTHS}&order=2&`, deadline, d)).map((r) => item(r)),
  );
}
