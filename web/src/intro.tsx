// 初めて開いたときだけ出す導入の画面と、利用規約。
import { APP_NAME, YEAR } from '../../shared';
import { Sheet } from './ui';

const KEY = 'matome-taro:intro';
/** 導入の画面を見たことを、このブラウザに残す。保存領域が使えない設定でも動かす */
export const introSeen = {
  get: () => {
    try {
      return !!localStorage.getItem(KEY);
    } catch {
      return false;
    }
  },
  set: (seen: boolean) => {
    try {
      if (seen) localStorage.setItem(KEY, '1');
      else localStorage.removeItem(KEY);
    } catch {
      /* 次に開いたときも導入の画面を出す */
    }
  },
};

export function Intro({ leaving, onStart, onTerms }: { leaving: boolean; onStart: () => void; onTerms: () => void }) {
  return (
    <div className={leaving ? 'ob out' : 'ob'}>
      <div className="ob-in">
        <div className="nm rise"># {APP_NAME}</div>
        <div className="lead">
          <h1 className="rise d1">
            {YEAR}年のアウトプットを、
            <br />
            いっしょに振り返りましょう
          </h1>
          <p className="rise d2">登壇・ブログ・書籍・主催の数を集めて、1枚の画像にします。</p>
        </div>
        <div className="act rise d3">
          <button type="button" className="start" onClick={onStart}>
            はじめる
          </button>
          <p>
            はじめると、
            <a
              href="/terms.html"
              onClick={(e) => {
                e.preventDefault();
                onTerms();
              }}
            >
              利用規約とプライバシーポリシー
            </a>
            に同意したことになります
          </p>
        </div>
      </div>
    </div>
  );
}

// 文面は web/public/terms.html と同じ（アドレスで開ける版。Google の確認と検索エンジン向け）。直すときは両方を直す
export function Terms({ onClose }: { onClose: () => void }) {
  return (
    <Sheet over onClose={onClose}>
      <h2>利用規約とプライバシーポリシー</h2>
      <h3>使うときの約束</h3>
      <p>
        個人が作っている無料のアプリです。集めた件数の正しさは保証しません。予告なく止めたり、作りを変えたりすることがあります。
      </p>
      <h3>受け取る情報</h3>
      <p>
        入れたID・著者名・グループ名は、公開されている記事やスライド、イベントを探すためだけに使います。結果のページに載せる一言を作るときは、選んだ記事・登壇・書籍などのタイトルと日付、媒体の名前をAI（AnthropicのClaude。Amazon
        Bedrockを通すことがあります）へ送ります。入れたIDとXのユーザー名は送りません。
      </p>
      <h3>残る情報</h3>
      <p>
        投稿用の結果のページを作ると、件数・Xのユーザー名・載せると決めた一言を400日置きます。途中の入力はこのブラウザの中にだけ置きます。Googleでログインして続きを保存すると、選んだ内容を400日置きます。Googleから受け取るのは利用者を見分ける番号だけで、メールアドレスと名前は受け取りません。広告とアクセス解析は入れていません。不正なアクセスとして遮断した通信は、接続元のIPアドレスとアクセス先を90日記録します。
      </p>
      <h3>問い合わせ</h3>
      <p>消してほしい結果があるときは mail@minoruonda.com へ連絡してください。作っている人：御田 稔（みのるん）</p>
      <button type="button" className="btn wide ghost" onClick={onClose}>
        閉じる
      </button>
    </Sheet>
  );
}
