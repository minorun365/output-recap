// 利用の記録（監視ダッシュボードの元）。1回の呼び出しごとに1行を、日付ごとの区画へ400日だけ置く。
// 残すのは操作の種類・媒体・件数・結果の番号・かかった時間だけ。媒体の ID、IP、Xのユーザー名は残さない。
// 人数は「その日の回線」を数える v（IP のハッシュに日付を混ぜて作り直した値）で数えるので、日をまたいで同じ人を追えない。
import { createHash, createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { jstIso } from './time.js';

const TABLE = process.env.EVENTS_TABLE ?? '';
const KEEP_DAYS = 400;
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });

export type Ev = {
  e: string;
  v?: string;
  t?: 1;
  o?: 1;
  ms?: number;
  status?: number;
  code?: string;
  ua?: 'x' | 'bot';
  src?: string;
  n?: number;
  cached?: 1;
  searches?: number;
  k?: { talk: number; blog: number; book: number; host: number };
  handle?: 1;
  extra?: 'top' | 'months';
  id?: string;
  ok?: 1;
  save?: 1;
  word?: 1;
  tin?: number;
  tout?: number;
  via?: 'api' | 'bedrock';
};

/** JST の日付と時刻。区画の鍵（d）と並びの鍵（s）に使う */
export function stamp(ms = Date.now()) {
  const iso = jstIso(ms);
  return { d: iso.slice(0, 10), s: `${iso.slice(11, 23)}#${randomBytes(3).toString('hex')}` };
}
/** その日だけ使える回線の印。ip はすでにハッシュにした値を受け取る */
export const visitor = (ipHash: string, day: string) =>
  createHash('sha256').update(`${day}:${ipHash}`).digest('hex').slice(0, 12);

/** User-Agent は残さず、Xのクローラーか、それ以外のクローラーかだけを見る */
export function uaClass(ua: string | undefined): Ev['ua'] {
  if (!ua) return undefined;
  if (/Twitterbot/i.test(ua)) return 'x';
  if (/bot|crawler|spider|slurp|facebookexternalhit|embedly|preview|curl|python|wget/i.test(ua)) return 'bot';
  return undefined;
}

export async function record(ev: Ev, ms = Date.now()): Promise<void> {
  if (!TABLE) return;
  const { d, s } = stamp(ms);
  try {
    await ddb.send(
      new PutCommand({ TableName: TABLE, Item: { d, s, ...ev, ttl: Math.floor(ms / 1000) + KEEP_DAYS * 86400 } }),
    );
  } catch (e) {
    // 記録できなくても利用者の操作は止めない
    console.log(JSON.stringify({ events: 'put_failed', name: (e as Error).name }));
  }
}

// ---- 本人の印 ----------------------------------------------------------------
// 監視ダッシュボードの「この端末を本人として記録」で置く cookie。持っている端末からの操作は本人の利用として分けて数える。
// 署名の鍵は HASH_SALT から作る（リポジトリにも画面にも入らない）
export const OWNER_COOKIE = 'mt_owner';
const ownerKey = (salt: string) => createHash('sha256').update(`${salt}:owner-mark`).digest();
export function ownerToken(salt = process.env.HASH_SALT ?? ''): string {
  const body = Buffer.from(JSON.stringify({ k: 'owner', at: Date.now() })).toString('base64url');
  return `${body}.${createHmac('sha256', ownerKey(salt)).update(body).digest('base64url')}`;
}
export function isOwner(cookies: string[] | undefined, salt = process.env.HASH_SALT ?? ''): boolean {
  if (salt.length < 16) return false;
  const raw = (cookies ?? [])
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${OWNER_COOKIE}=`))
    ?.slice(OWNER_COOKIE.length + 1);
  if (!raw) return false;
  const [body, sig] = raw.split('.');
  if (!body || !sig) return false;
  const want = Buffer.from(createHmac('sha256', ownerKey(salt)).update(body).digest('base64url'));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
