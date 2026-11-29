// Procedural hands for the hero: a mechanical hand and a human hand in the
// "reaching" pose. Local frame: fingers along +X, palm facing -Y, thumb on +Z
// (a left hand). The right hand is the same rig mirrored on X.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const FINGERS = [
  // name, knuckle [x, z], phalanx lengths, base radius, spread (rad)
  { name: 'index', k: [0.5, 0.32], len: [0.42, 0.26, 0.2], r: 0.092, spread: 0.06 },
  { name: 'middle', k: [0.53, 0.11], len: [0.47, 0.29, 0.21], r: 0.097, spread: 0.0 },
  { name: 'ring', k: [0.5, -0.1], len: [0.44, 0.27, 0.2], r: 0.09, spread: -0.06 },
  { name: 'pinky', k: [0.43, -0.3], len: [0.34, 0.21, 0.17], r: 0.078, spread: -0.14 },
];

function capsuleX(radius, length, seg = 10) {
  const g = new THREE.CapsuleGeometry(radius, Math.max(0.001, length - radius * 2), 6, seg);
  g.rotateZ(-Math.PI / 2);
  g.translate(length / 2, 0, 0);
  return g;
}

function boxX(w, h, d, length, r = 0.02) {
  const g = new RoundedBoxGeometry(length, h, d, 2, r);
  g.translate(length / 2, 0, 0);
  return g;
}

function jointZ(radius, width, seg = 16) {
  const g = new THREE.CylinderGeometry(radius, radius, width, seg);
  g.rotateX(Math.PI / 2);
  return g;
}

/**
 * Builds a hand rig.
 * @param {'robot'|'human'} kind
 * @param {{metal: THREE.Material, joint?: THREE.Material, skin?: THREE.Material}} mats
 * @returns {{group: THREE.Group, tip: THREE.Object3D, joints: Array, pose: Function}}
 */
export function buildHand(kind, mats) {
  const group = new THREE.Group();
  const robot = kind === 'robot';
  const main = robot ? mats.metal : mats.skin;
  const jointMat = robot ? mats.joint : mats.skin;

  // palm
  const palm = new THREE.Mesh(new RoundedBoxGeometry(1.02, robot ? 0.26 : 0.3, 0.88, 4, robot ? 0.06 : 0.13), main);
  palm.position.set(0.02, 0, 0.01);
  group.add(palm);
  if (robot) {
    // back-of-hand plates and knuckle bar: what makes it read as machined
    const plate = new THREE.Mesh(new RoundedBoxGeometry(0.72, 0.06, 0.66, 2, 0.02), jointMat);
    plate.position.set(-0.05, 0.15, 0.0);
    group.add(plate);
    const bar = new THREE.Mesh(jointZ(0.07, 0.86), jointMat);
    bar.position.set(0.48, 0.02, 0.01);
    group.add(bar);
    for (let i = 0; i < 4; i++) {
      const rib = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.05, 0.07, 1, 0.015), main);
      rib.position.set(0.05, 0.19, 0.3 - i * 0.2);
      group.add(rib);
    }
  }

  // forearm / wrist, running off-screen toward -X
  if (robot) {
    // wrist: a visible joint, then a tapered forearm shell
    const wrist = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), jointMat);
    wrist.scale.set(1, 0.8, 1.25);
    wrist.position.set(-0.6, -0.02, 0);
    group.add(wrist);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.24, 2.9, 20, 1).rotateZ(Math.PI / 2), main);
    arm.scale.set(1, 0.78, 1);
    arm.position.set(-2.2, -0.04, 0);
    group.add(arm);
    for (const x of [-1.15, -1.6]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.295, 0.295, 0.05, 20).rotateZ(Math.PI / 2), jointMat);
      band.scale.set(1, 0.8, 1.02);
      band.position.set(x, -0.04, 0);
      group.add(band);
    }
  } else {
    const wrist = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 2.6, 8, 16).rotateZ(Math.PI / 2), main);
    wrist.scale.set(1, 0.72, 1.12);
    wrist.position.set(-1.95, -0.05, 0.0);
    group.add(wrist);
  }

  const joints = [];
  const makeChain = (parent, origin, lens, radius, robotStyle) => {
    let node = new THREE.Group();
    node.position.copy(origin);
    parent.add(node);
    const chain = [];
    let r = radius;
    lens.forEach((len, i) => {
      chain.push(node);
      if (robotStyle) {
        node.add(new THREE.Mesh(jointZ(r * 0.98, r * 2.2), jointMat));
        const seg = new THREE.Mesh(boxX(1, r * 1.85, r * 1.9, len - r * 0.6, 0.035), main);
        seg.position.x = r * 0.3;
        node.add(seg);
      } else {
        node.add(new THREE.Mesh(capsuleX(r, len + r * 0.6), main));
        node.children[node.children.length - 1].position.x = -r * 0.3;
      }
      const next = new THREE.Group();
      next.position.x = len;
      node.add(next);
      node = next;
      r *= 0.88;
    });
    return { chain, end: node };
  };

  let tip = null;
  for (const f of FINGERS) {
    const { chain, end } = makeChain(group, new THREE.Vector3(f.k[0], 0, f.k[1]), f.len, f.r * (robot ? 0.95 : 1.05), robot);
    chain[0].rotation.y = -f.spread;
    joints.push({ name: f.name, chain });
    if (f.name === 'index') tip = end;
  }
  // thumb: starts low on the palm side and points forward-out
  const thumbBase = new THREE.Group();
  thumbBase.position.set(-0.18, -0.06, 0.4);
  thumbBase.rotation.set(-0.5, -0.75, -0.25);
  group.add(thumbBase);
  const thumb = makeChain(thumbBase, new THREE.Vector3(0, 0, 0), [0.34, 0.27, 0.21], robot ? 0.1 : 0.115, robot);
  joints.push({ name: 'thumb', chain: thumb.chain });

  const marker = new THREE.Object3D();
  marker.position.x = 0.09;
  tip.add(marker);

  /** curls: {index:[a,b,c], ...} in radians (bending toward the palm). */
  function pose(curls, t = 0, amp = 0) {
    for (const j of joints) {
      const c = curls[j.name];
      if (!c) continue;
      j.chain.forEach((node, i) => {
        const breathe = amp * Math.sin(t * 0.9 + i * 0.6 + j.name.length);
        node.rotation.z = -(c[i] + breathe);
      });
    }
  }
  return { group, tip: marker, joints, pose };
}

export const POSES = {
  robot: { index: [0.05, 0.07, 0.04], middle: [0.34, 0.42, 0.26], ring: [0.48, 0.52, 0.32], pinky: [0.6, 0.58, 0.36], thumb: [0.12, 0.22, 0.18] },
  human: { index: [0.16, 0.2, 0.12], middle: [0.5, 0.55, 0.35], ring: [0.66, 0.62, 0.4], pinky: [0.8, 0.7, 0.45], thumb: [0.1, 0.2, 0.15] },
};
