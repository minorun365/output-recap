import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { APP_NAME, HASHTAG, SOURCES, YEAR, countParts, type Candidate, type Comment, type Counts, type Item, type SourceId } from '../../shared';
import { ApiError, post, postQueued } from './api';
import { GOOGLE_MARK, back, googleOn, startGoogle, type Mode } from './login';
import { accept, asks, cardExtra, counts, defaults, filled, guess, initial, load, merge, save, works, type Kinds, type State } from './state';

const WD = '日月火水木金土';
const day = (s?: string) => {
  if (!s) return '';
  const t = new Date(`${s}T00:00:00+09:00`);
  return `${t.getMonth() + 1}/${t.getDate()}（${WD[t.getDay()]}）`;
};
const GROUPS: { title: string; ids: SourceId[] }[] = [
  { title: 'ブログ', ids: ['qiita', 'zenn', 'note', 'hatena'] },
  { title: '登壇', ids: ['speakerdeck', 'docswell', 'connpass'] },
  { title: '主催', ids: ['group'] },
  { title: '書籍', ids: ['book'] },
];
const UNITS: [keyof Counts, string, string][] = [['talk', '登壇', '件'], ['blog', 'ブログ', '本'], ['book', '書籍', '冊'], ['host', '主催', '回']];
// 待っている間に出すイラスト。ポーズと下の文を同じ間隔で替える
const SEEK: Record<SourceId, string> = {
  qiita: 'Qiitaの記事を数えています', zenn: 'Zennの記事を数えています', note: 'noteの記事を数えています', hatena: 'はてなブログを読んでいます',
  speakerdeck: 'スライドをめくっています', docswell: 'スライドをめくっています', connpass: '登壇したイベントを探しています',
  group: '主催したイベントを探しています', book: '国会図書館で本を探しています',
};
function Mate({ poses, texts, pop, tall }: { poses: string[]; texts: string[]; pop?: boolean; tall?: boolean }) {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((n) => n + 1), 2200); return () => clearInterval(t); }, []);
  return (
    <div className={`mate${pop ? ' pop' : ''}${tall ? ' tall' : ''}`} role="status">
      <div className="fig">{poses.map((p, k) => <img key={p} src={`/chara/${p}.webp`} alt="" width={300} height={400} className={k === i % poses.length ? 'on' : ''} />)}</div>
      <p>{texts[i % texts.length]}</p>
    </div>
  );
}
// カード画像の枠。画像が届くまでは枠の中にイラストを出し、白い面だけの時間を作らない
function CardBox({ src, alt }: { src: string; alt: string }) {
  const [ok, setOk] = useState(false);
  useEffect(() => setOk(false), [src]);
  return (
    <div className="cardbox">
      {!ok && <Mate poses={['note', 'page']} texts={['カード画像を作っています']} />}
      {src && <img className={`cardimg${ok ? ' on' : ''}`} src={src} width={1200} height={630} alt={alt} onLoad={() => setOk(true)} />}
    </div>
  );
}
const candKey = (c: Counts, handle: string) => `${c.talk}.${c.blog}.${c.book}.${c.host}.${handle}`;
const msgOf = (e: unknown) => (e instanceof ApiError ? e.message : 'うまく処理できませんでした。少し待ってからもう一度お試しください。');

// 左上のアプリ名を押したときに、最初の画面へ戻る確認を出す
const HomeCtx = createContext<() => void>(() => undefined);
function Head({ step, title, sub, right }: { step: number; title: string; sub?: string; right?: ReactNode }) {
  const home = useContext(HomeCtx);
  return (
    <>
      <div className="top">
        <div className="bar"><button type="button" className="name" onClick={home}># {APP_NAME}</button>{right}</div>
        <div className="prog"><i style={{ width: `${Math.round(step)}%` }} /></div>
      </div>
      <header><h1>{title}</h1>{sub && <p>{sub}</p>}</header>
    </>
  );
}
function CountLine({ c }: { c: Counts }) {
  return <div className="cnt4">{UNITS.map(([k, l]) => <span key={k}><b>{c[k]}</b>{l}</span>)}</div>;
}
function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div className="row step">
      <h2>{label}</h2>
      <div className="pm">
        <button type="button" aria-label={`${label}を1減らす`} onClick={() => onChange(Math.max(0, value - 1))}>−</button>
        <input className="num" type="text" inputMode="numeric" aria-label={`${label}の数`} value={String(value)} maxLength={3}
          onFocus={(e) => e.target.select()} onChange={(e) => onChange(Math.min(999, Number(e.target.value.replace(/\D/g, '')) || 0))} />
        <button type="button" aria-label={`${label}を1増やす`} onClick={() => onChange(Math.min(999, value + 1))}>＋</button>
      </div>
    </div>
  );
}
function Sheet({ children, onClose, over }: { children: ReactNode; onClose: () => void; over?: boolean }) {
  return <div className={over ? 'sheet over' : 'sheet'} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}><div role="dialog" aria-modal="true">{children}</div></div>;
}

