const GAME_URL = 'https://bekharsky.github.io/piss-deal/';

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
      return;
    } catch (error) {
      if (error?.name === 'AbortError') return;
    }
  }

  try {
    await copyText(fallbackText);
    status.textContent = copiedMessage;
  } catch {
    status.textContent = fallbackText;
  }
}

export function bindShareButtons({ gameButton, gameStatus, scoreButton, scoreStatus, getResult }) {
  gameButton.addEventListener('click', async () => {
    gameButton.disabled = true;
    gameStatus.textContent = '';
    try {
      await shareOrCopy({
        title: 'Piss Deal',
        text: 'Bad Bad Boy needs you. Find Joulupukki’s 6 sleigh parts.',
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
      const { nickname, score } = getResult();
      const points = score.toLocaleString();
      const message = `${nickname} scored ${points} points in Piss Deal.`;
      await shareOrCopy({
        title: `${points} points in Piss Deal`,
        text: message,
        url: GAME_URL,
      }, `${message} ${GAME_URL}`, scoreStatus, 'Score and game link copied.');
    } finally {
      scoreButton.disabled = false;
    }
  });
}
