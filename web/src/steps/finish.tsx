// 4：カード画像と一言を確かめて、X に投稿する
import { useEffect, useMemo, useState } from 'react';
import { HASHTAG, YEAR, countParts, type Candidate, type Comment, type Counts } from '../../../shared';
import { ApiError, post } from '../api';
import { cardExtra, counts, works } from '../state';
import { CardBox, PLAIN_INPUT, Title, messageOf } from '../ui';
import type { StepProps } from './types';

type StateProps = Pick<StepProps, 'state' | 'update'>;

/** カード画像の下見。件数か名前が変わったときだけ作り直す */
function useCandidate({ state, update }: StateProps) {
  const request = JSON.stringify({
    counts: counts(state),
    handle: state.handle.trim() || undefined,
    ...cardExtra(state),
  });
  const candidate = state.cand?.key === request ? state.cand : undefined;
  const needed = !candidate;
  const [failure, setFailure] = useState<{ request: string; message: string }>();
  useEffect(() => {
    if (!needed) return;
    let alive = true;
    post<Candidate>('/api/cand', JSON.parse(request))
      .then(({ candId }) => alive && update((p) => ({ ...p, cand: { candId, key: request }, say: 0 })))
      .catch((e) => alive && setFailure({ request, message: messageOf(e) }));
    return () => {
      alive = false;
    };
  }, [request, needed, update]);
  return { candidate, error: needed && failure?.request === request ? failure.message : '' };
}

/** 結果のページに載せる一言の候補。選んだ記事や登壇が変わったときだけ作り直す */
function useComment({ state, update }: StateProps) {
  const { items, picks } = state;
  const material = useMemo(() => works(items, picks), [items, picks]);
  const key = material.map(({ sig }) => sig).join('');
  const comment = state.comment?.key === key ? state.comment : undefined;
  const needed = !!key && !state.mute && !comment;
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState<number>();
  useEffect(() => {
    if (!needed) return;
    let alive = true;
    post<Comment>('/api/comment', { items: material })
      .then((made) => alive && update((p) => ({ ...p, comment: { ...made, key }, say: 0 })))
      .catch(() => alive && setFailed(attempt));
    return () => {
      alive = false;
    };
  }, [needed, material, key, attempt, update]);
  return {
    available: !!key,
    comment: state.mute ? undefined : comment,
    thinking: needed && failed !== attempt,
    failed: needed && failed === attempt,
    retry: () => setAttempt((n) => n + 1),
  };
}

/** 投稿の文面。件数は2つずつ1行に並べる */
function postText(total: Counts) {
  const parts = countParts(total);
  const lines = parts.length > 2 ? [parts.slice(0, 2), parts.slice(2)] : [parts];
  return [`${HASHTAG} で私の${YEAR}年をまとめました！`, ...lines.map((line) => line.join('／'))].join('\n');
}

export function FinishStep({ state, update, go, onHandoff }: StepProps & { onHandoff: () => void }) {
  const { candidate, error } = useCandidate({ state, update });
  const word = useComment({ state, update });
  const [posting, setPosting] = useState(false);
  const [notice, setNotice] = useState('');
  const total = counts(state);
  const text = postText(total);
  const image = candidate && `/api/card/${candidate.candId}.png`;

  const postToX = async () => {
    if (!candidate) return;
    // 先に空のタブを開いておく（結果の URL を待ってから開くと、ブラウザが新しいタブを止めるため）
    const tab = window.open('', '_blank');
    setPosting(true);
    try {
      const chosen = word.comment ? { sayId: word.comment.sayId, say: state.say } : {};
      const { url } = await post<{ url: string }>('/api/result', { candId: candidate.candId, ...chosen });
      const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
      (tab ?? window).location.href = intent;
    } catch (e) {
      tab?.close();
      setNotice(messageOf(e));
      // 下見と一言は1日で消える。消えていたら作り直す
      if (e instanceof ApiError && e.status === 400) update((p) => ({ ...p, cand: undefined, comment: undefined }));
    } finally {
      setPosting(false);
    }
  };
  return (
    <>
      <Title>できあがり</Title>
      <main>
        {error && <p className="msg ng">{error}</p>}
        {!error && <CardBox src={image} counts={total} />}
        {image && (
          <>
            <h3>カードに入れる名前</h3>
            <HandleInput value={state.handle} onCommit={(handle) => update((p) => ({ ...p, handle }))} />
            {word.available && <CommentPicker state={state} update={update} word={word} />}
            <h3>投稿の文面</h3>
            <div className="post">
              {text}
              {'\n'}（このあとに結果のURLが付きます）
            </div>
            <button type="button" className="btn wide" disabled={posting || word.thinking} onClick={postToX}>
              Xに投稿する
            </button>
            <a className="btn wide ghost" href={image} download={`output-${YEAR}.png`}>
              画像を保存する
            </a>
            {notice && <p className="msg ng">{notice}</p>}
          </>
        )}
      </main>
      <footer>
        <button type="button" className="btn ghost" onClick={() => go(3)}>
          選び直す
        </button>
        <button type="button" className="link" onClick={onHandoff}>
          別の端末で続ける
        </button>
      </footer>
    </>
  );
}

/** 打つたびに画像を作り直さないよう、入力欄を離れたときに反映する */
function HandleInput({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  return (
    <div className="form">
      <label className="fr">
        <span>Xのユーザー名</span>
        <input
          {...PLAIN_INPUT}
          id="in-handle"
          value={draft}
          placeholder="なくてもOK"
          inputMode="url"
          maxLength={16}
          enterKeyHint="done"
          onChange={(e) => setDraft(e.target.value.replace(/[^A-Za-z0-9_]/g, ''))}
          onBlur={() => draft !== value && onCommit(draft)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </label>
    </div>
  );
}

function CommentPicker({ state, update, word }: StateProps & { word: ReturnType<typeof useComment> }) {
  const { comment, thinking, failed, retry } = word;
  const mute = (value: boolean) => update((p) => ({ ...p, mute: value }));
  const unmute = () => {
    mute(false);
    retry();
  };
  return (
    <>
      <h3>結果のページに載せる一言</h3>
      {state.mute ? (
        <button type="button" className="link say-on" onClick={unmute}>
          一言を載せる
        </button>
      ) : (
        <>
          <div className="say" aria-live="polite">
            <img src={`/chara/${comment ? 'idea' : 'think'}.webp`} width={300} height={400} alt="" />
            <p>
              {comment
                ? (comment.says[state.say] ?? comment.says[0])
                : thinking
                  ? '何て言おうか考えています'
                  : '一言を作れませんでした'}
            </p>
          </div>
          <div className="say-act">
            {comment && comment.says.length > 1 && (
              <button
                type="button"
                className="link"
                onClick={() => update((p) => ({ ...p, say: (p.say + 1) % comment.says.length }))}
              >
                別の一言にする
              </button>
            )}
            {failed && (
              <button type="button" className="link" onClick={retry}>
                もう一度作る
              </button>
            )}
            <button type="button" className="link" onClick={() => mute(true)}>
              載せない
            </button>
          </div>
        </>
      )}
    </>
  );
}
