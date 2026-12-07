// Solid robots for the 3D world: loading, the layer-by-layer "print" reveal, explode and servo poses.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * Inject a world-space "print layer" into a material: fragments above uScanY are discarded and a
 * glowing band marks the layer being deposited. Uniform objects are shared by the whole robot.
 */
function addPrintLayer(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPrintWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPrintWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPrintWorld;\nuniform float uScanY;\nuniform vec3 uScanColor;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vPrintWorld.y > uScanY) discard;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uScanColor * smoothstep(0.06, 0.0, uScanY - vPrintWorld.y) * 4.0;');
  };
  material.customProgramCacheKey = () => 'print-layer';
}

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

/**
 * @param {object} config   viewer config (model url, explode(), pivots, poses, ground(), anchors…)
 * @param {object} opts     { height: world height of the robot, scanColor, shadowLayer }
 */
export async function loadRobot(config, { height = 2.3, scanColor = 0xffb35c, shadowLayer = 1, onProgress } = {}) {
  const gltf = await loader.loadAsync(config.model, onProgress);
  const model = gltf.scene;
  const extras = model.userData || {};
  const stage = new THREE.Group();      // world placement (scale, floor)
  const body = new THREE.Group();       // whole-body motion (pose pitch / height)
  const holder = new THREE.Group();     // centring offset
  stage.add(body); body.add(holder); holder.add(model);

  // anchors from the GLB extras
  const anchors = {};
  for (const [k, v] of Object.entries(extras.anchors || {})) {
    const o = new THREE.Object3D();
    o.position.fromArray(v);
    model.add(o);
    anchors[k] = o;
  }
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  holder.position.set(-center.x, -box.min.y, -center.z);
  const scale = height / size.y;
  stage.scale.setScalar(scale);

  const uniforms = { uScanY: { value: 1e3 }, uScanColor: { value: new THREE.Color(scanColor) } };
  const meshes = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.material;
    const m = new THREE.MeshPhysicalMaterial({
      color: src.color, roughness: Math.max(0.32, src.roughness ?? 0.5), metalness: src.metalness ?? 0,
      clearcoat: (src.metalness ?? 0) > 0.5 ? 0 : 0.25, clearcoatRoughness: 0.45, envMapIntensity: 1,
    });
    if (config.materials) { const alt = config.materials(o, m); if (alt) Object.assign(m, { color: alt.color, roughness: alt.roughness }); }
    addPrintLayer(m, uniforms);
    o.material = m;
    o.castShadow = false;
    o.layers.enable(shadowLayer);
    meshes.push(o);
    src.dispose?.();
  });

  // explode vectors (model metres)
  const explodeNodes = [];
  model.traverse((o) => { const v = config.explode?.(o); if (v) explodeNodes.push({ node: o, base: o.position.clone(), dir: new THREE.Vector3().fromArray(v) }); });

  // anchors follow their parts
  model.updateMatrixWorld(true);
  for (const [k, obj] of Object.entries(anchors)) {
    const pred = config.anchorParent?.[k];
    if (!pred) continue;
    let target = null;
    model.traverse((o) => { if (!target && o !== obj && pred(o)) target = o; });
    if (target) target.attach(obj);
  }

  // servo pivots (PerPetro)
  const pivots = {};
  for (const [name, key] of Object.entries(config.pivots || {})) {
    const node = model.getObjectByName(name);
    const a = anchors[key];
    if (!node || !a) continue;
    const pivot = new THREE.Group();
    model.updateMatrixWorld(true);
    a.getWorldPosition(pivot.position);
    node.parent.worldToLocal(pivot.position);
    node.parent.add(pivot);
    pivot.updateMatrixWorld(true);
    pivot.attach(node);
    pivots[name] = pivot;
    const ex = explodeNodes.find((e) => e.node === node);
    if (ex) { ex.node = pivot; ex.base = pivot.position.clone(); }
  }
  // body pivot at the centre of the servo axes (so pose pitch rotates about the legs)
  const pk = [].concat(config.pivotAnchor || []).filter((k) => anchors[k]);
  if (pk.length) {
    stage.updateMatrixWorld(true);
    const p = new THREE.Vector3(), t = new THREE.Vector3();
    for (const k of pk) p.add(anchors[k].getWorldPosition(t));
    p.divideScalar(pk.length);
    stage.worldToLocal(p);
    body.position.copy(p);
    holder.position.sub(p);
  }
  const bodyBase = body.position.clone();
  const wheels = (config.wheels || []).map((n) => model.getObjectByName(n)).filter(Boolean);

  let explode = 0;
  const angles = Object.fromEntries(Object.keys(pivots).map((k) => [k, 0]));

  const api = {
    stage, model, meshes, anchors, size, scale, uniforms, height,
    /** world-space bottom/top of the robot (for the print reveal) */
    bounds() { stage.updateMatrixWorld(true); return new THREE.Box3().setFromObject(model); },
    setScan(y) { uniforms.uScanY.value = y; },
    setExplode(k) {
      if (Math.abs(k - explode) < 1e-4) return;
      explode = k;
      for (const e of explodeNodes) e.node.position.copy(e.base).addScaledVector(e.dir, k);
    },
    setAngles(a) {
      for (const [name, deg] of Object.entries(a)) {
        if (!pivots[name]) continue;
        angles[name] = deg;
        pivots[name].rotation.z = THREE.MathUtils.degToRad(deg);
      }
      if (config.ground) {
        const g = config.ground(angles);
        body.position.y = bodyBase.y + g.dy;
        body.rotation.z = g.pitch;
      }
    },
    setTilt(rad, x = 0) {
      body.rotation.z = -rad;
      for (const w of wheels) w.rotation.z = -x / (config.wheelRadius || 0.0325);
    },
    /** Sample the pose at time t (s) of a routine in config.poses. */
    poseAt(name, t) {
      const keys = config.poses?.[name]?.keys;
      if (!keys) return null;
      const total = keys[keys.length - 1].t;
      const tt = Math.max(0, Math.min(total, t));
      let i = 0;
      while (i < keys.length - 2 && tt > keys[i + 1].t) i++;
      const a = keys[i], b = keys[i + 1] || a;
      const u = b.t === a.t ? 1 : Math.min(1, Math.max(0, (tt - a.t) / (b.t - a.t)));
      const s = u * u * (3 - 2 * u);
      const out = {};
      for (const k of Object.keys(a.a)) out[k] = a.a[k] + (b.a[k] - a.a[k]) * s;
      return out;
    },
    routineLength(name) { const k = config.poses?.[name]?.keys; return k ? k[k.length - 1].t : 0; },
    dispose() {
      stage.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
      stage.removeFromParent();
    },
  };
  return api;
}
