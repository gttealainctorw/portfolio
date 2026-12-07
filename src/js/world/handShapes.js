// The two hands as particle shapes: posed rigs placed so the fingertips meet at the origin.
import * as THREE from 'three';
import { buildHand, POSES } from '../hero/hands.js';
import { sampleObject, concatShapes } from './sample.js';

const COOL = new THREE.Color(0.72, 0.8, 1.0);
const STEEL = new THREE.Color(0.36, 0.4, 0.48);
const WARM = new THREE.Color(1.0, 0.56, 0.42);

/** Returns a shape with `count` points: the mechanical hand on the left, the human hand on the right. */
export function handShape(count, { gap = 0.42, scale = 1.35 } = {}) {
  const scene = new THREE.Scene();
  const mats = {
    metal: new THREE.MeshBasicMaterial({ color: COOL }),
    joint: new THREE.MeshBasicMaterial({ color: STEEL }),
    skin: new THREE.MeshBasicMaterial({ color: WARM }),
  };
  const robot = buildHand('robot', mats);
  const human = buildHand('human', mats);
  human.group.scale.x = -1;
  robot.pose(POSES.robot);
  human.pose(POSES.human);
  const rigs = [];
  for (const [hand, dir, rz, rx, ry] of [[robot, -1, -0.06, 0.62, -0.14], [human, 1, 0.12, 0.42, 0.06]]) {
    const rig = new THREE.Group();
    rig.add(hand.group);
    scene.add(rig);
    rig.scale.setScalar(scale);
    rig.rotation.set(rx, ry, rz);
    rig.updateMatrixWorld(true);
    const tip = hand.tip.getWorldPosition(new THREE.Vector3());
    rig.position.set(dir * gap * scale, dir < 0 ? 0.05 * scale : -0.02 * scale, 0).sub(tip);
    rigs.push(rig);
  }
  scene.updateMatrixWorld(true);
  // only the part of the forearm that is on screen gets points; the rest would be wasted
  const visible = (o) => {
    const b = new THREE.Box3().setFromObject(o);
    return Math.min(Math.abs(b.min.x), Math.abs(b.max.x)) < 7.5;
  };
  const colorOf = (m) => m.material.color;
  const left = sampleObject(rigs[0], Math.floor(count / 2), colorOf, visible);
  const right = sampleObject(rigs[1], count - Math.floor(count / 2), colorOf, visible);
  scene.traverse((o) => o.geometry?.dispose());
  Object.values(mats).forEach((m) => m.dispose());
  return concatShapes(left, right);
}
