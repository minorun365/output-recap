// 一言の生成で Claude API を先に使うときの、ID 連携（Workload Identity Federation）の設定。
// CLAUDE_CREDITS に次の形の JSON の配列を渡す。渡さなければ Bedrock だけで答える。
// [{ "name": "main", "org": "<組織のID>", "rule": "<ID連携のルールのID>", "svac": "<サービスアカウントのID>", "expires": "<クレジットの期限>", "renews": true }]
// renews が true のものは、期限を過ぎても外さず、断られたら3時間ごとに試し直す。
export const CLAUDE_CREDITS_ENV = process.env.CLAUDE_CREDITS ?? '[]';
