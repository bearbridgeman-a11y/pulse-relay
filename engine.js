'use strict';

const PulseEngine = (() => {
  const ROUND_MS = 2500;
  const ROUND_COUNT = 18;
  const DURATION_MS = ROUND_MS * ROUND_COUNT;
  const WINDOWS_MS = [560, 470, 390];

  function makeRounds(random) {
    return Array.from({ length: ROUND_COUNT }, (_, index) => {
      const start = index * ROUND_MS;
      const first = start + 310 + Math.floor(random() * 400);
      const second = first + 330 + Math.floor(random() * 180);
      const target = second + 390 + Math.floor(random() * 230);
      return { first, second, target, close: target + WINDOWS_MS[Math.floor(index / 6)] };
    });
  }

  function createGame(startedAt, random = Math.random) {
    const rounds = makeRounds(random);
    const results = Array(ROUND_COUNT).fill(null);
    const cueTimes = Array(ROUND_COUNT).fill(null);
    let elapsed = 0;
    let nextExpiry = 0;
    let score = 0;
    let hits = 0;
    let streak = 0;
    let bestStreak = 0;
    let bestReaction = null;

    function stateAt(now) {
      elapsed = Math.max(elapsed, Math.min(now - startedAt, DURATION_MS));

      while (nextExpiry < rounds.length && elapsed >= rounds[nextExpiry].close) {
        if (results[nextExpiry] === null) {
          results[nextExpiry] = { phase: 'missed' };
          streak = 0;
        }
        nextExpiry += 1;
      }

      const roundIndex = Math.min(Math.floor(elapsed / ROUND_MS), ROUND_COUNT - 1);
      const round = rounds[roundIndex];
      const result = results[roundIndex];
      const lit = Number(elapsed >= round.first) + Number(elapsed >= round.second) + Number(elapsed >= round.target);
      return {
        remaining: DURATION_MS - elapsed,
        round: roundIndex + 1,
        lit: result?.phase === 'missed' || result?.phase === 'early' ? 0 : lit,
        phase: result?.phase ?? (lit === 3 ? 'go' : 'wait'),
        result,
        score,
        hits,
        streak,
        bestStreak,
        bestReaction,
      };
    }

    function advance(now) {
      const state = stateAt(now);
      if (state.phase === 'go') cueTimes[state.round - 1] ??= elapsed;
      return state;
    }

    function press(now) {
      const state = stateAt(now);
      const index = state.round - 1;
      if (state.remaining === 0 || state.result !== null) return state;

      const cueAt = cueTimes[index];
      if (cueAt === null) {
        results[index] = { phase: 'early' };
        streak = 0;
        return stateAt(now);
      }

      const reaction = Math.round(elapsed - cueAt);
      streak += 1;
      hits += 1;
      const points = Math.max(50, 100 - Math.floor(reaction / 10)) + Math.min(streak - 1, 5) * 10;
      score += points;
      bestStreak = Math.max(bestStreak, streak);
      bestReaction = bestReaction === null ? reaction : Math.min(bestReaction, reaction);
      results[index] = { phase: 'hit', reaction, points };
      return stateAt(now);
    }

    return { advance, press };
  }

  function dayKey(date = new Date()) {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  }

  function leaderboard(entries) {
    return entries
      .filter(entry => entry && typeof entry.initials === 'string' && /^[A-Z0-9]{1,3}$/.test(entry.initials)
        && Number.isInteger(entry.score) && entry.score > 0 && entry.score <= ROUND_COUNT * 150
        && Number.isInteger(entry.hits) && entry.hits > 0 && entry.hits <= ROUND_COUNT
        && Number.isInteger(entry.bestReaction) && entry.bestReaction >= 0 && entry.bestReaction <= WINDOWS_MS[0]
        && Number.isFinite(entry.savedAt))
      .sort((left, right) => right.score - left.score || right.hits - left.hits
        || left.bestReaction - right.bestReaction || left.savedAt - right.savedAt)
      .slice(0, 5);
  }

  return { createGame, dayKey, leaderboard, DURATION_MS, ROUND_COUNT };
})();

if (typeof module !== 'undefined') module.exports = PulseEngine;
