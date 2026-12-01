import assert from 'node:assert/strict';
import test from 'node:test';
import { bindShareButtons } from '../src/ui/share.js';

const gameUrl = 'https://piss-deal.online/';

function scoreShare(createCard) {
  const scoreButton = { addEventListener(type, listener) { this[type] = listener; } };
  const scoreStatus = { textContent: '' };
  const cardDownload = { hidden: true, href: '' };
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

test('native score sharing sends a first-person message with the game link', async t => {
  const share = t.mock.fn(async () => {});
  t.mock.getter(globalThis, 'navigator', () => ({ share }));
  const { scoreButton, scoreStatus } = scoreShare();

  await scoreButton.click();

  assert.deepEqual(share.mock.calls[0].arguments[0], {
    title: `${(1797).toLocaleString()} points in Piss Deal`,
    text: `I scored ${(1797).toLocaleString()} points in Helsinki’s most controversial Christmas game. Try it too at ${gameUrl}`,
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
    `I scored ${(1797).toLocaleString()} points in Helsinki’s most controversial Christmas game. Try it too at ${gameUrl}`,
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
  assert.equal(share.mock.calls[0].arguments[0].text, `I scored ${(1797).toLocaleString()} points in Helsinki’s most controversial Christmas game. Try it too at ${gameUrl}`);
  assert.deepEqual(share.mock.calls[0].arguments[0].files, [file]);
  assert.equal(cardDownload.hidden, true);
});

test('file sharing is attempted when the browser has no canShare preflight', async t => {
  const file = new File(['image'], 'piss-deal-score.png', { type: 'image/png' });
  const share = t.mock.fn(async () => {});
  t.mock.getter(globalThis, 'navigator', () => ({ share }));
  const { scoreButton, prepareScore, cardDownload } = scoreShare(async () => file);
  await prepareScore();
  await scoreButton.click();

  assert.deepEqual(share.mock.calls[0].arguments[0].files, [file]);
  assert.equal(cardDownload.hidden, true);
});

test('unsupported file sharing keeps the score card available to download', async t => {
  const file = new File(['image'], 'piss-deal-score.png', { type: 'image/png' });
  const share = t.mock.fn(async () => {});
  t.mock.getter(globalThis, 'navigator', () => ({ share, canShare: () => false }));
  const { scoreButton, prepareScore, cardDownload } = scoreShare(async () => file);
  await prepareScore();
  await scoreButton.click();

  assert.equal(share.mock.calls[0].arguments[0].files, undefined);
  assert.equal(cardDownload.hidden, false);
  assert.ok(cardDownload.href.startsWith('blob:'));
});
