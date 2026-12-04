import * as THREE from 'three';
import { fadingParticleMaterial, uploadParticleAttribute } from './fading-particles.js';

const STEP = 1 / 30;
const FLOW_RATE = 100;
const MIN_SPEED = 2.4;
const MAX_SPEED = 9;
const MIN_LIFT = -2.3;
const MAX_LIFT = 1.1;
const CHARGE_TIME = 1.2;
const GRAVITY = 5.2;
const RADIUS = 0.035;
const VISUAL_WIDTH = 0.55;
const SPLASH_RADIUS = 0.45;
const HIT_INTERVAL = 0.16;
// Test enemy intersections at 15 Hz and sweep the full interval to avoid skipped hits.
const ENEMY_HIT_CHECK_INTERVAL = 1 / 15;
const MAX_PARCELS = 160;
const MAX_DROPS = 80;
const RIPPLE_LIFE = .55;
const SIDES = 6;
const ENEMY_CELL = 3;
const UP = new THREE.Vector3(0, 1, 0);
const RING_POINTS = Array.from({ length: SIDES }, (_, i) => {
  const angle = i / SIDES * Math.PI * 2;
  return [Math.cos(angle), Math.sin(angle)];
});

function flightTime(height, verticalSpeed, groundHeight) {
  return (verticalSpeed + Math.sqrt(verticalSpeed ** 2 + 2 * GRAVITY * Math.max(0, height - groundHeight))) / GRAVITY;
}

export function maxGroundSprayRange(emitterHeight, scale = 1) {
  return MAX_SPEED * flightTime(emitterHeight, MAX_LIFT, RADIUS * scale + .005);
}

// Reuse one broad-phase index across the centre and battery jets. The projectile
// loop then visits only enemies close enough to intersect a parcel or splash.
export function createEnemySpatialIndex(scale = 1) {
  const projectileRadius = RADIUS * scale;
  const buckets = new Map(), activeBuckets = [], spareBuckets = [], candidates = [];
  const visitStamp = new WeakMap();
  let queryStamp = 0;

  function update(enemies) {
    for (const bucket of activeBuckets) {
      bucket.length = 0;
      spareBuckets.push(bucket);
    }
    activeBuckets.length = 0;
    buckets.clear();
    for (const enemy of enemies) {
      if (!enemy.alive) continue;
      const reach = (enemy.size ?? .5) + projectileRadius;
      const minX = Math.floor((enemy.x - reach) / ENEMY_CELL), maxX = Math.floor((enemy.x + reach) / ENEMY_CELL);
      const minZ = Math.floor((enemy.z - reach) / ENEMY_CELL), maxZ = Math.floor((enemy.z + reach) / ENEMY_CELL);
      for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) {
        const bucketKey = x * 0x10000 + (z & 0xffff);
        let bucket = buckets.get(bucketKey);
        if (!bucket) {
          bucket = spareBuckets.pop() ?? [];
          buckets.set(bucketKey, bucket);
          activeBuckets.push(bucket);
        }
        bucket.push(enemy);
      }
    }
  }

  function collect(minX, maxX, minZ, maxZ) {
    candidates.length = 0;
    const stamp = ++queryStamp;
    for (let z = Math.floor(minZ / ENEMY_CELL); z <= Math.floor(maxZ / ENEMY_CELL); z++) {
      for (let x = Math.floor(minX / ENEMY_CELL); x <= Math.floor(maxX / ENEMY_CELL); x++) {
        const bucket = buckets.get(x * 0x10000 + (z & 0xffff));
        if (!bucket) continue;
        for (const enemy of bucket) {
          if (visitStamp.get(enemy) === stamp) continue;
          visitStamp.set(enemy, stamp);
          candidates.push(enemy);
        }
      }
    }
    return candidates;
  }

  return { update, collect };
}

