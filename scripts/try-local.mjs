// 手元で集める処理とカード画像を試す。使い方: node scripts/try-local.mjs <出力先の png>
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const f = resolve(root, 'dist/api/try.mjs');
await build({ stdin: { contents: "export * as sources from './api/src/sources.ts'; export * as card from './api/src/card.ts';", resolveDir: root, loader: 'ts' },
  outfile: f, bundle: true, platform: 'node', format: 'esm', banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
const { sources, card } = await import(pathToFileURL(f).href);
const none = async () => [];
for (const [s, id] of [['qiita', 'minorun365'], ['zenn', 'https://zenn.dev/minorun365'], ['note', '@minorun365'], ['speakerdeck', 'speakerdeck.com/minorun365'], ['docswell', 'minorun365'], ['book', '御田稔'], ['hatena', 'https://jawsug-tokyo.hatenablog.com/']]) {
  try {
    const items = await sources.collect(s, sources.normalize(s, id), none);
    console.log(s, items.length, items[0] ? `${items[0].date} ${items[0].title.slice(0, 30)}` : '');
  } catch (e) { console.log(s, 'ERR', e.constructor.name, e.message); }
}
const t = Date.now();
writeFileSync(process.argv[2], await card.png({ talk: 73, blog: 26, book: 2, host: 12 }, '登壇が月6回って、移動だけで月が終わりそうですね', 'minorun365'));
console.log('card ms', Date.now() - t);
