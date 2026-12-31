// 監視ダッシュボードの画面
import { APP_NAME, SOURCES } from '../../../shared.js';
import { YEN, total } from './cost.js';
import { AUDIENCES, PERIODS, type Audience, type Period } from './report.js';
import {
  bar,
  bars,
  chart,
  esc,
  folds,
  nums,
  pair,
  section,
  settings,
  shell,
  table,
  yenText,
  type Cell,
  type Fold,
} from './ui.js';
import { md, type View } from './view.js';

const yen = (n: number) => yenText(n * YEN);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '−');
const SRC: Record<string, string> = Object.fromEntries(SOURCES.map(({ id, label }) => [id, label]));
const EV: Record<string, string> = {
  collect: '媒体から集める',
  cand: 'カードの下見',
  say: '一言を作る',
  card: 'カード画像',
  result: 'Xに投稿',
  view: '結果のページ',
  og: '結果のカード画像',
  handoff: '合言葉を作る',
  claim: '合言葉で開く',
  login: 'Googleログイン',
  keep: 'Googleに保存・読み出し',
};

const CODE: Record<string, string> = {
  per_ip: '回線ごとの上限',
  busy: '混雑の上限',
  no_user: 'IDが見つからない',
  upstream: '媒体側の失敗',
};
const WORD: Record<Period, string> = { day: 'この日', week: 'この週', month: 'この月', all: '全期間' };

