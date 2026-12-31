// 監視ダッシュボードに出す内容を、利用の記録と AWS の使用量から組み立てる
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { BatchGetCommand, DynamoDBDocumentClient, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { LambdaFunctionURLEvent } from 'aws-lambda';
import { isOwner } from '../events.js';
import { jstDate } from '../time.js';
import { price, total, usage, type Cost } from './cost.js';
import {
  AUDIENCES,
  PERIODS,
  days,
  pick,
  range,
  summarize,
  type Audience,
  type Period,
  type Report,
  type Row,
} from './report.js';

const EVENTS = process.env.EVENTS_TABLE ?? '';
const MAIN = process.env.TABLE ?? '';
// 計測を始めた日（これより前の記録は無い）
const SINCE = process.env.MEASURE_SINCE ?? '2026-12-21';
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
export const md = (d: string) =>
  `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}（${WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()]}）`;
function periodLabel(p: Period, from: string, to: string): string {
  if (p === 'day') return md(from);
  if (p === 'month') return `${from.slice(0, 4)}年${Number(from.slice(5, 7))}月`;
  return `${md(from)}〜${md(to)}`;
}

async function rowsOf(day: string): Promise<Row[]> {
  const out: Row[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const r = await ddb.send(
      new QueryCommand({
        TableName: EVENTS,
        KeyConditionExpression: 'd = :d',
        ExpressionAttributeValues: { ':d': day },
        ExclusiveStartKey: start,
      }),
    );
    out.push(...((r.Items ?? []) as Row[]));
    start = r.LastEvaluatedKey;
  } while (start);
  return out;
}
async function load(list: string[]): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; i < list.length; i += 10) out.push(...(await Promise.all(list.slice(i, i + 10).map(rowsOf))).flat());
  return out;
}
/** 結果の番号から、カードに入れたXの名前を引く（結果のページに公開している値） */
async function handles(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const keys = [...new Set(ids.filter(Boolean))].slice(0, 100).map((id) => ({ pk: `result#${id}` }));
  if (!keys.length) return out;
  const r = await ddb.send(
    new BatchGetCommand({ RequestItems: { [MAIN]: { Keys: keys, ProjectionExpression: 'pk, v.handle' } } }),
  );
  for (const it of r.Responses?.[MAIN] ?? []) if (it.v?.handle) out[String(it.pk).slice(7)] = it.v.handle;
  return out;
}
const startOf = (d: string) => new Date(`${d}T00:00:00+09:00`);

export type View = {
  p: Period;
  d: string;
  u: Audience;
  label: string;
  list: string[];
  prev?: string;
  next?: string;
  report: Report;
  all: Report;
  cost: Cost;
  hours: number;
  pace: number;
  names: Record<string, string>;
  owner: boolean;
  since: string;
};

export async function view(e: LambdaFunctionURLEvent): Promise<View> {
  const q = e.queryStringParameters ?? {};
  const today = jstDate();
  const p = (PERIODS.some(([k]) => k === q.p) ? q.p : 'day') as Period;
  const u = (AUDIENCES.some(([k]) => k === q.u) ? q.u : 'general') as Audience;
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(q.d ?? '') && q.d! <= today ? (q.d! < SINCE ? SINCE : q.d!) : today;
  const r = range(p, anchor, today, SINCE);
  const list = days(r.from, r.to);
  // 月額のペースは、表示の期間にかかわらず直近7日（計測を始めて7日たつまでは始めた日から）で出す
  const paceDays = days(
    days(SINCE, today).length > 7
      ? new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86400_000).toISOString().slice(0, 10)
      : SINCE,
    today,
  );
  const need = [...new Set([...list, ...paceDays])];
  const all = await load(need);
  const inList = all.filter((x) => list.includes(x.d));
  const now = new Date();
  const end = startOf(r.to).getTime() + 86400_000 > now.getTime() ? now : new Date(startOf(r.to).getTime() + 86400_000);
  const start = startOf(r.from);
  const paceStart = startOf(paceDays[0]);
  const [u1, u2] = await Promise.all([usage(start, end), usage(paceStart, now)]);
  const hours = Math.max(0, (end.getTime() - start.getTime()) / 3600_000);
  const searches = (rows: Row[]) => rows.reduce((a, x) => a + (x.searches ?? 0), 0);
  const tokens = (rows: Row[]) => ({
    tin: rows.reduce((a, x) => a + (x.tin ?? 0), 0),
    tout: rows.reduce((a, x) => a + (x.tout ?? 0), 0),
  });
  const recent = all.filter((x) => paceDays.includes(x.d));
  const cost = price(u1, searches(inList), hours, tokens(inList));
  const paceHours = (now.getTime() - paceStart.getTime()) / 3600_000;
  const pace =
    paceHours > 0 ? (total(price(u2, searches(recent), paceHours, tokens(recent))) / paceHours) * 24 * 30 : 0;
  const report = summarize(pick(inList, u), p === 'day' ? 'hour' : 'day');
  return {
    p,
    d: anchor,
    u,
    label: periodLabel(p, r.from, r.to),
    list,
    prev: r.prev,
    next: r.next,
    report,
    all: summarize(inList, 'day'),
    cost,
    hours,
    pace,
    names: await handles(report.recent.map((x) => x.id)),
    owner: isOwner(e.cookies),
    since: SINCE,
  };
}
