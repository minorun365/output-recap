// 画面と API で共有する型と定数
export const YEAR = 2026;
export const APP_NAME = 'アウトプットまとめ太郎';
// ヘッダーの表記と同じにする（そのまま X のハッシュタグになる）
export const HASHTAG = `#${APP_NAME}`;

export type SourceId =
  'qiita' | 'zenn' | 'note' | 'hatena' | 'speakerdeck' | 'docswell' | 'connpass' | 'group' | 'book';
// blog＝記事、slide＝登壇スライド、event＝イベント（登壇か主催かは本人が選ぶ）、book＝書籍
export type Kind = 'blog' | 'slide' | 'event' | 'book';
// src は画面が付ける（どの入力欄から来た候補か）
// roles は connpass の API で分かった役割（登壇・主催）。画面では選んだ状態で出す
// sig は、タイトルがサーバーの取ってきたままであることの署名（一言を作るときに確かめる）
// likes は いいね数を返す媒体（いまは Qiita だけ）の記事にだけ付く
export type Item = {
  id: string;
  kind: Kind;
  title: string;
  url: string;
  date?: string;
  from: string;
  src?: SourceId;
  likes?: number;
  roles?: { talk?: true; host?: true };
  sig?: string;
};
export type Counts = { talk: number; blog: number; book: number; host: number };
export type Candidate = { candId: string };
// 結果のページに載せる一言の候補
export type Comment = { sayId: string; says: string[] };
// 種類が2つの人のカードに足す中身。months は種類ごとの1〜12月の件数、top はいいねがいちばん多い記事（サーバーが Qiita で確かめた題と数）
export type Months = Partial<Record<keyof Counts, number[]>>;
export type Top = { title: string; likes: number; from: string };
export type CardExtra = { months?: Months; top?: Top };

export const SOURCES: { id: SourceId; label: string; placeholder: string; field?: string }[] = [
  { id: 'qiita', label: 'Qiita', placeholder: 'ユーザーID' },
  { id: 'zenn', label: 'Zenn', placeholder: 'ユーザーID' },
  { id: 'note', label: 'note', placeholder: 'ユーザーID' },
  { id: 'hatena', label: 'はてなブログ', placeholder: 'example.hatenablog.com' },
  { id: 'speakerdeck', label: 'Speaker Deck', placeholder: 'ユーザーID' },
  { id: 'docswell', label: 'Docswell', placeholder: 'ユーザーID' },
  { id: 'connpass', label: 'connpass', placeholder: 'ニックネーム' },
  { id: 'group', label: 'connpassグループ', field: 'connpass', placeholder: 'グループのID（例 jawsug）' },
  { id: 'book', label: '書籍', field: '著者名', placeholder: '例 山田太郎' },
];

// 数える4つの種類。label と unit は、カード画像・投稿の文面・結果のページで使う
export const CATEGORIES: { id: keyof Counts; label: string; unit: string }[] = [
  { id: 'talk', label: '登壇', unit: '件' },
  { id: 'blog', label: 'ブログ', unit: '本' },
  { id: 'book', label: '書籍', unit: '冊' },
  { id: 'host', label: 'イベント主催', unit: '回' },
];
export const CATEGORY_IDS = CATEGORIES.map((category) => category.id);

/** 投稿の文面・結果のページの説明・画像の代替テキストに並べる件数。0件の種類は出さない（「書籍 0冊」と書かない） */
export function countParts(counts: Counts): string[] {
  const parts = CATEGORIES.filter(({ id }) => counts[id] > 0).map(
    ({ id, label, unit }) => `${label} ${counts[id]}${unit}`,
  );
  return parts.length ? parts : ['登壇 0件'];
}
