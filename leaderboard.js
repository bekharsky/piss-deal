const API_URL = import.meta.env?.VITE_LEADERBOARD_API_URL?.replace(/\/$/, '') ?? '';
const PROFILE_KEY = 'piss-deal-player-profile';

const NAME_ADJECTIVES = ['Turbo', 'Frosty', 'Neon', 'Jolly', 'Rowdy', 'Toasty', 'Nordic', 'Cosmic', 'Salty', 'Tiny'];
const NAME_NOUNS = ['Goose', 'Tram', 'Pigeon', 'Gull', 'Pickle', 'Sauna', 'Potato', 'Reindeer', 'Sisu', 'Commuter'];

function generatedName() {
  const adjective = NAME_ADJECTIVES[Math.floor(Math.random() * NAME_ADJECTIVES.length)];
  const noun = NAME_NOUNS[Math.floor(Math.random() * NAME_NOUNS.length)];
  return `${adjective} ${noun} ${10 + Math.floor(Math.random() * 90)}`;
}

function newRunId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, symbol => {
    const value = Math.random() * 16 | 0;
    return (symbol === 'x' ? value : (value & 0x3 | 0x8)).toString(16);
  });
}

function normalizeNickname(value) {
  return Array.from(String(value ?? '').normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/gu, ' ').trim())
    .slice(0, 18).join('');
}

function readNickname() {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
    const nickname = normalizeNickname(saved?.nickname);
    if (Array.from(nickname).length >= 2) return nickname;
  } catch { /* The game works without local storage. */ }
  return generatedName();
}

function renderRow(entry, rankValue, currentRun = false) {
  const row = document.createElement('li');
  const rank = document.createElement('span');
  const nickname = document.createElement('span');
  const score = document.createElement('strong');
  row.className = `leaderboard-row${currentRun ? ' is-current-run' : ''}`;
  rank.className = 'leaderboard-rank';
  nickname.className = 'leaderboard-name';
  score.className = 'leaderboard-score';
  rank.textContent = String(rankValue).padStart(2, '0');
  nickname.textContent = entry.nickname;
  score.textContent = Number(entry.score).toLocaleString();
  row.append(rank, nickname);
  if (currentRun) {
    const marker = document.createElement('span');
    marker.className = 'leaderboard-badge';
    marker.textContent = 'YOU';
    marker.title = 'This run';
    row.append(marker);
    row.setAttribute('aria-label', `Your run, rank ${rankValue}, ${entry.nickname}, ${Number(entry.score).toLocaleString()} points`);
  }
  row.append(score);
  return row;
}

function renderEntries(list, entries, run) {
  const runRank = Number(run?.rank) || 0;
  const rows = entries.slice(0, 5).map((entry, index) => renderRow(entry, index + 1, runRank === index + 1));
  if (runRank > 5) {
    const gap = document.createElement('li');
    gap.className = 'leaderboard-gap';
    gap.textContent = '…';
    gap.setAttribute('aria-hidden', 'true');
    rows.push(gap, renderRow(run, runRank, true));
  }
  list.replaceChildren(...rows);
}

export function createLeaderboardView(list, status, { getRunId = () => null, apiUrl = API_URL } = {}) {
  let latestRequest = 0;
  async function refresh() {
    const request = ++latestRequest;
    if (!apiUrl) {
      status.textContent = 'Online scores are not connected in this preview.';
      return;
    }
    status.textContent = 'Loading scores…';
    try {
      const runId = getRunId();
      const query = runId ? `?runId=${encodeURIComponent(runId)}` : '';
      const response = await fetch(`${apiUrl}/leaderboard${query}`, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`Leaderboard request failed: ${response.status}`);
      const data = await response.json();
      if (request !== latestRequest) return;
      const entries = Array.isArray(data.entries) ? data.entries.slice(0, 5) : [];
      renderEntries(list, entries, data.run ?? null);
      status.textContent = entries.length ? '' : 'No scores yet. Set the first record!';
    } catch {
      if (request === latestRequest) status.textContent = 'Online scores are temporarily unavailable.';
    }
  }
  function clear() {
    latestRequest++;
    list.replaceChildren();
    status.textContent = '';
  }
  return { refresh, clear };
}

export function createLeaderboard({ nameInput, list, listStatus, submitStatus, retryButton, apiUrl = API_URL }) {
  let nickname = readNickname();
  let lastSubmission = null;
  const { refresh, clear } = createLeaderboardView(list, listStatus, { getRunId: () => lastSubmission?.runId, apiUrl });
  nameInput.value = nickname;

  function saveNickname() {
    const candidate = normalizeNickname(nameInput.value);
    if (Array.from(candidate).length >= 2) nickname = candidate;
    nameInput.value = nickname;
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify({ nickname })); } catch { /* The session name remains usable. */ }
    return nickname;
  }

  async function send(payload) {
    retryButton.hidden = true;
    if (!apiUrl) {
      submitStatus.textContent = '';
      return refresh();
    }
    submitStatus.textContent = 'Saving your score…';
    try {
      const response = await fetch(`${apiUrl}/scores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(`Score submission failed: ${response.status}`);
      if (payload !== lastSubmission) return;
      submitStatus.textContent = `Score saved for ${payload.nickname}.`;
    } catch {
      if (payload !== lastSubmission) return;
      submitStatus.textContent = 'Could not save this score. Check the connection and retry.';
      retryButton.hidden = false;
    }
    await refresh();
  }

  function submit(score, wave) {
    const floorScore = Math.max(0, Math.floor(Number(score) || 0));
    if (floorScore <= 0) {
      clear();
      return Promise.resolve();
    }
    clear();
    lastSubmission = {
      runId: newRunId(),
      nickname: saveNickname(),
      score: floorScore,
      wave: Math.max(1, Math.floor(Number(wave) || 1)),
    };
    return send(lastSubmission);
  }

  nameInput.addEventListener('change', saveNickname);
  nameInput.addEventListener('blur', saveNickname);
  retryButton.addEventListener('click', () => {
    if (lastSubmission) send(lastSubmission);
  });

  function clearResult() {
    lastSubmission = null;
    retryButton.hidden = true;
    submitStatus.textContent = '';
    clear();
  }

  return { submit, refresh, clearResult };
}
