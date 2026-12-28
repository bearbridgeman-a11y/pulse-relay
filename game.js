'use strict';

const byId = id => document.getElementById(id);
const displayOnly = new URLSearchParams(location.search).get('display') === 'leaderboard';
const scorePrefix = 'pulse-relay:score:';
const sessionScores = new Map();
const number = new Intl.NumberFormat('en-US');
const dateLabel = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });
const audioClass = window.AudioContext || window.webkitAudioContext;
const actionButton = byId('action');
const rankings = byId('rankings');
const lamps = Array.from(document.querySelectorAll('.lamp'));
let lastBoardDay = '';
let game = null;
let result = null;
let animationFrame = null;
let lastFrame = null;
let sound = null;
let soundEnabled = false;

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
  const id = typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${entry.savedAt}-${Math.random().toString(36).slice(2)}`;

  try {
    localStorage.setItem(`${scorePrefix}${day}:${id}`, JSON.stringify(entry));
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
  byId('result-title').focus({ preventScroll: true });
}

function tick(now) {
  animationFrame = null;
  if (!game) return;
  renderRound(game.advance(now));
  if (game) animationFrame = requestAnimationFrame(tick);
}

function startRound() {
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
  document.title = 'Pulse Relay · Leaderboard';
  byId('game').hidden = true;
} else {
  actionButton.addEventListener('click', activate);
  byId('name-form').addEventListener('submit', saveResult);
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
});
window.addEventListener('pageshow', renderLeaderboard);
window.setInterval(() => {
  if (PulseEngine.dayKey() !== lastBoardDay) renderLeaderboard();
}, 15000);
renderLeaderboard();
