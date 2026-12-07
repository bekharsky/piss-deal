export const SKATE_SPEED_MULTIPLIER = 1.35;
export const ARENA_BOOST_RULES = {
  battery: { timer: 'powerTimer', duration: 8 },
  skates: { timer: 'skateTimer', duration: 8 },
};

export function arenaGooseHealth(strength) {
  if (!Number.isSafeInteger(strength) || strength < 1) throw new RangeError('Arena strength must be a positive integer');
  return 2 + Math.floor((strength - 1) / 3);
}

export function arenaBalance(strength) {
  const step = strength - 1;
  return {
    guards: Math.min(6, 3 + strength),
    guardPursuers: Math.min(4, 1 + strength),
    patrols: [16, 19, 21, 23][Math.min(3, strength - 1)],
    openingGeese: 2 + Math.floor(strength / 2),
    openingGrace: strength === 1 ? 3 : 0,
    biteGrace: 2.2 - step * .2,
    firstArrival: strength >= 4 ? 53 - step * 7 : 8,
    arrivalInterval: strength >= 4 ? 42 - step * 5 : 8,
    arrivalJitter: strength >= 4 ? 7 : 2,
    arrivalIntervalJitter: strength >= 4 ? 8 : 2,
    arrivalSize: strength < 3 ? 1 : 2,
    interceptInterval: 12 - step * 2,
    interceptLimit: strength < 3 ? 1 : 2,
  };
}
