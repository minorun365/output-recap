// DynamoDB の1つの表に、期限つきで置く。媒体の ID は取得の使い回しの鍵にだけ使い、ハッシュにして持つ。
import { createHash, randomInt, randomBytes } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { jstDate } from './time.js';

const TABLE = process.env.TABLE ?? '';
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const DAY_SEC = 86_400;
const now = () => Math.floor(Date.now() / 1000);
export const hash = (s: string) =>
  createHash('sha256')
    .update(`${process.env.HASH_SALT ?? ''}:${s}`)
    .digest('hex')
    .slice(0, 24);
export const newId = (bytes = 8) => randomBytes(bytes).toString('base64url');
/** JST の日付。1日の上限の鍵に使う */
export const today = () => jstDate();

export async function get<T>(pk: string): Promise<T | undefined> {
  const r = await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk } }));
  return r.Item && r.Item.ttl > now() ? (r.Item.v as T) : undefined;
}
export async function put(pk: string, v: unknown, ttlSec: number, onlyNew = false): Promise<boolean> {
  try {
    await ddb.send(
      new PutCommand({
        TableName: TABLE,
        Item: { pk, v, ttl: now() + ttlSec },
        ...(onlyNew
          ? {
              ConditionExpression: 'attribute_not_exists(pk) OR #t < :now',
              ExpressionAttributeNames: { '#t': 'ttl' },
              ExpressionAttributeValues: { ':now': now() },
            }
          : {}),
      }),
    );
    return true;
  } catch (e) {
    if ((e as Error).name === 'ConditionalCheckFailedException') return false;
    throw e;
  }
}
export const del = (pk: string) => ddb.send(new DeleteCommand({ TableName: TABLE, Key: { pk } }));

/** 回数を1つ足し、上限を超えていれば false。数えるだけで、誰の入力かは残さない */
export async function allow(key: string, limit: number, windowSec: number, by = 1): Promise<boolean> {
  const bucket = Math.floor(now() / windowSec);
  const r = await ddb.send(
    new UpdateCommand({
      TableName: TABLE,
      Key: { pk: `rate#${key}#${bucket}` },
      UpdateExpression: 'ADD n :by SET #t = :ttl',
      ExpressionAttributeNames: { '#t': 'ttl' },
      ExpressionAttributeValues: { ':by': by, ':ttl': (bucket + 2) * windowSec },
      ReturnValues: 'UPDATED_NEW',
    }),
  );
  return Number(r.Attributes?.n ?? 0) <= limit;
}
/** 全員で共有する順番待ち。次に呼んでよい時刻を1つ取り、そこまでの待ち時間を返す。maxWaitMs より先になるなら取らない */
export async function slot(name: string, everyMs: number, maxWaitMs: number): Promise<{ ok: boolean; waitMs: number }> {
  const pk = `slot#${name}`;
  for (let i = 0; i < 10; i++) {
    const r = await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk }, ConsistentRead: true }));
    const prev = r.Item?.at as number | undefined;
    const t = Date.now();
    const at = Math.max(t, prev ?? 0);
    if (at - t > maxWaitMs) return { ok: false, waitMs: at - t };
    try {
      await ddb.send(
        new PutCommand({
          TableName: TABLE,
          Item: { pk, at: at + everyMs, ttl: now() + DAY_SEC },
          ConditionExpression: prev === undefined ? 'attribute_not_exists(pk)' : '#a = :prev',
          ExpressionAttributeNames: prev === undefined ? undefined : { '#a': 'at' },
          ExpressionAttributeValues: prev === undefined ? undefined : { ':prev': prev },
        }),
      );
      return { ok: true, waitMs: at - t };
    } catch (e) {
      // ほかの呼び出しが先に取ったので、読み直して次の時刻を取る
      if ((e as Error).name !== 'ConditionalCheckFailedException') throw e;
      await new Promise((ok) => setTimeout(ok, randomInt(20, 120)));
    }
  }
  return { ok: false, waitMs: everyMs };
}
export const code6 = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
