import * as THREE from 'three';
import { createNavigation } from './navigation.js';
import { createBuildingVisibility } from './building-visibility.js';
import { disposeObject } from './dispose.js';

/**
 * A map owns its scenery subtree, collision data, spawn, and pickup anchors.
 * The builder supplies static colliders and optional buildings, dynamicColliders,
 * reset(), and update(dt, actors, navigation).
 * Coordinates use world metres; the map root stays at the origin.
 */
export function createMap(definition, build) {
  const root = new THREE.Group();
  root.name = `Map: ${definition.id}`;
  const horizontalScale = definition.horizontalScale ?? 1;
  const scalePoint = point => ({
    ...point,
    x: point.x * horizontalScale,
    z: point.z * horizontalScale,
    ...(Number.isFinite(point.jitter) ? { jitter: point.jitter * horizontalScale } : {}),
  });
  const scaleRoute = route => route.map(([x, z]) => [x * horizontalScale, z * horizontalScale]);
  const bounds = horizontalScale === 1 ? definition.bounds : {
    minX: definition.bounds.minX * horizontalScale,
    maxX: definition.bounds.maxX * horizontalScale,
    minZ: definition.bounds.minZ * horizontalScale,
    maxZ: definition.bounds.maxZ * horizontalScale,
  };
  const spawn = horizontalScale === 1 ? definition.spawn : scalePoint(definition.spawn);
  root.scale.set(horizontalScale, 1, horizontalScale);
  try {
    const content = build(root);
    const colliders = horizontalScale === 1 ? content.colliders : content.colliders.map(collider => ({
      ...collider,
      minX: collider.minX * horizontalScale,
      maxX: collider.maxX * horizontalScale,
      minZ: collider.minZ * horizontalScale,
      maxZ: collider.maxZ * horizontalScale,
    }));
    const navigation = createNavigation({ bounds, colliders, dynamicColliders: content.dynamicColliders, routeRadius: definition.routeRadius });
    const visibility = createBuildingVisibility(content.buildings ?? []);
    let disposed = false;
    const map = {
      ...navigation,
      id: definition.id,
      name: definition.name,
      mode: definition.mode ?? 'arena',
      runner: definition.runner,
      horizontalScale,
      spawn,
      bounds,
      openingCameoRoute: definition.openingCameoRoute?.map(([x, z]) => [x * horizontalScale, z * horizontalScale]),
      pedestrianRoutes: (definition.pedestrianRoutes ?? []).map(scaleRoute),
      passageAmbushes: (definition.passageAmbushes ?? []).map(ambush => ({
        ...ambush,
        goose: scalePoint(ambush.goose),
        bonus: scalePoint(ambush.bonus),
      })),
      targets: content.targets ?? [],
      root,
      pickupCapacity(kind) { return definition.pickups?.[kind]?.length ?? 0; },
      pickupPoints(kind, radius) {
        // Runner anchors use absolute route coordinates; navigation bounds
        // describe the local moving frame and would reject distant anchors.
        const points = definition.pickups?.[kind] ?? [];
        if (definition.mode === 'runner') return points.map(scalePoint);
        return points.map(scalePoint).map(point => navigation.pickupPoint(point, radius)).filter(Boolean);
      },
      updateVisibility: visibility.update,
      update: (dt, actors) => content.update?.(dt, actors, navigation),
      updateRunner: (state, viewPosition) => content.updateRunner?.(state, viewPosition),
      reset() {
        content.reset?.();
        visibility.reset();
        navigation.refresh();
        navigation.routeTo(map.spawn.x, map.spawn.z);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        for (const target of map.targets) target.dispose?.();
        disposeObject(root);
      },
    };
    map.reset();
    return map;
  } catch (error) {
    disposeObject(root);
    throw error;
  }
}
