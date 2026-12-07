import * as THREE from 'three';
import { arenaGooseHealth } from './arena-balance.js';
import { createGooseModel, createGooseModelInstance, animateGoose } from '../actors/goose.js';
import { paintFigure } from '../world/painted-material.js';

let template;

export function prepareArenaGooseModel() {
  if (template) return;
  const model = createGooseModel();
  const mesh = model.children[0];
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const scale = 1.5 / Math.max(size.x, size.z);
  const centre = bounds.getCenter(new THREE.Vector3());
  centre.y = bounds.min.y;
  const variants = { normal: mesh.material, berserk: mesh.material.clone(), hit: mesh.material.clone() };
  variants.berserk.emissive.set('#8e321e');
  variants.berserk.emissiveIntensity = .22;
  variants.hit.emissive.set('#ffe58c');
  variants.hit.emissiveIntensity = .7;
  for (const material of Object.values(variants)) paintFigure(material);
  template = { model, scale, centre, variants };
}

export function createArenaGoose(strength, random = Math.random) {
  const hp = arenaGooseHealth(strength);
  prepareArenaGooseModel();
  const berserk = random() < .14;
  const instance = createGooseModelInstance(template.model);
  const { model, mesh } = instance;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body); body.add(model);
  // The rig has one skinned mesh with its own bones and shared immutable materials.
  const tint = berserk ? 'berserk' : 'normal';
  mesh.material = template.variants[tint];
  body.scale.setScalar(template.scale);
  model.position.sub(template.centre);
  return {
    ...instance, root, body, kind: 'goose', gait: random() * Math.PI * 2,
    size: .47, hitHeight: .6 * template.scale, hp,
    speed: .88 + random() * .14 + Math.min(strength, 12) * .045, berserk,
    hit: 0, tint, attack: random() * .3, alive: true,
  };
}

export function animateArenaGoose(enemy, dt, attacking, speed = enemy.speed) {
  animateGoose(enemy, dt, attacking, speed);
  const tint = enemy.hit > 0 ? 'hit' : enemy.berserk ? 'berserk' : 'normal';
  if (tint === enemy.tint) return;
  enemy.tint = tint;
  enemy.mesh.material = template.variants[tint];
}

export function disposeArenaGoose(enemy) {
  enemy.root.removeFromParent();
  enemy.dispose();
}
