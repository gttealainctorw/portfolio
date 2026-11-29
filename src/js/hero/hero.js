// Hero: two 3D hands rendered as a living dot matrix (halftone particles) with a
// luminous gimbal between the fingertips. The hands are rendered into a tiny
// render target (one texel per dot); a full-screen pass turns each texel into a
// dot whose size follows the lighting, so the dots are true 3D shading.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildHand, POSES } from './hands.js';
import { createGimbal } from './gimbal.js';

const HALFTONE_VS = /* glsl */`
  void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const HALFTONE_FS = /* glsl */`
  precision highp float;
  uniform sampler2D tScene;
  uniform vec2 uRes;        // drawing buffer size (px)
  uniform vec2 uGrid;       // render target size (cells)
  uniform float uCell;      // cell size (px)
  uniform float uTime;
  uniform float uReveal;    // 0..1 intro assembly
  uniform float uDissolve;  // 0..1 scroll dissolve
  uniform vec2 uMouse;      // px, drawing-buffer space (y up)
  uniform float uMouseR;    // px
  uniform float uNeighbors; // 1 = check 3x3 cells (displacement), 0 = own cell only

  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 17.17)); }

  vec4 dotAt(vec2 cell, vec2 frag) {
    vec2 uv = (cell + 0.5) / uGrid;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
    vec4 s = texture2D(tScene, uv);
    if (s.a < 0.02) return vec4(0.0);
    float h = hash(cell);
    vec2 center = (cell + 0.5) * uCell;
    // shimmer: each dot breathes a little, like suspended particles
    vec2 jit = (hash2(cell) - 0.5) * 2.0;
    center += jit * uCell * 0.07 * sin(uTime * (0.6 + h) + h * 6.283);
    // pointer: dots are pushed away from the cursor
    vec2 toM = center - uMouse;
    float dm = length(toM);
    float infl = exp(-(dm * dm) / (uMouseR * uMouseR));
    center += (dm > 0.001 ? toM / dm : vec2(0.0)) * infl * uCell * 0.95;
    // intro: dots fly in from a scattered position
    float rv = smoothstep(h * 0.55, h * 0.55 + 0.45, uReveal);
    center += (jit * uCell * 9.0 + vec2(0.0, uCell * 4.0 * (h - 0.5))) * (1.0 - rv);
    // dissolve: dots drift upward and shrink
    float dv = smoothstep(h * 0.6, h * 0.6 + 0.4, uDissolve);
    center += vec2(jit.x * 0.6, 1.0) * uCell * 6.0 * dv;
    float lum = dot(s.rgb, vec3(0.299, 0.587, 0.114)) / max(s.a, 0.001);
    float r = (0.16 + 0.84 * pow(clamp(lum * 1.3, 0.0, 1.0), 0.75)) * 0.5 * uCell * s.a;
    r *= rv * (1.0 - dv) * (1.0 - infl * 0.25);
    float d = length(frag - center);
    float m = 1.0 - smoothstep(r - 0.9, r + 0.6, d);
    vec3 col = (s.rgb / max(s.a, 0.001)) * 1.25;
    col = col / (1.0 + col * 0.35);                    // soft shoulder
    col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));   // linear -> display
    return vec4(col, m);
  }

  void main() {
    vec2 frag = gl_FragCoord.xy;
    vec2 cell = floor(frag / uCell);
    vec4 acc = dotAt(cell, frag);
    if (uNeighbors > 0.5) {
      for (int dx = -1; dx <= 1; dx++) for (int dy = -1; dy <= 1; dy++) {
        if (dx == 0 && dy == 0) continue;
        vec4 o = dotAt(cell + vec2(float(dx), float(dy)), frag);
        if (o.a > acc.a) acc = o;
      }
    }
    gl_FragColor = vec4(acc.rgb * acc.a, acc.a);
  }
