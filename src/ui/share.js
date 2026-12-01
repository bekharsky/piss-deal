import { createScoreCardFile } from './score-card-image.js';

const GAME_URL = 'https://piss-deal.online/';

async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch { /* Try the legacy clipboard path for browsers that deny clipboard access. */ }
  }

  const field = document.createElement('textarea');
  field.value = value;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.append(field);
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (!copied) throw new Error('Clipboard is unavailable');
}

async function shareOrCopy(data, fallbackText, status, copiedMessage) {
  if (navigator.share) {
    try {
      await navigator.share(data);
      status.textContent = '';
      return true;
    } catch (error) {
      if (error?.name === 'AbortError') return true;
    }
  }

  try {
    await copyText(fallbackText);
    status.textContent = copiedMessage;
  } catch {
    status.textContent = fallbackText;
  }
}

export function bindShareButtons({
  gameButton, gameStatus, scoreButton, scoreStatus, cardDownload, getResult,
  createCard = createScoreCardFile,
}) {
  let card = null, cardUrl = '', preparation = 0;

  async function prepareScore() {
    const pending = ++preparation;
    if (cardUrl) URL.revokeObjectURL(cardUrl);
    cardUrl = '';
    card = null;
    if (cardDownload) cardDownload.hidden = true;
    scoreStatus.textContent = '';
    // Prepare the attachment before the share click so the native sheet
    // can open synchronously within the browser's user activation.
    scoreButton.disabled = true;
    try {
      const result = await createCard(getResult());
      if (pending === preparation) card = result;
    } catch { /* Link and text sharing also work without a card. */ }
    finally {
      if (pending === preparation) scoreButton.disabled = false;
    }
  }

  gameButton.addEventListener('click', async () => {
    gameButton.disabled = true;
    gameStatus.textContent = '';
    try {
      await shareOrCopy({
        title: 'Piss Deal',
        text: 'Nothing says Christmas in Helsinki quite like a Bad Bad Boy on a piss deal. Find Joulupukki’s 6 sleigh parts.',
        url: GAME_URL,
      }, GAME_URL, gameStatus, 'Game link copied.');
    } finally {
      gameButton.disabled = false;
    }
  });

  scoreButton.addEventListener('click', async () => {
    scoreButton.disabled = true;
    scoreStatus.textContent = '';
    try {
      const { score } = getResult();
      const points = score.toLocaleString();
      const message = `I scored ${points} points in Helsinki’s most controversial Christmas game. Try it too at ${GAME_URL}`;
      const data = {
        title: `${points} points in Piss Deal`,
        text: message,
      };
      const attachment = card && { ...data, files: [card] };
      let canShareAttachment = !!attachment;
      if (canShareAttachment && typeof navigator.canShare === 'function') {
        try { canShareAttachment = navigator.canShare(attachment); }
        catch { canShareAttachment = false; }
      }
      const shared = await shareOrCopy(
        canShareAttachment ? attachment : data,
        message,
        scoreStatus,
        'Score and game link copied.',
      );
      if (card && cardDownload && (!canShareAttachment || !shared)) {
        cardUrl ||= URL.createObjectURL(card);
        cardDownload.href = cardUrl;
        cardDownload.hidden = false;
      }
    } finally {
      scoreButton.disabled = false;
    }
  });
  return { prepareScore };
}
