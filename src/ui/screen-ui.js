import { createLeaderboardView } from './leaderboard.js';

function bindCredits(document) {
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
  return loadCredits;
}

function bindDialogPanels(document) {
  const dialog = document.getElementById('pause-dialog');
  const pause = dialog.querySelector('.pause-card');
  const scores = createLeaderboardView(document.getElementById('leaderboard-list'), document.getElementById('leaderboard-status'));
  const loadByPanel = { leaderboard: scores.refresh, credits: bindCredits(document) };
  let activePanel = null;

  function restorePanel() {
    if (!activePanel) return;
    const { card, trigger } = activePanel;
    activePanel = null;
    card.hidden = true;
    pause.hidden = false;
    delete dialog.dataset.infoPanel;
    dialog.setAttribute('aria-labelledby', 'pause-title');
    trigger.focus({ preventScroll: true });
  }

  function goBack() {
    if (!activePanel) return;
    if (!activePanel.fromPause) dialog.close();
    restorePanel();
  }

  for (const trigger of document.querySelectorAll(':is(button, a)[data-info-panel]')) {
    trigger.addEventListener('click', event => {
      event.preventDefault();
      if (activePanel) return;
      const name = trigger.dataset.infoPanel;
      const card = document.getElementById(`${name}-panel`);
      const back = card.querySelector('[data-info-back]');
      const fromPause = dialog.open;
      activePanel = { card, trigger, fromPause };

      // Switch cards inside the same modal so the gameplay pause stays in force.
      pause.hidden = true;
      card.hidden = false;
      dialog.dataset.infoPanel = name;
      dialog.setAttribute('aria-labelledby', card.querySelector('.dialog-title').id);
      if (!fromPause) dialog.showModal();
      back.focus({ preventScroll: true });
      loadByPanel[name]();
    });
  }

  for (const button of dialog.querySelectorAll('[data-info-back]')) button.addEventListener('click', goBack);
  dialog.addEventListener('keydown', event => {
    if (!activePanel) return;
    event.stopPropagation();
    if (event.key !== 'Escape' && event.code !== 'Escape') return;
    event.preventDefault();
    if (!event.repeat) goBack();
  });
  dialog.addEventListener('cancel', event => {
    if (!activePanel) return;
    event.preventDefault();
    goBack();
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open) restorePanel();
  });
}

export function mountHolidayScreens(document) {
  const template = document.getElementById('holiday-screen-header');
  for (const screen of document.querySelectorAll('.holiday-card')) {
    screen.prepend(template.content.firstElementChild.cloneNode(true));
  }
  bindDialogPanels(document);
}
