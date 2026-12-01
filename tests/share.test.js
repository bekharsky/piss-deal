import assert from 'node:assert/strict';
import test from 'node:test';
import { bindShareButtons } from '../src/ui/share.js';

const gameUrl = 'https://piss-deal.online/';

function scoreShare(createCard) {
  const scoreButton = { addEventListener(type, listener) { this[type] = listener; } };
  const scoreStatus = { textContent: '' };
  const cardDownload = { hidden: true };
  const { prepareScore } = bindShareButtons({
    gameButton: { addEventListener() {} },
    gameStatus: {},
    scoreButton,
    scoreStatus,
    cardDownload,
    createCard,
    getResult: () => ({ nickname: 'Frosty Goose', score: 1797 }),
  });
  return { scoreButton, scoreStatus, cardDownload, prepareScore };
}

test('native score sharing sends the player and score with the direct game link', async t => {
  const share = t.mock.fn(async () => {});
  t.mock.getter(globalThis, 'navigator', () => ({ share }));
  const { scoreButton, scoreStatus } = scoreShare();

  await scoreButton.click();

  assert.deepEqual(share.mock.calls[0].arguments[0], {
    title: `${(1797).toLocaleString()} points in Piss Deal`,
    text: `Frosty Goose scored ${(1797).toLocaleString()} points in Piss Deal. Play at ${gameUrl}`,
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
    `Frosty Goose scored ${(1797).toLocaleString()} points in Piss Deal. Play at ${gameUrl}`,
  ]);
  assert.equal(scoreStatus.textContent, 'Score and game link copied.');
});

test('a prepared score is attached as a PNG alongside the game link', async t => {
  const share = t.mock.fn(async () => {});
  const file = new File(['image'], 'piss-deal-score.png', { type: 'image/png' });
  t.mock.getter(globalThis, 'navigator', () => ({ share, canShare: ({ files }) => files[0] === file }));
  const { scoreButton, prepareScore, cardDownload } = scoreShare(async () => file);
  await prepareScore();
  await scoreButton.click();
  assert.equal(share.mock.calls[0].arguments[0].url, gameUrl);
  assert.deepEqual(share.mock.calls[0].arguments[0].files, [file]);
  assert.equal(cardDownload.hidden, true);
});
