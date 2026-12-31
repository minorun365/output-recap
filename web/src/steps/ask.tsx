// 1：何をしたかを選び、探すための ID を入れる
import type { ReactNode } from 'react';
import { SOURCES, YEAR, type SourceId } from '../../../shared';
import { ASK, asking, asks, filled, guess, type Kinds, type State } from '../state';
import { PLAIN_INPUT, Title } from '../ui';
import type { StepProps } from './types';

const GROUPS: { title: string; ids: SourceId[] }[] = [
  { title: 'ブログ', ids: ['qiita', 'zenn', 'note', 'hatena'] },
  { title: '登壇', ids: ['speakerdeck', 'docswell', 'connpass'] },
  { title: '主催', ids: ['group'] },
  { title: '書籍', ids: ['book'] },
];
const TILES: { kind: keyof Kinds; title: string; text: string }[] = [
  { kind: 'talk', title: '登壇', text: 'イベントで話した' },
  { kind: 'blog', title: 'ブログ', text: '記事を書いた' },
  { kind: 'book', title: '書籍', text: '本を書いた' },
  { kind: 'host', title: '主催', text: 'イベントを開いた' },
];
const sourceOf = (id: SourceId) => SOURCES.find((source) => source.id === id)!;

type Props = StepProps & {
  notice: string;
  /** guessed は「よく使うID」を当てはめたとき。見つからない媒体があっても誤りではない */
  collect: (inputs: State['inputs'], guessed: boolean) => void;
};

export function AskStep(props: Props) {
  const { state, update, collect } = props;
  const question = asking(state);
  const order = asks(state.kinds);
  const at = order.indexOf(question);
  const last = at === order.length - 1;
  const ask = (sub: State['sub']) => update((p) => ({ ...p, sub }));
  const forward = () =>
    last ? collect(guess(state.kinds, state.mainId.trim(), state.inputs), true) : ask(order[at + 1]);
  const back = (
    <button type="button" className="btn ghost" onClick={() => ask(order[at - 1] ?? ASK.kinds)}>
      戻る
    </button>
  );
  if (question === ASK.kinds) return <KindTiles {...props} onNext={forward} />;
  if (question === ASK.eachId) return <EachId {...props} back={back} />;
  return (
    <OneInput
      {...props}
      question={question}
      last={last}
      onNext={forward}
      onEachId={() => ask(ASK.eachId)}
      back={back}
    />
  );
}

function KindTiles({ state, update, go, notice, onNext }: Props & { onNext: () => void }) {
  const toggle = (kind: keyof Kinds) => update((p) => ({ ...p, kinds: { ...p.kinds, [kind]: !p.kinds[kind] } }));
  return (
    <>
      <Title sub="当てはまるものを押してください。">{YEAR}年、何をしましたか？</Title>
      <main>
        {notice && <p className="msg ng">{notice}</p>}
        <div className="tiles">
          {TILES.map(({ kind, title, text }) => (
            <button
              type="button"
              key={kind}
              className={state.kinds[kind] ? 'tile on' : 'tile'}
              aria-pressed={state.kinds[kind]}
              onClick={() => toggle(kind)}
            >
              <i />
              {title}
              <small>{text}</small>
            </button>
          ))}
        </div>
        {state.items.length > 0 && (
          <button type="button" className="link" style={{ margin: '12px 8px 0' }} onClick={() => go(3)}>
            前に集めた結果を開く
          </button>
        )}
      </main>
      <footer>
        <button type="button" className="link" onClick={() => go(3)}>
          数を自分で入れる
        </button>
        <button type="button" className="btn" disabled={!Object.values(state.kinds).some(Boolean)} onClick={onNext}>
          次へ
        </button>
      </footer>
    </>
  );
}

