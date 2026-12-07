// One particle system that morphs between sampled shapes (hands -> robot -> robot -> dust).
// Each shape is { pos, nrm, col } Float32Arrays of the same length. The pair being blended
// lives in posA/posB; `uMix` blends them with a per-particle stagger and a swirl at mid-flight.
import * as THREE from 'three';

const VS = /* glsl */`
  attribute vec3 posA; attribute vec3 posB;
  attribute vec3 nrmA; attribute vec3 nrmB;
  attribute vec3 colA; attribute vec3 colB;
  attribute vec4 aRnd;
  uniform float uTime, uMix, uTurb, uIntro, uSize, uPixelRatio, uScanY, uScanOn, uBreath;
  uniform vec3 uMouse; uniform float uMouseR, uMouseF;
  uniform vec3 uLight;
  varying vec3 vColor; varying float vScan; varying float vFade;

  vec3 swirl(vec3 p, float t) {
    return vec3(sin(p.y * 1.7 + t * 0.6) + cos(p.z * 1.3 - t * 0.4),
                sin(p.z * 1.9 + t * 0.5) + cos(p.x * 1.1 + t * 0.3),
                sin(p.x * 1.5 - t * 0.7) + cos(p.y * 1.4 + t * 0.2));
  }
  void main() {
    float d = aRnd.x * 0.4;
    float t = smoothstep(d, d + 0.6, uMix);
    vec3 p = mix(posA, posB, t);
    float flight = sin(t * 3.14159265);
    p += swirl(p * 0.55 + aRnd.yzw * 3.0, uTime) * (0.004 + 0.34 * flight) * uTurb;
    // breathing: a slow, tiny drift so the shape reads as alive, not frozen
    p += (aRnd.yzw - 0.5) * uBreath * sin(uTime * 0.9 + aRnd.x * 6.2831);
    // intro: arrive from a wide shell
    vec3 dir = normalize(aRnd.yzw * 2.0 - 1.0 + 1e-4);
    float it = smoothstep(aRnd.x * 0.55, aRnd.x * 0.55 + 0.45, uIntro);
    p = mix(dir * (7.0 + aRnd.w * 5.0) + vec3(0.0, 0.0, -2.0), p, it);
    // pointer pushes particles away in 3D
    vec3 toM = p - uMouse;
    float dm = length(toM);
    p += (dm > 1e-4 ? toM / dm : vec3(0.0)) * exp(-(dm * dm) / (uMouseR * uMouseR)) * uMouseF;

    vec3 n = normalize(mix(nrmA, nrmB, t) + 1e-5);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vec3 vn = normalize(normalMatrix * n);
    float lambert = max(dot(n, uLight), 0.0);
    float rim = pow(1.0 - abs(vn.z), 2.0);
    vColor = mix(colA, colB, t) * (0.35 + 0.95 * lambert + 0.6 * rim);
    vScan = p.y - uScanY;
    vFade = it;
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * uPixelRatio * (0.55 + aRnd.w * 0.9) * (6.0 / -mv.z) * mix(1.0, 1.25, flight * uTurb);
  }`;

const FS = /* glsl */`
  uniform float uAlpha, uScanOn;
  uniform vec3 uScanColor;
  varying vec3 vColor; varying float vScan; varying float vFade;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    if (r > 0.5) discard;
    if (uScanOn > 0.5 && vScan < 0.0) discard;      // already "printed" into the solid model
    float a = smoothstep(0.5, 0.0, r);
    a *= a;
    vec3 col = vColor;
    float edge = uScanOn * smoothstep(0.12, 0.0, vScan);
    col += uScanColor * edge * 3.0;
    gl_FragColor = vec4(col * a * uAlpha * vFade, a * uAlpha);
  }`;

export class Particles {
  constructor(count, { size = 2.4 } = {}) {
    this.count = count;
    const g = new THREE.BufferGeometry();
    const z3 = () => new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    g.setAttribute('position', z3());
    for (const k of ['posA', 'posB', 'nrmA', 'nrmB', 'colA', 'colB']) g.setAttribute(k, z3());
    const rnd = new Float32Array(count * 4);
    for (let i = 0; i < rnd.length; i++) rnd[i] = Math.random();
    g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
    this.uniforms = {
      uTime: { value: 0 }, uMix: { value: 0 }, uTurb: { value: 1 }, uIntro: { value: 0 }, uBreath: { value: 0.012 },
      uSize: { value: size }, uPixelRatio: { value: 1 }, uAlpha: { value: 0.85 },
      uScanY: { value: -100 }, uScanOn: { value: 0 }, uScanColor: { value: new THREE.Color(0xffb35c) },
      uMouse: { value: new THREE.Vector3(999, 999, 999) }, uMouseR: { value: 0.55 }, uMouseF: { value: 0.35 },
      uLight: { value: new THREE.Vector3(0.35, 0.85, 0.4).normalize() },
    };
    this.material = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, uniforms: this.uniforms,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.geometry = g;
    this.pair = [null, null];
  }

  /** Put shapes a and b into the A/B slots (only re-uploads when the pair changes). */
  setPair(a, b) {
    if (this.pair[0] === a && this.pair[1] === b) return;
    const g = this.geometry;
    const put = (name, arr) => { g.attributes[name].array.set(arr); g.attributes[name].needsUpdate = true; };
    if (this.pair[0] !== a) { put('posA', a.pos); put('nrmA', a.nrm); put('colA', a.col); }
    if (this.pair[1] !== b) { put('posB', b.pos); put('nrmB', b.nrm); put('colB', b.col); }
    this.pair = [a, b];
  }

  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
