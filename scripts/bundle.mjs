// Lambda の中身と、手元の確認用スクリプトを esbuild で1本にまとめる共通の設定
import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const bundle = (options) =>
  build({
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    // CommonJS の依存が require を使うため
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    ...options,
  });

/** TypeScript のコードを dist/api に組んで読み込む。書体と wasm を使うので、先に npm run build:api を流しておく */
export async function load(name, contents) {
  const outfile = resolve(root, 'dist/api', `${name}.mjs`);
  await bundle({ stdin: { contents, resolveDir: root, loader: 'ts' }, outfile });
  return import(pathToFileURL(outfile).href);
}
