// Optimise the raw GLB scenes for web delivery (glTF-Transform + meshoptimizer).
// Lossless topology: no decimation. Steps: dedup -> prune -> quantize -> meshopt (EXT_meshopt_compression).
// Input: build/models-raw/*.glb   Output: public/models/*.glb + public/models/manifest.json
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const raw = resolve(root, 'build/models-raw');
const out = resolve(root, 'public/models');
mkdirSync(out, { recursive: true });

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder,
  'meshopt.decoder': MeshoptDecoder,
});

const report = JSON.parse(readFileSync(resolve(raw, 'report.json'), 'utf8'));
const manifest = {};
for (const name of ['balance', 'perpetro']) {
  const doc = await io.read(resolve(raw, `${name}.glb`));
  await doc.transform(
    dedup(),
    prune({ keepExtras: true }),
    // 14-bit positions on a ~0.26 m model keep sub-0.02 mm precision; normals 10-bit.
    quantize({ quantizePosition: 14, quantizeNormal: 10 }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  const file = resolve(out, `${name}.glb`);
  await io.write(file, doc);
  const bytes = statSync(file).size;
  manifest[name] = { file: `models/${name}.glb`, bytes, rawBytes: report[name].raw_glb_bytes, ...report[name] };
  console.log(`${name}.glb  raw ${report[name].raw_glb_bytes} B  ->  ${bytes} B`);
}
writeFileSync(resolve(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