// 初めて開いたときだけ出す導入の画面。見たことはこのブラウザの保存領域に残す
const INTRO_KEY = 'matome-taro:intro';
function Intro({ out, onStart, onTerms }: { out: boolean; onStart: () => void; onTerms: () => void }) {
  return (
    <div className={out ? 'ob out' : 'ob'}>
      <div className="ob-in">
        <div className="nm rise"># {APP_NAME}</div>
        <div className="lead">
          <h1 className="rise d1">{YEAR}年のアウトプットを、<br />いっしょに振り返りましょう</h1>
          <p className="rise d2">登壇・ブログ・書籍・主催の数を集めて、1枚の画像にします。</p>
        </div>
        <div className="act rise d3">
          <button type="button" className="start" onClick={onStart}>はじめる</button>
          <p>はじめると、<a href="/terms.html" onClick={(e) => { e.preventDefault(); onTerms(); }}>利用規約とプライバシーポリシー</a>に同意したことになります</p>
        </div>
      </div>
    </div>
  );
}
// 文面は web/public/terms.html と同じ（アドレスで開ける版。Google の確認と検索エンジン向け）。直すときは両方を直す
function Terms({ onClose }: { onClose: () => void }) {
  return (
    <Sheet over onClose={onClose}>
      <h2>利用規約とプライバシーポリシー</h2>
      <h3>使うときの約束</h3>
      <p>個人が作っている無料のアプリです。集めた件数の正しさは保証しません。予告なく止めたり、作りを変えたりすることがあります。</p>
      <h3>受け取る情報</h3>
      <p>入れたID・著者名・グループ名は、公開されている記事やスライド、イベントを探すためだけに使います。結果のページに載せる一言を作るときは、選んだ記事・登壇・書籍などのタイトルと日付、媒体の名前をAI（AnthropicのClaude。Amazon Bedrockを通すことがあります）へ送ります。入れたIDとXのユーザー名は送りません。</p>
      <h3>残る情報</h3>
      <p>投稿用の結果のページを作ると、件数・Xのユーザー名・載せると決めた一言を400日置きます。途中の入力はこのブラウザの中にだけ置きます。Googleでログインして続きを保存すると、選んだ内容を400日置きます。Googleから受け取るのは利用者を見分ける番号だけで、メールアドレスと名前は受け取りません。広告とアクセス解析は入れていません。不正なアクセスとして遮断した通信は、接続元のIPアドレスとアクセス先を90日記録します。</p>
      <h3>問い合わせ</h3>
      <p>消してほしい結果があるときは mail@minoruonda.com へ連絡してください。作っている人：御田 稔（みのるん）</p>
      <button type="button" className="btn wide ghost" onClick={onClose}>閉じる</button>
    </Sheet>
  );
}

