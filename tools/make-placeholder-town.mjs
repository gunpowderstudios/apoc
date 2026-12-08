// Builds kickstarter/models/placeholder-town.glb: a stand-in for Tim's Cinema 4D town,
// so the Kickstarter viewer can be built and tested before the real GLB exists.
// It uses the same conventions the real export should follow (see kickstarter/README.md):
//   - nulls named  HS_<id>   mark hotspots (labels you can click)
//   - cameras named CAM_<nn> are the stops of the guided tour, in name order
// Run:  npm install  (once)  then  node tools/make-placeholder-town.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import draco3d from 'draco3dgltf';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import { draco } from '@gltf-transform/functions';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const board = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/board.json'), 'utf8'));
const S = 0.1;                                   // 1 board pixel = 0.1 m
const W = board.width * S, H = board.height * S;
const P = (px, py) => [px * S - W / 2, py * S - H / 2];   // board pixels -> x,z (metres)

// footprint w x d and height (metres) per building; default is a 9 x 7 x 10 m shop
const SIZE = {
  hospital: [16, 10, 22], police: [12, 10, 14], offices: [10, 10, 34], deptstore: [16, 10, 16],
  steel: [14, 10, 18], powerplant: [14, 12, 16], prison: [14, 10, 10], church: [8, 10, 12],
  school: [14, 8, 10], theater: [12, 8, 14], trainstation: [12, 6, 9], boatyard: [10, 8, 6],
  citydump: [12, 10, 3], salvage: [12, 8, 4], library: [10, 8, 11], bigstorage: [12, 10, 9],
  gas: [8, 6, 5], casino: [12, 9, 16], basketball: [10, 7, 0.4], harbor: [8, 6, 7],
  firestation: [9, 8, 9], truckstop: [10, 8, 6],
};
const COLOUR = {
  house: [0.36, 0.22, 0.14], civic: [0.26, 0.29, 0.33], shop: [0.42, 0.33, 0.22],
  industry: [0.17, 0.16, 0.15], hazard: [0.55, 0.30, 0.04], roof: [0.05, 0.05, 0.05],
  tree: [0.05, 0.14, 0.04], trunk: [0.09, 0.05, 0.03],
};
const KIND = id =>
  id.startsWith('house') ? 'house'
  : ['hospital', 'police', 'church', 'library', 'school', 'trainstation', 'prison', 'firestation', 'theater', 'harbor'].includes(id) ? 'civic'
  : ['steel', 'powerplant', 'salvage', 'citydump', 'boatyard', 'bigstorage', 'truckstop'].includes(id) ? 'industry'
  : id.startsWith('dumpster') ? 'hazard' : 'shop';

// ---------------------------------------------------------------- simple mesh builder
const groups = {};
function box(group, cx, cy, cz, w, h, d) {
  const g = groups[group] ??= { pos: [], nor: [], idx: [] };
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy, y1 = cy + h, z0 = cz - d / 2, z1 = cz + d / 2;
  const faces = [
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]],
    [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], [-1, 0, 0]],
    [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0]],
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]],
    [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]],
  ];
  for (const [a, b, c, e, n] of faces) {
    const base = g.pos.length / 3;
    g.pos.push(...a, ...b, ...c, ...e); for (let i = 0; i < 4; i++) g.nor.push(...n);
    g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

const hotspots = [];
for (const n of board.nodes) {
  if (n.kind !== 'building' || n.id === 'park') continue;
  const [x, z] = P(n.x, n.y);
  const dump = n.id.startsWith('dumpster');
  const [w, d, h] = dump ? [3, 2, 1.6] : n.id.startsWith('house') ? [6, 6, 7] : (SIZE[n.id] || [9, 7, 10]);
  box(KIND(n.id), x, 0, z, w, h, d);
  if (h > 2) box('roof', x, h, z, w + 0.4, 0.5, d + 0.4);
  if (n.id === 'church') box('civic', x, h, z - d / 2 + 2, 2.5, 10, 2.5);
  if (n.id === 'steel' || n.id === 'powerplant') box('industry', x + w / 2 - 2, h, z, 2, 14, 2);
  hotspots.push({ id: n.id, at: [x, h + 3, z] });
}
// Central Park: some low-poly trees
const park = board.nodes.find(n => n.id === 'park');
const [px, pz] = P(park.x, park.y);
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let i = 0; i < 40; i++) {
  const x = px + (rnd() - 0.5) * 36, z = pz + (rnd() - 0.5) * 30, s = 0.7 + rnd() * 0.6;
  box('trunk', x, 0, z, 0.5 * s, 2 * s, 0.5 * s); box('tree', x, 2 * s, z, 3 * s, 4 * s, 3 * s);
}
hotspots.push({ id: 'park', at: [px, 9, pz] });

