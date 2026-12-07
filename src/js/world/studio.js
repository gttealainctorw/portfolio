// Studio lighting and soft contact shadows, built in code (no HDRI download).
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { HorizontalBlurShader } from 'three/addons/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/addons/shaders/VerticalBlurShader.js';

/**
 * A photographic studio as an environment map: a large soft box overhead, two strip lights,
 * a warm kicker behind and a dark cyclorama. Emissive values above 1 survive into the
 * half-float PMREM, so reflections on the robots read like real soft boxes.
 */
export function createStudioEnvironment(renderer, { warm = 0xffd2b0, cool = 0xdfe8ff } = {}) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x060607);
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x0b0b0d, side: THREE.BackSide }));
  box.scale.set(30, 16, 30);
  box.position.y = 6;
  env.add(box);
  const panel = (w, h, color, intensity, pos, look) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(...look);
    env.add(m);
  };
  panel(10, 10, 0xffffff, 2.2, [0, 12, 0], [0, 0, 0]);        // overhead soft box
  panel(2.2, 12, cool, 3.4, [-10, 4, 3], [0, 2, 0]);           // left strip
  panel(2.2, 12, 0xffffff, 2.4, [10, 4, 2], [0, 2, 0]);        // right strip
  panel(14, 2, warm, 2.6, [0, 3, -12], [0, 2, 0]);             // warm kicker behind
  panel(6, 6, 0xffffff, 0.9, [4, 2, 12], [0, 2, 0]);           // fill from the camera side
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.035).texture;
  pmrem.dispose();
  env.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return tex;
}

const DEPTH_VS = /* glsl */`
  varying vec2 vZW;
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vZW = gl_Position.zw;
  }`;
const DEPTH_FS = /* glsl */`
  uniform float uDarkness;
  varying vec2 vZW;
  void main() {
    float z = 0.5 * vZW.x / vZW.y + 0.5;
    gl_FragColor = vec4(0.0, 0.0, 0.0, (1.0 - z) * uDarkness);
  }`;

/**
 * Soft contact shadow (the technique popularised by drei's ContactShadows): render the
 * casters' depth from below with an orthographic camera, blur it twice, and lay it on the floor.
 * Casters must be on `layer`.
 */
export function createContactShadow(renderer, { width = 6, depth = 6, far = 2.2, resolution = 512, blur = 2.4, opacity = 0.75, darkness = 1.4, layer = 1 } = {}) {
  const group = new THREE.Group();
  const rt = new THREE.WebGLRenderTarget(resolution, resolution);
  const rtBlur = new THREE.WebGLRenderTarget(resolution, resolution);
  rt.texture.generateMipmaps = rtBlur.texture.generateMipmaps = false;

  const geo = new THREE.PlaneGeometry(width, depth).rotateX(Math.PI / 2);   // uv.v runs along +Z, like the camera's "up"
  const mat = new THREE.MeshBasicMaterial({ map: rt.texture, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const plane = new THREE.Mesh(geo, mat);
  plane.renderOrder = -1;
  group.add(plane);

  const cam = new THREE.OrthographicCamera(-width / 2, width / 2, depth / 2, -depth / 2, 0, far);
  cam.rotation.x = Math.PI / 2;   // look straight up; screen-up is +Z
  cam.layers.set(layer);
  group.add(cam);

  const depthMat = new THREE.ShaderMaterial({ vertexShader: DEPTH_VS, fragmentShader: DEPTH_FS, uniforms: { uDarkness: { value: darkness } }, side: THREE.DoubleSide });
  const hBlur = new FullScreenQuad(new THREE.ShaderMaterial(HorizontalBlurShader));
  const vBlur = new FullScreenQuad(new THREE.ShaderMaterial(VerticalBlurShader));
  hBlur.material.depthTest = vBlur.material.depthTest = false;

  function blurPass(amount) {
    hBlur.material.uniforms.tDiffuse.value = rt.texture;
    hBlur.material.uniforms.h.value = amount / 256;
    renderer.setRenderTarget(rtBlur);
    hBlur.render(renderer);
    vBlur.material.uniforms.tDiffuse.value = rtBlur.texture;
    vBlur.material.uniforms.v.value = amount / 256;
    renderer.setRenderTarget(rt);
    vBlur.render(renderer);
  }

  const clear = new THREE.Color();
  function update(scene) {
    if (!group.visible || mat.opacity <= 0.001) return;
    const prevTarget = renderer.getRenderTarget();
    const prevOverride = scene.overrideMaterial;
    const prevBg = scene.background;
    const prevAlpha = renderer.getClearAlpha();
    renderer.getClearColor(clear);
    plane.visible = false;
    scene.background = null;
    scene.overrideMaterial = depthMat;
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, cam);
    scene.overrideMaterial = prevOverride;
    blurPass(blur);
    blurPass(blur * 0.4);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(clear, prevAlpha);
    scene.background = prevBg;
    plane.visible = true;
  }

  function dispose() {
    rt.dispose(); rtBlur.dispose(); geo.dispose(); mat.dispose(); depthMat.dispose();
    hBlur.dispose(); vBlur.dispose(); hBlur.material.dispose(); vBlur.material.dispose();
  }
  return { group, plane, material: mat, update, dispose };
}
