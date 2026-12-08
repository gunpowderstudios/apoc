// Shrinks a town GLB exported from Cinema 4D for the web viewer, keeping the HS_ hotspot
// nulls and CAM_ cameras (the stock "gltf-transform optimize" throws empty nulls away).
//   npm install                                   (once)
//   node tools/compress-town.mjs path/to/export.glb [kickstarter/models/town.glb] [--texture 4096]
// Geometry: Draco. Textures: WebP, longest side at most 4096 px (2048 is kinder to phones).
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import draco3d from 'draco3dgltf';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, draco, textureCompress, resample } from '@gltf-transform/functions';

const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const maxTex = +(opt('--texture') || 4096);
const [input, output = 'kickstarter/models/town.glb'] = args;
if (!input) { console.log('usage: node tools/compress-town.mjs export.glb [out.glb] [--texture 4096]'); process.exit(1); }

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const doc = await io.read(input);
const names = () => doc.getRoot().listNodes().map(n => n.getName());
const count = re => names().filter(n => re.test(n)).length;
const before = { hs: count(/^HS_/), cam: count(/^CAM_/) };

await doc.transform(
  dedup(),
  prune({ keepLeaves: true, keepAttributes: false }),
  resample(),
  weld(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [maxTex, maxTex] }),
  draco(),
);

fs.mkdirSync(path.dirname(output), { recursive: true });
await io.write(output, doc);
const mb = f => (fs.statSync(f).size / 1048576).toFixed(1) + ' MB';
console.log(`${input} (${mb(input)}) -> ${output} (${mb(output)})`);
console.log(`hotspot nulls HS_*: ${count(/^HS_/)} (was ${before.hs}), tour cameras CAM_*: ${count(/^CAM_/)} (was ${before.cam})`);
if (fs.statSync(output).size > 95 * 1048576) console.log('WARNING: over 95 MB. GitHub refuses files over 100 MB: try --texture 2048.');
