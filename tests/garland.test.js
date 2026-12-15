import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import '../js/garland-model.js';

const GarlandModel = globalThis.GarlandModel;
const {
  MIN_BULBS,
  MAX_BULBS,
  BULB_STATES,
  normalizeBulbCount,
  getGarlandBulbs,
  getGarlandProgress,
  createGarlandState,
  applyGarlandAnswer,
  deriveGarlandState,
  formatBulbsCount,
  formatMistakesCount,
  getGarlandResultSummary
} = GarlandModel;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GARLAND_MODEL_PATH = path.resolve(__dirname, '../js/garland-model.js');

function countByState(bulbs) {
  return bulbs.reduce(
    (acc, bulb) => {
      acc[bulb.state] = (acc[bulb.state] || 0) + 1;
      return acc;
    },
    { lit: 0, current: 0, unlit: 0 }
  );
}

describe('GarlandModel constants & normalizeBulbCount', () => {
  test('exposes expected constants and frozen API', () => {
    assert.equal(MIN_BULBS, 3);
    assert.equal(MAX_BULBS, 30);
    assert.deepEqual(BULB_STATES, {
      LIT: 'lit',
      CURRENT: 'current',
      UNLIT: 'unlit'
    });
    assert.equal(Object.isFrozen(GarlandModel), true);
    assert.equal(Object.isFrozen(BULB_STATES), true);
  });

  test('normalizes valid bounds, clamps out-of-range, and floors fractions', () => {
    assert.equal(normalizeBulbCount(3), 3);
    assert.equal(normalizeBulbCount(10), 10);
    assert.equal(normalizeBulbCount(30), 30);

    assert.equal(normalizeBulbCount(2), 3);
    assert.equal(normalizeBulbCount(0), 3);
    assert.equal(normalizeBulbCount(-10), 3);
    assert.equal(normalizeBulbCount(31), 30);
    assert.equal(normalizeBulbCount(999), 30);

    assert.equal(normalizeBulbCount(2.9), 3);
    assert.equal(normalizeBulbCount(7.8), 7);
    assert.equal(normalizeBulbCount(30.9), 30);
    assert.equal(normalizeBulbCount('12'), 12);
  });

  test('falls back to MIN_BULBS for invalid or non-finite inputs without throwing', () => {
    assert.equal(normalizeBulbCount(NaN), 3);
    assert.equal(normalizeBulbCount(Infinity), 3);
    assert.equal(normalizeBulbCount(-Infinity), 3);
    assert.equal(normalizeBulbCount(null), 3);
    assert.equal(normalizeBulbCount(undefined), 3);
    assert.equal(normalizeBulbCount(''), 3);
    assert.equal(normalizeBulbCount('   '), 3);
    assert.equal(normalizeBulbCount('abc'), 3);
    assert.equal(normalizeBulbCount(true), 3);
    assert.equal(normalizeBulbCount({}), 3);
  });
});

describe('GarlandModel initial state & step transitions', () => {
  test('createGarlandState initializes activeIndex=0, bulb 0 current, rest unlit, lastOutcome=null', () => {
    const state = createGarlandState(5);
    assert.equal(state.totalBulbs, 5);
    assert.equal(state.answeredCount, 0);
    assert.equal(state.litCount, 0);
    assert.equal(state.mistakesCount, 0);
    assert.equal(state.unlitCount, 5);
    assert.equal(state.activeIndex, 0);
    assert.equal(state.isComplete, false);
    assert.equal(state.lastOutcome, null);
    assert.deepEqual(
      state.bulbs.map((b) => b.state),
      ['current', 'unlit', 'unlit', 'unlit', 'unlit']
    );
    assert.deepEqual(
      state.bulbs.map((b) => b.index),
      [0, 1, 2, 3, 4]
    );
  });

  test('correct answers advance activeIndex and light bulbs; mistakes stay on current bulb without mutating input', () => {
    const s0 = createGarlandState(5);
    const s0Snapshot = structuredClone({
      ...s0,
      bulbs: s0.bulbs.map((b) => ({ ...b }))
    });

    const s1 = applyGarlandAnswer(s0, true);
    assert.deepEqual(s0, s0Snapshot);
    assert.equal(s1.answeredCount, 1);
    assert.equal(s1.litCount, 1);
    assert.equal(s1.mistakesCount, 0);
    assert.equal(s1.unlitCount, 4);
    assert.equal(s1.activeIndex, 1);
    assert.equal(s1.isComplete, false);
    assert.equal(s1.lastOutcome, 'correct');
    assert.deepEqual(
      s1.bulbs.map((b) => b.state),
      ['lit', 'current', 'unlit', 'unlit', 'unlit']
    );

    const s2 = applyGarlandAnswer(s1, false);
    assert.equal(s2.answeredCount, 2);
    assert.equal(s2.litCount, 1);
    assert.equal(s2.mistakesCount, 1);
    assert.equal(s2.unlitCount, 4);
    assert.equal(s2.activeIndex, 1);
    assert.equal(s2.isComplete, false);
    assert.equal(s2.lastOutcome, 'wrong');
    assert.deepEqual(
      s2.bulbs.map((b) => b.state),
      ['lit', 'current', 'unlit', 'unlit', 'unlit']
    );

    const s3 = applyGarlandAnswer(s2, true);
    assert.equal(s3.answeredCount, 3);
    assert.equal(s3.litCount, 2);
    assert.equal(s3.mistakesCount, 1);
    assert.equal(s3.activeIndex, 2);
    assert.equal(s3.lastOutcome, 'correct');
    assert.deepEqual(
      s3.bulbs.map((b) => b.state),
      ['lit', 'lit', 'current', 'unlit', 'unlit']
    );
  });
});

