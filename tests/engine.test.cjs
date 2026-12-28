const assert = require('node:assert/strict');
const test = require('node:test');
const { createGame, dayKey, leaderboard, DURATION_MS, ROUND_COUNT } = require('../engine.js');

const gameAtZero = () => createGame(0, () => 0);

test('a signal progresses through all three lights and accepts one hit per beat', () => {
  const game = gameAtZero();
  assert.equal(game.advance(309).lit, 0);
  assert.equal(game.advance(310).lit, 1);
  assert.equal(game.advance(640).lit, 2);
  assert.equal(game.advance(1030).phase, 'go');
  const hit = game.press(1210);
  assert.deepEqual(hit.result, { phase: 'hit', reaction: 180, points: 82 });
  assert.equal(hit.hits, 1);
  assert.equal(hit.streak, 1);
  assert.equal(game.press(1211).score, 82);
});

test('early presses and misses break a streak', () => {
  const game = gameAtZero();
  assert.equal(game.press(1029).phase, 'early');
  assert.equal(game.press(1040).score, 0);
  game.advance(3530);
  assert.equal(game.press(3530).streak, 1);
  game.advance(6030);
  assert.equal(game.press(6031).streak, 2);
  assert.equal(game.press(9090).phase, 'missed');
  assert.equal(game.advance(9090).streak, 0);
  game.advance(11030);
  assert.equal(game.press(11050).streak, 1);
  assert.equal(game.advance(11040).remaining, DURATION_MS - 11050);
});

test('reaction time starts when the third light is displayed', () => {
  const game = gameAtZero();
  assert.equal(game.press(1050).phase, 'early');
  assert.equal(game.advance(3580).phase, 'go');
  assert.equal(game.press(3710).bestReaction, 130);
});

test('closing windows and the final buzzer use exclusive boundaries', () => {
  const game = gameAtZero();
  assert.equal(game.press(1590).phase, 'missed');
  assert.equal(game.press(1600).score, 0);
  assert.equal(game.advance(DURATION_MS).remaining, 0);
  assert.equal(game.press(DURATION_MS + 2000).hits, 0);
  assert.equal(game.advance(DURATION_MS + 2000).round, ROUND_COUNT);
});

test('the 18th cue can be hit and a fresh game starts without the old score', () => {
  const game = gameAtZero();
  for (let index = 0; index < ROUND_COUNT; index += 1) {
    game.advance(index * 2500 + 1030);
    game.press(index * 2500 + 1130);
  }
  const final = game.advance(DURATION_MS);
  assert.equal(final.hits, 18);
  assert.equal(final.bestStreak, 18);
  assert.equal(final.bestReaction, 100);
  assert.equal(final.score, 2370);
  assert.equal(gameAtZero().advance(0).score, 0);
});

test('ranking rejects corrupt rows and resolves ties by hits, reaction and arrival', () => {
  const row = (initials, score, hits, bestReaction, savedAt = 10) => ({
    initials, score, hits, bestReaction, savedAt,
  });
  const entries = [
    row('TY', 650, 6, 135, 23),
    row('P1', 308, 4, 101),
    row('MK', 650, 6, 135, 20),
    row('Q', 650, 6, 140),
    row('JG', 650, 7, 150),
    row('DF', 600, 5, 194),
    row('<b>', 2500, 18, 110),
    row('BAD', 2500, 99, 110),
    row('NO', 0, 0, null),
    null,
  ];
  assert.deepEqual(leaderboard(entries).map(entry => entry.initials), ['JG', 'MK', 'TY', 'Q', 'DF']);
  assert.equal(entries.length, 10);
});

test('the scoreboard date follows the device calendar day', () => {
  assert.equal(dayKey(new Date(2027, 0, 3, 23, 55)), '2027-01-03');
  assert.equal(dayKey(new Date(2027, 0, 4, 0, 5)), '2027-01-04');
});
