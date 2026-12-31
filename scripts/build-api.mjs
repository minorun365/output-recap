// Lambda の中身を dist/api へ組む（1本にまとめた index.mjs と、カード画像に使う書体・resvg の wasm）。
// 監視ダッシュボードは dist/admin へ別の Lambda として組む
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'dist/api');
rmSync(out, { recursive: true, force: true });
mkdirSync(resolve(out, 'fonts'), { recursive: true });
await build({
  entryPoints: [resolve(root, 'api/src/handler.ts')], outfile: resolve(out, 'index.mjs'),
  bundle: true, platform: 'node', target: 'node24', format: 'esm', minify: true, legalComments: 'none',
  // CommonJS の依存が require を使うため
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
const fonts = resolve(root, 'node_modules/@expo-google-fonts/noto-sans-jp');
cpSync(resolve(fonts, '700Bold/NotoSansJP_700Bold.ttf'), resolve(out, 'fonts/NotoSansJP-Bold.ttf'));
cpSync(resolve(fonts, '900Black/NotoSansJP_900Black.ttf'), resolve(out, 'fonts/NotoSansJP-Black.ttf'));
cpSync(resolve(fonts, 'LICENSE_FONT'), resolve(out, 'fonts/LICENSE_FONT'));
cpSync(resolve(root, 'node_modules/@resvg/resvg-wasm/index_bg.wasm'), resolve(out, 'resvg.wasm'));
const admin = resolve(root, 'dist/admin');
rmSync(admin, { recursive: true, force: true });
await build({
  entryPoints: [resolve(root, 'api/src/admin/admin.ts')], outfile: resolve(admin, 'index.mjs'),
  bundle: true, platform: 'node', target: 'node24', format: 'esm', minify: true, legalComments: 'none',
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
console.log('built', out, admin);
