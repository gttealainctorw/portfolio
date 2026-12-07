// The home page's single 3D world. Scroll progress of each beat (set from home.js) drives the
// camera, the particle morphs and the robots; the render loop eases everything with inertia.
import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode,
  VignetteEffect, NoiseEffect, SMAAEffect, BlendFunction,
} from 'postprocessing';
import { createStudioEnvironment, createContactShadow } from './studio.js';
import { Particles } from './particles.js';
import { handShape } from './handShapes.js';
import { sampleObject, dustShape, shuffleShape } from './sample.js';
import { loadRobot } from './robots.js';
import { createNetwork } from './network.js';
import { createGimbal } from '../hero/gimbal.js';
import { CONFIGS } from '../viewer/configs.js';

const BG = 0x08090a;
const FLOOR_Y = -1.15;
const MINT = 0x6ef2c6;
const NET_POS = new THREE.Vector3(0.25, 0.12, 0);
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const bell = (x, a, b, c, d) => ss(a, b, x) * (1 - ss(c, d, x));

export class World {
  constructor(canvas, { reducedMotion = false } = {}) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    const coarse = matchMedia('(pointer: coarse)').matches;
    this.tier = coarse || (navigator.hardwareConcurrency || 8) <= 4 ? 'low' : 'high';
    this.count = this.tier === 'high' ? 44000 : 20000;
    this.progress = { hero: 0, morph: 0, r1: 0, r2: 0, r3: 0, exit: 0 };
    this.pointer = new THREE.Vector2(0, 0);
    this.pointerTarget = new THREE.Vector2(0, 0);
    this.running = false;
    this.listeners = [];

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: true, powerPreference: 'high-performance' });
    renderer.setClearColor(BG, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;   // tone mapping happens in the composer (AgX)
    this.renderer = renderer;
    this.maxDpr = this.tier === 'high' ? 1.75 : 1.5;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(BG);
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
    this.camPos = new THREE.Vector3(0, 1, 9.6);
    this.camTarget = new THREE.Vector3(0, 0.75, 0);
    this.camera.position.copy(this.camPos);
    this.viewOffset = { x: 0, y: 0 };
    this.heroFocus = null;   // where the fingertips should sit (fraction of the viewport from the top), set by the page
    this.netFocus = null;    // portrait only: where the network's centre should sit, below its text panel

    scene.environment = createStudioEnvironment(renderer);
    scene.environmentIntensity = 0.95;
    this.rim = new THREE.DirectionalLight(0xffb35c, 2.2);
    this.rim.position.set(-4, 3, -5);
    scene.add(this.rim);
    this.key = new THREE.DirectionalLight(0xfff6ee, 0);
    this.key.position.set(3, 6, 5);
    scene.add(this.key);

    // floor: a soft pool of light the robots stand in, plus their contact shadow
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(7, 64).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uOpacity: { value: 0 }, uColor: { value: new THREE.Color(0x24262b) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform float uOpacity; uniform vec3 uColor; varying vec2 vUv; void main(){ float r = length(vUv - 0.5) * 2.0; float a = (1.0 - smoothstep(0.0, 1.0, r)); gl_FragColor = vec4(uColor, a * a * uOpacity); }',
    }));
    this.floor.position.y = FLOOR_Y - 0.002;
    scene.add(this.floor);
    this.shadow = createContactShadow(renderer, { width: 7, depth: 7, far: 3.2, resolution: this.tier === 'high' ? 512 : 256, blur: 3, opacity: 0, darkness: 1.6 });
    this.shadow.group.position.y = FLOOR_Y;
    scene.add(this.shadow.group);

    // post-processing: bloom on bright particles and print edges, AgX, vignette, film grain
    const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
    composer.addPass(new RenderPass(scene, this.camera));
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.55, luminanceSmoothing: 0.25, intensity: 1.15, radius: 0.72 });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.62 });
    const noise = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    noise.blendMode.opacity.value = 0.11;
    const effects = [this.bloom, tone, vignette, noise];
    if (this.tier === 'high') effects.push(new SMAAEffect());
    composer.addPass(new EffectPass(this.camera, ...effects));
    this.composer = composer;

    this.clock = { last: performance.now(), t: 0 };
    this.introStart = 0;
  }

  /** Load models, sample every particle shape and compile shaders. onProgress(0..1). */
  async init(onProgress = () => {}) {
    let p1 = 0, p2 = 0;
    const report = () => onProgress(0.15 + 0.7 * (p1 + p2) / 2);
    onProgress(0.05);
    const netData = fetch(`${import.meta.env.BASE_URL}data/ternary.json`).then((r) => { if (!r.ok) throw new Error(`ternary.json ${r.status}`); return r.json(); });
    const [balance, perpetro] = await Promise.all([
      loadRobot(CONFIGS.balance, { height: 2.25, scanColor: 0xffb35c, onProgress: (e) => { if (e.total) { p1 = e.loaded / e.total; report(); } } }),
      loadRobot(CONFIGS.perpetro, { height: 1.75, scanColor: 0xff2a4f, onProgress: (e) => { if (e.total) { p2 = e.loaded / e.total; report(); } } }),
    ]);
    for (const r of [balance, perpetro]) {
      r.stage.position.set(0, FLOOR_Y, 0);
      r.stage.visible = false;
      this.scene.add(r.stage);
    }
    perpetro.stage.rotation.y = 0;
    this.robots = { balance, perpetro };
    onProgress(0.88);

    // the ternary digit recognizer: its real weights and activations on two camera frames
    await document.fonts?.load('500 44px "JetBrains Mono"').catch(() => {});
    this.network = createNetwork(await netData, { identity: MINT });
    this.network.group.position.copy(NET_POS);
    this.scene.add(this.network.group);

    // particle shapes, all with the same point count
    const n = this.count;
    const lift = (c) => new THREE.Color().copy(c).lerp(new THREE.Color(1, 1, 1), 0.22).addScalar(0.04);
    this.shapes = {
      hands: handShape(n),
      balance: shuffleShape(sampleObject(balance.stage, n, (m) => lift(m.material.color))),
      perpetro: shuffleShape(sampleObject(perpetro.stage, n, (m) => lift(m.material.color))),
      dust: dustShape(n),
      network: (() => {
        const s = shuffleShape(this.network.shape(n));
        for (let i = 0; i < s.pos.length; i += 3) { s.pos[i] += NET_POS.x; s.pos[i + 1] += NET_POS.y; s.pos[i + 2] += NET_POS.z; }
        return s;
      })(),
    };
    this.particles = new Particles(n, { size: this.tier === 'high' ? 3.3 : 3.8 });
    this.particles.setPair(this.shapes.hands, this.shapes.balance);
    this.scene.add(this.particles.points);

    this.gimbal = createGimbal({ lowPower: this.tier !== 'high' });
    this.gimbal.group.scale.setScalar(0.34);
    this.gimbal.group.position.set(0, 0, 0);
    this.scene.add(this.gimbal.group);

    this.bounds = {
      balance: balance.bounds(),
      perpetro: perpetro.bounds(),
    };
    this.resize();
    // compile everything now so the first scroll never stalls
    for (const r of [balance, perpetro]) r.stage.visible = true;
    this.network.update(0, 1, 1);
    this.renderer.compile(this.scene, this.camera);
    for (const r of [balance, perpetro]) r.stage.visible = false;
    this.network.update(0, 0, 0);
    onProgress(1);
    this.bind();
  }

  bind() {
    const onMove = (e) => {
      this.pointerTarget.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    };
    const onResize = () => this.resize();
    addEventListener('pointermove', onMove, { passive: true });
    addEventListener('resize', onResize);
    this.listeners.push(['pointermove', onMove], ['resize', onResize]);
  }

  resize() {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    this.dpr = Math.min(devicePixelRatio || 1, this.maxDpr);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.w = w; this.h = h;
    this.portrait = w / h < 0.85;
    // narrow screens: dolly out so the composition keeps its width
    this.fit = this.portrait ? Math.min(2.2, 1.2 / (w / h)) : Math.max(1, 1.3 / (w / h));
    if (this.particles) this.particles.uniforms.uPixelRatio.value = this.dpr;
  }

  startIntro() { this.introStart = performance.now(); }

  start() { if (this.running) return; this.running = true; this.clock.last = performance.now(); this.loop(); }
  stop() { this.running = false; cancelAnimationFrame(this.raf); }
  loop = () => {
    if (!this.running) return;
    this.frame();
    this.raf = requestAnimationFrame(this.loop);
  };

  /** Compute the target state of everything from the scroll progress of each beat. */
  frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.clock.last) / 1000);
    this.clock.last = now;
    this.clock.t += this.reducedMotion ? 0 : dt;
    const t = this.clock.t;
    const P = this.progress;
    const { balance, perpetro } = this.robots;
    const u = this.particles.uniforms;
    const damp = 1 - Math.exp(-dt * (this.reducedMotion ? 30 : 4.5));

    // ----- intro
    const intro = this.reducedMotion ? 1 : Math.min(1, (now - this.introStart) / 2600);
    u.uIntro.value = this.introStart ? 1 - Math.pow(1 - intro, 3) : 0;
    u.uTime.value = t;

    // ----- particles: which pair, how far
    const b1 = this.bounds.balance, b2 = this.bounds.perpetro;
    const morph = ss(0.04, 0.92, P.morph);
    let scan1 = b1.min.y - 0.05, scan2 = b2.min.y - 0.05;
    if (P.r1 > 0) {
      scan1 = lerp(b1.min.y - 0.05, b1.max.y + 0.08, ss(0.0, 0.24, P.r1));
      scan1 = lerp(scan1, b1.min.y - 0.05, ss(0.84, 1.0, P.r1));
    }
    let mix, scanY, scanOn, scanColor;
    // the network's solid layers take over from the particles while it computes
    const netVis = P.exit > 0 ? 0 : ss(0.17, 0.3, P.r3) * (1 - ss(0.9, 0.99, P.r3));
    if (P.exit > 0) {
      this.particles.setPair(this.shapes.network, this.shapes.dust);
      mix = ss(0.0, 0.7, P.exit); scanOn = 0; scanY = -100; scanColor = MINT;
    } else if (P.r3 > 0) {
      this.particles.setPair(this.shapes.perpetro, this.shapes.network);
      mix = ss(0.0, 0.22, P.r3); scanOn = 0; scanY = -100; scanColor = MINT;
    } else if (P.r2 > 0) {
      this.particles.setPair(this.shapes.balance, this.shapes.perpetro);
      mix = ss(0.02, 0.24, P.r2);
      scan2 = lerp(b2.min.y - 0.05, b2.max.y + 0.08, ss(0.24, 0.42, P.r2));
      scan2 = lerp(scan2, b2.min.y - 0.05, ss(0.88, 1.0, P.r2));
      scanY = scan2; scanOn = mix > 0.999 ? 1 : 0; scanColor = 0xff2a4f;
      scan1 = b1.min.y - 0.05;
    } else {
      this.particles.setPair(this.shapes.hands, this.shapes.balance);
      mix = morph; scanY = scan1; scanOn = mix > 0.999 ? 1 : 0; scanColor = 0xffb35c;
    }
    u.uMix.value = mix;
    u.uScanY.value = scanY;
    u.uScanOn.value = scanOn;
    u.uScanColor.value.setHex(scanColor);
    u.uTurb.value = this.reducedMotion ? 0 : 1;
    u.uAlpha.value = 0.9 * (1 - ss(0.75, 1, P.exit)) * (1 - 0.86 * netVis);

    // ----- solid robots
    balance.setScan(scan1);
    perpetro.setScan(scan2);
    balance.stage.visible = scan1 > b1.min.y;
    perpetro.stage.visible = scan2 > b2.min.y;
    balance.setExplode(this.reducedMotion ? 0 : bell(P.r1, 0.36, 0.52, 0.7, 0.82));
    const walkLen = perpetro.routineLength('walk');
    if (P.r2 > 0.4) perpetro.setAngles(perpetro.poseAt('walk', ss(0.44, 0.86, P.r2) * walkLen) || {});
    else perpetro.setAngles({ 'Limb-FL': 0, 'Limb-FR': 0, 'Limb-RL': 0, 'Limb-RR': 0 });
    // slow turntable while each robot is on stage
    balance.stage.rotation.y = 0;
    perpetro.stage.rotation.y = 0;

    // ----- the network: frame A computes, then frame B
    const second = P.r3 >= 0.6;
    const pNet = second ? THREE.MathUtils.clamp((P.r3 - 0.6) / 0.27, 0, 1) : THREE.MathUtils.clamp((P.r3 - 0.25) / 0.32, 0, 1);
    this.network.update(second ? 1 : 0, this.reducedMotion && netVis > 0 ? Math.max(pNet, 0.999) : pNet, netVis);
    this.netState = { frame: second ? 1 : 0, p: pNet, vis: netVis };

    // ----- floor, shadow, rim colour
    const onStage = Math.max(ss(0, 0.2, P.r1) * (1 - ss(0.9, 1, P.r1)), ss(0.22, 0.4, P.r2) * (1 - ss(0.92, 1, P.r2)));
    // (the network floats: no floor or contact shadow under it)
    this.floor.material.uniforms.uOpacity.value = onStage * 0.9;
    this.shadow.material.opacity = onStage * 0.8;
    this.rim.color.setHex(P.r2 > 0 ? 0xff2a4f : 0xffb35c);
    this.rim.intensity = 1.3 * onStage;
    this.key.intensity = 1.6 * onStage;

    // ----- gimbal (hero only)
    const g = 1 - ss(0.0, 0.35, P.morph);
    this.gimbal.group.visible = g > 0.01;
    this.gimbal.group.scale.setScalar(0.34 * (0.4 + 0.6 * g));
    this.gimbal.update(this.reducedMotion ? 0.6 : t, 1 - g, this.pointer);

    // ----- camera choreography
    this.pointer.lerp(this.pointerTarget, 1 - Math.exp(-dt * 3));
    const f = this.fit;
    const heroPos = new THREE.Vector3(0, 1.0, 9.6 * f), heroTgt = new THREE.Vector3(0, this.portrait ? 1.9 : 0.8, 0);
    if (this.heroFocus != null) {
      // a point at y = 0 appears at fraction 0.5 + ty / visH of the screen height when the camera aims at y = ty
      const visH = 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * heroPos.length();
      heroTgt.y = THREE.MathUtils.clamp(this.heroFocus - 0.5, -0.2, 0.32) * visH;
    }
    const orbit = (az, el, r, ty = 0.05) => {
      const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el);
      return [new THREE.Vector3(Math.sin(a) * Math.cos(e) * r, ty + Math.sin(e) * r, Math.cos(a) * Math.cos(e) * r), new THREE.Vector3(0, ty, 0)];
    };
    let pos, tgt, offX = 0;
    // the network is wide: a narrower angle on portrait screens keeps it inside the frame
    const netAz = (x) => this.portrait ? lerp(60, 72, x) : lerp(34, 48, x);
    const netR = this.portrait ? 11 : 12.4;
    if (P.exit > 0) {
      const [p2, t2] = orbit(netAz(1), 16, netR * f, 0.1);
      pos = p2.lerp(new THREE.Vector3(0, 3.2, 13 * f), ss(0, 1, P.exit)); tgt = t2; offX = lerp(-0.22, 0, ss(0, 0.6, P.exit));
    } else if (P.r3 > 0) {
      // swing round from PerPetro's last angle while the particles fly, then a slow orbit of the network
      const arrive = ss(0.0, 0.26, P.r3), drift = ss(0.26, 1.0, P.r3);
      const [pa, ta] = orbit(lerp(150, netAz(drift), arrive), lerp(20, lerp(10, 16, drift), arrive), lerp(9.2, netR, arrive) * f, lerp(-0.25, 0.1, arrive));
      pos = pa; tgt = ta; offX = lerp(0.2, -0.22, ss(0.0, 0.3, P.r3));
    } else if (P.r2 > 0) {
      const [pa, ta] = orbit(lerp(-40, 150, ss(0.0, 1.0, P.r2)), lerp(14, 20, P.r2), lerp(10.2, 9.2, ss(0.3, 0.6, P.r2)) * f, -0.25);
      pos = pa; tgt = ta; offX = 0.2;
    } else if (P.r1 > 0) {
      const ex = bell(P.r1, 0.3, 0.5, 0.75, 0.9);
      const [pa, ta] = orbit(lerp(32, 220, ss(0.0, 1.0, P.r1)), lerp(14, 30, ex), lerp(9.6, 12.5, ex) * f, lerp(0.05, 0.75, ex));
      pos = pa; tgt = ta; offX = -0.17;
    } else {
      const [pa, ta] = orbit(32, 14, 9.6 * f);
      pos = heroPos.clone().lerp(pa, ss(0.05, 1, P.morph));
      tgt = heroTgt.clone().lerp(ta, ss(0.05, 1, P.morph));
      offX = lerp(0, -0.17, ss(0.4, 1, P.morph));
    }
    if (this.portrait) offX = 0;
    // parallax: strong on the hands, gentle on the robots
    const par = lerp(0.55, 0.18, ss(0, 0.6, P.morph));
    pos.x += this.pointer.x * par; pos.y += this.pointer.y * par * 0.6;
    this.camPos.lerp(pos, damp);
    this.camTarget.lerp(tgt, damp);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    this.viewOffset.x = lerp(this.viewOffset.x, offX, damp);
    let oy = this.portrait ? lerp(0, -0.12, ss(0.4, 1, P.morph)) : 0;
    if (this.portrait && this.netFocus != null) {
      // the network sits in the free band under its panel (a positive offset would lift it into the text)
      const netOy = Math.min(-0.12, 0.5 - this.netFocus);
      if (P.exit > 0) oy = lerp(netOy, -0.12, ss(0, 0.6, P.exit));
      else if (P.r3 > 0) oy = lerp(-0.12, netOy, ss(0.0, 0.3, P.r3));
    }
    this.viewOffset.y = lerp(this.viewOffset.y, oy, damp);
    if (Math.abs(this.viewOffset.x) > 1e-4 || Math.abs(this.viewOffset.y) > 1e-4) {
      this.camera.setViewOffset(this.w, this.h, this.viewOffset.x * this.w, this.viewOffset.y * this.h, this.w, this.h);
    } else this.camera.clearViewOffset();

    // pointer in world space (a plane through the origin facing the camera) for the particle push
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.pointerTarget, this.camera);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new THREE.Vector3()).negate(), this.camTarget);
    const hit = new THREE.Vector3();
    if (ray.ray.intersectPlane(plane, hit)) u.uMouse.value.copy(hit);
    u.uMouseF.value = this.reducedMotion ? 0 : lerp(0.4, 0.12, ss(0, 0.5, P.morph));
    // keep point size constant on screen when the camera dollies out on phones
    u.uSize.value = (this.tier === 'high' ? 3.3 : 3.8) * Math.max(1, f * 0.85);
    this.bloom.intensity = lerp(lerp(1.25, 0.75, onStage), 0.95, netVis);

    this.shadow.update(this.scene);
    this.composer.render(dt);
    this.onFrame?.(this);
  }

  /** Screen position (CSS px) of a robot anchor, or null when behind the camera. */
  project(robot, key, out = new THREE.Vector3()) {
    const a = (robot === 'network' ? this.network : this.robots[robot])?.anchors[key];
    if (!a) return null;
    a.getWorldPosition(out).project(this.camera);
    if (out.z > 1) return null;
    return { x: (out.x * 0.5 + 0.5) * this.w, y: (-out.y * 0.5 + 0.5) * this.h };
  }

  dispose() {
    this.stop();
    for (const [ev, fn] of this.listeners) removeEventListener(ev, fn);
    this.particles?.dispose();
    Object.values(this.robots || {}).forEach((r) => r.dispose());
    this.network?.dispose();
    this.shadow.dispose();
    this.composer.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
  }
}
