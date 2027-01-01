'use strict';

const byId = id => document.getElementById(id);
const displayOnly = new URLSearchParams(location.search).get('display') === 'leaderboard';
const scorePrefix = 'pulse-relay:score:';
const liveKey = 'pulse-relay:live-round';
const resultIdleMs = 20_000;
const savedResultMs = 8_000;
const sessionScores = new Map();
const number = new Intl.NumberFormat('en-US');
const dateLabel = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });
const audioClass = window.AudioContext || window.webkitAudioContext;
const actionButton = byId('action');
const rankings = byId('rankings');
const lamps = Array.from(document.querySelectorAll('.lamp'));
let lastBoardDay = '';
let leadingScore = null;
let game = null;
let result = null;
let animationFrame = null;
let lastFrame = null;
let liveRound = null;
let resultTimer;
let chaseTimer;
let sound = null;
let soundEnabled = false;

function newId() {
  return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function renderLeaderboard() {
  const today = new Date();
  lastBoardDay = PulseEngine.dayKey(today);
  const prefix = `${scorePrefix}${lastBoardDay}:`;
  const entries = [];
  let canReadStorage = true;

  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const saved = localStorage.getItem(key);
      try {
        entries.push(JSON.parse(saved));
      } catch {
        // A malformed score should not hide the rest of the board.
      }
    }
  } catch {
    canReadStorage = false;
  }

  entries.push(...(sessionScores.get(lastBoardDay) ?? []));
  const leaders = PulseEngine.leaderboard(entries);
  leadingScore = leaders[0] ?? null;
  const rows = document.createDocumentFragment();
  for (const [index, entry] of leaders.entries()) {
    const row = document.createElement('li');
    const rank = document.createElement('span');
    const name = document.createElement('span');
    const points = document.createElement('strong');
    rank.className = 'rank';
    rank.textContent = String(index + 1).padStart(2, '0');
    name.className = 'player';
    name.textContent = entry.initials;
    points.textContent = number.format(entry.score);
    row.append(rank, name, points);
    rows.append(row);
  }

  rankings.replaceChildren(rows);
  byId('score-day').textContent = dateLabel.format(today);
  byId('no-scores').hidden = leaders.length !== 0;
  byId('score-storage').textContent = canReadStorage && !sessionScores.size
    ? 'Scores stay on this device.'
    : 'Scores may be limited to this session.';
}

function publishChase(state, seconds, expiresAt, claim = false) {
  try {
    // The most recently started round owns the display if two player tabs are open.
    if (!claim && JSON.parse(localStorage.getItem(liveKey))?.id !== liveRound.id) return;
    localStorage.setItem(liveKey, JSON.stringify({
      id: liveRound.id, target: liveRound.target,
      score: state.score, bestStreak: state.bestStreak, seconds, expiresAt,
    }));
  } catch {
    // Player controls and scoring still work with browser storage disabled.
  }
}

function clearChase() {
  if (!liveRound) return;
  try {
    if (JSON.parse(localStorage.getItem(liveKey))?.id === liveRound.id) localStorage.removeItem(liveKey);
  } catch {
    // The display also forgets the round when its snapshot expires.
  }
}

function renderChase() {
  window.clearTimeout(chaseTimer);
  let live;
  try {
    live = JSON.parse(localStorage.getItem(liveKey));
  } catch {
    // Treat missing or unreadable data as a station waiting for a player.
  }
  const remaining = live?.expiresAt - Date.now();
  const active = remaining > 0 && remaining <= PulseEngine.DURATION_MS + 3000
    && Number.isInteger(live.score) && live.score >= 0
    && Number.isInteger(live.bestStreak) && Number.isInteger(live.seconds);
  const target = active && Number.isInteger(live.target?.score) && live.target.score > 0
    && typeof live.target.initials === 'string' ? live.target : null;
  const status = !active ? 'Ready for the next player' : live.seconds ? 'Round live' : 'Round complete';
  const statusLabel = byId('chase-status');
  if (statusLabel.textContent !== status) statusLabel.textContent = status;
  byId('chase-stats').hidden = !active;
  byId('chase-record').hidden = !target;
  byId('chase-track').hidden = !target;

  if (!active) {
    byId('chase').dataset.state = 'ready';
    byId('chase-message').textContent = 'The next round appears here.';
    return;
  }

  const gap = target ? target.score - live.score : 0;
  byId('chase').dataset.state = target && gap <= 0 ? 'record' : 'live';
  byId('chase-score').textContent = number.format(live.score);
  byId('chase-streak').textContent = String(live.bestStreak);
  byId('chase-time').textContent = `${live.seconds}s`;
  if (target) {
    const gapText = gap > 0 ? `${number.format(gap)} pts behind` : `${number.format(-gap)} pts ahead`;
    byId('chase-message').textContent = gap === 0 ? 'Record score matched' : gapText;
    byId('chase-record').textContent = `Daily target · ${target.initials} · ${number.format(target.score)} pts`;
    byId('chase-progress').style.transform = `scaleX(${Math.min(1, live.score / target.score)})`;
  } else {
    byId('chase-message').textContent = 'First score of the day';
  }
  chaseTimer = window.setTimeout(renderChase, remaining);
}

