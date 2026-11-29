import assert from 'node:assert/strict';
import test from 'node:test';
import { balanceSpeech } from '../src/ui/speech-layout.js';

test('speech keeps a short line intact and balances wrapping without an orphan word', () => {
  const measure = text => text.length;
  assert.deepEqual(balanceSpeech('We call for restraint', 24, measure), ['We call for restraint']);
  assert.deepEqual(balanceSpeech('We remain committed to dialogue', 22, measure), ['We remain committed', 'to dialogue']);
  assert.deepEqual(balanceSpeech('We take this very seriously', 22, measure), ['We take this', 'very seriously']);
});
