import { createEnemySpatialIndex, createLiquidStream } from './liquid.js';

const SPREAD_ANGLE = .22;
const STREAM_COLOR = '#ffd34c';
const POWER_COLOR = '#39ff14';

// Own all jets as one weapon: input, power state and round cleanup must apply
// to the side jets as well as the centre jet. Damage shares the caller's clock.
export function createSpraySystem(scene, world, onHit, options) {
  const enemyIndex = createEnemySpatialIndex(options.scale ?? 1);
  const sharedOptions = { ...options, enemyIndex };
  const centre = createLiquidStream(scene, world, onHit, sharedOptions);
  // Only the centre jet uses the optional trajectory preview.
  const sideOptions = { ...sharedOptions, showLandingMarker: false };
  const sides = [createLiquidStream(scene, world, onHit, sideOptions), createLiquidStream(scene, world, onHit, sideOptions)];
  const streams = [centre, ...sides];
  const facing = { dx: 0, dz: 0 };
  let powered = false;

  function setPowered(value) {
    if (value === powered) return;
    powered = value;
    for (const stream of streams) stream.setTint(powered ? POWER_COLOR : STREAM_COLOR, powered ? POWER_COLOR : undefined);
    if (!powered) for (const side of sides) side.clear();
  }

  function step(dt, firing, emitter, direction, enemies, powerActive = false) {
    setPowered(powerActive);
    if (firing || centre.hasParcels || (powered && sides.some(side => side.hasParcels))) enemyIndex.update(enemies);
    const state = centre.step(dt, firing, emitter, direction, enemies);
    if (powered) for (let i = 0; i < sides.length; i++) {
      const angle = (i ? 1 : -1) * SPREAD_ANGLE;
      const c = Math.cos(angle), s = Math.sin(angle);
      facing.dx = direction.dx * c - direction.dz * s;
      facing.dz = direction.dx * s + direction.dz * c;
      facing.airborne = direction.airborne;
      // The fan stays a fan instead of converging all three jets on a bird.
      facing.target = null;
      sides[i].step(dt, firing, emitter, facing, enemies);
    }
    return state;
  }

  function present() {
    centre.present();
    if (powered) for (const side of sides) side.present();
  }

  return {
    step, present,
    update(...args) {
      const state = step(...args);
      present();
      return state;
    },
    resetPressure() { for (const stream of streams) stream.resetPressure(); },
    clear() {
      for (const stream of streams) stream.clear();
      setPowered(false);
    },
  };
}
