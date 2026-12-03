import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { enemyHealth } from '../campaign/waves.js';
import { createGooseModel, gooseRig, animateGoose } from './goose.js';
import { paintFigure } from '../world/painted-material.js';

let template;

export function loadEnemyModels() {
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

export function createEnemy(kind, level, random = Math.random) {
  const hp = enemyHealth(kind, level);
  const berserk = kind === 'goose' && random() < .14;
  const model = clone(template.model);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body); body.add(model);
  // The rig has one skinned mesh with its own bones and shared immutable materials.
  const mesh = model.children[0];
  const tint = berserk ? 'berserk' : 'normal';
  mesh.material = template.variants[tint];
  body.scale.setScalar(template.scale);
  model.position.sub(template.centre);
  return {
    root, body, model, kind, mesh,
    goose: gooseRig(model), gait: random() * Math.PI * 2,
    size: .47, hitHeight: .6 * template.scale, hp,
    speed: .88 + random() * .14 + Math.min(level, 12) * .045, berserk,
    hit: 0, tint, attack: random() * .3, alive: true,
  };
}

export function animateEnemy(enemy, dt, _time, attacking, speed = enemy.speed) {
  animateGoose(enemy, dt, attacking, speed);
  const tint = enemy.hit > 0 ? 'hit' : enemy.berserk ? 'berserk' : 'normal';
  if (tint === enemy.tint) return;
  enemy.tint = tint;
  enemy.mesh.material = template.variants[tint];
}

export function disposeEnemy(enemy) {
  enemy.root.removeFromParent();
  enemy.mesh.skeleton.dispose();
}
