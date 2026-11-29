import assert from 'node:assert/strict';
import test from 'node:test';
import { bindShareButtons } from '../share.js';

const gameUrl = 'https://bekharsky.github.io/piss-deal/';

function scoreShare() {
  const scoreButton = { addEventListener(type, listener) { this[type] = listener; } };
  const scoreStatus = { textContent: '' };
  bindShareButtons({
    gameButton: { addEventListener() {} },
    gameStatus: {},
    scoreButton,
    scoreStatus,
    getResult: () => ({ nickname: 'Frosty Goose', score: 1797 }),
  });
  return { scoreButton, scoreStatus };
}

test('native score sharing sends the player and score with the direct game link', async t => {
  const share = t.mock.fn(async () => {});
  t.mock.getter(globalThis, 'navigator', () => ({ share }));
  const { scoreButton, scoreStatus } = scoreShare();

  await scoreButton.click();

  assert.deepEqual(share.mock.calls[0].arguments[0], {
    title: `${(1797).toLocaleString()} points in Piss Deal`,
    text: `Frosty Goose scored ${(1797).toLocaleString()} points in Piss Deal.`,
    url: gameUrl,
  });
  assert.equal(scoreStatus.textContent, '');
  assert.equal(scoreButton.disabled, false);
});

test('copying a score preserves the player, points, and game link', async t => {
  const clipboard = { async writeText() {} };
  const writeText = t.mock.method(clipboard, 'writeText');
  t.mock.getter(globalThis, 'navigator', () => ({ clipboard }));
  const { scoreButton, scoreStatus } = scoreShare();

  await scoreButton.click();

  assert.deepEqual(writeText.mock.calls[0].arguments, [
    `Frosty Goose scored ${(1797).toLocaleString()} points in Piss Deal. ${gameUrl}`,
  ]);
  assert.equal(scoreStatus.textContent, 'Score and game link copied.');
});