describe('GarlandModel canonical 10-question scenario (7 right / 3 wrong)', () => {
  test('step-by-step: stays on current bulb on every mistake and ends with 7 lit / 3 unlit', () => {
    const answers = [true, false, true, true, false, true, true, false, true, true];
    let state = createGarlandState(10);

    for (let i = 0; i < answers.length; i += 1) {
      const prevActiveIndex = state.activeIndex;
      const prevLitCount = state.litCount;
      const isCorrect = answers[i];
      const isLast = i === answers.length - 1;

      state = applyGarlandAnswer(state, isCorrect);

      assert.equal(state.answeredCount, i + 1);
      if (isCorrect) {
        assert.equal(state.litCount, prevLitCount + 1);
        assert.equal(state.lastOutcome, 'correct');
        assert.equal(state.activeIndex, isLast ? null : prevActiveIndex + 1);
      } else {
        assert.equal(state.litCount, prevLitCount);
        assert.equal(state.lastOutcome, 'wrong');
        assert.equal(state.activeIndex, isLast ? null : prevActiveIndex);
      }
    }

    assert.equal(state.totalBulbs, 10);
    assert.equal(state.answeredCount, 10);
    assert.equal(state.litCount, 7);
    assert.equal(state.unlitCount, 3);
    assert.equal(state.mistakesCount, 3);
    assert.equal(state.isComplete, true);
    assert.equal(state.activeIndex, null);
    assert.deepEqual(countByState(state.bulbs), { lit: 7, current: 0, unlit: 3 });
    assert.deepEqual(
      state.bulbs.map((b) => b.state),
      ['lit', 'lit', 'lit', 'lit', 'lit', 'lit', 'lit', 'unlit', 'unlit', 'unlit']
    );
  });

  test('deriveGarlandState produces 7 lit / 3 unlit regardless of mistake ordering', () => {
    const orderings = [
      [false, false, false, true, true, true, true, true, true, true],
      [true, true, true, true, true, true, true, false, false, false],
      [true, false, true, false, true, false, true, true, true, true]
    ];

    for (const sequence of orderings) {
      const state = deriveGarlandState(10, sequence);
      assert.equal(state.litCount, 7);
      assert.equal(state.unlitCount, 3);
      assert.equal(state.mistakesCount, 3);
      assert.equal(state.answeredCount, 10);
      assert.equal(state.isComplete, true);
      assert.equal(state.activeIndex, null);
      assert.deepEqual(countByState(state.bulbs), { lit: 7, current: 0, unlit: 3 });
    }
  });
});

