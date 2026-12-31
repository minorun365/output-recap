// 媒体ごとの集め方。接続先はここに書いたホストだけで、利用者が入れた URL へは取りに行かない。
import { XMLParser } from 'fast-xml-parser';
import { YEAR, type Item, type SourceId } from '../../shared.js';
import { jstDate } from './time.js';

const UA = `matome-taro/1.0 (+${process.env.SITE_URL ?? ''})`;
const MAX_BYTES = 8_000_000;
const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  processEntities: true,
  htmlEntities: true,
});

export class InputError extends Error {}
export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const HATENA = /^[a-z0-9-]{1,40}\.(hatenablog\.com|hatenablog\.jp|hateblo\.jp|hatenadiary\.com|hatenadiary\.jp)$/;
const GROUP = /^[a-z0-9-]{1,40}$/;
const SITE_HOSTS: Partial<Record<SourceId, string[]>> = {
  qiita: ['qiita.com'],
  zenn: ['zenn.dev'],
  note: ['note.com'],
  speakerdeck: ['speakerdeck.com'],
  docswell: ['www.docswell.com', 'docswell.com'],
  connpass: ['connpass.com'],
};

/** 入力を媒体ごとの形へそろえる。形が違えば InputError */
export function normalize(source: SourceId, raw: string): string {
  let v = (raw ?? '').normalize('NFKC').trim();
  if (source === 'book') {
    v = v
      .replace(/[\p{Cc}"<>\\]/gu, '')
      .replace(/\s+/g, ' ')
      .slice(0, 40);
    if (v.length < 2) throw new InputError('著者名を2文字以上で入れてください。');
    return v;
  }
  // URL を貼られたときは ID の部分だけを取る
  v = v
    .replace(/^https?:\/\//i, '')
    .replace(/^@/, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '');
  if (source === 'hatena') {
    v = v.split('/')[0].toLowerCase();
    if (!HATENA.test(v)) throw new InputError('はてなブログのアドレス（例：example.hatenablog.com）を入れてください。');
    return v;
  }
  if (source === 'group') {
    v = v
      .toLowerCase()
      .replace(/\.connpass\.com.*$/, '')
      .replace(/^connpass\.com\//, '');
    if (!GROUP.test(v)) throw new InputError('グループのURLの先頭の英数字（例：jawsug）を入れてください。');
    return v;
  }
  // URL を貼られたときは、その媒体のホストのときだけ ID の部分を取る（「docswell.com/user/id」「qiita.com/id」）
  const parts = v.split('/').filter(Boolean);
  if (parts.length > 1 && SITE_HOSTS[source]?.includes(parts[0].toLowerCase())) {
    parts.shift();
    if (parts[0] === 'user' && parts.length > 1) parts.shift();
    v = parts[0];
  }
  if (!ID.test(v)) throw new InputError('IDは英数字と - _ で入れてください。');
  return v;
}

async function get(url: string, headers: Record<string, string> = {}, ms = 9000): Promise<string> {
  let res: Response | undefined;
  // 混雑（429・503）のときは少し待って、あと2回まで試す
  for (let i = 0; i < 3; i++) {
    try {
      res = await fetch(url, {
        headers: { 'user-agent': UA, ...headers },
        redirect: 'error',
        signal: AbortSignal.timeout(ms),
      });
    } catch (e) {
      throw new UpstreamError(`fetch failed: ${(e as Error).name}`);
    }
    if (res.status !== 429 && res.status !== 503) break;
    if (i < 2) await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
  }
  if (!res) throw new UpstreamError('fetch failed');
  if (!res.ok) throw new UpstreamError(`status ${res.status}`, res.status);
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) throw new UpstreamError('too large');
  return new TextDecoder().decode(buf);
}

type XmlNode = Record<string, unknown>;
/** 同じ名前の要素は、1つなら値、2つ以上なら配列で返ってくるので、配列にそろえる */
const list = (v: unknown): unknown[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const nodes = (v: unknown) => list(v) as XmlNode[];
const text = (v: unknown): string =>
  (typeof v === 'object' && v !== null
    ? String((v as Record<string, unknown>)['#text'] ?? '')
    : String(v ?? '')
  ).trim();
/** 日付を JST の YYYY-MM-DD にする */
export function jstDay(d: string | undefined): string | undefined {
  if (!d) return undefined;
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return undefined;
  return jstDate(t.getTime());
}
export const inYear = (day?: string) => !!day && day.startsWith(`${YEAR}-`);
const before = (day?: string) => !!day && day < `${YEAR}-01-01`;
export const clean = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 140);

type Raw = { title: string; url: string; day?: string; likes?: number };
function feedEntries(body: string): { entries: Raw[]; next?: string } {
  const doc = xml.parse(body);
  if (doc.feed) {
    const links = nodes(doc.feed.link);
    const next = links.find((l) => l['@rel'] === 'next')?.['@href'] as string | undefined;
    return {
      next,
      entries: nodes(doc.feed.entry).map((e) => ({
        title: clean(text(e.title)),
        url: String(nodes(e.link).find((l) => !l['@rel'] || l['@rel'] === 'alternate')?.['@href'] ?? ''),
        day: jstDay(text(e.published) || text(e.updated)),
      })),
    };
  }
  return {
    entries: nodes(doc.rss?.channel?.item).map((e) => ({
      title: clean(text(e.title)),
      url: text(e.link),
      day: jstDay(text(e.pubDate) || text(e['dc:date'])),
    })),
  };
}
const toItems = (raws: Raw[], kind: Item['kind'], from: string, host: RegExp): Item[] =>
  raws
    .filter((r) => inYear(r.day) && r.title && host.test(r.url))
    .map((r) => ({ id: r.url, kind, title: r.title, url: r.url, date: r.day, from }));

/** ページをめくれるフィードを、今年より前の日付が出るまで読む */
async function paged(urlOf: (page: number) => string, maxPages: number): Promise<Raw[]> {
  const all: Raw[] = [];
  for (let p = 1; p <= maxPages; p++) {
    const { entries } = feedEntries(await get(urlOf(p)));
    all.push(...entries);
    if (!entries.length || entries.some((e) => before(e.day))) break;
  }
  return all;
}

type QiitaItem = { title: string; url: string; created_at: string; likes_count: number };
async function qiita(id: string): Promise<Item[]> {
  const out: Raw[] = [];
  for (let p = 1; p <= 8; p++) {
    const page = JSON.parse(
      await get(`https://qiita.com/api/v2/users/${id}/items?page=${p}&per_page=20`),
    ) as QiitaItem[];
    out.push(
      ...page.map((a) => ({
        title: clean(a.title),
        url: String(a.url),
        day: jstDay(a.created_at),
        likes: Number(a.likes_count) || 0,
      })),
    );
    if (page.length < 20 || page.some((a) => before(jstDay(a.created_at)))) break;
  }
  const likes = new Map(out.map((r) => [r.url, r.likes ?? 0]));
  return toItems(out, 'blog', 'Qiita', /^https:\/\/qiita\.com\//).map((x) => ({ ...x, likes: likes.get(x.url) ?? 0 }));
}

const QIITA_ITEM = /^https:\/\/qiita\.com\/[A-Za-z0-9_-]{1,40}\/items\/([0-9a-f]{20})$/;
/** カードに載せる記事を Qiita で確かめる。画面から来た題といいね数は使わず、Qiita が返す題と数だけを使う */
export async function qiitaTop(url: string): Promise<{ title: string; likes: number; from: string } | undefined> {
  const m = QIITA_ITEM.exec(url);
  if (!m) return undefined;
  const a = JSON.parse(await get(`https://qiita.com/api/v2/items/${m[1]}`)) as Partial<QiitaItem>;
  const title = clean(String(a.title ?? ''));
  const likes = Number(a.likes_count) || 0;
  if (!title || likes < 1 || !inYear(jstDay(a.created_at ?? '')) || a.url !== url) return undefined;
  return { title, likes, from: 'Qiita' };
}
const zenn = async (id: string) =>
  toItems(
    feedEntries(await get(`https://zenn.dev/${id.toLowerCase()}/feed?all=1`)).entries,
    'blog',
    'Zenn',
    /^https:\/\/zenn\.dev\//,
  );
const note = async (id: string) =>
  toItems(feedEntries(await get(`https://note.com/${id}/rss`)).entries, 'blog', 'note', /^https:\/\/note\.com\//);
async function hatena(host: string): Promise<Item[]> {
  const all: Raw[] = [];
  let url: string | undefined = `https://${host}/feed`;
  for (let p = 0; p < 6 && url; p++) {
    const { entries, next }: { entries: Raw[]; next?: string } = feedEntries(await get(url));
    all.push(...entries);
    // 次のページは同じホストの /feed だけをたどる
    url =
      next && new URL(next).host === host && new URL(next).pathname === '/feed' && !entries.some((e) => before(e.day))
        ? next
        : undefined;
  }
  return toItems(all, 'blog', 'はてなブログ', new RegExp(`^https://${host.replace(/\./g, '\\.')}/`));
}
const speakerdeck = async (id: string) =>
  toItems(
    await paged((p) => `https://speakerdeck.com/${id}.atom?page=${p}`, 6),
    'slide',
    'Speaker Deck',
    /^https:\/\/speakerdeck\.com\//,
  );
const docswell = async (id: string) =>
  toItems(
    feedEntries(await get(`https://www.docswell.com/user/${id}/feed`)).entries,
    'slide',
    'Docswell',
    /^https:\/\/www\.docswell\.com\//,
  );

async function book(author: string): Promise<Item[]> {
  // until に年だけを渡すと0件になる。from だけを渡し、今年の分は dc:date で絞る
  const q = new URLSearchParams({ creator: author, from: String(YEAR), cnt: '30' });
  // 国立国会図書館サーチは返事に7秒以上かかることがある。Lambda の30秒に収まる範囲で長く待つ
  const doc = xml.parse(await get(`https://ndlsearch.ndl.go.jp/api/opensearch?${q}`, {}, 24000));
  return nodes(doc.rss?.channel?.item)
    .filter((e) => list(e.category).map(text).includes('図書') && text(e['dc:date']).startsWith(String(YEAR)))
    .map((e) => ({
      id: text(e.link),
      kind: 'book' as const,
      title: clean(text(e['dc:title']) || text(e.title)),
      url: text(e.link),
      from: clean(text(e['dc:publisher'])) || '国立国会図書館サーチ',
    }))
    .filter((b) => b.url.startsWith('https://ndlsearch.ndl.go.jp/'));
}

// connpass の公式 API（connpass.ts）が使えないときの代わり。connpass のサイトへは接続せず、検索エンジンの結果からイベントのページだけを候補にする
export type Search = (query: string) => Promise<{ title: string; url: string; age?: string }[]>;
const EVENT_URL = /^https:\/\/([a-z0-9-]+\.)?connpass\.com\/event\/(\d+)\/?$/;
function events(results: { title: string; url: string; age?: string }[]): Item[] {
  const seen = new Map<string, Item>();
  for (const r of results) {
    const m = EVENT_URL.exec(r.url.replace(/[?#].*$/, ''));
    if (!m) continue;
    const day = jstDay(r.age);
    // 公開日が分かって今年でないものは外す。分からないものは残して本人に選んでもらう
    if (day && !inYear(day) && before(day)) continue;
    const title = clean(r.title.replace(/\s*[-|｜]\s*connpass\s*$/i, ''));
    if (title && !seen.has(m[2]))
      seen.set(m[2], {
        id: `connpass:${m[2]}`,
        kind: 'event',
        title,
        url: `https://${m[1] ?? ''}connpass.com/event/${m[2]}/`,
        date: day,
        from: 'connpass',
      });
  }
  return [...seen.values()];
}
async function connpass(id: string, search: Search): Promise<Item[]> {
  const sets = await Promise.all([`site:connpass.com "${id}"`, `site:connpass.com "${id}" ${YEAR}`].map(search));
  return events(sets.flat());
}
async function group(sub: string, search: Search): Promise<Item[]> {
  const sets = await Promise.all([`site:${sub}.connpass.com ${YEAR}`, `site:${sub}.connpass.com/event`].map(search));
  return events(sets.flat()).filter((e) => e.url.startsWith(`https://${sub}.connpass.com/`));
}

export const usesSearch = (s: SourceId) => s === 'connpass' || s === 'group';

const COLLECTORS: Record<SourceId, (id: string, search: Search) => Promise<Item[]>> = {
  qiita,
  zenn,
  note,
  hatena,
  speakerdeck,
  docswell,
  book,
  connpass,
  group,
};

export async function collect(source: SourceId, id: string, search: Search): Promise<Item[]> {
  const items = await COLLECTORS[source](id, search);
  return items.toSorted((a, b) => (b.date ?? '').localeCompare(a.date ?? '')).slice(0, 300);
}
