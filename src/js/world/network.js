// The Ternary Digit Recognizer as a 3D scene: a real camera frame, its 14×14 input, the 256
// ternary neurons with their real activations and the 10 output scores, joined by the
// connections that carry most of the winning score. All values come from public/data/ternary.json,
// computed with the project's own bit-exact digits.js and trained model (tools/export_ternary.mjs).
import * as THREE from 'three';

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const X = { frame: -3.9, input: -2.2, hidden: 0.0, output: 2.0 };
const CELL = 0.15, NEUR = 0.135, OUT = 0.19, BAR = 0.95;

export const inputPos = (i, v = new THREE.Vector3()) => v.set(X.input, (6.5 - Math.floor(i / 14)) * CELL, (6.5 - (i % 14)) * CELL);
export const hiddenPos = (j, v = new THREE.Vector3()) => v.set(X.hidden, (7.5 - Math.floor(j / 16)) * NEUR, (7.5 - (j % 16)) * NEUR);
export const outputPos = (k, v = new THREE.Vector3()) => v.set(X.output, (4.5 - k) * OUT, 0);

const LINE_VS = /* glsl */`
  attribute float aT; attribute float aL; attribute vec3 aCol;
  varying float vT; varying float vL; varying vec3 vC;
  void main() { vT = aT; vL = aL; vC = aCol; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const LINE_FS = /* glsl */`
  uniform float uP1, uP2, uA;
  varying float vT; varying float vL; varying vec3 vC;
  void main() {
    float p = vL < 1.5 ? uP1 : uP2;
    if (vT > p || p <= 0.0) discard;
    float head = smoothstep(p - 0.14, p, vT) * (1.0 - step(0.999, p));
    gl_FragColor = vec4(vC * ((vL < 1.5 ? 0.2 : 0.34) + 2.6 * head) * uA, uA);
  }`;

function digitSprite(d) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.font = '500 44px "JetBrains Mono", monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(d), 32, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.scale.setScalar(0.17);
  return s;
}

export function createNetwork(data, { identity = 0x6ef2c6 } = {}) {
  const group = new THREE.Group();
  group.visible = false;
  const id = new THREE.Color(identity);
  const warm = new THREE.Color(1.0, 0.86, 0.66);
  const dim = new THREE.Color(0.06, 0.065, 0.07);

  // ----- camera frame (the real image), one texture per frame
  const textures = data.frames.map((f) => {
    const bytes = Uint8Array.from(atob(f.img), (ch) => ch.charCodeAt(0));
    const rgba = new Uint8Array(f.w * f.h * 4);
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      const g = bytes[(f.h - 1 - y) * f.w + x], o = (y * f.w + x) * 4;   // flip rows: texture v grows upward
      rgba[o] = rgba[o + 1] = rgba[o + 2] = g; rgba[o + 3] = 255;
    }
    const t = new THREE.DataTexture(rgba, f.w, f.h);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  });
  const frameMat = new THREE.MeshBasicMaterial({ map: textures[0], transparent: true, opacity: 0, toneMapped: false, color: new THREE.Color(0.2, 0.198, 0.195) });
  const frame = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 2.05).rotateY(Math.PI / 2), frameMat);
  frame.position.x = X.frame;
  group.add(frame);
  const frameEdge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(2.05, 2.05).rotateY(Math.PI / 2)), new THREE.LineBasicMaterial({ color: 0x3a3c40, transparent: true, opacity: 0 }));
  frameEdge.position.x = X.frame;
  group.add(frameEdge);

  // ----- instanced layers
  const basic = () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, toneMapped: false });
  const inputs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.02, CELL * 0.82, CELL * 0.82), basic(), 196);
  const hidden = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.036, 1), basic(), 256);
  const outputs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), basic(), 10);
  const m = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < 196; i++) { inputs.setMatrixAt(i, m.compose(inputPos(i, v), q, sc)); inputs.setColorAt(i, dim); }
  for (let j = 0; j < 256; j++) { hidden.setMatrixAt(j, m.compose(hiddenPos(j, v), q, sc)); hidden.setColorAt(j, dim); }
  for (let k = 0; k < 10; k++) outputs.setColorAt(k, dim);
  group.add(inputs, hidden, outputs);
  const labels = Array.from({ length: 10 }, (_, k) => {
    const s = digitSprite(k);
    outputPos(k, s.position);
    s.position.x -= 0.16;
    group.add(s);
    return s;
  });

  // ----- connections, one LineSegments per frame
  const lineMat = new THREE.ShaderMaterial({ vertexShader: LINE_VS, fragmentShader: LINE_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uP1: { value: 0 }, uP2: { value: 0 }, uA: { value: 0 } } });
  const plus = new THREE.Color(1.0, 0.8, 0.55), minus = new THREE.Color(1.0, 0.16, 0.3);
  const lineSets = data.frames.map((f) => {
    const n = f.l1.length + f.l2.length;
    const pos = new Float32Array(n * 6), t = new Float32Array(n * 2), l = new Float32Array(n * 2), col = new Float32Array(n * 6);
    let o = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    const maxW = Math.max(...f.l2.map((e) => Math.abs(e[2])), 1);
    const push = (pa, pb, c, layer, k) => {
      pos.set([pa.x, pa.y, pa.z, pb.x, pb.y, pb.z], o * 6);
      t.set([0, 1], o * 2); l.set([layer, layer], o * 2);
      col.set([c.r * k, c.g * k, c.b * k, c.r * k, c.g * k, c.b * k], o * 6);
      o++;
    };
    for (const [i, j, w] of f.l1) push(inputPos(i, a), hiddenPos(j, b), w > 0 ? plus : minus, 1, 0.12 + 0.045 * f.x[i]);
    for (const [j, k, w] of f.l2) push(hiddenPos(j, a), outputPos(k, b), w > 0 ? id : minus, 2, 0.25 + 0.6 * Math.abs(w) / maxW);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aT', new THREE.BufferAttribute(t, 1));
    g.setAttribute('aL', new THREE.BufferAttribute(l, 1));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    const ls = new THREE.LineSegments(g, lineMat);
    ls.visible = false;
    ls.frustumCulled = false;
    group.add(ls);
    return ls;
  });

  // ----- anchors for the page's callouts
  const anchors = {};
  const anchor = (key, p) => { const o = new THREE.Object3D(); o.position.copy(p); group.add(o); anchors[key] = o; return o; };
  anchor('frame', new THREE.Vector3(X.frame, -1.12, 1.0));   // under the frame, away from the input's label
  anchor('input', new THREE.Vector3(X.input, 6.5 * CELL + 0.42, 6.5 * CELL));
  anchor('hidden', new THREE.Vector3(X.hidden, 7.5 * NEUR + 0.42, 7.5 * NEUR));
  anchor('winner', new THREE.Vector3(X.output, 4.5 * OUT + 0.5, 0));

  const tmpC = new THREE.Color();
  let current = -1;
  /**
   * @param {number} frameIndex  which frame
   * @param {number} p           0..1 progress of the computation for that frame
   * @param {number} opacity     whole-scene fade
   */
  function update(frameIndex, p, opacity) {
    group.visible = opacity > 0.002;
    if (!group.visible) return;
    const f = data.frames[frameIndex];
    if (frameIndex !== current) {
      current = frameIndex;
      frameMat.map = textures[frameIndex];
      lineSets.forEach((ls, i) => { ls.visible = i === frameIndex; });
    }
    const pFrame = ss(0.0, 0.12, p), pIn = ss(0.06, 0.24, p), pL1 = ss(0.18, 0.48, p), pHid = ss(0.38, 0.58, p);
    const pL2 = ss(0.55, 0.72, p), pOut = ss(0.66, 0.86, p);
    frameMat.opacity = opacity * (0.35 + 0.65 * pFrame);
    frameEdge.material.opacity = opacity * 0.9;
    for (const mat of [inputs.material, hidden.material, outputs.material]) mat.opacity = opacity;
    lineMat.uniforms.uA.value = opacity;
    lineMat.uniforms.uP1.value = pL1;
    lineMat.uniforms.uP2.value = pL2;

    for (let i = 0; i < 196; i++) {
      const row = Math.floor(i / 14) / 13;
      const r = ss(row * 0.5, row * 0.5 + 0.5, pIn);
      const val = f.x[i] / 4;
      tmpC.copy(dim).lerp(warm, val * r).multiplyScalar(1 + 1.6 * val * r);
      inputs.setColorAt(i, tmpC);
    }
    inputs.instanceColor.needsUpdate = true;
    const hmax = Math.max(...f.hid, 1);
    for (let j = 0; j < 256; j++) {
      const a = (f.hid[j] / hmax) * pHid;
      tmpC.copy(dim).lerp(id, Math.min(1, a * 1.4)).multiplyScalar(1 + 2.4 * a);
      hidden.setColorAt(j, tmpC);
      hidden.setMatrixAt(j, m.compose(hiddenPos(j, v), q, sc.setScalar(0.7 + 0.9 * a)));
    }
    hidden.instanceColor.needsUpdate = true;
    hidden.instanceMatrix.needsUpdate = true;
    const lmax = Math.max(...f.logits.map((x) => Math.max(0, x)), 1);
    for (let k = 0; k < 10; k++) {
      const len = 0.04 + BAR * (Math.max(0, f.logits[k]) / lmax) * pOut;
      outputPos(k, v); v.x += len / 2;
      outputs.setMatrixAt(k, m.compose(v, q, sc.set(len, OUT * 0.6, 0.05)));
      const win = k === f.pred;
      tmpC.copy(win ? id : new THREE.Color(0.34, 0.35, 0.37)).multiplyScalar(win ? 1 + 2.6 * pOut : 1);
      outputs.setColorAt(k, tmpC);
      labels[k].material.opacity = opacity * (win ? 0.4 + 0.6 * pOut : 0.4);
      labels[k].material.color.copy(win && pOut > 0.5 ? id : new THREE.Color(1, 1, 1));
    }
    outputs.instanceMatrix.needsUpdate = true;
    outputs.instanceColor.needsUpdate = true;
  }

  /** Particle shape: the digit image, the input cells, the neurons and the output bars of frame 0. */
  function shape(count) {
    const f = data.frames[0];
    const bytes = Uint8Array.from(atob(f.img), (ch) => ch.charCodeAt(0));
    const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3), col = new Float32Array(count * 3);
    const n = new THREE.Vector3(0.62, 0.55, 0.55).normalize();
    const activeIn = f.x.map((val, i) => [i, val]).filter(([, val]) => val > 0);
    const hmax = Math.max(...f.hid, 1);
    const p = new THREE.Vector3();
    for (let s = 0; s < count; s++) {
      const r = Math.random();
      let c;
      if (r < 0.42) {                                    // camera frame: ink becomes light
        const u = Math.random(), w = Math.random();
        const px = Math.min(f.w - 1, Math.floor(u * f.w)), py = Math.min(f.h - 1, Math.floor(w * f.h));
        const ink = 1 - bytes[py * f.w + px] / 255;
        p.set(X.frame, (0.5 - w) * 2.05, (0.5 - u) * 2.05);
        c = warm.clone().multiplyScalar(0.08 + 1.1 * Math.pow(ink, 1.6));
      } else if (r < 0.62) {                             // active input cells
        const [i, val] = activeIn[Math.floor(Math.random() * activeIn.length)];
        inputPos(i, p);
        p.y += (Math.random() - 0.5) * CELL * 0.8; p.z += (Math.random() - 0.5) * CELL * 0.8;
        c = warm.clone().multiplyScalar(0.4 + 0.2 * val);
      } else if (r < 0.92) {                             // neurons
        const j = Math.floor(Math.random() * 256);
        hiddenPos(j, p).add(new THREE.Vector3().randomDirection().multiplyScalar(0.04 * Math.random()));
        c = id.clone().multiplyScalar(0.18 + 0.9 * f.hid[j] / hmax);
      } else {                                           // output bars
        const k = Math.floor(Math.random() * 10);
        outputPos(k, p);
        p.x += Math.random() * (k === f.pred ? BAR : 0.06);
        c = (k === f.pred ? id : new THREE.Color(0.4, 0.4, 0.42)).clone();
      }
      pos.set([p.x, p.y, p.z], s * 3);
      nrm.set([n.x, n.y, n.z], s * 3);
      col.set([c.r, c.g, c.b], s * 3);
    }
    return { pos, nrm, col };
  }

  function dispose() {
    textures.forEach((t) => t.dispose());
    group.traverse((o) => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose?.(); o.material.dispose(); } });
  }
  return { group, anchors, update, shape, dispose, frames: data.frames };
}
