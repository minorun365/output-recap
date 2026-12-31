// 利用回数の上限。値は見本なので、利用者の数と予算に合わせて決める。費用がかかるのは検索と一言の生成。
import type { Context } from './context.js';
import { HttpError } from './http.js';
import * as store from './store.js';

const DAY = 86_400;

// 1つの IP が1日に使える回数。connpass は順番待ちの送り直しも1回と数える
const PER_IP = { collect: 100, search: 10, connpass: 50, cand: 30, say: 10, result: 10, handoff: 10, login: 10 };
// 全員を合わせた1日の回数
const GLOBAL = { search: 1000, say: 500 };
// 合言葉の総当たりを防ぐ、10分あたりの入力回数
const CLAIMS_PER_10_MINUTES = 10;

export async function limitPerIp({ ip, tester }: Context, kind: keyof typeof PER_IP) {
  if (tester) return;
  if (!(await store.allow(`${kind}#${ip}#${store.today()}`, PER_IP[kind], DAY)))
    throw new HttpError(429, 'per_ip', '今日の利用回数の上限に達しました。明日もう一度お試しください。');
}

export async function limitGlobal(kind: keyof typeof GLOBAL, count = 1) {
  if (!(await store.allow(`all#${kind}#${store.today()}`, GLOBAL[kind], DAY, count)))
    throw new HttpError(429, 'busy', '今日はたくさん使われていて、この機能を止めています。件数は手で入れられます。');
}

export async function limitClaims({ ip }: Context) {
  if (!(await store.allow(`claim#${ip}`, CLAIMS_PER_10_MINUTES, 600)))
    throw new HttpError(429, 'per_ip', '入力の回数が多すぎます。10分ほど待ってからお試しください。');
}