`;

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{reducedMotion?: boolean, onReady?: Function, layout?: () => ({focus: number, room: number})}} opts
 *   layout: where the fingertips should meet (fraction of the canvas height from the top) and how much
 *   vertical room the page copy leaves for the hands (fraction of the height).
 */
export function createHero(canvas, { reducedMotion = false, onReady, layout } = {}) {
  const isTouch = matchMedia('(pointer: coarse)').matches;
  const lowPower = isTouch || (navigator.hardwareConcurrency || 8) <= 4;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const maxDpr = lowPower ? 1.5 : 1.75;

  // ---------------- hands scene (rendered small) ----------------
  const handsScene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  handsScene.environment = env;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 11);

  const mats = {
    metal: new THREE.MeshStandardMaterial({ color: 0xc9ccd2, metalness: 0.3, roughness: 0.42, envMapIntensity: 0.55 }),
    joint: new THREE.MeshStandardMaterial({ color: 0x8d9198, metalness: 0.8, roughness: 0.28 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xf0a58a, metalness: 0.0, roughness: 0.55, envMapIntensity: 0.6 }),
  };
  const robot = buildHand('robot', mats);
  const human = buildHand('human', mats);
  human.group.scale.x = -1;
  const robotRig = new THREE.Group();
  const humanRig = new THREE.Group();
  robotRig.add(robot.group);
  humanRig.add(human.group);
  handsScene.add(robotRig, humanRig);

  handsScene.add(new THREE.HemisphereLight(0xffffff, 0x202024, 0.55));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(1.5, 5, 6);
  handsScene.add(key);
  const rim = new THREE.DirectionalLight(0xffe2d0, 1.6);
  rim.position.set(0, 2, -5);
  handsScene.add(rim);
  const core = new THREE.PointLight(0xff6a4a, 6, 4, 1.6);   // the gimbal's light reaching the fingertips
  handsScene.add(core);

  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 });
  rt.texture.colorSpace = THREE.LinearSRGBColorSpace;

  // ---------------- halftone pass ----------------
  const uniforms = {
    tScene: { value: rt.texture }, uRes: { value: new THREE.Vector2() }, uGrid: { value: new THREE.Vector2() },
    uCell: { value: 8 }, uTime: { value: 0 }, uReveal: { value: reducedMotion ? 1 : 0 }, uDissolve: { value: 0 },
    uMouse: { value: new THREE.Vector2(-9999, -9999) }, uMouseR: { value: 90 }, uNeighbors: { value: lowPower ? 0 : 1 },
  };
  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: HALFTONE_VS, fragmentShader: HALFTONE_FS, uniforms, transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  quadScene.add(quad);

  // ---------------- gimbal (full resolution) ----------------
  const gScene = new THREE.Scene();
  gScene.environment = env;
  const gimbal = createGimbal({ lowPower });
  gScene.add(gimbal.group);

  // ---------------- layout ----------------
  const state = { w: 1, h: 1, dpr: 1, portrait: false, gap: 0.36, focus: new THREE.Vector3(), layout: null };
  const tmp = new THREE.Vector3();

  function placeHands(t = 0) {
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const visH = 2 * Math.tan(vFov / 2) * camera.position.z;
    const visW = visH * camera.aspect;
    const portrait = camera.aspect < 0.9;
    state.portrait = portrait;
    // focus point: where the fingertips meet (a little below centre, under the headline)
    let fy = portrait ? -visH * 0.29 : -visH * 0.24;
    let scale = portrait ? visW * 0.2 : Math.min(visW * 0.15, visH * 0.27);
    // fit the hands into the free band between the buttons and the bottom index
    const L = state.layout;
    if (L && L.room > 0.05) {
      fy = visH * (0.5 - L.focus);
      scale = Math.min(scale, visH * L.room * (portrait ? 0.8 : 0.95));
    }
    state.focus.set(0, fy, 0);
    const gap = scale * (state.gap + 0.03 * Math.sin(t * 0.55));
    // portrait: the robot hand rises from the lower left, the human hand descends from the upper right
    const zRobot = (portrait ? 0.42 : -0.05) + 0.05 * Math.sin(t * 0.4);
    const zHuman = (portrait ? 0.3 : 0.1) + 0.05 * Math.sin(t * 0.37 + 1);
    for (const [rig, hand, dir] of [[robotRig, robot, -1], [humanRig, human, 1]]) {
      rig.scale.setScalar(scale);
      rig.rotation.set(dir < 0 ? 0.62 : 0.42, dir < 0 ? -0.12 : 0, dir < 0 ? zRobot : zHuman);
      rig.position.set(0, 0, 0);
      rig.updateMatrixWorld(true);
      hand.tip.getWorldPosition(tmp);
      const target = new THREE.Vector3(state.focus.x + dir * gap, state.focus.y + (dir < 0 ? 0.04 : -0.02) * scale, 0);
      rig.position.copy(target).sub(tmp);
      rig.position.y += Math.sin(t * 0.8 + (dir < 0 ? 0 : 2)) * 0.012 * scale;
    }
    core.position.copy(state.focus).setZ(0.6);
    gimbal.group.position.copy(state.focus);
    gimbal.group.scale.setScalar(scale * 0.31);
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    state.w = w; state.h = h; state.dpr = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    state.layout = layout ? layout() : null;
    // dot pitch in CSS px: denser on large screens, coarser on phones
    const cssCell = w < 600 ? 6.5 : w < 1100 ? 7.5 : 8.5;
    const cell = cssCell * dpr;
    uniforms.uCell.value = cell;
    const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
    uniforms.uRes.value.set(bw, bh);
    const gw = Math.ceil(bw / cell), gh = Math.ceil(bh / cell);
    uniforms.uGrid.value.set(gw, gh);
    rt.setSize(gw, gh);
    uniforms.uMouseR.value = 110 * dpr;
    placeHands(clock.elapsedTime);
  }

  // The render target covers the grid, which can be slightly larger than the canvas:
  // stretch the camera's view so one texel maps to one dot cell exactly.
  function renderHands() {
    const gw = uniforms.uGrid.value.x * uniforms.uCell.value;
    const gh = uniforms.uGrid.value.y * uniforms.uCell.value;
    const sx = gw / uniforms.uRes.value.x, sy = gh / uniforms.uRes.value.y;
    const saved = camera.projectionMatrix.clone();
    camera.projectionMatrix.elements[0] /= sx;
    camera.projectionMatrix.elements[5] /= sy;
    camera.projectionMatrix.elements[8] = (sx - 1) / sx;      // keep the bottom-left corner anchored
    camera.projectionMatrix.elements[9] = (sy - 1) / sy;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.render(handsScene, camera);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.setRenderTarget(null);
    camera.projectionMatrix.copy(saved);
    camera.projectionMatrixInverse.copy(saved).invert();
  }

  // ---------------- interaction ----------------
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, inside: false };
  function onMove(e) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    pointer.inside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height;
    pointer.tx = (x / rect.width) * 2 - 1;
    pointer.ty = (y / rect.height) * 2 - 1;
    if (pointer.inside && !isTouch) uniforms.uMouse.value.set(x * state.dpr, (rect.height - y) * state.dpr);
    else uniforms.uMouse.value.set(-9999, -9999);
  }
  window.addEventListener('pointermove', onMove, { passive: true });

  // ---------------- loop ----------------
  const clock = { t0: performance.now(), elapsedTime: 0, start() { this.t0 = performance.now() - this.elapsedTime * 1000; }, getElapsedTime() { this.elapsedTime = (performance.now() - this.t0) / 1000; return this.elapsedTime; } };
  let running = false, raf = 0, scrollP = 0, revealStart = performance.now();
  const revealDur = 2200;

  function frame() {
    const t = reducedMotion ? 2 : clock.getElapsedTime();
    uniforms.uTime.value = t;
    if (!reducedMotion) {
      const r = Math.min(1, (performance.now() - revealStart) / revealDur);
      uniforms.uReveal.value = 1 - Math.pow(1 - r, 3);
    }
    pointer.x += (pointer.tx - pointer.x) * 0.05;
    pointer.y += (pointer.ty - pointer.y) * 0.05;
    const amp = reducedMotion ? 0 : 0.035;
    robot.pose(POSES.robot, t, amp);
    human.pose(POSES.human, t + 1.3, amp);
    state.gap = 0.44 + scrollP * 1.4;
    placeHands(reducedMotion ? 0 : t);
    robotRig.rotation.y += pointer.x * 0.12;
    humanRig.rotation.y += pointer.x * 0.12;
    robotRig.rotation.x += pointer.y * 0.08;
    humanRig.rotation.x += pointer.y * 0.08;
    uniforms.uDissolve.value = THREE.MathUtils.smoothstep(scrollP, 0.08, 0.85);
    gimbal.update(reducedMotion ? 0.6 : t, scrollP, pointer);
    core.intensity = 6 * (1 - scrollP);

    renderHands();
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(quadScene, quadCam);
    renderer.clearDepth();
    renderer.render(gScene, camera);
  }

  function loop() {
    if (!running) return;
    frame();
    raf = requestAnimationFrame(loop);
  }

  const api = {
    start() {
      if (running) return;
      running = true;
      if (reducedMotion) { frame(); running = false; return; }
      clock.start();
      loop();
    },
    stop() { running = false; cancelAnimationFrame(raf); },
    setScroll(p) {
      scrollP = Math.max(0, Math.min(1, p));
      if (reducedMotion) frame();
    },
    resize() { resize(); if (!running) frame(); },
    dispose() {
      api.stop();
      window.removeEventListener('pointermove', onMove);
      handsScene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      gScene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
      Object.values(mats).forEach((m) => m.dispose());
      quad.geometry.dispose(); quad.material.dispose();
      rt.dispose(); env.dispose(); pmrem.dispose();
      renderer.dispose();
    },
  };

  resize();
  window.addEventListener('resize', api.resize);
  revealStart = performance.now();
  onReady?.();
  return api;
}
