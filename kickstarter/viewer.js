// APOC · Hope Falls 3D town viewer (Kickstarter production tool).
// Separate from the test game: it shares only vendor/three.module.js and the icons.
// URL options:  ?model=models/other.glb   load a different GLB
//               ?edit                     authoring panel (copy views, pick hotspots, record video)
//               ?embed                    hide the title (for iframes)
//               ?tour                     start the guided tour as soon as it loads
//               ?quality=low|high         force the quality level
import * as THREE from 'three';
import { OrbitControls } from './vendor/jsm/controls/OrbitControls.js';
import { GLTFLoader } from './vendor/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from './vendor/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from './vendor/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from './vendor/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from './vendor/jsm/environments/RoomEnvironment.js';

export const VIEWER_VERSION = 'town viewer 1.0';
const $ = s => document.querySelector(s);
const Q = new URLSearchParams(location.search);
const EDIT = Q.has('edit'), EMBED = Q.has('embed');
const MOBILE = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
const LOW = Q.get('quality') === 'low' || (Q.get('quality') !== 'high' && MOBILE);
if (EMBED) document.body.classList.add('embed');

// ---------------------------------------------------------------- renderer, scene, camera
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.5 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;          // the town is static: draw shadows once, not every frame

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = THREE.MathUtils.degToRad(84);
controls.autoRotateSpeed = 0.5;

const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
const hemi = new THREE.HemisphereLight(0xcfd8ff, 0x3a2f25, 0.35);
scene.add(sun, sun.target, hemi);

let dirty = true;                               // render only when something changed (saves phone batteries)
const touch = () => { dirty = true; };
controls.addEventListener('change', touch);

function resize() {
  if (recording) return;
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix(); touch();
}
addEventListener('resize', resize);

// ---------------------------------------------------------------- config + model
let cfg = {}, model, box = new THREE.Box3(), size = 1, centre = new THREE.Vector3(), meshes = [];
const hotspots = [];                            // { key, title, text, pos, el }
const shots = [];                               // tour stops { title, text, pos, target, fov, hold }

async function boot() {
  try { cfg = await (await fetch('town.json', { cache: 'no-cache' })).json(); }
  catch (e) { console.warn('town.json missing or invalid', e); }
  $('#title').textContent = cfg.title || 'Hope Falls';
  $('#subtitle').textContent = cfg.subtitle || '';
  applyLook(cfg.look || {});
  resize();

  const draco = new DRACOLoader().setDecoderPath('vendor/jsm/libs/draco/gltf/');
  const ktx2 = new KTX2Loader().setTranscoderPath('vendor/jsm/libs/basis/').detectSupport(renderer);
  const loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);

  const tries = [Q.get('model'), cfg.model, cfg.fallbackModel, 'models/placeholder-town.glb'].filter(Boolean);
  let gltf, used;
  for (const url of [...new Set(tries)]) {
    try { gltf = await load(loader, url); used = url; break; }
    catch (e) { console.warn('could not load', url, e); }
  }
  if (!gltf) { $('#loadMsg').textContent = 'The town model could not be loaded.'; return; }
  console.info(`[viewer] ${VIEWER_VERSION}: loaded ${used}`);
  if (used.includes('placeholder')) $('#subtitle').textContent = (cfg.subtitle || '') + ' (Placeholder model: the real town is on its way.)';

  setup(gltf);
  $('#loading').classList.add('done');
  if (Q.has('tour')) startTour(); else idleSoon();
}

function load(loader, url) {
  const fill = $('#barFill'), msg = $('#loadMsg'), bar = fill.parentElement;
  return new Promise((ok, fail) => loader.load(url, ok, e => {
    const mb = (e.loaded / 1048576).toFixed(1);
    if (e.total) {
      const pct = Math.min(100, e.loaded / e.total * 100);
      bar.classList.remove('busy'); fill.style.width = pct + '%';
      msg.textContent = pct >= 100 ? 'Unpacking the town…' : `Loading the town… ${mb} of ${(e.total / 1048576).toFixed(1)} MB`;
    } else { bar.classList.add('busy'); msg.textContent = `Loading the town… ${mb} MB`; }
  }, fail));
}

