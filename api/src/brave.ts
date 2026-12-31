// Web 検索（Brave Search API）。キーは AgentCore Identity の保管庫 brave から読み、環境変数やコードには置かない。
import {
  BedrockAgentCoreClient,
  GetWorkloadAccessTokenCommand,
  GetResourceApiKeyCommand,
} from '@aws-sdk/client-bedrock-agentcore';
import { UpstreamError, type Search } from './sources.js';

const agentcore = new BedrockAgentCoreClient({ region: process.env.BRAVE_REGION ?? 'us-west-2' });
let key: string | undefined;
async function apiKey(): Promise<string> {
  if (key) return key;
  const t = await agentcore.send(new GetWorkloadAccessTokenCommand({ workloadName: process.env.BRAVE_WORKLOAD! }));
  const r = await agentcore.send(
    new GetResourceApiKeyCommand({
      resourceCredentialProviderName: 'brave',
      workloadIdentityToken: t.workloadAccessToken!,
    }),
  );
  if (!r.apiKey) throw new Error('Brave のキーが返らなかった');
  return (key = r.apiKey);
}

export const search: Search = async (query) => {
  const q = new URLSearchParams({ q: query, country: 'JP', search_lang: 'jp', ui_lang: 'ja-JP', count: '20' });
  const res = await fetch(`https://api.search.brave.com/res/v1/web/search?${q}`, {
    headers: { accept: 'application/json', 'x-subscription-token': await apiKey() },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new UpstreamError(`brave ${res.status}`, res.status);
  const data = (await res.json()) as { web?: { results?: { title?: string; url?: string; page_age?: string }[] } };
  return (data.web?.results ?? []).map((r) => ({
    title: String(r.title ?? '').replace(/<[^>]+>/g, ''),
    url: String(r.url ?? ''),
    age: r.page_age,
  }));
};
