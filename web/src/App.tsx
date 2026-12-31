import { useEffect, useRef, useState } from 'react';
import { post } from './api';
import { arrival } from './arrival';
import { GiveSheet, TakeSheet, claim } from './handoff';
import { Intro, Terms, introSeen } from './intro';
import { back } from './login';
import { ASK, accept, asking, initial, load, progress, save, type State } from './state';
import { AskStep } from './steps/ask';
import { FinishStep } from './steps/finish';
import { PickStep } from './steps/pick';
import { SearchStep, useCollect } from './steps/search';
import { Sheet, TopBar, messageOf } from './ui';

type SheetName = 'give' | 'take' | 'terms' | 'saved' | 'checking' | 'home';
const INTRO_FADE_MS = 450;
const returned = back && !('failed' in back) ? back : undefined;

export function App() {
  const [opened] = useState(load);
  const [state, setState] = useState<State>(opened);
  const [sheet, setSheet] = useState<SheetName | undefined>(returned && 'checking');
  const [googleError, setGoogleError] = useState(
    back && !returned ? 'Googleログインを確かめられませんでした。もう一度お試しください。' : '',
  );
  // 合言葉つきのリンクや結果のページから来た人は、導入の画面を見ているか、同じ説明を読んでいる
  const [intro, setIntro] = useState<'show' | 'leaving' | 'gone'>(() =>
    introSeen.get() || back || arrival.code || arrival.start ? 'gone' : 'show',
  );
  const [notice, setNotice] = useState('');
  const collect = useCollect(setState);
  const close = () => setSheet(undefined);

  useEffect(() => save(state), [state]);

  // 合言葉と Google の引換券は1回しか使えないので、開発時の二重実行でも1回だけ送る
  const received = useRef(false);
  useEffect(() => {
    if (received.current) return;
    received.current = true;
    if (arrival.start) introSeen.set(true);
    if (arrival.code)
      claim(arrival.code)
        .then(setState)
        .catch((e) => setNotice(messageOf(e)));
    if (!returned) return;
    const { mode, ...ticket } = returned;
    const exchange = async () => {
      if (mode === 'save') {
        await post('/api/keep', { ...ticket, state: opened });
        setSheet('saved');
        return;
      }
      const kept = accept((await post<{ state: unknown }>('/api/keep', ticket)).state);
      if (!kept) throw new Error('unknown state');
      setState(kept);
      setSheet(undefined);
    };
    exchange().catch((e) => {
      setSheet(undefined);
      setGoogleError(messageOf(e, '保存した続きを読めませんでした。'));
    });
  }, [opened]);

  const go = (step: State['step']) => {
    setNotice('');
    setState((p) => ({ ...p, step }));
  };
  const start = () => {
    introSeen.set(true);
    setIntro('leaving');
    setTimeout(() => setIntro('gone'), INTRO_FADE_MS);
  };
  // 入力と選択を消して、導入の画面から出し直す
  const reset = () => {
    introSeen.set(false);
    setState(initial());
    setNotice('');
    setIntro('show');
    close();
  };

  const step = { state, update: setState, go };
  return (
    <>
      <TopBar progress={progress(state)} onHome={() => setSheet('home')}>
        {state.step === 1 && asking(state) === ASK.kinds && (
          <button type="button" className="link" onClick={() => setSheet('take')}>
            続きを開く
          </button>
        )}
      </TopBar>
      {state.step === 1 && (
        <AskStep
          {...step}
          notice={notice}
          collect={(inputs, guessed) => {
            setNotice('');
            collect(inputs, guessed, state.kinds.host);
          }}
        />
      )}
      {state.step === 2 && <SearchStep {...step} />}
      {state.step === 3 && <PickStep {...step} />}
      {state.step === 4 && <FinishStep {...step} onHandoff={() => setSheet('give')} />}

      {sheet === 'home' && (
        <Sheet onClose={close}>
          <h2>最初の画面に戻りますか？</h2>
          <p>入れたIDや選んだ内容をリセットして、トップ画面に戻ります。</p>
          <button type="button" className="btn wide" onClick={reset}>
            リセットして戻る
          </button>
          <button type="button" className="btn wide ghost" onClick={close}>
            やめる
          </button>
        </Sheet>
      )}
      {sheet === 'give' && <GiveSheet state={state} onClose={close} />}
      {sheet === 'take' && (
        <TakeSheet
          onClose={close}
          onState={(taken) => {
            setState(taken);
            close();
          }}
        />
      )}
      {sheet === 'checking' && (
        <Sheet>
          <h2>Googleアカウントを確かめています</h2>
          <p>このままお待ちください。</p>
        </Sheet>
      )}
      {sheet === 'saved' && (
        <Sheet onClose={close}>
          <h2>保存しました</h2>
          <p>
            別の端末でこのサイトを開き、「続きを開く」からGoogleでログインすると、続きが開きます。400日のあいだ置いておきます。
          </p>
          <button type="button" className="btn wide ghost" onClick={close}>
            閉じる
          </button>
        </Sheet>
      )}
      {googleError && (
        <Sheet onClose={() => setGoogleError('')}>
          <h2>Googleログイン</h2>
          <p className="msg ng">{googleError}</p>
          <button type="button" className="btn wide ghost" onClick={() => setGoogleError('')}>
            閉じる
          </button>
        </Sheet>
      )}
      {intro !== 'gone' && <Intro leaving={intro === 'leaving'} onStart={start} onTerms={() => setSheet('terms')} />}
      {sheet === 'terms' && <Terms onClose={close} />}
    </>
  );
}