describe('GarlandModel boundary lengths & post-completion safety', () => {
  test('all-correct and all-wrong runs for min (3) and max (30) quiz lengths', () => {
    for (const total of [MIN_BULBS, MAX_BULBS]) {
      const allRight = deriveGarlandState(total, Array(total).fill(true));
      assert.equal(allRight.litCount, total);
      assert.equal(allRight.unlitCount, 0);
      assert.equal(allRight.mistakesCount, 0);
      assert.equal(allRight.isComplete, true);
      assert.equal(allRight.activeIndex, null);
      assert.equal(allRight.lastOutcome, 'correct');
      assert.deepEqual(countByState(allRight.bulbs), { lit: total, current: 0, unlit: 0 });

      const allWrong = deriveGarlandState(total, Array(total).fill(false));
      assert.equal(allWrong.litCount, 0);
      assert.equal(allWrong.unlitCount, total);
      assert.equal(allWrong.mistakesCount, total);
      assert.equal(allWrong.isComplete, true);
      assert.equal(allWrong.activeIndex, null);
      assert.equal(allWrong.lastOutcome, 'wrong');
      assert.deepEqual(countByState(allWrong.bulbs), { lit: 0, current: 0, unlit: total });
    }
  });

  test('ignores extra answers after completion without changing counts or lastOutcome', () => {
    const finished = deriveGarlandState(3, [true, false, true]);
    assert.equal(finished.isComplete, true);
    assert.equal(finished.lastOutcome, 'correct');

    const afterExtraWrong = applyGarlandAnswer(finished, false);
    const afterExtraRight = applyGarlandAnswer(finished, true);

    assert.strictEqual(afterExtraWrong, finished);
    assert.strictEqual(afterExtraRight, finished);
    assert.equal(afterExtraWrong.answeredCount, 3);
    assert.equal(afterExtraWrong.litCount, 2);
    assert.equal(afterExtraWrong.mistakesCount, 1);
    assert.equal(afterExtraWrong.lastOutcome, 'correct');
  });

  test('deriveGarlandState safely handles invalid/empty inputs and excess answers', () => {
    for (const invalid of [undefined, null, 123, {}, 'ttt', []]) {
      const state = deriveGarlandState(6, invalid);
      assert.equal(state.totalBulbs, 6);
      assert.equal(state.answeredCount, 0);
      assert.equal(state.litCount, 0);
      assert.equal(state.activeIndex, 0);
      assert.equal(state.isComplete, false);
    }

    const withExcess = deriveGarlandState(3, [true, false, true, false, false, true]);
    assert.equal(withExcess.answeredCount, 3);
    assert.equal(withExcess.litCount, 2);
    assert.equal(withExcess.mistakesCount, 1);
    assert.equal(withExcess.isComplete, true);
    assert.equal(withExcess.lastOutcome, 'correct');
  });
});

describe('GarlandModel selectors (getGarlandBulbs, getGarlandProgress)', () => {
  test('getGarlandBulbs derives bulb states cleanly', () => {
    const inProgress = deriveGarlandState(4, [true, false]);
    const bulbs = getGarlandBulbs(inProgress);
    assert.deepEqual(
      bulbs.map((b) => b.state),
      ['lit', 'current', 'unlit', 'unlit']
    );

    const complete = deriveGarlandState(4, [true, false, true, false]);
    assert.deepEqual(
      getGarlandBulbs(complete).map((b) => b.state),
      ['lit', 'lit', 'unlit', 'unlit']
    );
  });

  test('getGarlandProgress computes ratio, percent, and counts accurately', () => {
    const mid = deriveGarlandState(10, [true, true, false, true]);
    assert.deepEqual(getGarlandProgress(mid), {
      litCount: 3,
      unlitCount: 7,
      mistakesCount: 1,
      answeredCount: 4,
      totalBulbs: 10,
      ratio: 0.3,
      percent: 30,
      isComplete: false
    });

    const third = deriveGarlandState(3, [true, false, false]);
    const thirdProgress = getGarlandProgress(third);
    assert.equal(thirdProgress.litCount, 1);
    assert.equal(thirdProgress.unlitCount, 2);
    assert.equal(thirdProgress.mistakesCount, 2);
    assert.equal(thirdProgress.answeredCount, 3);
    assert.equal(thirdProgress.totalBulbs, 3);
    assert.equal(thirdProgress.ratio, 1 / 3);
    assert.equal(thirdProgress.percent, 33);
    assert.equal(thirdProgress.isComplete, true);
  });
});

