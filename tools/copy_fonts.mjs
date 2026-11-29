// Copies the self-hosted WOFF2 files (latin + latin-ext subsets) and their OFL licences
// from the pinned @fontsource packages into public/fonts/.
import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const nm = resolve(root, 'node_modules');
const out = resolve(root, 'public/fonts');
mkdirSync(out, { recursive: true });

const fonts = [
  ['@fontsource-variable/funnel-display', ['funnel-display-latin-wght-normal.woff2', 'funnel-display-latin-ext-wght-normal.woff2'], 'OFL-FunnelDisplay.txt'],
  ['@fontsource-variable/funnel-sans', ['funnel-sans-latin-wght-normal.woff2', 'funnel-sans-latin-ext-wght-normal.woff2', 'funnel-sans-latin-wght-italic.woff2'], 'OFL-FunnelSans.txt'],
  ['@fontsource-variable/jetbrains-mono', ['jetbrains-mono-latin-wght-normal.woff2', 'jetbrains-mono-latin-ext-wght-normal.woff2'], 'OFL-JetBrainsMono.txt'],
];
for (const [pkg, files, licence] of fonts) {
  for (const f of files) copyFileSync(resolve(nm, pkg, 'files', f), resolve(out, f));
  copyFileSync(resolve(nm, pkg, 'LICENSE'), resolve(out, licence));
  console.log('copied', pkg, files.length, 'files');
}