function applyLook(l) {
  const bg = new THREE.Color(l.background || '#0e0f12');
  scene.background = bg;
  renderer.toneMappingExposure = l.exposure ?? 1;
  sun.intensity = l.sun ?? 2.6;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = l.environment ?? 0.6;
}

function setup(gltf) {
  model = gltf.scene;
  scene.add(model);
  model.updateMatrixWorld(true);
  const look = cfg.look || {};
  const shadows = look.shadows !== false;

  // bounds of the visible geometry only (nulls and cameras don't count)
  box.makeEmpty();
  model.traverse(o => {
    if (!o.isMesh) return;
    meshes.push(o);
    o.castShadow = o.receiveShadow = shadows;
    box.expandByObject(o);
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) if (m.map) m.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  });
  box.getCenter(centre);
  size = box.getSize(new THREE.Vector3()).length();
  camera.near = size / 800; camera.far = size * 20; camera.updateProjectionMatrix();
  controls.minDistance = size * 0.03;
  controls.maxDistance = size * 1.6;
  if (look.fog !== false) scene.fog = new THREE.Fog(scene.background, size * 1.4, size * 3.5);

  // sun + shadow box sized to the town
  const dir = new THREE.Vector3(...(look.sunDirection || [-0.55, 1, 0.45])).normalize();
  sun.position.copy(centre).addScaledVector(dir, size);
  sun.target.position.copy(centre);
  const sc = sun.shadow.camera, r = size * 0.55;
  sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.near = size * 0.1; sc.far = size * 2.5;
  sun.shadow.mapSize.setScalar(LOW ? 2048 : 4096);
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = size * 0.0004;
  sc.updateProjectionMatrix();
  renderer.shadowMap.needsUpdate = true;

  // hotspots: nulls named HS_<key>; only keys listed in town.json are shown (all of them in edit mode)
  const H = cfg.hotspots || {};
  model.traverse(o => {
    const m = /^HS_(.+)$/.exec(o.name);
    if (!m) return;
    const info = H[m[1]];
    if (!info && !EDIT) return;
    addPin(m[1], info?.title || m[1], info?.text || '(no text in town.json yet)', o.getWorldPosition(new THREE.Vector3()));
  });
  for (const [key, info] of Object.entries(H)) {           // hotspots given as numbers instead of nulls
    if (info.position && !hotspots.some(h => h.key === key)) addPin(key, info.title || key, info.text || '', new THREE.Vector3(...info.position));
  }

  // tour: cameras named CAM_* in the model, ordered by town.json or by name
  const cams = {};
  model.traverse(o => { if (o.isCamera && /^CAM_/i.test(o.name || o.parent?.name)) cams[o.name || o.parent.name] = o; });
  // glTF puts the camera on a child node in some exporters: index by both names
  model.traverse(o => { if (o.isCamera && o.parent && /^CAM_/i.test(o.parent.name)) cams[o.parent.name] = o; });
  const list = cfg.tour?.length ? cfg.tour : Object.keys(cams).sort().map(k => ({ camera: k, title: k.replace(/^CAM_\d*_?/i, '').replace(/_/g, ' ') }));
  for (const s of list) {
    let pos, target, fov;
    if (s.camera && cams[s.camera]) ({ pos, target, fov } = fromCamera(cams[s.camera]));
    else if (s.position && s.target) { pos = new THREE.Vector3(...s.position); target = new THREE.Vector3(...s.target); fov = s.fov; }
    else { console.warn('tour stop skipped (no camera or numbers):', s); continue; }
    shots.push({ title: s.title || '', text: s.text || '', pos, target, fov, hold: s.hold });
  }
  $('#tourBtn').hidden = !shots.length;

  home(false);
  if (EDIT) setupEdit();
}

function fromCamera(cam) {
  cam.updateMatrixWorld(true);
  const pos = cam.getWorldPosition(new THREE.Vector3());
  const fwd = cam.getWorldDirection(new THREE.Vector3());
  const hit = new THREE.Raycaster(pos, fwd).intersectObjects(meshes, false)[0];
  const target = hit ? hit.point : pos.clone().addScaledVector(fwd, size * 0.25);
  return { pos, target, fov: cam.isPerspectiveCamera ? cam.fov : undefined };
}

