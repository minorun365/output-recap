// 2：媒体ごとに別々に探し、終わった順に出す
import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { SOURCES, type Item, type SourceId } from '../../../shared';
import { ApiError, postQueued } from '../api';
import { ASK, defaults, filled, merge, type Run, type State } from '../state';
import { Mate, Title, messageOf } from '../ui';
import type { StepProps } from './types';

const SEEKING: Record<SourceId, string> = {
  qiita: 'Qiitaの記事を数えています',
  zenn: 'Zennの記事を数えています',
  note: 'noteの記事を数えています',
  hatena: 'はてなブログを読んでいます',
  speakerdeck: 'スライドをめくっています',
  docswell: 'スライドをめくっています',
  connpass: '登壇したイベントを探しています',
  group: '主催したイベントを探しています',
  book: '国会図書館で本を探しています',
};

export function useCollect(update: Dispatch<SetStateAction<State>>) {
  return useCallback(
    (inputs: State['inputs'], guessed: boolean, countsHost: boolean) => {
      const targets = SOURCES.filter(({ id }) => inputs[id]?.trim());
      update((p) => ({
        ...p,
        step: 2,
        inputs,
        runs: Object.fromEntries(targets.map(({ id }) => [id, { status: 'run' }])),
        items: p.items.filter((item) => targets.some(({ id }) => id === item.src)),
      }));
      const finish = (id: SourceId, run: Run, items: (current: Item[]) => Item[]) =>
        update((p) => {
          const next = items(p.items);
          return { ...p, items: next, picks: defaults(next, p.picks), runs: { ...p.runs, [id]: run } };
        });
      for (const { id } of targets) {
        // 主催も数える人と、媒体ごとに入れた人には、connpass の管理イベントも集める
        const host = id === 'connpass' ? { host: countsHost || !guessed } : {};
        postQueued<{ items: Item[] }>('/api/collect', { source: id, id: inputs[id], ...host })
          .then(({ items }) =>
            finish(id, items.length ? { status: 'done', n: items.length } : { status: 'none' }, (current) =>
              merge(current, items, id),
            ),
          )
          .catch((e) => {
            // よく使うIDを当てはめた媒体では、形の合わない ID も「見つからない」とみなす
            const status = e instanceof ApiError ? e.status : 0;
            const missing = status === 404 || (guessed && status === 400);
            finish(id, missing ? { status: 'none' } : { status: 'error', msg: messageOf(e) }, (current) =>
              current.filter((item) => item.src !== id),
            );
          });
      }
    },
    [update],
  );
}

export function SearchStep({ state, update, go }: StepProps) {
  const withStatus = (status: Run['status']) => filled(state).filter(({ id }) => state.runs[id]?.status === status);
  const running = withStatus('run');
  const found = withStatus('done');
  const missing = withStatus('none');
  const failed = withStatus('error');
  const done = running.length === 0;
  const drop = (id: SourceId) =>
    update((p) => ({
      ...p,
      items: p.items.filter((item) => item.src !== id),
      runs: { ...p.runs, [id]: { status: 'off' } },
    }));
  const labels = (sources: typeof found) => sources.map(({ label }) => label).join('・');
  return (
    <>
      <Title>
        {!done ? '探しています' : found.length ? `${found.length}か所で見つかりました` : '見つかりませんでした'}
      </Title>
      <main className="found">
        {!done && <Mate poses={['magnify', 'book', 'page', 'note']} texts={running.map(({ id }) => SEEKING[id])} />}
        {found.map(({ id, label }) => (
          <div className="row" key={id}>
            <div className="src">
              <h2>{label}</h2>
              <div className="st">
                {state.runs[id]?.n}件
                <button type="button" className="link" aria-label={`${label}を外す`} onClick={() => drop(id)}>
                  外す
                </button>
              </div>
            </div>
          </div>
        ))}
        {running.map(({ id, label }) => (
          <div className="row" key={id}>
            <div className="src">
              <h2>{label}</h2>
              <div className="st run">探しています</div>
            </div>
          </div>
        ))}
        {done && missing.length > 0 && <p className="miss">{labels(missing)}は見つかりませんでした。</p>}
        {failed.length > 0 && (
          <p className="miss ng">{labels(failed)}は取れませんでした。次の画面で数を自分で入れられます。</p>
        )}
        {done && (
          <button
            type="button"
            className="link"
            style={{ margin: '4px 10px 0' }}
            onClick={() => update((p) => ({ ...p, step: 1, sub: ASK.eachId }))}
          >
            媒体ごとにIDを入れる
          </button>
        )}
      </main>
      <footer>
        <button type="button" className="btn ghost" onClick={() => go(1)}>
          戻る
        </button>
        <button type="button" className="btn" disabled={!done} onClick={() => go(3)}>
          選ぶ
        </button>
      </footer>
    </>
  );
}