export function html(v: View): string {
  const link = (o: Partial<{ p: Period; d: string; u: Audience }>) =>
    `?${new URLSearchParams({ p: o.p ?? v.p, d: o.d ?? v.d, u: o.u ?? v.u })}`;
  const move = (d?: string) => (d && v.p !== 'all' ? link({ d }) : undefined);
  const r = v.report;
  const c = v.cost;
  const sumCost = total(c);
  const byHour = v.p === 'day';
  const by = byHour ? '1時間ごと' : '1日ごと';
  const at = byHour ? '時台' : '日';
  const when = (k: string) => (byHour ? `${Number(k.slice(-2))}時台` : md(k));
  const sec = (ms: number) => `${(ms / 1000).toFixed(1)}秒`;
  const big = (n: number): [string, string] => {
    const s = yen(n);
    return s.endsWith('未満') ? [s, ''] : [s.slice(0, -1), '円'];
  };
  const failed = (n: number): Cell => (n ? { ng: n } : n);
  const controls = bar(
    PERIODS.map(([k, l]) => ({ label: l, href: link({ p: k }), on: k === v.p })),
    v.label,
    move(v.prev),
    move(v.next),
    AUDIENCES.map(([k, l]) => ({ label: l, href: link({ u: k }), on: k === v.u })),
  );
  const none = '−';
  const errorTable = table(
    ['操作', '理由', '状態', '回数'],
    r.errors.map((e) => [EV[e.e] ?? e.e, CODE[e.code] ?? e.code, e.status, e.n]),
  );
  const speed = Object.entries(r.ms);
  const costs: [string, number][] = [
    ['WAF', c.waf],
    [`Web検索 Brave ${v.all.searches}回`, c.brave],
    [`一言 Claude ${v.all.say.calls}回`, c.claude],
    ['Lambda', c.lambda],
    ['CloudFront', c.cloudfront],
    ['DynamoDB', c.dynamodb],
  ];
  const list: Fold[] = [
    [
      '最近の結果',
      `${r.recent.length}件`,
      table(
        ['時刻', 'Xの名前', '登壇', 'ブログ', '書籍', '主催', ''],
        r.recent.map((x) => [
          `${byHour ? '' : `${md(x.at.slice(0, 10))} `}${x.at.slice(11)}`,
          v.names[x.id] ? `@${v.names[x.id]}` : none,
          x.k.talk,
          x.k.blog,
          x.k.book,
          x.k.host,
          { html: `<a href="/r/${esc(x.id)}" target="_blank" rel="noopener">開く</a>` },
        ]),
      ),
    ],
    [
      '作られた結果',
      `${r.results.count}件、閲覧 ${r.views.people}回`,
      table(
        [],
        [
          ['結果のページの閲覧', `${r.views.people}回`],
          ['件数の合計の中央値', `${r.results.medianTotal}件`],
          ...(
            [
              ['登壇', 'talk'],
              ['ブログ', 'blog'],
              ['書籍', 'book'],
              ['イベント主催', 'host'],
            ] as const
          ).map(([l, k]): Cell[] => [`${l}の合計`, `${r.results.sum[k]}件`]),
          ...[1, 2, 3, 4].map((n): Cell[] => [`${n}種類が載ったカード`, `${r.results.kinds[n] ?? 0}件`]),
          ['Xの名前を入れた', pct(r.results.withHandle, r.results.count)],
          ['一言を載せた', pct(r.results.withWord, r.results.count)],
          ['一言を作った', `${r.say.calls}回（失敗 ${r.say.failed}、Bedrock ${r.say.bedrock}）`],
          ['下見で右の面に「いいね最多」', `${r.results.extra.top}回`],
          ['下見で右の面に「月ごと」', `${r.results.extra.months}回`],
        ],
      ),
    ],
    [
      `${by}の数`,
      `${r.buckets.length}${byHour ? '時間' : '日'}分の記録`,
      table(
        [at, '利用者', '集める', '下見', '投稿', '閲覧'],
        r.buckets.map((b) => [when(b.key), b.users, b.collect, b.cand, b.result, b.view]),
      ),
    ],
    [
      '費用の内訳',
      costs
        .filter((x) => x[1] > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([l, n]) => `${l.split(' ')[0]} ${yen(n)}`)
        .join('、') || '0円',
      table(
        [],
        costs.map(([l, n]) => [l, yen(n)]),
        ['合計', yen(sumCost)],
      ),
      `すべての利用の費用です。使用量×定価の概算で、無料枠は引かず、ログ・S3・Cognito は含みません。月額の予測は直近7日の平均×30日、1ドル${YEN}円で計算しています。`,
    ],
    [
      '媒体の候補と使い回し',
      `Web検索 ${r.searches}回`,
      table(
        ['媒体', '候補', '使い回し'],
        r.sources.map((s) => [SRC[s.src] ?? s.src, s.items, s.cached]),
      ),
      'connpass は公式APIで集め、APIキーが使えないときだけ1回の取得で2回検索します。',
    ],
    [
      'かかった時間',
      speed[0] ? `${EV[speed[0][0]] ?? speed[0][0]} ${sec(speed[0][1].p50)}` : none,
      table(
        ['操作', '回数', '中央値', '遅い1割'],
        speed.map(([k, x]) => [EV[k] ?? k, x.n, sec(x.p50), sec(x.p90)]),
      ),
      '使い回した分は除いています。',
    ],
    [
      'ほかの機能',
      `別の端末へ ${r.handoff.made}回`,
      table(
        [],
        [
          ['合言葉を作った', `${r.handoff.made}回`],
          ['合言葉で開いた', `${r.handoff.claimed}回`],
          ['Googleに保存', `${r.google.saved}回`],
          ['Googleから読み出し', `${r.google.loaded}回`],
          ['結果のカード画像の描画', `${r.views.og}回`],
          ['Xのクローラー', `${r.views.x}回`],
          ['ほかのクローラー', `${r.views.bot}回`],
        ],
      ),
    ],
  ];
  if (!r.errors.length) list.push(['エラー', 'ありません', errorTable]);
  return shell(
    APP_NAME,
    `${controls}${nums([
      ['利用者', String(r.users), '人'],
      ['Xに投稿', String(r.results.count), '件'],
      [`${WORD[v.p]}の費用`, ...big(sumCost)],
      ['月額の予測', ...big(v.pace)],
    ])}
${section(
  `${by}の利用者`,
  chart(
    byHour,
    v.list,
    r.buckets.map((b) => ({ key: b.key, n: b.users })),
    '人',
  ),
)}
${r.errors.length ? section('エラー', errorTable) : ''}
${pair(
  section(
    'どこまで進んだか',
    bars(
      [
        ['媒体から集めた', r.funnel.collect],
        ['数を手で入れた', r.funnel.manual],
        ['カードの下見', r.funnel.cand],
        ['Xに投稿', r.funnel.result],
      ],
      '人',
    ),
  ),
  section(
    '媒体ごと',
    table(
      ['媒体', '回数', '見つかった', '失敗'],
      r.sources.map((s) => [SRC[s.src] ?? s.src, s.calls, s.found, failed(s.failed)]),
    ),
  ),
)}
${folds(list)}
<p class="note">計測は ${md(v.since)}から。費用はすべての利用、ほかの数字は「${esc(AUDIENCES.find(([k]) => k === v.u)![1])}」の利用です。人数は回線ごとに1日単位で数えます。</p>`,
    settings(v.owner),
  );
}