// ---------------------------------------------------------------- hotspot pins
function addPin(key, title, text, pos) {
  const el = document.createElement('button');
  el.className = 'pin';
  el.innerHTML = '<i></i><span></span>';
  el.querySelector('span').textContent = title;
  el.onclick = e => { e.stopPropagation(); openHotspot(h); };
  $('#pins').append(el);
  const h = { key, title, text, pos, el, occluded: false };
  hotspots.push(h);
}
const v = new THREE.Vector3();
function placePins() {
  const w = innerWidth, hgt = innerHeight;
  for (const h of hotspots) {
    v.copy(h.pos).project(camera);
    const off = v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1;
    h.el.classList.toggle('hidden', off || h.occluded);
    if (off) continue;
    h.el.style.transform = `translate(${(v.x + 1) / 2 * w - 7}px, ${(1 - v.y) / 2 * hgt - 7}px)`;
    h.el.classList.toggle('far', camera.position.distanceTo(h.pos) > size * 0.95);
  }
}
// hide pins behind buildings; done only when the camera comes to rest, because raycasts on a big model are slow
let occTimer;
function checkOcclusion() {
  clearTimeout(occTimer);
  occTimer = setTimeout(() => {
    const ray = new THREE.Raycaster();
    for (const h of hotspots) {
      const d = camera.position.distanceTo(h.pos);
      ray.set(camera.position, v.copy(h.pos).sub(camera.position).normalize());
      ray.far = d - size * 0.01;
      h.occluded = ray.intersectObjects(meshes, false).length > 0;
    }
    touch();
  }, 250);
}
controls.addEventListener('end', checkOcclusion);

let selected;
function openHotspot(h) {
  stopTour(); stopIdle();
  selected?.el.classList.remove('sel'); selected = h; h.el.classList.add('sel');
  showCard('', h.title, h.text);
  // fly in, keeping roughly the current viewing angle
  const dirToCam = camera.position.clone().sub(controls.target).normalize();
  dirToCam.y = Math.max(dirToCam.y, 0.45); dirToCam.normalize();
  flyTo(h.pos.clone().addScaledVector(dirToCam, size * 0.2), h.pos.clone(), camera.fov, 2.2);
}

function showCard(step, title, text) {
  $('#cardStep').textContent = step; $('#cardTitle').textContent = title; $('#cardText').textContent = text;
  const c = $('#card'); c.hidden = false; c.style.animation = 'none'; void c.offsetWidth; c.style.animation = '';
}
function hideCard() { $('#card').hidden = true; selected?.el.classList.remove('sel'); selected = null; }
$('#cardClose').onclick = () => { hideCard(); stopTour(); };

// ---------------------------------------------------------------- camera moves
let fly = null;
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
function flyTo(pos, target, fov, seconds = 3, done) {
  const p0 = camera.position.clone(), t0 = controls.target.clone(), f0 = camera.fov;
  // arc up a little on long moves so the camera doesn't skim through buildings
  const lift = Math.min(p0.distanceTo(pos) * 0.35, size * 0.25);
  const mid = p0.clone().lerp(pos, 0.5); mid.y += lift;
  fly = { p0, mid, p1: pos.clone(), t0, t1: target.clone(), f0, f1: fov || f0, start: performance.now(), ms: seconds * 1000, done };
}
function stepFly(now) {
  if (!fly) return;
  const k = Math.min(1, (now - fly.start) / fly.ms), e = ease(k), a = 1 - e;
  camera.position.set(0, 0, 0).addScaledVector(fly.p0, a * a).addScaledVector(fly.mid, 2 * a * e).addScaledVector(fly.p1, e * e);
  controls.target.lerpVectors(fly.t0, fly.t1, e);
  camera.fov = fly.f0 + (fly.f1 - fly.f0) * e; camera.updateProjectionMatrix();
  touch();
  if (k >= 1) { const d = fly.done; fly = null; checkOcclusion(); d?.(); }
}
function homeView() {
  // a three-quarter view from the south framing the whole board; on a phone held upright,
  // look along the town's long side instead, so it fills the tall screen
  const portrait = camera.aspect < 1;
  const across = portrait ? box.max.z - box.min.z : box.max.x - box.min.x;
  const hfov = Math.atan(Math.tan(THREE.MathUtils.degToRad(20)) * camera.aspect);
  const dist = Math.max(size * (portrait ? 0.55 : 0.75), across * 0.55 / Math.tan(hfov));
  const dir = portrait ? new THREE.Vector3(0.62, 0.9, 0) : new THREE.Vector3(0, 0.62, 0.78);
  return { pos: centre.clone().add(dir.normalize().multiplyScalar(dist)), dist };
}
function home(animate = true) {
  const { pos, dist } = homeView();
  controls.maxDistance = Math.max(size * 1.6, dist * 1.3);
  if (scene.fog) { scene.fog.near = dist * 1.6; scene.fog.far = dist * 4; }
  if (animate) flyTo(pos, centre, 40, 2);
  else { camera.position.copy(pos); controls.target.copy(centre); camera.fov = 40; camera.updateProjectionMatrix(); checkOcclusion(); }
  touch();
}

