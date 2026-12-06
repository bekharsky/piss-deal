import { createLeaderboardView } from './leaderboard.js';

function bindInfoDialog(document, id, onOpen) {
  const dialog = document.getElementById(id);
  for (const trigger of document.querySelectorAll(`[data-open-dialog="${id}"]`)) {
    trigger.addEventListener('click', () => {
      if (dialog.open) return;
      dialog.showModal();
      onOpen();
    });
  }
  // Keep the game shortcuts from acting behind the open dialog.
  dialog.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key !== 'Escape' && event.code !== 'Escape') return;
    event.preventDefault();
    if (!event.repeat) dialog.close();
  });
}

function bindCreditsDialog(document) {
  const content = document.getElementById('dialog-credits-content');
  const status = document.getElementById('credits-status');
  const retry = document.getElementById('retry-credits');
  let loading;

  function loadCredits() {
    if (loading) return;
    status.textContent = 'Loading credits…';
    retry.hidden = true;
    loading = import('../../credits.html?raw').then(({ default: html }) => {
      const page = new DOMParser().parseFromString(html, 'text/html');
      const credits = page.getElementById('credits-content');
      if (!credits) throw new Error('Missing credits content');
      for (const link of credits.querySelectorAll('a')) {
        link.target = '_blank';
        link.rel = 'noopener';
      }
      content.replaceChildren(document.importNode(credits, true));
      status.hidden = true;
    }).catch(() => {
      status.textContent = 'Could not load the credits.';
      retry.hidden = false;
      loading = null;
    });
  }

  retry.addEventListener('click', loadCredits);
  bindInfoDialog(document, 'credits-dialog', loadCredits);
}

export function mountHolidayScreens(document) {
  const template = document.getElementById('holiday-screen-header');
  for (const screen of document.querySelectorAll('.holiday-card')) {
    screen.prepend(template.content.firstElementChild.cloneNode(true));
  }
  const scores = createLeaderboardView(document.getElementById('leaderboard-list'), document.getElementById('leaderboard-status'));
  bindInfoDialog(document, 'leaderboard-dialog', scores.refresh);
  bindCreditsDialog(document);
}