export function App() {
  const [s, setS] = useState<State>(load);
  const [sheet, setSheet] = useState<'give' | 'take' | 'terms' | 'saved' | 'gwait' | 'home' | null>(back && !('failed' in back) ? 'gwait' : null);
  const [gmsg, setGmsg] = useState(back && 'failed' in back ? 'Googleログインを確かめられませんでした。もう一度お試しください。' : '');
  // 合言葉つきのリンクで来た人は、別の端末で導入の画面を見ているので出さない
  const [intro, setIntro] = useState<'show' | 'out' | 'gone'>(() => { try {
    // 他の人の結果のページの「自分もまとめてみる」から来た人（/#start）。同意の一文は結果のページで見せてあるので、導入の画面を出さずに最初の質問から始める
    if (location.hash === '#start') { localStorage.setItem(INTRO_KEY, '1'); history.replaceState(null, '', location.pathname); return 'gone'; }
    return localStorage.getItem(INTRO_KEY) || back || /^#c=\d{6}$/.test(location.hash) ? 'gone' : 'show'; } catch { return 'show'; } });
  const start = () => { try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* 保存領域が使えない設定でも進める */ } setIntro('out'); setTimeout(() => setIntro('gone'), 450); };
  const [note, setNote] = useState('');
  // 入力と選択を消して、導入の画面から出し直す
  const reset = () => {
    try { localStorage.removeItem(INTRO_KEY); } catch { /* 保存領域が使えない設定でも戻す */ }
    setS(initial()); setNote(''); setGmsg(''); setSheet(null); setIntro('show');
  };
  const main = useRef<HTMLElement>(null);
  const up = useCallback((f: (p: State) => State) => setS((p) => f(p)), []);
  useEffect(() => { save(s); }, [s]);
  useEffect(() => { main.current?.scrollTo(0, 0); setNote(''); }, [s.step, s.tab]);

  // 同じスマホの別のブラウザへ移るときは、URL の末尾の合言葉で続きを開く
  useEffect(() => {
    const m = /^#c=(\d{6})$/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname);
    post<{ state: unknown }>('/api/handoff/claim', { code: m[1] }).then((r) => { const n = accept(r.state); if (n) setS(n); }).catch((e) => setNote(msgOf(e)));
  }, []);

  // Google から戻ってきたら、預ける・引くを1回だけ行う（引換券は1回しか使えないので、開発時の二重実行も避ける）
  const used = useRef(false);
  useEffect(() => {
    if (!back || 'failed' in back || used.current) return;
    used.current = true;
    const { mode, ...ticket } = back;
    (mode === 'save'
      ? post('/api/keep', { ...ticket, state: s }).then(() => setSheet('saved'))
      : post<{ state: unknown }>('/api/keep', ticket).then((r) => { const n = accept(r.state); if (!n) throw new Error(); setS(n); setSheet(null); })
    ).catch((e) => { setSheet(null); setGmsg(e instanceof ApiError ? e.message : '保存した続きを読めませんでした。'); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const c = counts(s);
  const go = (step: State['step']) => up((p) => ({ ...p, step }));

  // 2：媒体ごとに別々に呼び、終わった順に出す。guessed は「よく使うID」を当てはめた媒体で、無くても誤りではない
  const collect = (inputs: State['inputs'], guessed: boolean) => {
    const targets = SOURCES.filter((x) => (inputs[x.id] ?? '').trim());
    up((p) => ({
      ...p, step: 2, inputs, runs: Object.fromEntries(targets.map((t) => [t.id, { status: 'run' }])),
      items: p.items.filter((x) => x.src && targets.some((t) => t.id === x.src)),
    }));
    for (const t of targets) {
      // 主催も数える人と、媒体ごとに入れた人には、connpass の管理イベントも集める
      postQueued<{ items: Item[] }>('/api/collect', { source: t.id, id: inputs[t.id], ...(t.id === 'connpass' ? { host: s.kinds.host || !guessed } : {}) })
        .then(({ items }) => up((p) => {
          const all = merge(p.items, items, t.id);
          return { ...p, items: all, picks: defaults(all, p.picks), runs: { ...p.runs, [t.id]: items.length ? { status: 'done', n: items.length } : { status: 'none' } } };
        }))
        .catch((e) => {
          const st = e instanceof ApiError ? e.status : 0;
          const miss = st === 404 || (guessed && st === 400);
          up((p) => ({ ...p, items: p.items.filter((x) => x.src !== t.id), runs: { ...p.runs, [t.id]: miss ? { status: 'none' } : { status: 'error', msg: msgOf(e) } } }));
        });
    }
  };
  const drop = (id: SourceId) => up((p) => ({ ...p, items: p.items.filter((x) => x.src !== id), runs: { ...p.runs, [id]: { status: 'off' } } }));

  // 4：件数か名前が変わったときだけ、カード画像の下見を作り直す
  const extra = cardExtra(s);
  const key = `${candKey(c, s.handle.trim())}.${extra.top ?? ''}.${JSON.stringify(extra.months ?? {})}`;
  const [sayErr, setSayErr] = useState('');
  useEffect(() => {
    if (s.step !== 4 || s.cand?.key === key) return;
    let alive = true;
    setSayErr('');
    post<Candidate>('/api/cand', { counts: c, handle: s.handle.trim() || undefined, ...extra })
      .then((r) => { if (alive) up((p) => ({ ...p, cand: { candId: r.candId, key }, say: 0 })); })
      .catch((e) => { if (alive) setSayErr(msgOf(e)); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.step, key, s.cand]);

  // 4：載せる一言の候補。選んだ記事や登壇が変わったときだけ作り直す
  const mine = s.step === 4 ? works(s) : [];
  const wordKey = mine.map((x) => x.sig).join('');
  const [wordErr, setWordErr] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!wordKey || s.mute || s.comment?.key === wordKey) return;
    let alive = true;
    setWordErr(false);
    post<Comment>('/api/comment', { items: mine })
      .then((r) => { if (alive) up((p) => ({ ...p, comment: { ...r, key: wordKey }, say: 0 })); })
      .catch(() => { if (alive) setWordErr(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wordKey, s.mute, retry, s.comment]);
  const comment = wordKey && !s.mute && s.comment?.key === wordKey ? s.comment : undefined;
  const thinking = !!wordKey && !s.mute && !comment && !wordErr;

  const [posting, setPosting] = useState(false);
  // 件数は0件の種類を外し、2つずつ1行に並べる
  const parts = countParts(c);
  const lines = parts.length > 2 ? [parts.slice(0, 2).join('／'), parts.slice(2).join('／')] : [parts.join('／')];
  const text = `${HASHTAG} で私の${YEAR}年をまとめました！\n${lines.join('\n')}`;
  const postToX = async () => {
    if (!s.cand) return;
    // 先に空のタブを開いておく（結果の URL を待ってから開くと、ブラウザが新しいタブを止めるため）
    const w = window.open('', '_blank');
    setPosting(true);
    try {
      const r = await post<{ url: string }>('/api/result', { candId: s.cand.candId, ...(comment ? { sayId: comment.sayId, say: s.say } : {}) });
      const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(r.url)}`;
      if (w) w.location.href = intent; else location.href = intent;
    } catch (e) {
      w?.close();
      setNote(msgOf(e));
      // 下見と一言は1日で消える。消えていたら作り直す
      if (e instanceof ApiError && e.status === 400) up((p) => ({ ...p, cand: undefined, comment: undefined }));
    } finally { setPosting(false); }
  };

  let body: ReactNode;
  if (s.step === 1) {
    const order = asks(s.kinds);
    const at = Math.max(0, order.indexOf(s.sub));
    const sub = (n: State['sub']) => up((p) => ({ ...p, sub: n }));
    const last = at === order.length - 1;
    const forward = () => (last ? collect(guess(s.kinds, s.mainId.trim(), s.inputs), true) : sub(order[at + 1]));
    const back = <button type="button" className="btn ghost" onClick={() => sub(s.sub === 9 ? 0 : order[at - 1] ?? 0)}>戻る</button>;
    // 上の進捗バー（%）。質問に答えるたびに大きく進んで見えるよう、最初の画面を20%から始めて質問の画面に20〜60%を割り当てる。
    // 探す画面は60〜84%（探し終えた媒体の割合で伸びる）、選ぶ画面は92%、できあがりは100%
    const prog = s.sub === 9 ? 50 : 20 + (at / Math.max(1, order.length)) * 40;
    const names = SOURCES.filter((x) => (s.kinds.blog && ['qiita', 'zenn', 'note', 'hatena'].includes(x.id)) || (s.kinds.talk && ['speakerdeck', 'docswell', 'connpass'].includes(x.id))).map((x) => x.label);
    const big = (id: string, label: string, value: string, placeholder: string, mode: 'email' | 'text', onChange: (v: string) => void, max: number) => (
      <div className="big">
        <input id={id} type="text" aria-label={label} value={value} placeholder={placeholder} inputMode={mode === 'email' ? 'url' : 'text'} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={max} enterKeyHint="next"
          onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && (s.sub !== 1 || s.mainId.trim())) forward(); }} />
      </div>
    );
    if (s.sub === 9) {
      const any = filled(s).length > 0;
      body = (
        <>
          <Head step={prog} title="媒体ごとにIDを入れる" />
          <main ref={main}>
            {GROUPS.map((g) => (
              <div key={g.title}>
                <p className="grp">{g.title}</p>
                <div className="form">
                  {g.ids.map((id) => {
                    const src = SOURCES.find((x) => x.id === id)!;
                    return (
                      <label className="fr" key={id}>
                        <span>{src.field ?? src.label}</span>
                        <input id={`in-${id}`} type="text" value={s.inputs[id] ?? ''} placeholder={src.placeholder} inputMode={id === 'book' ? 'text' : 'url'} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={80}
                          onChange={(e) => up((p) => ({ ...p, inputs: { ...p.inputs, [id]: e.target.value } }))} />
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </main>
          <footer>{back}<button type="button" className="btn" disabled={!any} onClick={() => collect(s.inputs, false)}>集める</button></footer>
        </>
      );
    } else if (order[at] === 0) {
      const none = !Object.values(s.kinds).some(Boolean);
      const TILES: [keyof Kinds, string, string][] = [['talk', '登壇', 'イベントで話した'], ['blog', 'ブログ', '記事を書いた'], ['book', '書籍', '本を書いた'], ['host', '主催', 'イベントを開いた']];
      body = (
        <>
          <Head step={prog} title={`${YEAR}年、何をしましたか？`} sub="当てはまるものを押してください。" right={<button type="button" className="link" onClick={() => setSheet('take')}>続きを開く</button>} />
          <main ref={main}>
            {note && <p className="msg ng">{note}</p>}
            <div className="tiles">
              {TILES.map(([k, t, d]) => (
                <button type="button" key={k} className={`tile ${s.kinds[k] ? 'on' : ''}`} aria-pressed={s.kinds[k]} onClick={() => up((p) => ({ ...p, kinds: { ...p.kinds, [k]: !p.kinds[k] } }))}><i />{t}<small>{d}</small></button>
              ))}
            </div>
            {s.items.length > 0 && <button type="button" className="link" style={{ margin: '12px 8px 0' }} onClick={() => go(3)}>前に集めた結果を開く</button>}
          </main>
          <footer><button type="button" className="link" onClick={() => go(3)}>数を自分で入れる</button><button type="button" className="btn" disabled={none} onClick={forward}>次へ</button></footer>
        </>
      );
    } else if (order[at] === 1) {
      body = (
        <>
          <Head step={prog} title="よく使うIDを1つ入れてください" />
          <main ref={main}>
            {big('in-main', 'よく使うID', s.mainId, '例 minorun365', 'email', (v) => up((p) => ({ ...p, mainId: v.replace(/^@/, '').replace(/[^A-Za-z0-9_-]/g, '') })), 40)}
            <p className="hint">同じIDで {names.join('・')} を探します。</p>
            <div className="go"><button type="button" className="btn wide" disabled={!s.mainId.trim()} onClick={forward}>{last ? '探す' : '次へ'}</button></div>
            <button type="button" className="link" style={{ margin: '8px 12px 0' }} onClick={() => sub(9)}>媒体ごとにIDを入れる</button>
          </main>
          <footer>{back}</footer>
        </>
      );
    } else {
      const isBook = order[at] === 2;
      const key = isBook ? 'book' : 'group';
      body = (
        <>
          <Head step={prog} title={isBook ? '本の著者名を入れてください' : '主催しているconnpassグループは？'} />
          <main ref={main}>
            {big(`in-${key}`, isBook ? '著者名' : 'connpassグループのID', s.inputs[key] ?? '', isBook ? '例 山田太郎' : '例 jawsug', isBook ? 'text' : 'email', (v) => up((p) => ({ ...p, inputs: { ...p.inputs, [key]: v } })), 80)}
            <p className="hint">{isBook ? `国立国会図書館のデータから${YEAR}年の本を探します。` : 'グループのページのアドレス「◯◯.connpass.com」の◯◯を入れてください。'}</p>
            <div className="go"><button type="button" className="btn wide" onClick={forward}>{last ? '探す' : '次へ'}</button></div>
          </main>
          <footer>{back}</footer>
        </>
      );
    }
  } else if (s.step === 2) {
    const targets = filled(s);
    const st = (id: SourceId) => s.runs[id]?.status ?? 'idle';
    const running = targets.filter((t) => st(t.id) === 'run');
    const found = targets.filter((t) => st(t.id) === 'done');
    const miss = targets.filter((t) => st(t.id) === 'none');
    const bad = targets.filter((t) => st(t.id) === 'error');
    const done = running.length === 0;
    body = (
      <>
        <Head step={60 + (targets.length ? (targets.length - running.length) / targets.length : 1) * 24} title={!done ? '探しています' : found.length ? `${found.length}か所で見つかりました` : '見つかりませんでした'} />
        <main ref={main} className="found">
          {!done && <Mate poses={['magnify', 'book', 'page', 'note']} texts={running.map((t) => SEEK[t.id])} />}
          {[...found, ...running].map((t) => (
            <div className="row" key={t.id}>
              <div className="src"><h2>{t.label}</h2>
                {st(t.id) === 'run' ? <div className="st run">探しています</div> : <div className="st">{s.runs[t.id]?.n}件<button type="button" className="link" aria-label={`${t.label}を外す`} onClick={() => drop(t.id)}>外す</button></div>}
              </div>
            </div>
          ))}
          {done && miss.length > 0 && <p className="miss">{miss.map((t) => t.label).join('・')}は見つかりませんでした。</p>}
          {bad.length > 0 && <p className="miss ng">{bad.map((t) => t.label).join('・')}は取れませんでした。次の画面で数を自分で入れられます。</p>}
          {done && <button type="button" className="link" style={{ margin: '4px 10px 0' }} onClick={() => up((p) => ({ ...p, step: 1, sub: 9 }))}>媒体ごとにIDを入れる</button>}
        </main>
        <footer><button type="button" className="btn ghost" onClick={() => go(1)}>戻る</button><button type="button" className="btn" disabled={!done} onClick={() => go(3)}>選ぶ</button></footer>
      </>
    );
  } else if (s.step === 3) {
    const set = (id: string, k: 'talk' | 'host' | 'on') => up((p) => ({ ...p, picks: { ...p.picks, [id]: { ...p.picks[id], [k]: !p.picks[id]?.[k] } } }));
    const extra = (k: keyof Counts, n: number) => up((p) => ({ ...p, extra: { ...p.extra, [k]: n } }));
    const byDate = (a: Item, b: Item) => (b.date ?? '').localeCompare(a.date ?? '');
    const talks = s.items.filter((x) => x.kind === 'slide' || x.kind === 'event').sort(byDate);
    const list = s.items.filter((x) => x.kind === s.tab).sort(byDate);
    // 1つでも集め終えた媒体があるか（数だけを自分で入れる使い方と、文言を分ける）
    const collected = Object.values(s.runs).some((r) => r && r.status !== 'idle' && r.status !== 'run');
    body = (
      <>
        <Head step={92} title="数えるものを選ぶ" />
        <div className="tabs">
          <button type="button" className={s.tab === 'talk' ? 'on' : ''} onClick={() => up((p) => ({ ...p, tab: 'talk' }))}>登壇・主催</button>
          <button type="button" className={s.tab === 'blog' ? 'on' : ''} onClick={() => up((p) => ({ ...p, tab: 'blog' }))}>ブログ</button>
          <button type="button" className={s.tab === 'book' ? 'on' : ''} onClick={() => up((p) => ({ ...p, tab: 'book' }))}>書籍</button>
        </div>
        <main ref={main}>
          {s.tab === 'talk' ? (
            <>
              {talks.length === 0 && <p className="empty">{collected ? '候補は見つかりませんでした。下の欄に回数を入れてください。' : '登壇と主催の回数を入れてください。'}</p>}
              {talks.map((x) => (
                <div className="row ev" key={x.id}>
                  <h2>{x.title}</h2>
                  <div className="line">
                    <div className="meta">{day(x.date)}{x.date ? '・' : ''}<a href={x.url} target="_blank" rel="noreferrer">{x.from}</a></div>
                    <div className="two">
                      <button type="button" className={s.picks[x.id]?.talk ? 'on' : ''} aria-label="登壇した" aria-pressed={!!s.picks[x.id]?.talk} onClick={() => set(x.id, 'talk')}>登壇</button>
                      <button type="button" className={s.picks[x.id]?.host ? 'on' : ''} aria-label="主催した" aria-pressed={!!s.picks[x.id]?.host} onClick={() => set(x.id, 'host')}>主催</button>
                    </div>
                  </div>
                </div>
              ))}
              <h3>{talks.length ? '出てこない回を足す' : '回数を入れる'}</h3>
              <Stepper label="登壇" value={s.extra.talk} onChange={(n) => extra('talk', n)} />
              <Stepper label="主催" value={s.extra.host} onChange={(n) => extra('host', n)} />
            </>
          ) : (
            <>
              {list.length === 0 && <p className="empty">{collected ? '候補は見つかりませんでした。下の欄に数を入れてください。' : `${s.tab === 'blog' ? 'ブログ' : '書籍'}の数を入れてください。`}</p>}
              {list.map((x) => (
                <button type="button" className={`row ck ${s.picks[x.id]?.on ? 'on' : ''}`} key={x.id} aria-pressed={!!s.picks[x.id]?.on} onClick={() => set(x.id, 'on')}>
                  <i /><span><h2>{x.title}</h2><div className="meta">{[day(x.date), x.from].filter(Boolean).join('・')}</div></span>
                </button>
              ))}
              <h3>{list.length ? '出てこないものを足す' : '数を入れる'}</h3>
              <Stepper label={s.tab === 'blog' ? 'ブログ' : '書籍'} value={s.extra[s.tab]} onChange={(n) => extra(s.tab as 'blog' | 'book', n)} />
            </>
          )}
          <button type="button" className="link" style={{ margin: '4px 8px' }} onClick={() => go(1)}>IDを入れ直す</button>
        </main>
        <footer><CountLine c={c} /><button type="button" className="btn" disabled={c.talk + c.blog + c.book + c.host === 0} onClick={() => go(4)}>次へ</button></footer>
      </>
    );
  } else {
    const ready = s.cand?.key === key;
    const img = ready ? `/api/card/${s.cand!.candId}.png` : '';
    body = (
      <>
        <Head step={100} title="できあがり" />
        <main ref={main}>
          {sayErr ? <p className="msg ng">{sayErr}</p> : !ready ? <CardBox src="" alt="" /> : (
            <>
              <CardBox src={img} alt={`${YEAR}年のアウトプット。${countParts(c).join('、')}`} />
              <h3>カードに入れる名前</h3>
              <Handle value={s.handle} onCommit={(v) => up((p) => ({ ...p, handle: v }))} />
              {wordKey && (
                <>
                  <h3>結果のページに載せる一言</h3>
                  {s.mute ? <button type="button" className="link say-on" onClick={() => up((p) => ({ ...p, mute: false }))}>一言を載せる</button> : (
                    <>
                      <div className="say" aria-live="polite">
                        <img src={`/chara/${comment ? 'idea' : 'think'}.webp`} width={300} height={400} alt="" />
                        <p>{comment ? comment.says[s.say] ?? comment.says[0] : thinking ? '何て言おうか考えています' : '一言を作れませんでした'}</p>
                      </div>
                      <div className="say-act">
                        {comment && comment.says.length > 1 && <button type="button" className="link" onClick={() => up((p) => ({ ...p, say: (p.say + 1) % comment.says.length }))}>別の一言にする</button>}
                        {wordErr && <button type="button" className="link" onClick={() => { setWordErr(false); setRetry((n) => n + 1); }}>もう一度作る</button>}
                        <button type="button" className="link" onClick={() => up((p) => ({ ...p, mute: true }))}>載せない</button>
                      </div>
                    </>
                  )}
                </>
              )}
              <h3>投稿の文面</h3>
              <div className="post">{text}{'\n'}（このあとに結果のURLが付きます）</div>
              <button type="button" className="btn wide" disabled={posting || thinking} onClick={postToX}>Xに投稿する</button>
              <a className="btn wide ghost" href={img} download={`output-${YEAR}.png`}>画像を保存する</a>
              {note && <p className="msg ng">{note}</p>}
            </>
          )}
        </main>
        <footer><button type="button" className="btn ghost" onClick={() => go(3)}>選び直す</button><button type="button" className="link" onClick={() => setSheet('give')}>別の端末で続ける</button></footer>
      </>
    );
  }

  return (
    <HomeCtx.Provider value={() => setSheet('home')}>
      {body}
      {sheet === 'home' && (
        <Sheet onClose={() => setSheet(null)}>
          <h2>最初の画面に戻りますか？</h2>
          <p>入れたIDや選んだ内容をリセットして、トップ画面に戻ります。</p>
          <button type="button" className="btn wide" onClick={reset}>リセットして戻る</button>
          <button type="button" className="btn wide ghost" onClick={() => setSheet(null)}>やめる</button>
        </Sheet>
      )}
      {sheet === 'give' && <Give state={s} onClose={() => setSheet(null)} />}
      {sheet === 'gwait' && <Sheet onClose={() => undefined}><h2>Googleアカウントを確かめています</h2><p>このままお待ちください。</p></Sheet>}
      {sheet === 'saved' && <Sheet onClose={() => setSheet(null)}><h2>保存しました</h2><p>別の端末でこのサイトを開き、「続きを開く」からGoogleでログインすると、続きが開きます。400日のあいだ置いておきます。</p><button type="button" className="btn wide ghost" onClick={() => setSheet(null)}>閉じる</button></Sheet>}
      {gmsg && <Sheet onClose={() => setGmsg('')}><h2>Googleログイン</h2><p className="msg ng">{gmsg}</p><button type="button" className="btn wide ghost" onClick={() => setGmsg('')}>閉じる</button></Sheet>}
      {intro !== 'gone' && <Intro out={intro === 'out'} onStart={start} onTerms={() => setSheet('terms')} />}
      {sheet === 'terms' && <Terms onClose={() => setSheet(null)} />}
      {sheet === 'take' && <Take onClose={() => setSheet(null)} onState={(n) => { setS(n); setSheet(null); }} />}
    </HomeCtx.Provider>
  );
}

// 打つたびに画像を作り直さないよう、入力欄を離れたときに反映する
function Handle({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <div className="form">
      <label className="fr">
        <span>Xのユーザー名</span>
        <input id="in-handle" type="text" value={v} placeholder="なくてもOK" inputMode="url" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={16} enterKeyHint="done"
          onChange={(e) => setV(e.target.value.replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, ''))} onBlur={() => { if (v !== value) onCommit(v); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </label>
    </div>
  );
}
function GoogleButton({ label, mode }: { label: string; mode: Mode }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!googleOn) return null;
  return (
    <>
      <button type="button" className="btn wide ghost gbtn" disabled={busy} onClick={() => { setBusy(true); setErr(''); startGoogle(mode).catch((e) => { setErr(msgOf(e)); setBusy(false); }); }}>
        <span dangerouslySetInnerHTML={{ __html: GOOGLE_MARK }} />{label}
      </button>
      {err && <p className="msg ng">{err}</p>}
      <p className="or">{mode === 'save' ? 'または、合言葉で渡す' : 'または、合言葉を入れる'}</p>
    </>
  );
}
function Give({ state, onClose }: { state: State; onClose: () => void }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    post<{ code: string }>('/api/handoff', { state }).then((r) => setCode(r.code)).catch((e) => setErr(msgOf(e)));
    // 開いた時点の状態を1回だけ渡す
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Sheet onClose={onClose}>
      <h2>別の端末で続ける</h2>
      <GoogleButton label="Googleでログインして保存する" mode="save" />
      {err ? <p className="msg ng">{err}</p> : !code ? <p>合言葉を作っています。</p> : (
        <>
          <p>続きを開きたい端末で下のサイトを開き、「続きを開く」にこの数字を入れてください。10分間、1回だけ使えます。</p>
          <div className="code">{code}</div>
          <p className="site">{location.host}</p>
          <button type="button" className="btn wide ghost" onClick={() => { navigator.clipboard?.writeText(`${location.origin}/#c=${code}`).then(() => setCopied(true), () => setCopied(false)); }}>{copied ? 'コピーしました' : '別のブラウザ用のURLをコピー'}</button>
        </>
      )}
      <button type="button" className="btn wide ghost" onClick={onClose}>閉じる</button>
    </Sheet>
  );
}
function Take({ onClose, onState }: { onClose: () => void; onState: (s: State) => void }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setErr('');
    try {
      const r = await post<{ state: unknown }>('/api/handoff/claim', { code });
      const n = accept(r.state);
      if (n) onState(n); else setErr('引き継ぐ内容を読めませんでした。もう一度合言葉を作ってください。');
    } catch (e) { setErr(msgOf(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet onClose={onClose}>
      <h2>続きを開く</h2>
      <GoogleButton label="Googleでログインして開く" mode="load" />
      <p>スマホの「別の端末で続ける」に出た6桁の数字を入れてください。</p>
      <input className="codein" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} placeholder="000000" aria-label="6桁の合言葉"
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} onKeyDown={(e) => { if (e.key === 'Enter' && code.length === 6) submit(); }} />
      {err && <p className="msg ng">{err}</p>}
      <button type="button" className="btn wide" disabled={code.length !== 6 || busy} onClick={submit}>続きを開く</button>
      <button type="button" className="btn wide ghost" onClick={onClose}>閉じる</button>
    </Sheet>
  );
}
