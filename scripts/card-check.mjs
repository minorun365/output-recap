// カード画像を件数の違う例で描く。余白は scripts/card-margins.py で測る。使い方: npm run build:api のあと node scripts/card-check.mjs <出力先> [--ogp]
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const f = resolve(root, 'dist/api/card-check.mjs');
await build({ stdin: { contents: "export * as card from './api/src/card.ts';", resolveDir: root, loader: 'ts' },
  outfile: f, bundle: true, platform: 'node', format: 'esm', banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
const { card } = await import(pathToFileURL(f).href);
const CASES = {
  three: [{ talk: 24, blog: 28, book: 4, host: 0 }, '登壇が月2回って、スライド作る時間どこで取ってるんですか', 'minorun365'],
  hostTop: [{ talk: 3, blog: 5, book: 1, host: 24 }, '', 'minorun365'],
  host1: [{ talk: 150, blog: 0, book: 0, host: 120 }, '', ''],
  host2: [{ talk: 150, blog: 130, book: 0, host: 120 }, '', ''],
  host3: [{ talk: 150, blog: 130, book: 12, host: 120 }, '', ''],
  host4d: [{ talk: 2400, blog: 0, book: 0, host: 1200 }, '', ''],
  four: [{ talk: 12, blog: 24, book: 1, host: 6 }, '主催は2か月に1回、会場押さえるだけで一仕事そう。', 'sample_dev'],
  two: [{ talk: 2, blog: 9, book: 0, host: 0 }, 'ブログ9本、ちゃんと全部公開までこぎつけたんですね', ''],
  one: [{ talk: 0, blog: 3, book: 0, host: 0 }, 'ブログ3本、書き切ったの地味にすごい。', 'abcdefghij_12345'],
  big: [{ talk: 110, blog: 26, book: 3, host: 20 }, 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほ', 'minorun365'],
  wide: [{ talk: 999, blog: 999, book: 999, host: 999 }, '月83回ペースって、移動だけで月が終わりそうですね', 'minorun365'],
  // 種類が2つの人：いいね数の分かる記事があるとき、無いときは月ごとの活動
  twoTop: [{ talk: 18, blog: 24, book: 0, host: 0 }, '', 'minorun365', { top: { title: 'Bedrock AgentCoreでAIエージェントを本番運用するまでの全手順とハマりどころ、そして運用で気をつけたいこと', likes: 1412, from: 'Qiita' } }],
  twoMonths: [{ talk: 18, blog: 24, book: 0, host: 0 }, '', 'minorun365', { months: { blog: [2, 1, 3, 2, 1, 2, 4, 1, 2, 3, 2, 1], talk: [1, 2, 1, 0, 2, 1, 1, 3, 2, 3, 1, 1] } }],
  twoHost: [{ talk: 150, blog: 0, book: 0, host: 120 }, '', '', { months: { talk: [9, 12, 15, 10, 11, 14, 13, 16, 12, 18, 10, 10], host: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10] } }],
};
for (const [n, [c, say, hd, ex]] of Object.entries(CASES)) writeFileSync(resolve(process.argv[2], n + '.png'), await card.png(c, hd || undefined, undefined, ex));
// 一言つきの古い結果のページも同じ余白で描けるか
writeFileSync(resolve(process.argv[2], 'old-say.png'), await card.png(CASES.three[0], 'minorun365', CASES.three[1]));
// サイトのOGP画像（web/public/ogp.png）も同じ描き方で作る
if (process.argv[3] === '--ogp') writeFileSync(resolve(root, 'web/public/ogp.png'), await card.png({ talk: 12, blog: 24, book: 1, host: 6 }));
console.log('done');
