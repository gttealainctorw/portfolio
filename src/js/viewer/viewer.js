// Interactive engineering viewer for the robot GLB models.
// Loaded on demand (dynamic import) so the home page never pays for it up front.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect, NoiseEffect, SMAAEffect, BlendFunction } from 'postprocessing';
import { createStudioEnvironment, createContactShadow } from '../world/studio.js';

const EASE = (t) => 1 - Math.pow(1 - t, 4);
const lang = () => document.documentElement.dataset.lang === 'es' ? 'es' : 'en';
const tr = (v) => (v && typeof v === 'object' ? v[lang()] ?? v.en : v);

const GRID_VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const GRID_FS = /* glsl */`
  uniform vec3 uColor; uniform float uScale; uniform float uOpacity; varying vec2 vUv;
  float line(vec2 p, float w){ vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p); return 1.0 - min(min(g.x, g.y) / w, 1.0); }
  void main(){
    vec2 p = (vUv - 0.5) * uScale;
    float r = length(vUv - 0.5) * 2.0;
    float fade = 1.0 - smoothstep(0.25, 1.0, r);
    float a = line(p, 1.0) * 0.35 + line(p / 5.0, 1.2) * 0.55;
    gl_FragColor = vec4(uColor, a * fade * uOpacity);
  }`;

/**
 * @param {HTMLElement} host   element that will contain the canvas and overlays
 * @param {object} config      see viewer/configs.js
 * @param {object} [opts]      { compact: bool, reducedMotion: bool, onReady: fn }
 */
