// 一言の候補を作る。Claude API（ID 連携で入り、クレジットで払う）を先に呼び、使えないときは Bedrock で答える。
//   待っても直らない失敗（残高不足・401・403・ID 連携の拒否）→ そのクレジットを以後使わず、次のクレジットで呼び直す
//   混雑や一時的な障害 → その1回だけ Bedrock
import Anthropic from '@anthropic-ai/sdk';
import { oidcFederationProvider } from '@anthropic-ai/sdk/lib/credentials/oidc-federation';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { STSClient, GetWebIdentityTokenCommand } from '@aws-sdk/client-sts';
import * as store from './store.js';

type Credit = { name: string; org: string; rule: string; svac?: string; expires?: string; renews?: boolean };
/** 費用の計算に使うトークン数と、答えた側 */
export type Usage = { tin: number; tout: number; via: 'api' | 'bedrock' };
const MODEL_API = process.env.MODEL_API ?? 'claude-sonnet-5-6';
const MODEL_BEDROCK = process.env.MODEL_BEDROCK ?? 'global.anthropic.claude-sonnet-5-6';
const MAX_TOKENS = 2000;
// Sonnet 5.6 の思考は止められないので、待ち時間の短い low にする
const EFFORT = 'low' as const;
const ENABLED = (process.env.ANTHROPIC_PRIMARY ?? 'on') === 'on';
const CREDITS: Credit[] = (JSON.parse(process.env.CLAUDE_CREDITS || '[]') as Credit[]).sort((a, b) =>
  (a.expires ?? '9999').localeCompare(b.expires ?? '9999'),
);
// 使わない印。renews のクレジットは3時間で消え、更新後に自分で戻る
const RETRY_SEC = 3 * 3600;
const dead = new Map<string, number>();
const until = (c: Credit) => Date.now() + (c.renews ? RETRY_SEC : 400 * 86400) * 1000;
const clients = new Map<string, Anthropic>();
const keyOf = (c: Credit) => `${c.name}#${c.expires ?? 'none'}`;

const sts = new STSClient({ region: 'us-east-1' }); // GetWebIdentityToken は地域の窓口だけで受け付ける
async function identityToken(): Promise<string> {
  const r = await sts.send(
    new GetWebIdentityTokenCommand({
      Audience: ['https://api.anthropic.com'],
      SigningAlgorithm: 'RS256',
      DurationSeconds: 900,
    }),
  );
  return r.WebIdentityToken!;
}
function client(c: Credit): Anthropic {
  let cl = clients.get(keyOf(c));
  if (!cl) {
    cl = new Anthropic({
      credentials: oidcFederationProvider({
        identityTokenProvider: identityToken,
        federationRuleId: c.rule,
        organizationId: c.org,
        serviceAccountId: c.svac,
        baseURL: 'https://api.anthropic.com',
        fetch,
      }),
      maxRetries: 0,
      timeout: 13_000, // Bedrock へ回っても Lambda の30秒に収める
    });
    clients.set(keyOf(c), cl);
  }
  return cl;
}

const status = (e: unknown) => (e as { status?: number }).status;
function outOfCredit(e: unknown): boolean {
  const s = status(e);
  return (
    s === 402 ||
    (e as { type?: string }).type === 'billing_error' ||
    (s === 400 && /credit balance/i.test(String((e as Error).message)))
  );
}
function permanent(e: unknown): boolean {
  const s = status(e);
  if (s === 401 || s === 403 || outOfCredit(e)) return true;
  const name = (e as Error).name ?? '';
  // ID 連携の交換の拒否（ルールの不一致・取り消し）。交換先の 5xx だけは一時的とみなす
  if (name === 'WorkloadIdentityError') return !/HTTP 5\d\d/.test(String((e as Error).message));
  // STS が証明書を出さない（権限・アカウント設定の取り消し）
  return /GetWebIdentityToken|AccessDenied/.test(`${name} ${(e as Error).message}`) && s === undefined;
}
const log = (event: string, fields: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ model_route: event, ...fields }));

async function pick(): Promise<Credit | undefined> {
  if (!ENABLED) return undefined;
  for (const c of CREDITS) {
    if ((dead.get(keyOf(c)) ?? 0) > Date.now() || (!c.renews && c.expires && Date.now() >= Date.parse(c.expires)))
      continue;
    const off = await store.get<{ at: string }>(`credit#off#${keyOf(c)}`);
    if (off && !(c.renews && Date.now() - Date.parse(off.at) > RETRY_SEC * 1000)) continue;
    return c;
  }
  return undefined;
}

const bedrock = new BedrockRuntimeClient({});
async function viaBedrock(system: string, user: string): Promise<{ text: string; usage: Usage }> {
  const r = await bedrock.send(
    new ConverseCommand({
      modelId: MODEL_BEDROCK,
      system: [{ text: system }],
      messages: [{ role: 'user', content: [{ text: user }] }],
      // モデルは答える前に考えるので、その分も入る上限にする（400 では考える分だけで尽き、本文が空で返った）
      inferenceConfig: { maxTokens: MAX_TOKENS },
      additionalModelRequestFields: { output_config: { effort: EFFORT } },
    }),
    { abortSignal: AbortSignal.timeout(14_000) },
  );
  return {
    text: (r.output?.message?.content ?? []).map((b) => b.text ?? '').join(''),
    usage: { tin: r.usage?.inputTokens ?? 0, tout: r.usage?.outputTokens ?? 0, via: 'bedrock' },
  };
}

/** 1回の文章生成。返り値の usage.via は実際に答えた側 */
export async function generate(system: string, user: string): Promise<{ text: string; usage: Usage }> {
  for (let i = 0; i < Math.max(1, CREDITS.length); i++) {
    const c = await pick();
    if (!c) break;
    try {
      const r = await client(c).messages.create({
        model: MODEL_API,
        max_tokens: MAX_TOKENS,
        output_config: { effort: EFFORT },
        system,
        messages: [{ role: 'user', content: user }],
      });
      const text = r.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
      log('claude_api', { credit: c.name });
      return { text, usage: { tin: r.usage.input_tokens, tout: r.usage.output_tokens, via: 'api' } };
    } catch (e) {
      if (!permanent(e)) {
        log('busy', { credit: c.name, reason: (e as Error).name, detail: String((e as Error).message).slice(0, 200) });
        break;
      }
      dead.set(keyOf(c), until(c));
      log('disabled', {
        credit: c.name,
        reason: (e as Error).name,
        detail: String((e as Error).message).slice(0, 300),
      });
      // クレジット切れは DynamoDB にも残し、ほかの実行環境も最初から飛ばす（期限まで鍵に入れるので、次の付与分には当たらない）
      if (outOfCredit(e))
        await store
          .put(`credit#off#${keyOf(c)}`, { at: new Date().toISOString() }, c.renews ? RETRY_SEC : 400 * 86400)
          .catch(() => {});
    }
  }
  const r = await viaBedrock(system, user);
  log('bedrock');
  return r;
}
