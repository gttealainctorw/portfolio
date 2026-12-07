// Surface sampling for the particle shapes (three's MeshSurfaceSampler, area-weighted).
import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Float32 copy of a mesh's geometry in `root` space, with a flat colour attribute. */
function bakedGeometry(mesh, rootInverse, color) {
  const src = mesh.geometry;
  const g = new THREE.BufferGeometry();
  const n = src.attributes.position.count;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const p = src.attributes.position, q = src.attributes.normal;
  for (let i = 0; i < n; i++) {
    // getX/Y/Z de-normalise quantised (meshopt) attributes
    pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i);
    if (q) { nrm[i * 3] = q.getX(i); nrm[i * 3 + 1] = q.getY(i); nrm[i * 3 + 2] = q.getZ(i); }
    col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b;
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (src.index) g.setIndex(Array.from(src.index.array));
  const m = new THREE.Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld);
  g.applyMatrix4(m);
  if (!q) g.computeVertexNormals();
  return g.index ? g.toNonIndexed() : g;
}

/**
 * Sample `count` points over all meshes under `root` (positions in root's parent space).
 * colorOf(mesh) -> THREE.Color.
 */
export function sampleObject(root, count, colorOf, filter = () => true) {
  root.updateMatrixWorld(true);
  const parentInv = root.parent ? root.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
  const geos = [];
  root.traverse((o) => { if (o.isMesh && o.visible && filter(o)) geos.push(bakedGeometry(o, parentInv, colorOf(o))); });
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  const out = sampleGeometry(merged, count);
  merged.dispose();
  return out;
}

export function sampleGeometry(geometry, count) {
  const mesh = new THREE.Mesh(geometry);
  const sampler = new MeshSurfaceSampler(mesh).build();
  const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3), col = new Float32Array(count * 3);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  const hasColor = !!geometry.attributes.color;
  for (let i = 0; i < count; i++) {
    if (hasColor) sampler.sample(p, n, c); else sampler.sample(p, n);
    pos.set([p.x, p.y, p.z], i * 3);
    nrm.set([n.x, n.y, n.z], i * 3);
    if (hasColor) col.set([c.r, c.g, c.b], i * 3);
  }
  return { pos, nrm, col };
}

/** Concatenate shapes (e.g. two hands) into one. */
export function concatShapes(...shapes) {
  const total = shapes.reduce((n, s) => n + s.pos.length, 0);
  const out = { pos: new Float32Array(total), nrm: new Float32Array(total), col: new Float32Array(total) };
  let o = 0;
  for (const s of shapes) { out.pos.set(s.pos, o); out.nrm.set(s.nrm, o); out.col.set(s.col, o); o += s.pos.length; }
  return shuffleShape(out);
}

/** Shuffle point order so stagger/delays mix both sources evenly. */
export function shuffleShape(s) {
  const n = s.pos.length / 3;
  for (let i = n - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    for (const arr of [s.pos, s.nrm, s.col]) {
      for (let k = 0; k < 3; k++) { const t = arr[i * 3 + k]; arr[i * 3 + k] = arr[j * 3 + k]; arr[j * 3 + k] = t; }
    }
  }
  return s;
}

/** A soft cloud of dust around the scene, used when the journey ends. */
export function dustShape(count, radius = 9) {
  const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3), col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = radius * Math.cbrt(Math.random());
    const s = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * s * r, u * r * 0.55, Math.sin(a) * s * r - 2], i * 3);
    nrm.set([0, 1, 0], i * 3);
    const b = 0.16 + Math.random() * 0.22;
    col.set([b, b, b * 1.05], i * 3);
  }
  return { pos, nrm, col };
}
