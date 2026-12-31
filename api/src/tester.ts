// 自動の通しの検査からの呼び出しを見分ける。
// 鍵は HASH_SALT から作る値で、リポジトリにもブラウザに配る画面にも入らない。検査は infra/.edge.json の salt から同じ値を作り、x-matome-test で送る。
// 外すのは「1つの IP が1日に使える回数」だけ。全体の1日の上限と、合言葉の入力回数の上限は検査でも数える。
import { createHash, timingSafeEqual } from 'node:crypto';

export const testKey = (salt: string) => createHash('sha256').update(`${salt}:e2e-test-key`).digest('hex');

export function isTester(sent: string | undefined, salt = process.env.HASH_SALT ?? ''): boolean {
  // salt が既定値や空の環境（手元）では、誰でも鍵を作れるので使わせない
  if (!sent || salt.length < 16) return false;
  const a = Buffer.from(sent),
    b = Buffer.from(testKey(salt));
  return a.length === b.length && timingSafeEqual(a, b);
}