function saveResult(event) {
  event.preventDefault();
  if (!result || result.score === 0 || byId('name-form').hidden) return;

  const initials = byId('initials').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{1,3}$/.test(initials)) return;

  const entry = {
    initials, score: result.score, hits: result.hits,
    bestReaction: result.bestReaction, savedAt: Date.now(),
  };
  const day = PulseEngine.dayKey(new Date(entry.savedAt));
  try {
    localStorage.setItem(`${scorePrefix}${day}:${newId()}`, JSON.stringify(entry));
    byId('save-feedback').textContent = `Score saved for ${initials}.`;
  } catch {
    const today = sessionScores.get(day) ?? [];
    today.push(entry);
    sessionScores.set(day, today);
    byId('save-feedback').textContent = `Score saved for ${initials} in this session.`;
  }

  byId('name-form').hidden = true;
  byId('save-feedback').hidden = false;
  renderLeaderboard();
  scheduleReturn(savedResultMs);
  actionButton.focus({ preventScroll: true });
}

function toggleSound() {
  if (soundEnabled) {
    soundEnabled = false;
  } else {
    try {
      sound ??= new audioClass();
      sound.resume().catch(() => {
        soundEnabled = false;
        updateSoundButton();
      });
      soundEnabled = true;
    } catch {
      soundEnabled = false;
    }
  }
  updateSoundButton();
}

function updateSoundButton() {
  byId('sound').setAttribute('aria-pressed', String(soundEnabled));
  byId('sound-label').textContent = soundEnabled ? 'Sound on' : 'Sound off';
}

function tone(frequency, duration = 0.095) {
  if (!soundEnabled || sound.state !== 'running') return;
  const oscillator = sound.createOscillator();
  const gain = sound.createGain();
  const now = sound.currentTime;
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.12, now + 0.009);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  oscillator.connect(gain).connect(sound.destination);
  oscillator.start(now);
  oscillator.stop(now + duration);
  oscillator.addEventListener('ended', () => {
    oscillator.disconnect();
    gain.disconnect();
  }, { once: true });
}

function setSignal(phase) {
  const labels = { wait: 'Wait', go: 'Now!', hit: 'Hit', early: 'Too early', missed: 'Missed' };
  byId('signal').textContent = labels[phase];
  byId('arena').dataset.phase = phase;
  if (phase === 'go') tone(690);
  if (phase === 'hit') tone(940, 0.13);
  if (phase === 'early') tone(230, 0.13);
}

function renderRound(state) {
  const previous = lastFrame;
  const seconds = Math.ceil(state.remaining / 1000);
  lastFrame = state;

  if (!previous || seconds !== Math.ceil(previous.remaining / 1000)) byId('time').textContent = String(seconds);
  if (state.score !== previous?.score) byId('score').textContent = number.format(state.score);
  if (state.streak !== previous?.streak) byId('streak').textContent = state.streak;
  byId('time-bar').style.transform = `scaleX(${state.remaining / PulseEngine.DURATION_MS})`;
  if (state.remaining === 0) {
    endRound(state);
    return;
  }
  if (!previous || seconds !== Math.ceil(previous.remaining / 1000)
      || state.score !== previous.score || state.bestStreak !== previous.bestStreak) {
    publishChase(state, seconds, liveRound.expiresAt, !previous);
  }

  if (state.lit !== previous?.lit) {
    for (const [index, lamp] of lamps.entries()) {
      lamp.classList.toggle('is-lit', index < state.lit);
    }
  }
  if (state.phase !== previous?.phase) setSignal(state.phase);
  if (state.round !== previous?.round || state.result !== previous?.result) {
    byId('play-note').textContent = state.phase === 'hit'
      ? `${state.result.reaction} ms · +${state.result.points} points`
      : `Signal ${state.round} of ${PulseEngine.ROUND_COUNT}`;
  }
}