describe('GarlandModel classic-script zero-build browser compatibility', () => {
  test('executes raw js/garland-model.js in a non-module VM context and attaches globalThis/window API', () => {
    const source = fs.readFileSync(GARLAND_MODEL_PATH, 'utf8');
    const sandbox = {};
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;

    vm.runInNewContext(source, sandbox, { filename: 'js/garland-model.js' });

    assert.ok(sandbox.GarlandModel);
    assert.strictEqual(sandbox.window.GarlandModel, sandbox.GarlandModel);

    const expectedKeys = [
      'MIN_BULBS',
      'MAX_BULBS',
      'BULB_STATES',
      'normalizeBulbCount',
      'getGarlandBulbs',
      'getGarlandProgress',
      'createGarlandState',
      'applyGarlandAnswer',
      'deriveGarlandState',
      'formatBulbsCount',
      'formatMistakesCount',
      'getGarlandResultSummary'
    ];
    for (const key of expectedKeys) {
      assert.ok(key in sandbox.GarlandModel, `missing ${key} on sandbox.GarlandModel`);
    }

    const result = sandbox.GarlandModel.deriveGarlandState(10, [
      true,
      false,
      true,
      true,
      false,
      true,
      true,
      false,
      true,
      true
    ]);
    assert.equal(result.litCount, 7);
    assert.equal(result.unlitCount, 3);
    assert.equal(result.mistakesCount, 3);
    assert.equal(result.activeIndex, null);
    assert.equal(result.isComplete, true);
  });
});

describe('GarlandModel Russian pluralization helpers', () => {
  test('formatBulbsCount handles Russian singular, paucal, teen exceptions, and plural cases', () => {
    assert.equal(formatBulbsCount(0), '0 лампочек');
    assert.equal(formatBulbsCount(1), '1 лампочка');
    assert.equal(formatBulbsCount(2), '2 лампочки');
    assert.equal(formatBulbsCount(4), '4 лампочки');
    assert.equal(formatBulbsCount(5), '5 лампочек');
    assert.equal(formatBulbsCount(11), '11 лампочек');
    assert.equal(formatBulbsCount(12), '12 лампочек');
    assert.equal(formatBulbsCount(13), '13 лампочек');
    assert.equal(formatBulbsCount(14), '14 лампочек');
    assert.equal(formatBulbsCount(21), '21 лампочка');
    assert.equal(formatBulbsCount(22), '22 лампочки');
    assert.equal(formatBulbsCount(25), '25 лампочек');
    assert.equal(formatBulbsCount(30), '30 лампочек');
    assert.equal(formatBulbsCount(-3), '0 лампочек');
    assert.equal(formatBulbsCount(NaN), '0 лампочек');
  });

  test('formatMistakesCount handles Russian singular, paucal, teen exceptions, and plural cases', () => {
    assert.equal(formatMistakesCount(0), '0 ошибок');
    assert.equal(formatMistakesCount(1), '1 ошибка');
    assert.equal(formatMistakesCount(2), '2 ошибки');
    assert.equal(formatMistakesCount(4), '4 ошибки');
    assert.equal(formatMistakesCount(5), '5 ошибок');
    assert.equal(formatMistakesCount(11), '11 ошибок');
    assert.equal(formatMistakesCount(12), '12 ошибок');
    assert.equal(formatMistakesCount(13), '13 ошибок');
    assert.equal(formatMistakesCount(14), '14 ошибок');
    assert.equal(formatMistakesCount(21), '21 ошибка');
    assert.equal(formatMistakesCount(22), '22 ошибки');
    assert.equal(formatMistakesCount(25), '25 ошибок');
    assert.equal(formatMistakesCount(30), '30 ошибок');
    assert.equal(formatMistakesCount(undefined), '0 ошибок');
  });
});