// ---------------------------------------------------------------- guided tour
let tourAt = -1, tourTimer = null, touring = false;
function startTour(from = 0) {
  if (!shots.length) return;
  stopIdle(); touring = true; $('#tourBtn').textContent = '❚❚ Pause';
  $('#prevBtn').hidden = $('#nextBtn').hidden = false;
  goShot(from);
}
function goShot(i) {
  clearTimeout(tourTimer);
  tourAt = (i + shots.length) % shots.length;
  const s = shots[tourAt];
  selected?.el.classList.remove('sel'); selected = null;
  showCard(`${tourAt + 1} / ${shots.length}`, s.title, s.text);
  flyTo(s.pos, s.target, s.fov, cfg.tourFlySeconds ?? 3.5, () => {
    if (!touring) return;
    const last = tourAt === shots.length - 1;
    tourTimer = setTimeout(() => last ? endTour() : goShot(tourAt + 1), (s.hold ?? cfg.tourHoldSeconds ?? 3.5) * 1000);
  });
}
function stopTour() {
  if (!touring) return;
  touring = false; clearTimeout(tourTimer); fly = null;
  $('#tourBtn').textContent = '▶ Tour';
}
function endTour() { stopTour(); tourEnded?.(); idleSoon(); }
let tourEnded = null;
$('#tourBtn').onclick = () => touring ? stopTour() : startTour(tourAt >= 0 && tourAt < shots.length - 1 ? tourAt : 0);
$('#prevBtn').onclick = () => { touring = true; $('#tourBtn').textContent = '❚❚ Pause'; goShot(tourAt - 1); };
$('#nextBtn').onclick = () => { touring = true; $('#tourBtn').textContent = '❚❚ Pause'; goShot(tourAt + 1); };
$('#homeBtn').onclick = () => { stopTour(); hideCard(); home(); };
$('#labelsBtn').onclick = e => { e.currentTarget.classList.toggle('on', !$('#pins').classList.toggle('off')); };
$('#fsBtn').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
if (!document.documentElement.requestFullscreen) $('#fsBtn').hidden = true;     // iPhone Safari

// the user grabbing the view stops any camera move
controls.addEventListener('start', () => { fly = null; stopTour(); stopIdle(); });
canvas.addEventListener('pointerup', () => idleSoon());

// ---------------------------------------------------------------- idle turntable
let idleTimer;
function idleSoon() {
  clearTimeout(idleTimer);
  const s = cfg.look?.idleRotateSeconds ?? 8;
  if (s > 0 && !EDIT) idleTimer = setTimeout(() => { if (!touring && !fly) controls.autoRotate = true; }, s * 1000);
}
function stopIdle() { clearTimeout(idleTimer); controls.autoRotate = false; }

// ---------------------------------------------------------------- frame loop
function frame(now) {
  stepFly(now);
  controls.update();
  if (controls.autoRotate) touch();
  if (dirty) { renderer.render(scene, camera); placePins(); dirty = false; onFrame?.(); }
  requestAnimationFrame(frame);
}
let onFrame = null;
requestAnimationFrame(frame);