// ---------------------------------------------------------------- glTF document
const doc = new Document();
const buf = doc.createBuffer();
const scene = doc.createScene('Hope Falls (placeholder)');
const root = doc.createNode('Town'); scene.addChild(root);

const mat = (name, rgb, rough = 0.85) =>
  doc.createMaterial(name).setBaseColorFactor([...rgb, 1]).setRoughnessFactor(rough).setMetallicFactor(0);
function addMesh(name, pos, nor, idx, material, uv) {
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf))
    .setMaterial(material);
  if (uv) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buf));
  root.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
}
for (const [g, d] of Object.entries(groups)) addMesh('Blocks_' + g, d.pos, d.nor, d.idx, mat('M_' + g, COLOUR[g]));

// ground: the printed board artwork
const jpg = await sharp(path.join(ROOT, board.image)).resize(2048).jpeg({ quality: 78 }).toBuffer();
const tex = doc.createTexture('board').setImage(jpg).setMimeType('image/jpeg');
const ground = mat('M_board', [1, 1, 1], 0.95).setBaseColorTexture(tex);
addMesh('Board', [-W / 2, 0, -H / 2, -W / 2, 0, H / 2, W / 2, 0, H / 2, W / 2, 0, -H / 2], [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
  [0, 1, 2, 0, 2, 3], ground, [0, 0, 0, 1, 1, 1, 1, 0]);
// table edge under the board
box('roof', 0, -2, 0, W + 4, 1.4, H + 4);
const t = groups.roof; // re-emit just the slab as its own mesh
addMesh('Table', t.pos.slice(-60), t.nor.slice(-60), [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11, 12, 13, 14, 12, 14, 15, 16, 17, 18, 16, 18, 19], mat('M_table', [0.12, 0.1, 0.09]));

// hotspot nulls
for (const h of hotspots) root.addChild(doc.createNode('HS_' + h.id).setTranslation(h.at));

// tour cameras (look-at -> quaternion; glTF cameras look down their local -Z)
function lookQuat(eye, target) {
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const norm = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const z = norm(sub(eye, target)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
  const tr = m00 + m11 + m22; let q;
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s]; }
  else if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = 2 * Math.sqrt(1 + m22 - m00 - m11); q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
  return q;
}
const at = id => hotspots.find(h => h.id === id).at;
const SHOTS = [
  ['CAM_01_overview', [0, 150, 175], [0, 0, 5]],
  ['CAM_02_park', [at('park')[0] - 10, 32, at('park')[2] + 48], [at('park')[0], 0, at('park')[2]]],
  ['CAM_03_hospital', [at('hospital')[0] - 30, 26, at('hospital')[2] + 38], [at('hospital')[0], 8, at('hospital')[2]]],
  ['CAM_04_police', [at('police')[0] - 34, 22, at('police')[2] + 22], [at('police')[0], 5, at('police')[2]]],
  ['CAM_05_casino', [at('casino')[0] - 30, 24, at('casino')[2] + 36], [at('casino')[0], 5, at('casino')[2] + 5]],
  ['CAM_06_prison', [at('prison')[0] + 28, 30, at('prison')[2] + 34], [at('prison')[0], 3, at('prison')[2]]],
  ['CAM_07_church', [at('church')[0] + 30, 20, at('church')[2] + 26], [at('church')[0], 8, at('church')[2]]],
];
for (const [name, eye, target] of SHOTS) {
  const cam = doc.createCamera(name).setType('perspective').setYFov(0.8).setZNear(0.5).setZFar(2000).setAspectRatio(16 / 9);
  root.addChild(doc.createNode(name).setCamera(cam).setTranslation(eye).setRotation(lookQuat(eye, target)));
}

// ---------------------------------------------------------------- compress + write
doc.createExtension(KHRDracoMeshCompression).setRequired(true);
await doc.transform(draco());
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(), 'draco3d.decoder': await draco3d.createDecoderModule(),
});
const out = path.join(ROOT, 'kickstarter/models/placeholder-town.glb');
await io.write(out, doc);
console.log('wrote', path.relative(ROOT, out), (fs.statSync(out).size / 1e6).toFixed(2), 'MB,', hotspots.length, 'hotspots,', SHOTS.length, 'cameras');