// Flight, rendering, and damage all use the same parcels of liquid. Once a
// parcel leaves the emitter, turning the character cannot redirect it.
export function createLiquidStream(scene, city, onHit, { scale = 1, getHitTime = null, showLandingMarker = true, enemyIndex: sharedEnemyIndex = null } = {}) {
  const radius = RADIUS * scale;
  const enemyIndex = sharedEnemyIndex ?? createEnemySpatialIndex(scale);
  // Tune the appearance separately from the collision and aiming radius.
  const visualRadius = radius * VISUAL_WIDTH;
  const groundHeight = radius + 0.005;
  const parcels = [];
  const parcelPool = [];
  const splashes = [];
  const splashPool = [];
  const origin = new THREE.Vector3();
  const previousOrigin = new THREE.Vector3();
  const direction = new THREE.Vector3(0, 0, 1);
  const emissionOrigin = new THREE.Vector3();
  const enemyCheckStart = new THREE.Vector3();
  const impact = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const radial = new THREE.Vector3();
  const launchVelocity = new THREE.Vector3();
  const predicted = new THREE.Vector3();
  const previousPrediction = new THREE.Vector3();
  const targetPosition = new THREE.Vector3();
  const state = { charge: 0, range: 0, blocked: false, airborne: false };
  const dummy = new THREE.Object3D();
  let time = 0, accumulator = 0, emission = 0, sequence = 0, batch = 0;
  let heldTime = 0, speed = MIN_SPEED, lift = MIN_LIFT;
  let wasFiring = false, nextSplash = 0, nextRipple = 0, nextGroundHitCheck = 0;
  let needsPresentation = false;
  let aimTarget = null;
  // Battery side streams start later, but must share the centre jet's cooldown.
  const hitTime = getHitTime ?? (() => time);

  const material = new THREE.MeshStandardMaterial({
    color: '#ffd34c', roughness: 0.16, metalness: 0,
    // The jet is fully opaque and never needs a scene refraction pass.
    transparent: false,
  });
  const vertices = new Float32Array((MAX_PARCELS + 1) * SIDES * 3);
  const normals = new Float32Array(vertices.length);
  const indices = new Uint16Array(MAX_PARCELS * SIDES * 6);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setDrawRange(0, 0);
  const surface = new THREE.Mesh(geometry, material);
  surface.frustumCulled = false;
  surface.visible = false;
  surface.userData.prewarm = true;
  scene.add(surface);

  const droplets = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), material, MAX_DROPS + MAX_PARCELS);
  droplets.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  droplets.frustumCulled = false;
  droplets.count = 0;
  // Keep the zero-count mesh hidden until the stream starts.
  droplets.visible = false;
  droplets.userData.prewarm = true;
  scene.add(droplets);

  const landingMarker = showLandingMarker ? new THREE.Mesh(
    new THREE.RingGeometry(0.24, 0.3, 32),
    new THREE.MeshBasicMaterial({ color: '#fff0a1', transparent: true, opacity: 0.65, depthWrite: false, side: THREE.DoubleSide }),
  ) : null;
  if (landingMarker) {
    landingMarker.rotation.x = -Math.PI / 2;
    landingMarker.visible = false;
    scene.add(landingMarker);
  }

  function setPressure() {
    state.charge = THREE.MathUtils.clamp(heldTime / CHARGE_TIME, 0, 1);
    const pressure = THREE.MathUtils.smoothstep(state.charge, 0, 1);
    speed = THREE.MathUtils.lerp(MIN_SPEED, MAX_SPEED, pressure);
    lift = THREE.MathUtils.lerp(MIN_LIFT, MAX_LIFT, pressure);
    launchVelocity.copy(direction).multiplyScalar(speed).setY(lift);
    if (state.airborne) {
      if (aimTarget?.alive) {
        const flight = .65 - state.charge * .12;
        targetPosition.set(
          aimTarget.x + THREE.MathUtils.clamp(aimTarget.vx || 0, -14, 14) * flight,
          aimTarget.hitHeight + THREE.MathUtils.clamp(aimTarget.vy || 0, -6, 6) * flight,
          aimTarget.z + THREE.MathUtils.clamp(aimTarget.vz || 0, -14, 14) * flight,
        );
        launchVelocity.subVectors(targetPosition, origin).divideScalar(flight);
        launchVelocity.y += .5 * GRAVITY * flight;
        launchVelocity.clampLength(0, 24);
      } else launchVelocity.multiplyScalar(.55).setY(8 + state.charge * 4);
    }
  }

  function updateLandingMarker(firing) {
    const duration = flightTime(origin.y, launchVelocity.y, groundHeight);
    state.range = Math.hypot(launchVelocity.x, launchVelocity.z) * duration;
    state.blocked = false;
    if (state.airborne) { landingMarker.visible = false; return; }
    previousPrediction.copy(origin);
    for (let i = 1; i <= 32; i++) {
      const t = duration * i / 32;
      predicted.copy(origin).addScaledVector(launchVelocity, t);
      predicted.y -= 0.5 * GRAVITY * t * t;
      if (!city.lineClear3D(previousPrediction, predicted, radius)) {
        state.blocked = true;
        break;
      }
      previousPrediction.copy(predicted);
    }
    landingMarker.visible = !state.blocked;
    landingMarker.position.set(predicted.x, 0.02, predicted.z);
    landingMarker.material.opacity = firing ? 0.8 : 0.4;
    landingMarker.scale.setScalar(1 + state.charge * 0.25);
  }

  const ripples = Array.from({ length: 12 }, () => ({ x: 0, z: 0, age: RIPPLE_LIFE }));
  const rippleGeometry = new THREE.RingGeometry(.78, 1, 24).rotateX(-Math.PI / 2);
  const rippleOpacity = new THREE.InstancedBufferAttribute(new Float32Array(ripples.length), 1).setUsage(THREE.DynamicDrawUsage);
  rippleGeometry.setAttribute('particleOpacity', rippleOpacity);
  const rippleMesh = new THREE.InstancedMesh(rippleGeometry,
    fadingParticleMaterial({ color: '#e8bf39', side: THREE.DoubleSide, forceSinglePass: true }), ripples.length);
  rippleMesh.name = 'liquid-ground-ripples';
  rippleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rippleMesh.frustumCulled = false;
  rippleMesh.count = 0;
  rippleMesh.visible = false;
  rippleMesh.userData.prewarm = true;
  scene.add(rippleMesh);
  let rippleCursor = 0;

  function splash(position, velocity, ground) {
    if (time >= nextSplash) {
      nextSplash = time + 0.035;
      for (let i = 0; i < 5; i++) {
        if (splashes.length >= MAX_DROPS) break;
        const angle = Math.random() * Math.PI * 2;
        const speed = 0.4 + Math.random() * 1.4;
        const drop = splashPool.pop() ?? { position: new THREE.Vector3(), velocity: new THREE.Vector3() };
        drop.position.copy(position);
        drop.velocity.set(
          Math.cos(angle) * speed + velocity.x * 0.08,
          0.6 + Math.random() * 1.5,
          Math.sin(angle) * speed + velocity.z * 0.08,
        );
        drop.age = 0; drop.life = 0.25 + Math.random() * 0.32;
        drop.radius = (0.014 + Math.random() * 0.017) * scale * VISUAL_WIDTH;
        splashes.push(drop);
      }
    }
    if (ground && time >= nextRipple) {
      nextRipple = time + 0.08;
      const ripple = ripples[rippleCursor++ % ripples.length];
      ripple.age = 0;
      ripple.x = position.x; ripple.z = position.z;
    }
  }

  // First intersection with the enemy's collision sphere along this time step.
  function enemyContact(from, to, enemy) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const rx = from.x - enemy.x, ry = from.y - enemy.hitHeight, rz = from.z - enemy.z;
    const hitRadius = enemy.size + radius;
    const c = rx * rx + ry * ry + rz * rz - hitRadius * hitRadius;
    if (c <= 0) return 0;
    const a = dx * dx + dy * dy + dz * dz;
    const b = rx * dx + ry * dy + rz * dz;
    const discriminant = b * b - a * c;
    if (a < 1e-10 || discriminant < 0) return Infinity;
    const t = (-b - Math.sqrt(discriminant)) / a;
    return t >= 0 && t <= 1 ? t : Infinity;
  }

  function damageEnemy(enemy, velocity, charge, groundSplash = false) {
    const now = hitTime();
    if (!enemy.alive || now < (enemy.nextJetHit ?? 0)) return;
    enemy.nextJetHit = now + HIT_INTERVAL;
    delta.copy(velocity).setY(0).normalize();
    const pressure = THREE.MathUtils.smoothstep(charge, 0, 1);
    const strength = groundSplash ? .6 : 1;
    onHit(enemy, delta, {
      charge, groundSplash,
      damage: strength,
      knockback: THREE.MathUtils.lerp(.14, .42, pressure) * strength,
    });
  }

  function damageGroundSplash(point, velocity, charge) {
    if (time < nextGroundHitCheck) return;
    nextGroundHitCheck = time + ENEMY_HIT_CHECK_INTERVAL;
    const candidates = enemyIndex.collect(
      point.x - SPLASH_RADIUS, point.x + SPLASH_RADIUS,
      point.z - SPLASH_RADIUS, point.z + SPLASH_RADIUS,
    );
    for (const enemy of candidates) {
      if (!enemy.alive || enemy.airborne || hitTime() < (enemy.nextJetHit ?? 0)) continue;
      const reach = SPLASH_RADIUS + radius + enemy.size;
      if ((enemy.x - point.x) ** 2 + (enemy.z - point.z) ** 2 > reach * reach) continue;
      targetPosition.set(enemy.x, enemy.hitHeight, enemy.z);
      const visibilityOptions = enemy.collider ? { ignoreColliders: [enemy.collider] } : undefined;
      if (!city.lineClear3D(point, targetPosition, 0.02, visibilityOptions)) continue;
      damageEnemy(enemy, velocity, charge, true);
    }
  }

  function simulate(enemies) {
    time += STEP;
    if (parcels.length && !sharedEnemyIndex) enemyIndex.update(enemies);
    for (let i = parcels.length - 1; i >= 0; i--) {
      const parcel = parcels[i];
      parcel.previous.copy(parcel.position);
      parcel.position.addScaledVector(parcel.velocity, STEP);
      parcel.position.y -= 0.5 * GRAVITY * STEP * STEP;
      parcel.velocity.y -= GRAVITY * STEP;
      parcel.age += STEP;
      let contact = Infinity, target = null, targetTime = Infinity, hitTo = null, ground = false;
      if (parcel.position.y <= groundHeight) {
        contact = THREE.MathUtils.clamp((parcel.previous.y - groundHeight) / (parcel.previous.y - parcel.position.y), 0, 1);
        ground = true;
      }
      if (!city.lineClear3D(parcel.previous, parcel.position, radius)) {
        let lo = 0, hi = 1;
        for (let n = 0; n < 7; n++) {
          const mid = (lo + hi) / 2;
          impact.lerpVectors(parcel.previous, parcel.position, mid);
          if (city.lineClear3D(parcel.previous, impact, radius)) lo = mid;
          else hi = mid;
        }
        if (hi < contact) { contact = hi; ground = false; }
      }
      if (time >= parcel.nextEnemyCheck || contact !== Infinity) {
        const hitFrom = enemyCheckStart.copy(parcel.enemyCheckPosition);
        hitTo = contact === Infinity
          ? parcel.position
          : predicted.lerpVectors(parcel.previous, parcel.position, contact);
        const candidates = enemyIndex.collect(
          Math.min(hitFrom.x, hitTo.x), Math.max(hitFrom.x, hitTo.x),
          Math.min(hitFrom.z, hitTo.z), Math.max(hitFrom.z, hitTo.z),
        );
        for (const enemy of candidates) {
          if (!enemy.alive) continue;
          const t = enemyContact(hitFrom, hitTo, enemy);
          if (!Number.isFinite(t) || t >= targetTime) continue;
          if (enemy.collider) {
            impact.lerpVectors(hitFrom, hitTo, t);
            if (!city.lineClear3D(hitFrom, impact, radius, { ignoreColliders: [enemy.collider] })) continue;
          }
          targetTime = t;
          target = enemy;
        }
        parcel.enemyCheckPosition.copy(parcel.position);
        parcel.nextEnemyCheck = time + ENEMY_HIT_CHECK_INTERVAL;
      }
      if (target || contact !== Infinity) {
        if (target) {
          impact.lerpVectors(enemyCheckStart, hitTo, targetTime);
          ground = false;
        } else impact.lerpVectors(parcel.previous, parcel.position, contact);
        splash(impact, parcel.velocity, ground);
        if (target) damageEnemy(target, parcel.velocity, parcel.charge);
        else if (ground) damageGroundSplash(impact, parcel.velocity, parcel.charge);
        parcelPool.push(parcels[i]);
        parcels.splice(i, 1);
      } else if (parcel.age > 2) {
        parcelPool.push(parcels[i]);
        parcels.splice(i, 1);
      }
    }
    for (let i = splashes.length - 1; i >= 0; i--) {
      const drop = splashes[i];
      drop.age += STEP;
      drop.position.addScaledVector(drop.velocity, STEP);
      drop.position.y -= 0.5 * GRAVITY * STEP * STEP;
      drop.velocity.y -= GRAVITY * STEP;
      if (drop.age > drop.life || drop.position.y < 0.02) {
        splashPool.push(drop);
        splashes.splice(i, 1);
      }
    }
  }

  function drawDrop(position, velocity, radius, index, stretch = 1.6) {
    dummy.position.copy(position);
    tangent.copy(velocity).normalize();
    dummy.quaternion.setFromUnitVectors(UP, tangent);
    dummy.scale.set(radius, radius * stretch, radius);
    dummy.updateMatrix();
    droplets.setMatrixAt(index, dummy.matrix);
  }

  function render(firing) {
    let ring = 0, indexCount = 0, dropCount = 0, previousPosition, previousId, previousBatch;
    function addRing(position, velocity, age, id, batchId, charge) {
      tangent.copy(velocity).normalize();
      side.crossVectors(tangent, UP).normalize();
      if (side.lengthSq() < .001) side.set(1, 0, 0);
      normal.crossVectors(side, tangent).normalize();
      const pulse = 1 + 0.12 * Math.sin(id * 1.8 - time * 9) + 0.07 * Math.sin(id * 0.6 + time * 17);
      const ringRadius = visualRadius * (.85 + charge * .65) * pulse * (1 + age * 0.3);
      for (let j = 0; j < SIDES; j++) {
        const [cos, sin] = RING_POINTS[j];
        radial.copy(side).multiplyScalar(cos).addScaledVector(normal, sin);
        const offset = (ring * SIDES + j) * 3;
        vertices[offset] = position.x + radial.x * ringRadius;
        vertices[offset + 1] = position.y + radial.y * ringRadius;
        vertices[offset + 2] = position.z + radial.z * ringRadius;
        normals[offset] = radial.x; normals[offset + 1] = radial.y; normals[offset + 2] = radial.z;
      }
      if (previousPosition && previousBatch === batchId && id === previousId + 1 && previousPosition.distanceToSquared(position) < 0.26 ** 2) {
        for (let j = 0; j < SIDES; j++) {
          const a = (ring - 1) * SIDES + j, b = (ring - 1) * SIDES + (j + 1) % SIDES;
          const c = ring * SIDES + j, d = ring * SIDES + (j + 1) % SIDES;
          indices[indexCount++] = a; indices[indexCount++] = b; indices[indexCount++] = c;
          indices[indexCount++] = b; indices[indexCount++] = d; indices[indexCount++] = c;
        }
      }
      previousPosition = position; previousId = id; previousBatch = batchId;
      ring++;
    }
    for (const parcel of parcels) {
      if (parcel.age < parcel.breakupTime) addRing(parcel.position, parcel.velocity, parcel.age, parcel.id, parcel.batch, parcel.charge);
      else {
        const dropRadius = visualRadius * (.85 + parcel.charge * .65) * (0.7 + Math.sin(parcel.id * 2.1) * 0.18);
        drawDrop(parcel.position, parcel.velocity, dropRadius, dropCount++, 1.9);
      }
    }
    // The newest ring follows the actual emitter, even between physics steps.
    if (firing) {
      addRing(origin, launchVelocity, 0, sequence + 1, batch, state.charge);
    }
    for (const drop of splashes) drawDrop(drop.position, drop.velocity, drop.radius * (1 - drop.age / drop.life * 0.5), dropCount++);
    geometry.setDrawRange(0, indexCount);
    if (indexCount > 0) {
      uploadParticleAttribute(geometry.attributes.position, ring * SIDES);
      uploadParticleAttribute(geometry.attributes.normal, ring * SIDES);
      uploadParticleAttribute(geometry.index, indexCount);
    }
    surface.visible = indexCount > 0;
    droplets.count = dropCount;
    droplets.visible = dropCount > 0;
    if (dropCount > 0) uploadParticleAttribute(droplets.instanceMatrix, dropCount);
    let rippleCount = 0;
    dummy.quaternion.identity();
    for (const ripple of ripples) {
      if (ripple.age >= RIPPLE_LIFE) continue;
      const progress = ripple.age / RIPPLE_LIFE;
      dummy.position.set(ripple.x, .016, ripple.z);
      dummy.scale.setScalar((.07 + progress * .35) * scale);
      dummy.updateMatrix();
      rippleMesh.setMatrixAt(rippleCount, dummy.matrix);
      rippleOpacity.setX(rippleCount++, .4 * (1 - progress));
    }
    rippleMesh.count = rippleCount;
    rippleMesh.visible = rippleCount > 0;
    if (rippleCount > 0) {
      uploadParticleAttribute(rippleMesh.instanceMatrix, rippleCount);
      uploadParticleAttribute(rippleOpacity, rippleCount);
    }
  }

  function step(dt, firing, emitter, facing, enemies) {
    if (firing || wasFiring || parcels.length || splashes.length || ripples.some(ripple => ripple.age < RIPPLE_LIFE)) {
      needsPresentation = true;
    }
    emitter.getWorldPosition(origin);
    const airborne = !!facing.airborne;
    if (airborne !== state.airborne && firing && wasFiring) batch++;
    state.airborne = airborne;
    aimTarget = facing.target ?? null;
    direction.set(facing.dx, 0, facing.dz).normalize();
    if (firing && !wasFiring) { batch++; heldTime = 0; emission = 0; previousOrigin.copy(origin); }
    if (!firing) { heldTime = 0; emission = 0; }
    else heldTime = Math.min(CHARGE_TIME, heldTime + dt);
    setPressure();
    accumulator += dt;
    const steps = Math.floor(accumulator / STEP);
    for (let n = 0; n < steps; n++) {
      simulate(enemies);
      if (firing) {
        emissionOrigin.lerpVectors(previousOrigin, origin, (n + 1) / steps);
        emission += FLOW_RATE * STEP;
        while (emission >= 1) {
          emission--;
          const age = emission / FLOW_RATE;
          if (parcels.length >= MAX_PARCELS) continue;
          const parcel = parcelPool.pop() ?? {
            position: new THREE.Vector3(), previous: new THREE.Vector3(), velocity: new THREE.Vector3(),
            enemyCheckPosition: new THREE.Vector3(),
          };
          parcel.velocity.copy(launchVelocity);
          parcel.position.copy(emissionOrigin).addScaledVector(parcel.velocity, age);
          parcel.position.y -= 0.5 * GRAVITY * age * age;
          parcel.velocity.y -= GRAVITY * age;
          parcel.previous.copy(parcel.position);
          parcel.enemyCheckPosition.copy(parcel.position);
          parcel.nextEnemyCheck = time;
          const breakupTime = Math.max(0.18, flightTime(emissionOrigin.y, launchVelocity.y, groundHeight) * 0.78);
          parcel.charge = state.charge; parcel.age = age; parcel.id = ++sequence;
          parcel.batch = batch; parcel.breakupTime = breakupTime;
          parcels.push(parcel);
        }
      }
      accumulator -= STEP;
    }
    for (const ripple of ripples) if (ripple.age < RIPPLE_LIFE) ripple.age += dt;
    if (landingMarker) updateLandingMarker(firing);
    previousOrigin.copy(origin);
    wasFiring = firing;
    return state;
  }

  function present() {
    if (!needsPresentation) return;
    needsPresentation = false;
    render(wasFiring);
  }

  function update(...args) {
    const result = step(...args);
    present();
    return result;
  }

  function clear() {
    parcelPool.push(...parcels);
    splashPool.push(...splashes);
    parcels.length = splashes.length = 0;
    accumulator = emission = 0; wasFiring = needsPresentation = false;
    nextGroundHitCheck = 0;
    heldTime = 0; state.charge = 0; state.blocked = false; state.airborne = false; aimTarget = null;
    surface.visible = false; droplets.count = 0; droplets.visible = false;
    if (landingMarker) landingMarker.visible = false;
    rippleMesh.count = 0; rippleMesh.visible = false;
    for (const ripple of ripples) ripple.age = RIPPLE_LIFE;
  }
  // Tints the stream and its droplets. Glow is the emissive colour.
  function setTint(color, glow = '#000000') {
    material.color.set(color);
    material.emissive.set(glow);
  }
  function resetPressure() {
    heldTime = 0;
    wasFiring = false;
  }
  return { update, step, present, clear, resetPressure, setTint, get hasParcels() { return parcels.length > 0; } };
}