// ---------------------------------------------------------------- edit mode (for Tim)
let recording = false;
function setupEdit() {
  $('#edit').hidden = false;
  const r = n => +n.toFixed(2);
  const shotJSON = () => JSON.stringify({ title: 'New stop', text: '', position: camera.position.toArray().map(r), target: controls.target.toArray().map(r), fov: r(camera.fov) });
  const showCam = () => { $('#camOut').textContent = shotJSON(); };
  controls.addEventListener('change', showCam); showCam();
  const copy = (txt, what) => navigator.clipboard.writeText(txt).then(() => { $('#editMsg').textContent = `Copied the ${what}. Paste it into town.json.`; });
  $('#copyShot').onclick = () => copy(shotJSON() + ',', 'tour stop');

  let down;
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('click', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1), camera);
    const hit = ray.intersectObjects(meshes, false)[0];
    if (!hit) return;
    const p = hit.point.clone().addScaledVector(new THREE.Vector3(0, 1, 0), size * 0.01).toArray().map(r);
    $('#pickOut').textContent = `"my_spot": { "title": "", "text": "", "position": [${p.join(', ')}] }\n(on mesh: ${hit.object.name || 'unnamed'})`;
    $('#copyPick').disabled = false;
    $('#copyPick').onclick = () => copy(`"my_spot": { "title": "", "text": "", "position": [${p.join(', ')}] },`, 'hotspot');
  });

  $('#still').onclick = () => {
    renderer.setPixelRatio(renderer.getPixelRatio() * 2); resizeDirect(innerWidth, innerHeight);
    renderer.render(scene, camera);
    renderer.domElement.toBlob(b => { download(b, 'hope-falls.png'); renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.5 : 2)); resize(); });
  };

  $('#recTour').onclick = () => recording ? stopRecording() : record();
  addEventListener('keydown', e => { if (e.key === 'Escape') stopRecording(); });
}
function resizeDirect(w, h) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); touch(); }
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

let rec;
function record() {
  if (!shots.length) return;
  const type = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  const [w, h] = ($('#recSize').value || `${innerWidth}x${innerHeight}`).split('x').map(Number);
  recording = true; document.body.classList.add('recording');
  renderer.setPixelRatio(1); resizeDirect(w, h);
  const fit = Math.min(innerWidth / w, innerHeight / h);                 // letterbox the preview, keep the real size
  Object.assign(canvas.style, { width: w * fit + 'px', height: h * fit + 'px', left: (innerWidth - w * fit) / 2 + 'px', top: (innerHeight - h * fit) / 2 + 'px' });
  const stream = canvas.captureStream(60);
  const chunks = [];
  rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 16e6 });
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  rec.onstop = () => download(new Blob(chunks, { type }), 'hope-falls-tour.' + (type.includes('mp4') ? 'mp4' : 'webm'));
  $('#recTour').textContent = '■ Stop recording';
  // keep frames flowing for the encoder even when nothing moves
  onFrame = null; const keep = setInterval(touch, 1000 / 60); rec._keep = keep;
  // start on the first stop, so the video opens on a held shot
  const s = shots[0]; camera.position.copy(s.pos); controls.target.copy(s.target); if (s.fov) { camera.fov = s.fov; camera.updateProjectionMatrix(); }
  touch();
  rec.start();
  tourEnded = () => setTimeout(stopRecording, 600);
  setTimeout(() => startTour(1 % shots.length), (s.hold ?? 2) * 1000);
  showCard(`1 / ${shots.length}`, s.title, s.text);
}
function stopRecording() {
  if (!recording) return;
  clearInterval(rec._keep); rec.stop(); stopTour(); tourEnded = null;
  recording = false; document.body.classList.remove('recording');
  Object.assign(canvas.style, { width: '', height: '', left: '', top: '' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.5 : 2)); resize();
  $('#recTour').textContent = '● Record the tour as video';
  $('#editMsg').textContent = 'Video saved to your downloads.';
}

boot();
