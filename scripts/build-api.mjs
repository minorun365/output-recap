// Lambda の中身を組む。dist/api は API（書体と resvg の wasm を同梱）、dist/admin は監視ダッシュボード。
import { cpSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { bundle, root } from './bundle.mjs';

const buildLambda = async (entry, out) => {
  rmSync(out, { recursive: true, force: true });
  await bundle({
    entryPoints: [resolve(root, entry)],
    outfile: resolve(out, 'index.mjs'),
    minify: true,
    legalComments: 'none',
  });
};
const api = resolve(root, 'dist/api');
const admin = resolve(root, 'dist/admin');
await Promise.all([buildLambda('api/src/handler.ts', api), buildLambda('api/src/admin/admin.ts', admin)]);

const fonts = resolve(root, 'node_modules/@expo-google-fonts/noto-sans-jp');
cpSync(resolve(fonts, '700Bold/NotoSansJP_700Bold.ttf'), resolve(api, 'fonts/NotoSansJP-Bold.ttf'));
cpSync(resolve(fonts, '900Black/NotoSansJP_900Black.ttf'), resolve(api, 'fonts/NotoSansJP-Black.ttf'));
cpSync(resolve(fonts, 'LICENSE_FONT'), resolve(api, 'fonts/LICENSE_FONT'));
cpSync(resolve(root, 'node_modules/@resvg/resvg-wasm/index_bg.wasm'), resolve(api, 'resvg.wasm'));
console.log('built', api, admin);