export async function createViewer(host, config, opts = {}) {
  const reducedMotion = opts.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isTouch = matchMedia('(pointer: coarse)').matches;
  const tier = isTouch || (navigator.hardwareConcurrency || 8) <= 4 ? 'low' : 'high';

  // ---------------- DOM ----------------
  host.classList.add('viewer');
  const canvas = document.createElement('canvas');
  canvas.className = 'viewer__canvas';
  canvas.setAttribute('aria-label', tr(config.ariaLabel));
  canvas.setAttribute('role', 'img');
  host.prepend(canvas);
  const overlay = document.createElement('div');
  overlay.className = 'viewer__overlay';
  host.append(overlay);
  const frameEl = document.createElement('div');
  frameEl.className = 'viewer__frame';
  frameEl.innerHTML = '<i></i><i></i><i></i><i></i><span class="viewer__frame-tag num"></span>';
  overlay.append(frameEl);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('viewer__leaders');
  overlay.append(svg);

  // ---------------- renderer ----------------
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, powerPreference: 'high-performance' });
  } catch (e) {
    host.classList.add('viewer--failed');
    throw e;
  }
  const maxDpr = tier === 'low' ? 1.5 : 2;
  let dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;          // AgX in the composer
  renderer.shadowMap.enabled = false;                   // soft contact shadows instead

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x08090a);
  const envTex = createStudioEnvironment(renderer);
  scene.environment = envTex;
  scene.environmentIntensity = config.envIntensity ?? 0.95;

  const camera = new THREE.PerspectiveCamera(32, 1, 0.005, 20);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = !opts.compact;
  controls.autoRotate = !reducedMotion;
  controls.autoRotateSpeed = 0.55;
  controls.zoomToCursor = true;

  // cinematic post: gentle bloom on highlights, AgX, vignette, film grain, SMAA
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));
  const grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY });
  grain.blendMode.opacity.value = 0.08;
  const fx = [new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.85, luminanceSmoothing: 0.2, intensity: 0.45, radius: 0.6 }),
    new ToneMappingEffect({ mode: ToneMappingMode.AGX }), new VignetteEffect({ offset: 0.35, darkness: 0.5 }), grain];
  if (tier === 'high') fx.push(new SMAAEffect());
  composer.addPass(new EffectPass(camera, ...fx));

  // lights
  const hemi = new THREE.HemisphereLight(0xffffff, 0x1a1a1e, 0.55);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(tier === 'low' ? 1024 : 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.002;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(new THREE.Color(config.identity), 2.0);
  scene.add(rim);

  // ---------------- load model ----------------
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(config.model);
  const model = gltf.scene;
  const extras = model.userData || {};
  const root = new THREE.Group();       // pivot for whole-model motion (tilt)
  const holder = new THREE.Group();     // centring offset
  root.add(holder);
  holder.add(model);
  scene.add(root);

  // anchors as Object3D markers (glTF space), attached later to their parts
  const anchorObjs = {};
  for (const [k, v] of Object.entries(extras.anchors || {})) {
    const o = new THREE.Object3D();
    o.position.fromArray(v);
    model.add(o);
    anchorObjs[k] = o;
  }

  // centre on X/Z, put on the ground (y = 0)
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  holder.position.set(-center.x, -box.min.y, -center.z);
  const radius = size.length() / 2;

  // whole-body pivot: the wheel axle (balance) or the centre of the four servo axes (PerPetro)
  const pivotKeys = [].concat(config.pivotAnchor || []).filter((k) => anchorObjs[k]);
  if (pivotKeys.length) {
    root.updateMatrixWorld(true);
    const a = new THREE.Vector3(), tmp = new THREE.Vector3();
    for (const k of pivotKeys) a.add(anchorObjs[k].getWorldPosition(tmp));
    a.divideScalar(pivotKeys.length);
    root.position.copy(a);
    holder.position.sub(a);
  }
  const rootBase = root.position.clone();

  // collect parts, remember materials, base transforms and explode vectors
  const parts = [];
  const studioMats = new Map();
  model.traverse((o) => {
    if (o.isMesh) {
      const src = o.material;
      let m = new THREE.MeshPhysicalMaterial({
        color: src.color, roughness: Math.max(0.3, src.roughness ?? 0.5), metalness: src.metalness ?? 0,
        clearcoat: (src.metalness ?? 0) > 0.5 ? 0 : 0.25, clearcoatRoughness: 0.45,
      });
      if (config.materials) { const alt = config.materials(o, m); if (alt) m = alt; }
      src.dispose?.();
      o.material = m;
      studioMats.set(o, m);
      o.layers.enable(1);          // casts the contact shadow
    }
  });
  const explodeNodes = [];
  model.traverse((o) => {
    const vec = config.explode?.(o);
    if (vec) explodeNodes.push({ node: o, base: o.position.clone(), dir: new THREE.Vector3().fromArray(vec) });
  });
  model.traverse((o) => { if (o.isMesh) parts.push(o); });

  // attach anchors to their moving parts so callouts follow explode/poses
  model.updateMatrixWorld(true);
  for (const [k, obj] of Object.entries(anchorObjs)) {
    const pred = config.anchorParent?.[k];
    if (!pred) continue;
    let target = null;
    model.traverse((o) => { if (!target && o !== obj && pred(o)) target = o; });
    if (target) target.attach(obj);
  }

  // pose pivots (PerPetro limbs rotate around their servo axes)
  const pivots = {};
  for (const [name, anchorKey] of Object.entries(config.pivots || {})) {
    const node = model.getObjectByName(name);
    const anchor = anchorObjs[anchorKey];
    if (!node || !anchor) continue;
    const pivot = new THREE.Group();
    pivot.name = `${name}-pivot`;
    model.updateMatrixWorld(true);
    anchor.getWorldPosition(pivot.position);
    node.parent.worldToLocal(pivot.position);
    node.parent.add(pivot);
    pivot.updateMatrixWorld(true);
    pivot.attach(node);
    pivots[name] = pivot;
    const ex = explodeNodes.find((e) => e.node === node);
    if (ex) { ex.node = pivot; ex.base = pivot.position.clone(); }
  }

  // ---------------- ground ----------------
  const groundSize = radius * 9;
  const shadow = createContactShadow(renderer, { width: radius * 5, depth: radius * 5, far: size.y * 1.4, resolution: tier === 'high' ? 1024 : 512, blur: 2.6, opacity: 0.85, darkness: 1.5 });
  scene.add(shadow.group);
  const shadowPlane = shadow.group;
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(groundSize, groundSize), new THREE.ShaderMaterial({
    vertexShader: GRID_VS, fragmentShader: GRID_FS, transparent: true, depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color(config.gridColor ?? 0xffffff) }, uScale: { value: groundSize / 0.01 }, uOpacity: { value: 0.1 } },
    extensions: { derivatives: true },
  }));
  grid.rotation.x = -Math.PI / 2;
  grid.position.y = 0.0002;
  scene.add(grid);

  // light placement relative to model size
  key.position.set(radius * 2.2, radius * 4, radius * 2.6);
  const sc = key.shadow.camera;
  sc.left = sc.bottom = -radius * 1.6; sc.right = sc.top = radius * 1.6; sc.near = 0.01; sc.far = radius * 12;
  rim.position.set(-radius * 3, radius * 1.6, -radius * 2.5);

  // ---------------- particles (dust in the light) ----------------
  let dust = null;
  if (tier === 'high' && !reducedMotion && config.particles !== false) {
    const n = 260, pos = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = radius * (0.9 + Math.random() * 1.6), a = Math.random() * Math.PI * 2;
      pos.set([Math.cos(a) * r, Math.random() * radius * 1.8, Math.sin(a) * r], i * 3);
      seed[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dust = new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color(config.identity), size: radius * 0.006, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    dust.userData.seed = seed;
    scene.add(dust);
  }

  // ---------------- display modes ----------------
  const edgeCache = new Map();
  const techMat = new THREE.MeshStandardMaterial({ color: 0xcfcfca, roughness: 0.78, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const ghostMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(config.identity), transparent: true, opacity: 0.05, depthWrite: false });
  const edgeMatTech = new THREE.LineBasicMaterial({ color: 0x141416, transparent: true, opacity: 0.85 });
  const edgeMatWire = new THREE.LineBasicMaterial({ color: new THREE.Color(config.identity), transparent: true, opacity: 0.95 });
  let mode = 'studio';

  function edgesFor(mesh) {
    if (!edgeCache.has(mesh)) {
      const geo = new THREE.EdgesGeometry(mesh.geometry, 28);
      const lines = new THREE.LineSegments(geo, edgeMatTech);
      lines.raycast = () => {};
      lines.visible = false;
      mesh.add(lines);
      edgeCache.set(mesh, lines);
    }
    return edgeCache.get(mesh);
  }

  function setMode(next) {
    mode = next;
    for (const m of parts) {
      if (!m.visible && !m.userData.hiddenByToggle) continue;
      if (next === 'studio') { m.material = studioMats.get(m); if (edgeCache.has(m)) edgeCache.get(m).visible = false; }
      else {
        const e = edgesFor(m);
        e.visible = true;
        e.material = next === 'wire' ? edgeMatWire : edgeMatTech;
        m.material = next === 'wire' ? ghostMat : techMat;
      }
      m.castShadow = next !== 'wire';
    }
    grid.material.uniforms.uOpacity.value = next === 'wire' ? 0.4 : next === 'tech' ? 0.2 : 0.1;
    shadowPlane.visible = next !== 'wire';
    host.dataset.mode = next;
    kick();
  }

  // ---------------- camera views ----------------
  const fitDist = (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * (opts.compact ? 0.98 : 1.08);
  const target0 = new THREE.Vector3(0, size.y * 0.45 - (root.position.y || 0) + (root.position.y || 0), 0);
  target0.y = size.y * 0.45;
  const VIEWS = {
    iso: new THREE.Vector3(1, 0.62, 1.15),
    front: new THREE.Vector3(1, 0.12, 0),
    side: new THREE.Vector3(0, 0.12, 1),
    top: new THREE.Vector3(0.001, 1, 0.0001),
  };
  for (const [k, v] of Object.entries(config.views || {})) VIEWS[k] = new THREE.Vector3().fromArray(v);
  let tween = null;
  function goView(name, instant = false) {
    const dir = (VIEWS[name] || VIEWS.iso).clone().normalize();
    const to = target0.clone().addScaledVector(dir, fitDist);
    if (instant || reducedMotion) { camera.position.copy(to); controls.target.copy(target0); controls.update(); kick(); return; }
    tween = { t0: performance.now(), dur: 900, fromP: camera.position.clone(), toP: to, fromT: controls.target.clone(), toT: target0.clone() };
    kick();
  }

  // ---------------- explode ----------------
  let explode = 0, explodeTarget = 0;
  function applyExplode(k) {
    for (const e of explodeNodes) e.node.position.copy(e.base).addScaledVector(e.dir, k);
  }

  // ---------------- poses / tilt ----------------
  let poseAnim = null;
  const curAngles = Object.fromEntries(Object.keys(pivots).map((k) => [k, 0]));
  function applyAngles(angles) {
    for (const [name, deg] of Object.entries(angles)) {
      if (!pivots[name]) continue;
      curAngles[name] = deg;
      pivots[name].rotation.z = THREE.MathUtils.degToRad(deg) * (config.pivotSign?.[name] ?? 1);
    }
    if (config.ground) {
      const g = config.ground(curAngles);
      root.position.y = rootBase.y + g.dy;
      root.rotation.z = g.pitch;
    }
  }
  function playPose(name) {
    const src = config.poses?.[name];
    if (!src) return;
    // start from wherever the legs are now (the firmware's reset_to_neutral does the same)
    const keys = src.keys.map((k, i) => (i === 0 ? { t: 0, a: { ...curAngles } } : k));
    const pose = { keys, loop: !!src.loop };
    if (reducedMotion) { applyAngles(keys[keys.length - 1].a); kick(); opts.onPoseEnd?.(); return; }
    poseAnim = { pose, t0: performance.now() };
    controls.autoRotate = false;
    kick();
  }
  function stopPose() {
    poseAnim = null;
    applyAngles(Object.fromEntries(Object.keys(pivots).map((k) => [k, 0])));
    kick();
  }
  function samplePose(pose, t) {
    // keyframes: [{t: seconds, a: {Limb-FL: deg, ...}}]; linear interpolation, clamped
    const kf = pose.keys;
    const total = kf[kf.length - 1].t;
    let tt = pose.loop ? t % total : Math.min(t, total);
    let i = 0;
    while (i < kf.length - 2 && tt > kf[i + 1].t) i++;
    const a = kf[i], b = kf[i + 1] || a;
    const u = b.t === a.t ? 1 : Math.min(1, Math.max(0, (tt - a.t) / (b.t - a.t)));
    const s = u * u * (3 - 2 * u);
    const out = {};
    for (const k of Object.keys(a.a)) out[k] = a.a[k] + ((b.a[k] ?? a.a[k]) - a.a[k]) * s;
    return { angles: out, done: !pose.loop && t >= total };
  }

  const wheels = (config.wheels || []).map((n) => model.getObjectByName(n)).filter(Boolean);
  function setTilt(thetaRad, xMeters = 0) {
    root.rotation.z = -thetaRad;
    for (const w of wheels) w.rotation.z = -xMeters / (config.wheelRadius || 0.0325);
    kick();
  }

  // ---------------- hotspots ----------------
  const hotspots = [];
  let showHotspots = !opts.compact;
  (config.hotspots || []).forEach((h, i) => {
    const obj = anchorObjs[h.anchor];
    if (!obj) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hotspot';
    btn.innerHTML = `<span class="hotspot__n num">${String(i + 1).padStart(2, '0')}</span><span class="hotspot__card"><b></b><span></span></span>`;
    btn.addEventListener('click', (e) => { e.stopPropagation(); btn.classList.toggle('is-open'); });
    overlay.append(btn);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    svg.append(line);
    hotspots.push({ h, obj, btn, line, occluded: false });
  });
  function renderHotspotText() {
    for (const hs of hotspots) {
      hs.btn.querySelector('b').textContent = tr(hs.h.title);
      hs.btn.querySelector('.hotspot__card > span').textContent = tr(hs.h.text);
      hs.btn.setAttribute('aria-label', `${tr(hs.h.title)}: ${tr(hs.h.text)}`);
    }
  }
  renderHotspotText();

  // ---------------- picking ----------------
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let hovered = null, selected = null;
  const info = opts.infoEl || null;
  function pick(ev) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(parts.filter((p) => p.visible), false)[0];
    return hit ? hit.object : null;
  }
  function highlight(mesh, on) {
    if (!mesh) return;
    const m = mesh.material;
    if (m && 'emissive' in m) {
      if (on) { if (!mesh.userData.hlMat) { mesh.userData.hlMat = m.clone(); } mesh.material = mesh.userData.hlMat; mesh.material.emissive = new THREE.Color(config.identity); mesh.material.emissiveIntensity = 0.35; }
      else if (mesh.userData.hlMat && mesh.material === mesh.userData.hlMat) { mesh.material = mode === 'studio' ? studioMats.get(mesh) : mode === 'wire' ? ghostMat : techMat; }
    }
    kick();
  }
  let downAt = null;
  canvas.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; userActive(); });
  canvas.addEventListener('pointerup', (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
    const m = pick(e);
    if (selected) highlight(selected, false);
    selected = m && m !== selected ? m : null;
    if (selected) highlight(selected, true);
    if (info) {
      const meta = selected ? config.describe?.(selected) : null;
      info.hidden = !meta;
      if (meta) info.innerHTML = `<span class="label">${meta.kicker}</span><b>${meta.title}</b><span>${meta.text}</span>`;
    }
  });
  if (!isTouch) {
    canvas.addEventListener('pointermove', (e) => {
      if (e.buttons) return;
      const m = pick(e);
      if (m !== hovered) { if (hovered && hovered !== selected) highlight(hovered, false); hovered = m; if (m && m !== selected) highlight(m, true); canvas.style.cursor = m ? 'pointer' : 'grab'; }
    });
  }

  // ---------------- interaction / auto-rotate ----------------
  let idleTimer = 0;
  function userActive() {
    controls.autoRotate = false;
    clearTimeout(idleTimer);
    if (!reducedMotion && !poseAnim) idleTimer = setTimeout(() => { controls.autoRotate = !poseAnim; kick(); }, 7000);
    kick();
  }
  controls.addEventListener('start', userActive);
  controls.addEventListener('change', kick);

  // ---------------- sizing / loop ----------------
  const ro = new ResizeObserver(() => resize());
  ro.observe(host);
  function resize() {
    const r = host.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    renderer.setSize(w, h, false);
    composer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    kick();
  }

  const v3 = new THREE.Vector3(), corners = Array.from({ length: 8 }, () => new THREE.Vector3());
  const camPos = new THREE.Vector3();
  let frameCount = 0;
  function updateOverlay() {
    const r = host.getBoundingClientRect();
    const w = r.width, h = r.height;
    // selection frame around the projected bounding box (reference B: design-tool frame)
    const b = new THREE.Box3().setFromObject(model);
    const [mn, mx] = [b.min, b.max];
    let i = 0;
    for (const x of [mn.x, mx.x]) for (const y of [mn.y, mx.y]) for (const z of [mn.z, mx.z]) corners[i++].set(x, y, z);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of corners) { c.project(camera); const sx = (c.x * 0.5 + 0.5) * w, sy = (-c.y * 0.5 + 0.5) * h; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
    frameEl.style.transform = `translate(${x0 - 10}px, ${y0 - 10}px)`;
    frameEl.style.width = `${x1 - x0 + 20}px`;
    frameEl.style.height = `${y1 - y0 + 20}px`;
    const bs = b.getSize(v3);
    frameEl.lastChild.textContent = `${Math.round(bs.x * 1000)} × ${Math.round(bs.z * 1000)} × ${Math.round(bs.y * 1000)} mm`;

    camera.getWorldPosition(camPos);
    const checkOcc = frameCount % 6 === 0;
    for (const hs of hotspots) {
      hs.obj.getWorldPosition(v3);
      if (checkOcc) {
        const dist = v3.distanceTo(camPos);
        raycaster.set(camPos, v3.clone().sub(camPos).normalize());
        raycaster.far = dist;
        const hit = raycaster.intersectObjects(parts.filter((p) => p.visible), false)[0];
        hs.occluded = !!hit && hit.distance < dist - radius * 0.04;
        raycaster.far = Infinity;
      }
      v3.project(camera);
      const sx = (v3.x * 0.5 + 0.5) * w, sy = (-v3.y * 0.5 + 0.5) * h;
      const onScreen = v3.z < 1 && sx > -40 && sx < w + 40 && sy > -40 && sy < h + 40;
      const visible = showHotspots && onScreen;
      hs.btn.style.transform = `translate(${sx}px, ${sy}px)`;
      hs.btn.classList.toggle('is-hidden', !visible);
      hs.btn.classList.toggle('is-occluded', hs.occluded);
      hs.btn.classList.toggle('is-left', sx > w * 0.6);
      hs.line.setAttribute('x1', sx); hs.line.setAttribute('y1', sy);
      hs.line.setAttribute('x2', sx); hs.line.setAttribute('y2', sy);
    }
  }

  let running = false, raf = 0, visible = true, dirty = true, last = performance.now();
  let slowFrames = 0;
  function kick() { dirty = true; if (!running && visible) start(); }
  function tick(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    let active = controls.autoRotate || !!tween || !!poseAnim || Math.abs(explode - explodeTarget) > 1e-4 || !!dust;

    if (tween) {
      const u = Math.min(1, (now - tween.t0) / tween.dur), e = EASE(u);
      camera.position.lerpVectors(tween.fromP, tween.toP, e);
      controls.target.lerpVectors(tween.fromT, tween.toT, e);
      if (u >= 1) tween = null;
    }
    controls.update(dt);
    if (Math.abs(explode - explodeTarget) > 1e-4) { explode += (explodeTarget - explode) * Math.min(1, dt * 7); applyExplode(explode); }
    if (poseAnim) {
      const { angles, done } = samplePose(poseAnim.pose, (now - poseAnim.t0) / 1000);
      applyAngles(angles);
      if (done) { poseAnim = null; opts.onPoseEnd?.(); }
    }
    if (dust) {
      const p = dust.geometry.attributes.position, s = dust.userData.seed;
      for (let i = 0; i < s.length; i++) { let y = p.getY(i) + dt * radius * 0.03 * (0.3 + s[i]); if (y > radius * 1.9) y = 0; p.setY(i, y); }
      p.needsUpdate = true;
      dust.rotation.y += dt * 0.02;
    }
    if (dirty || active) {
      shadow.update(scene);
      composer.render();
      updateOverlay();
      frameCount++;
      dirty = false;
      // adaptive quality: drop the pixel ratio if frames are consistently slow
      if (dt > 0.028) slowFrames++; else slowFrames = Math.max(0, slowFrames - 1);
      if (slowFrames > 40 && dpr > 1) { dpr = Math.max(1, dpr - 0.25); renderer.setPixelRatio(dpr); resize(); slowFrames = 0; }
    }
    if (!active && !dirty) { running = false; return; }
    raf = requestAnimationFrame(tick);
  }
  function start() { if (running) return; running = true; last = performance.now(); raf = requestAnimationFrame(tick); }
  function stop() { running = false; cancelAnimationFrame(raf); }

  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); else stop(); }, { rootMargin: '80px' });
  io.observe(host);
  const onVis = () => { if (document.hidden) stop(); else if (visible) kick(); };
  document.addEventListener('visibilitychange', onVis);
  const onLang = () => renderHotspotText();
  document.addEventListener('lab:lang', onLang);

  resize();
  goView(config.initialView || 'iso', true);
  setMode('studio');
  opts.onReady?.();

  const api = {
    setMode, goView, playPose, stopPose, setTilt,
    setExplode(k) { explodeTarget = Math.max(0, Math.min(1, k)); if (reducedMotion) { explode = explodeTarget; applyExplode(explode); } kick(); },
    setHotspots(on) { showHotspots = on; host.classList.toggle('viewer--no-hotspots', !on); kick(); },
    setAutoRotate(on) { controls.autoRotate = on && !reducedMotion; kick(); },
    setPartsVisible(filter, on) {
      for (const m of parts) if (filter(m)) { m.visible = on; m.userData.hiddenByToggle = !on; }
      kick();
    },
    get stats() { return { triangles: parts.reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count / 3 : 0), 0), extras }; },
    get debug() { return import.meta.env.DEV ? { THREE, camera, controls, model, root, holder, size, radius, fitDist, target0, scene, renderer, dust, grid } : null; },
    dispose() {
      stop(); ro.disconnect(); io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('lab:lang', onLang);
      controls.dispose();
      scene.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) [].concat(o.material).forEach((m) => { for (const v of Object.values(m)) if (v && v.isTexture) v.dispose(); m.dispose(); });
      });
      for (const m of parts) { m.userData.hlMat?.dispose(); studioMats.get(m)?.dispose?.(); }
      [techMat, ghostMat, edgeMatTech, edgeMatWire].forEach((m) => m.dispose());
      envTex.dispose(); composer.dispose(); shadow.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove(); overlay.remove();
      host.classList.remove('viewer');
    },
  };
  return api;
}
