// 複数の画面で使う部品
import { useEffect, useState, type ReactNode } from 'react';
import { APP_NAME, YEAR, countParts, type Counts } from '../../shared';
import { ApiError } from './api';

export const messageOf = (
  e: unknown,
  fallback = 'うまく処理できませんでした。少し待ってからもう一度お試しください。',
) => (e instanceof ApiError ? e.message : fallback);

/** ID や番号の入力欄で、ブラウザの補完と自動修正を止める */
export const PLAIN_INPUT = {
  type: 'text',
  autoComplete: 'off',
  autoCapitalize: 'none',
  autoCorrect: 'off',
  spellCheck: false,
} as const;

/** 左上のアプリ名を押すと、最初の画面へ戻る確認を出す */
export function TopBar({ progress, onHome, children }: { progress: number; onHome: () => void; children?: ReactNode }) {
  return (
    <div className="top">
      <div className="bar">
        <button type="button" className="name" onClick={onHome}>
          # {APP_NAME}
        </button>
        {children}
      </div>
      <div className="prog">
        <i style={{ width: `${Math.round(progress)}%` }} />
      </div>
    </div>
  );
}

export function Title({ children, sub }: { children: ReactNode; sub?: string }) {
  return (
    <header>
      <h1>{children}</h1>
      {sub && <p>{sub}</p>}
    </header>
  );
}

export function Sheet({ children, onClose, over }: { children: ReactNode; onClose?: () => void; over?: boolean }) {
  return (
    <div className={over ? 'sheet over' : 'sheet'} onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <div role="dialog" aria-modal="true">
        {children}
      </div>
    </div>
  );
}

export function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const set = (n: number) => onChange(Math.min(999, Math.max(0, n)));
  return (
    <div className="row step">
      <h2>{label}</h2>
      <div className="pm">
        <button type="button" aria-label={`${label}を1減らす`} onClick={() => set(value - 1)}>
          −
        </button>
        <input
          className="num"
          type="text"
          inputMode="numeric"
          aria-label={`${label}の数`}
          value={String(value)}
          maxLength={3}
          onFocus={(e) => e.target.select()}
          onChange={(e) => set(Number(e.target.value.replace(/\D/g, '')))}
        />
        <button type="button" aria-label={`${label}を1増やす`} onClick={() => set(value + 1)}>
          ＋
        </button>
      </div>
    </div>
  );
}

/** 待っている間に出すイラスト。ポーズと下の文を同じ間隔で替える */
export function Mate({ poses, texts }: { poses: string[]; texts: string[] }) {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTurn((n) => n + 1), 2200);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="mate" role="status">
      <div className="fig">
        {poses.map((pose, i) => (
          <img
            key={pose}
            src={`/chara/${pose}.webp`}
            alt=""
            width={300}
            height={400}
            className={i === turn % poses.length ? 'on' : ''}
          />
        ))}
      </div>
      <p>{texts[turn % texts.length]}</p>
    </div>
  );
}

/** カード画像の枠。画像が届くまでは枠の中にイラストを出し、白い面だけの時間を作らない */
export function CardBox({ src, counts }: { src?: string; counts: Counts }) {
  const [loaded, setLoaded] = useState<string>();
  const ready = !!src && loaded === src;
  return (
    <div className="cardbox">
      {!ready && <Mate poses={['note', 'page']} texts={['カード画像を作っています']} />}
      {src && (
        <img
          className={ready ? 'cardimg on' : 'cardimg'}
          src={src}
          width={1200}
          height={630}
          alt={`${YEAR}年のアウトプット。${countParts(counts).join('、')}`}
          onLoad={() => setLoaded(src)}
        />
      )}
    </div>
  );
}
