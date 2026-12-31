// 続きを別の端末で開く。6桁の合言葉か、Google アカウントで渡す。
import { useEffect, useState } from 'react';
import { post } from './api';
import { GOOGLE_MARK, googleOn, startGoogle, type Mode } from './login';
import { accept, type State } from './state';
import { Sheet, messageOf } from './ui';

const CODE_LENGTH = 6;

/** 合言葉と引き換えに、別の端末の状態を受け取る。合言葉は1回しか使えない */
export async function claim(code: string): Promise<State> {
  const { state } = await post<{ state: unknown }>('/api/handoff/claim', { code });
  const accepted = accept(state);
  if (!accepted) throw new Error('unknown state');
  return accepted;
}

function GoogleButton({ label, mode }: { label: string; mode: Mode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!googleOn) return null;
  const start = async () => {
    setBusy(true);
    setError('');
    try {
      await startGoogle(mode);
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="btn wide ghost gbtn" disabled={busy} onClick={start}>
        <span dangerouslySetInnerHTML={{ __html: GOOGLE_MARK }} />
        {label}
      </button>
      {error && <p className="msg ng">{error}</p>}
      <p className="or">{mode === 'save' ? 'または、合言葉で渡す' : 'または、合言葉を入れる'}</p>
    </>
  );
}

export function GiveSheet({ state, onClose }: { state: State; onClose: () => void }) {
  // 開いた時点の状態を渡す
  const [given] = useState(state);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    post<{ code: string }>('/api/handoff', { state: given })
      .then((r) => setCode(r.code))
      .catch((e) => setError(messageOf(e)));
  }, [given]);
  const copy = () =>
    navigator.clipboard?.writeText(`${location.origin}/#c=${code}`).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <Sheet onClose={onClose}>
      <h2>別の端末で続ける</h2>
      <GoogleButton label="Googleでログインして保存する" mode="save" />
      {error && <p className="msg ng">{error}</p>}
      {!error && !code && <p>合言葉を作っています。</p>}
      {!error && code && (
        <>
          <p>
            続きを開きたい端末で下のサイトを開き、「続きを開く」にこの数字を入れてください。10分間、1回だけ使えます。
          </p>
          <div className="code">{code}</div>
          <p className="site">{location.host}</p>
          <button type="button" className="btn wide ghost" onClick={copy}>
            {copied ? 'コピーしました' : '別のブラウザ用のURLをコピー'}
          </button>
        </>
      )}
      <button type="button" className="btn wide ghost" onClick={onClose}>
        閉じる
      </button>
    </Sheet>
  );
}

export function TakeSheet({ onClose, onState }: { onClose: () => void; onState: (s: State) => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      onState(await claim(code));
    } catch (e) {
      setError(messageOf(e, '引き継ぐ内容を読めませんでした。もう一度合言葉を作ってください。'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet onClose={onClose}>
      <h2>続きを開く</h2>
      <GoogleButton label="Googleでログインして開く" mode="load" />
      <p>スマホの「別の端末で続ける」に出た6桁の数字を入れてください。</p>
      <input
        className="codein"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={CODE_LENGTH}
        value={code}
        placeholder="000000"
        aria-label="6桁の合言葉"
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
        onKeyDown={(e) => e.key === 'Enter' && code.length === CODE_LENGTH && submit()}
      />
      {error && <p className="msg ng">{error}</p>}
      <button type="button" className="btn wide" disabled={code.length !== CODE_LENGTH || busy} onClick={submit}>
        続きを開く
      </button>
      <button type="button" className="btn wide ghost" onClick={onClose}>
        閉じる
      </button>
    </Sheet>
  );
}