describe('GarlandModel getGarlandResultSummary', () => {
  test('covers all 7 cozy result tiers with exact counts, labels, emoji, and Russian conclusion', () => {
    const scenarios = [
      {
        name: '0 lit bulbs',
        state: deriveGarlandState(10, Array(10).fill(false)),
        expected: { litCount: 0, unlitCount: 10, mistakesCount: 10, totalBulbs: 10, percent: 0, emoji: '❄️', litLabel: '0 лампочек', mistakesLabel: '10 ошибок' }
      },
      {
        name: '100% lit',
        state: deriveGarlandState(10, Array(10).fill(true)),
        expected: { litCount: 10, unlitCount: 0, mistakesCount: 0, totalBulbs: 10, percent: 100, emoji: '🎄', litLabel: '10 лампочек', mistakesLabel: '0 ошибок' }
      },
      {
        name: 'almost perfect (<=2 mistakes, majority lit)',
        state: deriveGarlandState(10, [...Array(8).fill(true), false, false]),
        expected: { litCount: 8, unlitCount: 2, mistakesCount: 2, totalBulbs: 10, percent: 80, emoji: '🕯️', litLabel: '8 лампочек', mistakesLabel: '2 ошибки' }
      },
      {
        name: 'confident majority (>2 mistakes, majority lit)',
        state: deriveGarlandState(10, [...Array(7).fill(true), false, false, false]),
        expected: { litCount: 7, unlitCount: 3, mistakesCount: 3, totalBulbs: 10, percent: 70, emoji: '🍂', litLabel: '7 лампочек', mistakesLabel: '3 ошибки' }
      },
      {
        name: 'exact half',
        state: deriveGarlandState(10, [...Array(5).fill(true), ...Array(5).fill(false)]),
        expected: { litCount: 5, unlitCount: 5, mistakesCount: 5, totalBulbs: 10, percent: 50, emoji: '⚖️', litLabel: '5 лампочек', mistakesLabel: '5 ошибок' }
      },
      {
        name: 'challenging run (lit >= 2 and lit < mistakes)',
        state: deriveGarlandState(10, [true, true, true, ...Array(7).fill(false)]),
        expected: { litCount: 3, unlitCount: 7, mistakesCount: 7, totalBulbs: 10, percent: 30, emoji: '🧣', litLabel: '3 лампочки', mistakesLabel: '7 ошибок' }
      },
      {
        name: 'rare spark (lit === 1)',
        state: deriveGarlandState(10, [true, ...Array(9).fill(false)]),
        expected: { litCount: 1, unlitCount: 9, mistakesCount: 9, totalBulbs: 10, percent: 10, emoji: '🌨️', litLabel: '1 лампочка', mistakesLabel: '9 ошибок' }
      }
    ];

    const seenConclusions = new Set();

    for (const { name, state, expected } of scenarios) {
      const summary = getGarlandResultSummary(state);
      assert.equal(Object.isFrozen(summary), true, `${name}: summary should be frozen`);
      assert.equal(summary.litCount, expected.litCount, `${name}: litCount`);
      assert.equal(summary.unlitCount, expected.unlitCount, `${name}: unlitCount`);
      assert.equal(summary.mistakesCount, expected.mistakesCount, `${name}: mistakesCount`);
      assert.equal(summary.totalBulbs, expected.totalBulbs, `${name}: totalBulbs`);
      assert.equal(summary.percent, expected.percent, `${name}: percent`);
      assert.equal(summary.emoji, expected.emoji, `${name}: emoji`);
      assert.equal(summary.litLabel, expected.litLabel, `${name}: litLabel`);
      assert.equal(summary.mistakesLabel, expected.mistakesLabel, `${name}: mistakesLabel`);
      assert.equal(typeof summary.conclusion, 'string', `${name}: conclusion string`);
      assert.ok(summary.conclusion.trim().length > 10, `${name}: non-empty conclusion`);
      assert.match(summary.conclusion, /[А-Яа-яЁё]/, `${name}: Russian conclusion`);
      seenConclusions.add(summary.conclusion);
    }

    assert.equal(seenConclusions.size, scenarios.length, 'each tier should produce a distinct conclusion');
  });

  test('gracefully falls back for missing or partial state inputs', () => {
    const emptySummary = getGarlandResultSummary(null);
    assert.equal(emptySummary.totalBulbs, MIN_BULBS);
    assert.equal(emptySummary.litCount, 0);
    assert.equal(emptySummary.unlitCount, MIN_BULBS);
    assert.equal(emptySummary.mistakesCount, 0);
    assert.equal(emptySummary.percent, 0);
    assert.equal(emptySummary.emoji, '❄️');
    assert.equal(emptySummary.litLabel, '0 лампочек');
    assert.equal(emptySummary.mistakesLabel, '0 ошибок');

    const partialSummary = getGarlandResultSummary({ totalBulbs: 6, litCount: 4, mistakesCount: 2 });
    assert.equal(partialSummary.totalBulbs, 6);
    assert.equal(partialSummary.litCount, 4);
    assert.equal(partialSummary.unlitCount, 2);
    assert.equal(partialSummary.mistakesCount, 2);
    assert.equal(partialSummary.percent, 67);
    assert.equal(partialSummary.emoji, '🕯️');
    assert.equal(partialSummary.litLabel, '4 лампочки');
    assert.equal(partialSummary.mistakesLabel, '2 ошибки');
  });
});
