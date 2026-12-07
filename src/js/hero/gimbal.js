// The luminous object between the hands: a three-axis gimbal with a light core.
// A gimbal is what an IMU abstracts away - the sense of balance both robots depend on.
import * as THREE from 'three';

function ringGeometry(radius, width, height, seg = 128) {
  const hw = width / 2, hh = height / 2;
  const pts = [
    new THREE.Vector2(radius - hw, -hh), new THREE.Vector2(radius + hw, -hh),
    new THREE.Vector2(radius + hw, hh), new THREE.Vector2(radius - hw, hh), new THREE.Vector2(radius - hw, -hh),
  ];
  const g = new THREE.LatheGeometry(pts, seg);
  g.computeVertexNormals();
  return g;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,246,236,0.9)');
  g.addColorStop(0.12, 'rgba(255,196,150,0.35)');
  g.addColorStop(0.4, 'rgba(255,120,90,0.06)');
  g.addColorStop(1, 'rgba(255,90,80,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const CORE_VS = /* glsl */`
  varying vec3 vN; varying vec3 vV; varying vec3 vP;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position;
    gl_Position = projectionMatrix * mv;
  }`;
const CORE_FS = /* glsl */`
  uniform float uTime; uniform float uFade;
  varying vec3 vN; varying vec3 vV; varying vec3 vP;
  void main() {
    float f = pow(1.0 - max(dot(vN, vV), 0.0), 2.2);
    float bands = 0.5 + 0.5 * sin(vP.y * 22.0 + uTime * 2.0 + sin(vP.x * 9.0 + uTime));
    vec3 hot = vec3(1.0, 0.95, 0.88);
    vec3 warm = mix(vec3(0.898, 0.09, 0.247), vec3(0.94, 0.64, 0.23), bands);
    vec3 col = mix(hot, warm, f * 0.85);
    gl_FragColor = vec4(col * (1.15 + f), (0.85 + f * 0.15) * uFade);
  }`;

export function createGimbal({ lowPower = false } = {}) {
  const group = new THREE.Group();
  const ringMat = new THREE.MeshPhysicalMaterial({
    color: 0xf1eee9, metalness: 1, roughness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.15,
    iridescence: 0.85, iridescenceIOR: 1.45, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 620, envMapIntensity: 1.4, transparent: true,
  });
  const pinMat = new THREE.MeshStandardMaterial({ color: 0x9a9da3, metalness: 1, roughness: 0.3, transparent: true });

  // outer -> inner. Each ring's rotation axis lies in its parent ring's plane,
  // as in a real gimbal: outer turns about Y, middle about X, inner about Y again.
  const specs = [
    { r: 1.0, w: 0.07, h: 0.14, axis: 'y', plane: 'xy' },
    { r: 0.8, w: 0.06, h: 0.12, axis: 'x', plane: 'xy' },
    { r: 0.61, w: 0.05, h: 0.1, axis: 'y', plane: 'yz' },
  ];
  const rings = [];
  let parent = group;
  specs.forEach((s, i) => {
    const pivot = new THREE.Group();
    parent.add(pivot);
    const ring = new THREE.Mesh(ringGeometry(s.r, s.w, s.h, lowPower ? 72 : 128), ringMat);
    if (s.plane === 'xy') ring.rotation.x = Math.PI / 2;
    else ring.rotation.z = Math.PI / 2;
    pivot.add(ring);
    // bearing pins where this ring hangs from its parent
    if (i > 0) {
      for (const sgn of [-1, 1]) {
        const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.2, 12), pinMat);
        if (s.axis === 'x') { pin.rotation.z = Math.PI / 2; pin.position.x = sgn * (s.r + 0.09); }
        else { pin.position.y = sgn * (s.r + 0.09); }
        pivot.add(pin);
      }
    }
    rings.push({ pivot, axis: s.axis, speed: [0.23, -0.31, 0.47][i] });
    parent = pivot;
  });

  const coreMat = new THREE.ShaderMaterial({
    vertexShader: CORE_VS, fragmentShader: CORE_FS, transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uFade: { value: 1 } },
  });
  const coreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 4), coreMat);
  group.add(coreMesh);

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.scale.setScalar(2.6);
  group.add(glow);

  const light = new THREE.PointLight(0xff7a52, 4, 3, 1.5);
  group.add(light);

  // orbiting sparks
  const N = lowPower ? 90 : 200;
  const pos = new Float32Array(N * 3);
  const seeds = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    seeds.set([Math.random() * Math.PI * 2, 0.45 + Math.random() * 1.1, (Math.random() - 0.5) * 1.4, 0.15 + Math.random() * 0.5], i * 4);
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const sparkMat = new THREE.PointsMaterial({ color: 0xffd2b8, size: 0.022, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  group.add(sparks);

  function update(t, scrollP = 0, pointer = { x: 0, y: 0 }) {
    for (const r of rings) r.pivot.rotation[r.axis] = t * r.speed + (r.axis === 'y' ? pointer.x * 0.6 : r.axis === 'x' ? pointer.y * 0.4 : 0);
    const pulse = 1 + 0.06 * Math.sin(t * 2.1);
    coreMesh.scale.setScalar(pulse);
    coreMat.uniforms.uTime.value = t;
    const fade = 1 - THREE.MathUtils.smoothstep(scrollP, 0.45, 0.95);
    coreMat.uniforms.uFade.value = fade;
    ringMat.opacity = pinMat.opacity = fade;
    glow.material.opacity = fade * (0.85 + 0.15 * Math.sin(t * 1.7));
    glow.scale.setScalar(2.6 * (1 + scrollP * 0.8));
    light.intensity = 4 * fade;
    sparkMat.opacity = 0.9 * fade;
    for (let i = 0; i < N; i++) {
      const a = seeds[i * 4] + t * seeds[i * 4 + 3];
      const rad = seeds[i * 4 + 1] * (1 + scrollP * 1.6);
      pos[i * 3] = Math.cos(a) * rad;
      pos[i * 3 + 1] = seeds[i * 4 + 2] * 0.55 + Math.sin(a * 2 + i) * 0.05;
      pos[i * 3 + 2] = Math.sin(a) * rad * 0.5;
    }
    sparkGeo.attributes.position.needsUpdate = true;
    group.rotation.x = 0.35;
  }
  return { group, update };
}
