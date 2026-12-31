import type { Ev } from './events.js';
import type { Reply } from './http.js';

/** 1回の呼び出しの間だけ使う値 */
export type Context = {
  path: string;
  /** パスの中の番号（正規表現の1つ目のかっこ） */
  id: string;
  /** POST の本文。中身は各操作で検査してから使う */
  body: Record<string, unknown>;
  /** 送信元 IP のハッシュ */
  ip: string;
  /** 通しの検査からの呼び出しか */
  tester: boolean;
  /** 監視ダッシュボードに残す記録。各操作が中身を足し、handler が最後に1行だけ書く */
  event?: Ev;
};

export type Route = {
  method: 'GET' | 'POST';
  path: string | RegExp;
  handle: (ctx: Context) => Promise<Reply>;
};
