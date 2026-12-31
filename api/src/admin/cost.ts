// 概算コスト。CloudWatch の1時間ごとの使用量×単価と、記録から数えた Web 検索の回数で出す。
// 単価は 2026-12-21 に AWS の料金 API（pricing:GetProducts）で確かめた東京・日本の定価。無料枠は引かない。
// Brave は 1,000件 $5（毎月の $5 分の無料枠は引かない）。
// 含めないもの：CloudWatch Logs の取り込み、S3、Route 53、Cognito（Lite・Essentials とも月1万人まで無料）。
import { CloudWatchClient, GetMetricDataCommand, type MetricDataQuery } from '@aws-sdk/client-cloudwatch';
import { CloudFrontClient, ListDistributionsCommand } from '@aws-sdk/client-cloudfront';

export const PRICE = {
  lambdaGbSec: 0.0000133334, // Lambda ARM 東京（最初の段）
  lambdaReq: 0.2 / 1e6,
  ddbRead: 0.1425 / 1e6, // DynamoDB オンデマンド 東京 1RRU
  ddbWrite: 0.715 / 1e6, // 1WRU
  cfReq: 0.012 / 1e4, // CloudFront 日本 HTTPS 1万件 $0.012
  cfGb: 0.114, // CloudFront 日本 最初の10TB
  wafMonth: 5 + 7, // WAF：Web ACL $5＋規則7つ×$1（MatomeEdge）
  wafReq: 0.6 / 1e6,
  brave: 5 / 1000,
  sayIn: 2 / 1e6,
  sayOut: 10 / 1e6, // Claude Sonnet 5.6（Claude API・Bedrock の global とも同じ）。クレジットで払った分も定価で数える
};
export const YEN = 150;
// Lambda のメモリ（GB）。app-stack.ts と同じ値
const MEM: Record<string, number> = { 'matome-taro-api': 2, 'matome-taro-admin': 0.5 };
const TABLES = ['matome-taro', 'matome-taro-events'];

export type Usage = {
  lambdaMs: Record<string, number>;
  lambdaReq: number;
  ddbRead: number;
  ddbWrite: number;
  cfReq: number;
  cfBytes: number;
};
export type Cost = { lambda: number; dynamodb: number; cloudfront: number; waf: number; brave: number; claude: number };
export type Tokens = { tin: number; tout: number };
export const total = (c: Cost) => c.lambda + c.dynamodb + c.cloudfront + c.waf + c.brave + c.claude;

/** 使用量・検索の回数・時間数から費用を出す（WAF の月額は時間で割る） */
export function price(u: Usage, searches: number, hours: number, t: Tokens = { tin: 0, tout: 0 }): Cost {
  const gbSec = Object.entries(u.lambdaMs).reduce((a, [fn, ms]) => a + (ms / 1000) * (MEM[fn] ?? 1), 0);
  return {
    lambda: gbSec * PRICE.lambdaGbSec + u.lambdaReq * PRICE.lambdaReq,
    dynamodb: u.ddbRead * PRICE.ddbRead + u.ddbWrite * PRICE.ddbWrite,
    cloudfront: u.cfReq * PRICE.cfReq + (u.cfBytes / 1024 ** 3) * PRICE.cfGb,
    waf: (PRICE.wafMonth / 730) * hours + u.cfReq * PRICE.wafReq,
    brave: searches * PRICE.brave,
    claude: t.tin * PRICE.sayIn + t.tout * PRICE.sayOut,
  };
}

const tokyo = new CloudWatchClient({ region: 'ap-northeast-1' });
const virginia = new CloudWatchClient({ region: 'us-east-1' });
const cf = new CloudFrontClient({ region: 'us-east-1' });
let distId: string | undefined;
async function distribution(): Promise<string | undefined> {
  if (distId) return distId;
  const r = await cf.send(new ListDistributionsCommand({}));
  return (distId = r.DistributionList?.Items?.find((d) => d.Comment === 'matome-taro')?.Id);
}

const q = (id: string, ns: string, name: string, dims: Record<string, string>): MetricDataQuery => ({
  Id: id,
  ReturnData: true,
  MetricStat: {
    Metric: {
      Namespace: ns,
      MetricName: name,
      Dimensions: Object.entries(dims).map(([Name, Value]) => ({ Name, Value })),
    },
    Period: 3600,
    Stat: 'Sum',
  },
});
async function sums(
  client: CloudWatchClient,
  queries: MetricDataQuery[],
  start: Date,
  end: Date,
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  let token: string | undefined;
  do {
    const r = await client.send(
      new GetMetricDataCommand({ MetricDataQueries: queries, StartTime: start, EndTime: end, NextToken: token }),
    );
    for (const m of r.MetricDataResults ?? [])
      out[m.Id!] = (out[m.Id!] ?? 0) + (m.Values ?? []).reduce((a, v) => a + v, 0);
    token = r.NextToken;
  } while (token);
  return out;
}

/** start〜end の使用量（アカウントの中でもこのアプリの部品だけ） */
export async function usage(start: Date, end: Date): Promise<Usage> {
  const fns = Object.keys(MEM);
  const local = [
    ...fns.flatMap((fn, i) => [
      q(`ld${i}`, 'AWS/Lambda', 'Duration', { FunctionName: fn }),
      q(`li${i}`, 'AWS/Lambda', 'Invocations', { FunctionName: fn }),
    ]),
    ...TABLES.flatMap((t, i) => [
      q(`dr${i}`, 'AWS/DynamoDB', 'ConsumedReadCapacityUnits', { TableName: t }),
      q(`dw${i}`, 'AWS/DynamoDB', 'ConsumedWriteCapacityUnits', { TableName: t }),
    ]),
  ];
  const id = await distribution().catch(() => undefined);
  const edge = id
    ? [
        q('cr', 'AWS/CloudFront', 'Requests', { DistributionId: id, Region: 'Global' }),
        q('cb', 'AWS/CloudFront', 'BytesDownloaded', { DistributionId: id, Region: 'Global' }),
      ]
    : [];
  const [a, b] = await Promise.all([
    sums(tokyo, local, start, end),
    edge.length ? sums(virginia, edge, start, end) : Promise.resolve({} as Record<string, number>),
  ]);
  return {
    lambdaMs: Object.fromEntries(fns.map((fn, i) => [fn, a[`ld${i}`] ?? 0])),
    lambdaReq: fns.reduce((s, _, i) => s + (a[`li${i}`] ?? 0), 0),
    ddbRead: TABLES.reduce((s, _, i) => s + (a[`dr${i}`] ?? 0), 0),
    ddbWrite: TABLES.reduce((s, _, i) => s + (a[`dw${i}`] ?? 0), 0),
    cfReq: b.cr ?? 0,
    cfBytes: b.cb ?? 0,
  };
}
