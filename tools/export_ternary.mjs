// Exports what the 3D scene of the Ternary Digit Recognizer shows, computed with the project's own
// bit-exact JavaScript port (docs/demo/digits.js) and trained model (docs/demo/model.json):
// for each chosen camera frame, the raw image, the 14×14 input, the 256 hidden activations,
// the 10 logits and the connections that carry most of the winning score.
// Usage: node tools/export_ternary.mjs <dir with digits.cjs, model.json, frames.json>
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(process.argv[2] || resolve(root, 'research/downloads/ternary'));
const require = createRequire(import.meta.url);
const D = require(resolve(src, 'digits.cjs'));
const raw = JSON.parse(readFileSync(resolve(src, 'model.json'), 'utf8'));
const model = D.loadModel(raw);
const frames = JSON.parse(readFileSync(resolve(src, 'frames.json'), 'utf8'));

const CHOSEN = ['sheet_b/4_20261204_184600_000.txt', 'dev/8_03.txt'];
const TOP = 28;   // hidden neurons drawn with their connections

const out = { source: 'github.com/gttealainctorw/ternary-digit-recognizer: docs/demo/model.json, docs/demo/frames.json, docs/demo/digits.js', hidden: model.hidden, frames: [] };
for (const name of CHOSEN) {
  const f = frames.find((x) => x.source === name);
  if (!f) throw new Error(`frame not found: ${name}`);
  const img = Uint8Array.from(Buffer.from(f.hex, 'hex'));
  const st = D.preprocess(img, f.w, f.h, false);
  const r = D.infer(model, st.x);
  // hidden neurons ranked by how much they add to the winning logit
  const contrib = Array.from(r.h, (h, j) => [j, h * model.W2[j * 10 + r.pred]]).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]).slice(0, TOP);
  const l1 = [], l2 = [];
  for (const [j] of contrib) {
    for (let i = 0; i < 196; i++) {
      const t = model.T[i * model.hidden + j];
      if (st.x[i] && t) l1.push([i, j, t]);
    }
    l2.push([j, r.pred, model.W2[j * 10 + r.pred]]);
  }
  out.frames.push({
    source: name, label: f.label, pred: r.pred, margin: r.margin, w: f.w, h: f.h,
    img: Buffer.from(img).toString('base64'),
    x: Array.from(st.x), hid: Array.from(r.h), logits: Array.from(r.logits), l1, l2,
  });
  console.log(`${name}: label ${f.label}, pred ${r.pred}, margin ${r.margin}, ${l1.length} + ${l2.length} connections`);
}
mkdirSync(resolve(root, 'public/data'), { recursive: true });
const file = resolve(root, 'public/data/ternary.json');
writeFileSync(file, JSON.stringify(out));
console.log('wrote', file, Math.round(readFileSync(file).length / 1024), 'kB');
