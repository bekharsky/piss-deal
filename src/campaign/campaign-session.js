import { calculateDistrictScore, districtPaceSeconds } from './campaign-score.js';

export const DISTRICT_RETRY_PENALTY = 100;

// Own the route and the score that survives a district change. Each mode
// supplies the stats for its current attempt when the shell needs the score.
export function createCampaignSession(initialRoute) {
  function copyRoute(districts) {
    if (!districts.length) throw new RangeError('A campaign requires at least one district');
    return districts.slice();
  }
  let route = copyRoute(initialRoute);
  let index = 0, partsFound = 0, bankedScore = 0, retryPenalty = 0, damageTaken = 0;

  function reset(nextRoute = route) {
    route = copyRoute(nextRoute);
    index = partsFound = bankedScore = retryPenalty = damageTaken = 0;
  }

  function districtScore(stats, completed) {
    const district = route[index];
    return calculateDistrictScore({
      ...stats,
      paceSeconds: districtPaceSeconds(district),
      healthLost: damageTaken,
      completed,
    });
  }

  return {
    reset,
    districtAt: position => route[position],
    get index() { return index; },
    get partsFound() { return partsFound; },
    get complete() { return partsFound === route.length; },
    get nextIndex() { return partsFound === index + 1 && partsFound < route.length ? partsFound : null; },
    get arenaStrength() { return route.slice(0, index + 1).filter(district => district.mode !== 'runner').length; },
    get awaitingPart() { return partsFound === index; },
    enterDistrict(position) {
      if (!Number.isInteger(position) || position < 0 || position >= route.length) throw new RangeError('Invalid district index');
      index = position;
      damageTaken = 0;
    },
    recordDamage(amount) { damageTaken += amount; },
    addBonus(amount) { bankedScore += amount; },
    chargeRetry() { retryPenalty += DISTRICT_RETRY_PENALTY; },
    collectPart(stats) {
      if (partsFound !== index) return null;
      const award = districtScore(stats, true);
      bankedScore += award.total;
      partsFound++;
      return award;
    },
    score(stats) {
      const current = stats && partsFound === index ? districtScore(stats, false).total : 0;
      return Math.max(0, bankedScore + current - retryPenalty);
    },
    previewFinale(score) {
      index = route.length - 1;
      partsFound = route.length;
      bankedScore = score;
    },
  };
}
