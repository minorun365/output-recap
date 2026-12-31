// 3：集めた候補から数えるものを選び、出てこない分は数で足す
import { useRef } from 'react';
import type { Counts, Item } from '../../../shared';
import { counts, newestFirst, type Pick, type State } from '../state';
import { Stepper, Title } from '../ui';
import type { StepProps } from './types';

const TABS: { id: State['tab']; label: string }[] = [
  { id: 'talk', label: '登壇・主催' },
  { id: 'blog', label: 'ブログ' },
  { id: 'book', label: '書籍' },
];
const LABELS: { id: keyof Counts; label: string }[] = [
  { id: 'talk', label: '登壇' },
  { id: 'blog', label: 'ブログ' },
  { id: 'book', label: '書籍' },
  { id: 'host', label: '主催' },
];
const labelOf = (id: keyof Counts) => LABELS.find((x) => x.id === id)!.label;

const WEEKDAYS = '日月火水木金土';
function formatDay(date?: string) {
  if (!date) return '';
  const [year, month, day] = date.split('-').map(Number);
  return `${month}/${day}（${WEEKDAYS[new Date(year, month - 1, day).getDay()]}）`;
}

export function PickStep({ state, update, go }: StepProps) {
  const main = useRef<HTMLElement>(null);
  const total = counts(state);
  const isTalk = state.tab === 'talk';
  const list = state.items
    .filter(({ kind }) => (isTalk ? kind === 'slide' || kind === 'event' : kind === state.tab))
    .toSorted(newestFirst);
  // 1つでも集め終えた媒体があるか（数だけを自分で入れる使い方と、文言を分ける）
  const collected = Object.values(state.runs).some((run) => run && run.status !== 'idle' && run.status !== 'run');
  const manual: (keyof Counts)[] = state.tab === 'talk' ? ['talk', 'host'] : [state.tab];
  const unit = isTalk ? '回数' : '数';

  const openTab = (tab: State['tab']) => {
    update((p) => ({ ...p, tab }));
    main.current?.scrollTo(0, 0);
  };
  const toggle = (id: string, key: keyof Pick) =>
    update((p) => ({ ...p, picks: { ...p.picks, [id]: { ...p.picks[id], [key]: !p.picks[id]?.[key] } } }));
  return (
    <>
      <Title>数えるものを選ぶ</Title>
      <div className="tabs">
        {TABS.map(({ id, label }) => (
          <button type="button" key={id} className={state.tab === id ? 'on' : ''} onClick={() => openTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <main ref={main}>
        {list.length === 0 && (
          <p className="empty">
            {collected
              ? `候補は見つかりませんでした。下の欄に${unit}を入れてください。`
              : `${manual.map(labelOf).join('と')}の${unit}を入れてください。`}
          </p>
        )}
        {list.map((item) =>
          isTalk ? (
            <EventRow key={item.id} item={item} pick={state.picks[item.id]} onToggle={toggle} />
          ) : (
            <CheckRow key={item.id} item={item} pick={state.picks[item.id]} onToggle={toggle} />
          ),
        )}
        <h3>{list.length ? `出てこない${isTalk ? '回' : 'もの'}を足す` : `${unit}を入れる`}</h3>
        {manual.map((id) => (
          <Stepper
            key={id}
            label={labelOf(id)}
            value={state.extra[id]}
            onChange={(n) => update((p) => ({ ...p, extra: { ...p.extra, [id]: n } }))}
          />
        ))}
        <button type="button" className="link" style={{ margin: '4px 8px' }} onClick={() => go(1)}>
          IDを入れ直す
        </button>
      </main>
      <footer>
        <div className="cnt4">
          {LABELS.map(({ id, label }) => (
            <span key={id}>
              <b>{total[id]}</b>
              {label}
            </span>
          ))}
        </div>
        <button type="button" className="btn" disabled={!Object.values(total).some((n) => n > 0)} onClick={() => go(4)}>
          次へ
        </button>
      </footer>
    </>
  );
}

type RowProps = { item: Item; pick: Pick | undefined; onToggle: (id: string, key: keyof Pick) => void };

/** 登壇と主催を別々に選ぶ行 */
function EventRow({ item, pick, onToggle }: RowProps) {
  return (
    <div className="row ev">
      <h2>{item.title}</h2>
      <div className="line">
        <div className="meta">
          {item.date && `${formatDay(item.date)}・`}
          <a href={item.url} target="_blank" rel="noreferrer">
            {item.from}
          </a>
        </div>
        <div className="two">
          {(['talk', 'host'] as const).map((key) => (
            <button
              type="button"
              key={key}
              className={pick?.[key] ? 'on' : ''}
              aria-label={`${labelOf(key)}した`}
              aria-pressed={!!pick?.[key]}
              onClick={() => onToggle(item.id, key)}
            >
              {labelOf(key)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function CheckRow({ item, pick, onToggle }: RowProps) {
  return (
    <button
      type="button"
      className={pick?.on ? 'row ck on' : 'row ck'}
      aria-pressed={!!pick?.on}
      onClick={() => onToggle(item.id, 'on')}
    >
      <i />
      <span>
        <h2>{item.title}</h2>
        <div className="meta">{[formatDay(item.date), item.from].filter(Boolean).join('・')}</div>
      </span>
    </button>
  );
}
