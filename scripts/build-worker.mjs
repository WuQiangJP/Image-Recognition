import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('public/assets', { recursive: true });
await build({
  entryPoints: ['public/worker/inference.worker.js'],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  outfile: 'public/assets/inference.worker.js',
  logLevel: 'info'
});
await mkdir('public/vendor/ort', { recursive: true });
for (const file of [
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.mjs'
]) {
  await copyFile(`node_modules/onnxruntime-web/dist/${file}`, `public/vendor/ort/${file}`);
}
await mkdir('public/docs', { recursive: true });
await copyFile('docs/model-contract.md', 'public/docs/model-contract.md');
await copyFile('docs/training.md', 'public/docs/training.md');
await mkdir('public/licenses', { recursive: true });
await copyFile('LICENSE', 'public/licenses/PROJECT-LICENSE.txt');
await copyFile('licenses/ONNXRUNTIME-LICENSE.txt', 'public/licenses/ONNXRUNTIME-LICENSE.txt');
await copyFile('licenses/ONNXRUNTIME-THIRD-PARTY-NOTICES.txt', 'public/licenses/ONNXRUNTIME-THIRD-PARTY-NOTICES.txt');