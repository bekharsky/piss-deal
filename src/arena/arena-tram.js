import * as THREE from 'three';
import { createHelsinkiTramModel } from '../models/helsinki-tram.js';
import { overlaps } from '../world/navigation.js';

export function createArenaTram(parent, { z: routeZ = 0, display: destinationText = '9', extent = 37, initialWait = 8, initialX, coordinateScale = 1 } = {}) {
  const root = createHelsinkiTramModel(destinationText);
  root.rotation.y = Math.PI / 2;
  // A scaled parent compresses the route coordinates. Keep the vehicle full
  // size while its position and collider follow that compressed coordinate frame.
  root.scale.set(1 / coordinateScale, 1, 1 / coordinateScale);
  parent.add(root);
  let wait = initialWait, direction = 1;
  let contacts = new WeakSet();
  const worldRouteZ = routeZ * coordinateScale;
  const collider = { minX: 0, maxX: 0, minZ: worldRouteZ - .94, maxZ: worldRouteZ + .94, height: 2.8 };

  function reset() {
    wait = initialWait; direction = 1;
    contacts = new WeakSet();
    root.position.set((initialX ?? -extent) / coordinateScale, 0, routeZ);
    root.visible = initialX !== undefined;
    collider.minX = root.position.x * coordinateScale - 4.75;
    collider.maxX = root.position.x * coordinateScale + 4.75;
  }
  function update(dt, actors, navigation) {
    if (!root.visible) {
      wait -= dt;
      if (wait > 0) return;
      root.visible = true;
      root.position.x = -direction * extent / coordinateScale;
      dt = -wait;
    }
    const oldX = root.position.x * coordinateScale;
    const nextX = oldX + direction * 5.2 * dt;
    root.position.x = THREE.MathUtils.clamp(nextX, -extent, extent) / coordinateScale;
    collider.minX = root.position.x * coordinateScale - 4.75;
    collider.maxX = root.position.x * coordinateScale + 4.75;
    const swept = { ...collider, minX: Math.min(collider.minX, oldX - 4.75), maxX: Math.max(collider.maxX, oldX + 4.75) };
    for (const actor of actors) {
      if (actor.alive === false) continue;
      const radius = actor.radius ?? actor.size;
      if (actor.onTramHit) {
        if (overlaps(swept, actor.x, actor.z, radius + .16)) actor.onTramHit(actor);
        continue;
      }
      if (!overlaps(actor.onTramImpact ? swept : collider, actor.x, actor.z, radius)) {
        if (actor.onTramImpact) contacts.delete(actor);
        continue;
      }
      const { x, z: impactZ } = actor;
      const side = actor.z >= worldRouteZ ? 1 : -1;
      let outward = side;
      for (const exit of [side, -side]) {
        const z = exit > 0 ? collider.maxZ + radius + .08 : collider.minZ - radius - .08;
        if (!navigation.canStandAt(actor.x, z, radius)) continue;
        actor.z = z;
        outward = exit;
        actor.root.position.set(actor.x, 0, z);
        break;
      }
      if (actor.onTramImpact && !contacts.has(actor)) {
        contacts.add(actor);
        actor.onTramImpact(x, impactZ, outward);
      }
    }
    if (Math.abs(nextX) > extent) {
      root.visible = false;
      contacts = new WeakSet();
      direction *= -1;
      wait = 8 + Math.random() * 4;
    }
  }
  reset();
  return { root, collider, update, reset };
}