type OneInputProps = Props & {
  question: typeof ASK.id | typeof ASK.author | typeof ASK.group;
  last: boolean;
  back: ReactNode;
  onNext: () => void;
  onEachId: () => void;
};
/** 入力欄が1つの質問。続けて答えるときに入力欄を作り直さず、スマホのキーボードを出したままにする */
function OneInput({ state, update, question, last, back, onNext, onEachId }: OneInputProps) {
  const setInput = (id: SourceId) => (value: string) => update((p) => ({ ...p, inputs: { ...p.inputs, [id]: value } }));
  const targets = GROUPS.filter(
    ({ title }) => (title === 'ブログ' && state.kinds.blog) || (title === '登壇' && state.kinds.talk),
  ).flatMap(({ ids }) => ids.map((id) => sourceOf(id).label));
  const field = {
    [ASK.id]: {
      title: 'よく使うIDを1つ入れてください',
      hint: `同じIDで ${targets.join('・')} を探します。`,
      id: 'in-main',
      label: 'よく使うID',
      placeholder: '例 minorun365',
      inputMode: 'url' as const,
      maxLength: 40,
      value: state.mainId,
      set: (value: string) => update((p) => ({ ...p, mainId: value.replace(/[^A-Za-z0-9_-]/g, '') })),
    },
    [ASK.author]: {
      title: '本の著者名を入れてください',
      hint: `国立国会図書館のデータから${YEAR}年の本を探します。`,
      id: 'in-book',
      label: '著者名',
      placeholder: sourceOf('book').placeholder,
      inputMode: 'text' as const,
      maxLength: 80,
      value: state.inputs.book ?? '',
      set: setInput('book'),
    },
    [ASK.group]: {
      title: '主催しているconnpassグループは？',
      hint: 'グループのページのアドレス「◯◯.connpass.com」の◯◯を入れてください。',
      id: 'in-group',
      label: 'connpassグループのID',
      placeholder: '例 jawsug',
      inputMode: 'url' as const,
      maxLength: 80,
      value: state.inputs.group ?? '',
      set: setInput('group'),
    },
  }[question];
  // 著者名とグループは、空のまま次へ進める
  const canProceed = question !== ASK.id || !!field.value.trim();
  return (
    <>
      <Title>{field.title}</Title>
      <main>
        <div className="big">
          <input
            {...PLAIN_INPUT}
            id={field.id}
            aria-label={field.label}
            value={field.value}
            placeholder={field.placeholder}
            inputMode={field.inputMode}
            maxLength={field.maxLength}
            enterKeyHint="next"
            onChange={(e) => field.set(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && canProceed && onNext()}
          />
        </div>
        <p className="hint">{field.hint}</p>
        <div className="go">
          <button type="button" className="btn wide" disabled={!canProceed} onClick={onNext}>
            {last ? '探す' : '次へ'}
          </button>
        </div>
        {question === ASK.id && (
          <button type="button" className="link" style={{ margin: '8px 12px 0' }} onClick={onEachId}>
            媒体ごとにIDを入れる
          </button>
        )}
      </main>
      <footer>{back}</footer>
    </>
  );
}

function EachId({ state, update, collect, back }: Props & { back: ReactNode }) {
  return (
    <>
      <Title>媒体ごとにIDを入れる</Title>
      <main>
        {GROUPS.map((group) => (
          <div key={group.title}>
            <p className="grp">{group.title}</p>
            <div className="form">
              {group.ids.map(sourceOf).map((source) => (
                <label className="fr" key={source.id}>
                  <span>{source.field ?? source.label}</span>
                  <input
                    {...PLAIN_INPUT}
                    id={`in-${source.id}`}
                    value={state.inputs[source.id] ?? ''}
                    placeholder={source.placeholder}
                    inputMode={source.id === 'book' ? 'text' : 'url'}
                    maxLength={80}
                    onChange={(e) => {
                      const { value } = e.target;
                      update((p) => ({ ...p, inputs: { ...p.inputs, [source.id]: value } }));
                    }}
                  />
                </label>
              ))}
            </div>
          </div>
        ))}
      </main>
      <footer>
        {back}
        <button
          type="button"
          className="btn"
          disabled={!filled(state).length}
          onClick={() => collect(state.inputs, false)}
        >
          集める
        </button>
      </footer>
    </>
  );
}
