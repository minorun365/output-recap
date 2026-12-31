// このアプリの画面の Origin。よその画面からの送信と、Google ログインの戻り先の検査に使う。
const ORIGINS = new Set(
  [process.env.SITE_URL, ...(process.env.EXTRA_ORIGINS ?? '').split(',')].filter((origin) => !!origin),
);
export const isOwnOrigin = (origin: string | undefined) => ORIGINS.has(origin);
