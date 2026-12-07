import assert from 'node:assert/strict';
import test from 'node:test';
import { createCampaignSession, DISTRICT_RETRY_PENALTY } from '../src/campaign/campaign-session.js';
import { maps, mapOrder } from '../src/maps/index.js';

const stats = { seconds: 30, defeated: 1 };

test('the production campaign advances once per part across the six districts', () => {
  const session = createCampaignSession(mapOrder());
  const visited = [];
  let strength = 0, banked = 0;
  for (let index = 0; index < maps.length; index++) {
    session.enterDistrict(index);
    const district = session.districtAt(index);
    visited.push(district.id);
    if (district.mode !== 'runner') strength++;
    assert.equal(session.arenaStrength, strength);
    assert.equal(session.nextIndex, null);
    assert.equal(session.partsFound, index);
    assert.equal(session.score(stats), banked + 70);

    const award = session.collectPart(stats);
    banked += award.total;
    assert.equal(award.part, 500);
    assert.equal(session.collectPart(stats), null);
    assert.equal(session.score(stats), banked);
    assert.equal(session.nextIndex, index + 1 < maps.length ? index + 1 : null);
  }
  assert.equal(session.complete, true);
  assert.deepEqual(visited, ['harbor', 'baana', 'kamppi', 'central-station', 'aleksanterinkatu', 'senate-square']);
});

test('retry preserves secured parts and bonuses, clears attempt damage and applies a penalty', () => {
  const session = createCampaignSession(mapOrder());
  const first = session.collectPart(stats);
  session.enterDistrict(session.nextIndex);
  session.addBonus(500);
  session.recordDamage(1);
  assert.equal(session.score(stats), first.total + 500);
  session.chargeRetry();
  session.enterDistrict(session.index);
  assert.equal(session.index, 1);
  assert.equal(session.partsFound, 1);
  assert.equal(session.score(stats), first.total + 500 + 70 - DISTRICT_RETRY_PENALTY);

  session.reset(mapOrder('esplanadi'));
  assert.equal(session.districtAt(0).id, 'aleksanterinkatu');
  assert.equal(session.arenaStrength, 0);
  assert.equal(session.partsFound, 0);
  assert.equal(session.score(), 0);
  session.enterDistrict(1);
  assert.equal(session.districtAt(session.index).id, 'senate-square');
  assert.equal(session.arenaStrength, 1);
});