function endRound(state) {
  result = state;
  game = null;
  if (animationFrame !== null) cancelAnimationFrame(animationFrame);
  animationFrame = null;
  byId('arena').dataset.phase = 'finished';
  byId('playfield').hidden = true;
  byId('result').hidden = false;
  byId('final-score').textContent = number.format(state.score);
  byId('final-hits').textContent = `${state.hits} / ${PulseEngine.ROUND_COUNT}`;
  byId('final-time').textContent = state.bestReaction === null ? '—' : `${state.bestReaction} ms`;
  byId('final-streak').textContent = state.bestStreak;
  byId('name-form').hidden = state.score === 0;
  byId('action-label').textContent = 'Play again';
  scheduleReturn(resultIdleMs);
  byId('result-title').focus({ preventScroll: true });
}

function showStart() {
  window.clearTimeout(resultTimer);
  const resultPanel = byId('result');
  const focusedResult = resultPanel.contains(document.activeElement);
  clearChase();
  liveRound = null;
  result = null;
  lastFrame = null;
  resultPanel.hidden = true;
  byId('save-feedback').hidden = true;
  byId('name-form').reset();
  byId('arena').dataset.phase = 'idle';
  byId('time').textContent = String(PulseEngine.DURATION_MS / 1000);
  byId('score').textContent = '0';
  byId('streak').textContent = '0';
  byId('time-bar').style.transform = 'scaleX(1)';
  for (const lamp of lamps) lamp.classList.remove('is-lit');
  byId('signal').textContent = 'Ready?';
  byId('play-note').textContent = 'Early presses break your streak.';
  byId('playfield').hidden = false;
  byId('action-label').textContent = 'Start round';
  if (focusedResult) actionButton.focus({ preventScroll: true });
}

function scheduleReturn(delay) {
  window.clearTimeout(resultTimer);
  const expiresAt = Date.now() + delay;
  publishChase(result, 0, expiresAt);

  function updateCountdown() {
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) {
      showStart();
      return;
    }
    byId('reset-seconds').textContent = String(Math.ceil(remaining / 1000));
    resultTimer = window.setTimeout(updateCountdown, remaining % 1000 || 1000);
  }
  updateCountdown();
}

function tick(now) {
  animationFrame = null;
  if (!game) return;
  renderRound(game.advance(now));
  if (game) animationFrame = requestAnimationFrame(tick);
}

function startRound() {
  window.clearTimeout(resultTimer);
  if (PulseEngine.dayKey() !== lastBoardDay) renderLeaderboard();
  liveRound = {
    id: newId(),
    target: leadingScore ? { score: leadingScore.score, initials: leadingScore.initials } : null,
    expiresAt: Date.now() + PulseEngine.DURATION_MS + 3000,
  };
  game = PulseEngine.createGame(performance.now());
  result = null;
  lastFrame = null;
  byId('result').hidden = true;
  byId('save-feedback').hidden = true;
  byId('name-form').reset();
  byId('playfield').hidden = false;
  byId('action-label').textContent = 'Tap when ready';
  renderRound(game.advance(performance.now()));
  animationFrame = requestAnimationFrame(tick);
}

function activate() {
  if (game) {
    renderRound(game.press(performance.now()));
  } else {
    startRound();
    actionButton.focus({ preventScroll: true });
  }
}

if (displayOnly) {
  document.body.classList.add('leaderboard-only');
  document.title = 'Pulse Relay · Record chase';
  byId('game').hidden = true;
  byId('chase').hidden = false;
  window.addEventListener('pageshow', renderChase);
  renderChase();
} else {
  actionButton.addEventListener('click', activate);
  byId('name-form').addEventListener('submit', saveResult);
  byId('initials').addEventListener('input', () => {
    if (result && !byId('name-form').hidden) scheduleReturn(resultIdleMs);
  });
  window.addEventListener('pagehide', clearChase);
  if (audioClass) {
    byId('sound').hidden = false;
    byId('sound').addEventListener('click', toggleSound);
  }
  if (location.protocol !== 'file:') byId('display-link').hidden = false;

  window.addEventListener('keydown', event => {
    const landingKey = event.code === 'Space' || event.key === 'Enter';
    if (!landingKey || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const control = event.target.closest?.('button, a, input, select, textarea, [contenteditable]');
    if (control && control !== actionButton) return;
    event.preventDefault();
    if (!event.repeat) activate();
  });
}

window.addEventListener('storage', event => {
  if (event.key === null || event.key.startsWith(scorePrefix)) renderLeaderboard();
  if (displayOnly && (event.key === null || event.key === liveKey)) renderChase();
});
window.addEventListener('pageshow', renderLeaderboard);
window.setInterval(() => {
  if (PulseEngine.dayKey() !== lastBoardDay) renderLeaderboard();
}, 15000);
renderLeaderboard();
