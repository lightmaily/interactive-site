import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const MODEL_PATH = path.resolve('js/quiz-builder-model.js');
const MODEL_SOURCE = fs.readFileSync(MODEL_PATH, 'utf8');

function loadQuizBuilderModelInRealm() {
  const previous = globalThis.QuizBuilderModel;
  vm.runInThisContext(MODEL_SOURCE, { filename: 'quiz-builder-model.js' });
  const loaded = globalThis.QuizBuilderModel;
  if (previous === undefined) delete globalThis.QuizBuilderModel;
  else globalThis.QuizBuilderModel = previous;
  return loaded;
}

const QuizBuilderModel = loadQuizBuilderModelInRealm();

describe('QuizBuilderModel classic-script compatibility & normalization', () => {
  test('executes raw js/quiz-builder-model.js in an isolated classic-script VM context', () => {
    const sandbox = {};
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.runInNewContext(MODEL_SOURCE, sandbox, { filename: 'quiz-builder-model.js' });
    assert.ok(sandbox.QuizBuilderModel);
    assert.equal(Object.isFrozen(sandbox.QuizBuilderModel), true);
    assert.equal(sandbox.QuizBuilderModel.normalizeQuestionCount(10), 10);
  });

  test('exposes frozen API and constants', () => {
    assert.ok(QuizBuilderModel);
    assert.equal(Object.isFrozen(QuizBuilderModel), true);
    assert.equal(QuizBuilderModel.MIN_QUESTIONS, 3);
    assert.equal(QuizBuilderModel.MAX_QUESTIONS, 30);
    assert.equal(QuizBuilderModel.MIN_OPTIONS, 2);
    assert.equal(QuizBuilderModel.MAX_OPTIONS, 6);
  });

  test('clamps question and option counts safely', () => {
    assert.equal(QuizBuilderModel.normalizeQuestionCount(1), 3);
    assert.equal(QuizBuilderModel.normalizeQuestionCount(12), 12);
    assert.equal(QuizBuilderModel.normalizeQuestionCount(99), 30);
    assert.equal(QuizBuilderModel.normalizeQuestionCount('abc', 8), 8);
    assert.equal(QuizBuilderModel.normalizeQuestionCount('', 10), 10);

    assert.equal(QuizBuilderModel.normalizeOptionCount(1), 2);
    assert.equal(QuizBuilderModel.normalizeOptionCount(5), 5);
    assert.equal(QuizBuilderModel.normalizeOptionCount(9), 6);
    assert.equal(QuizBuilderModel.normalizeOptionCount(null, 4), 4);
  });
});

describe('QuizBuilderModel non-destructive question count resizing', () => {
  const initialQuestions = [
    { q: 'Первый вопрос?', options: ['A1', 'B1', 'C1', 'D1'], correct: 2 },
    { q: 'Второй вопрос?', options: ['A2', 'B2', 'C2'], correct: 1 },
    { q: 'Третий вопрос?', options: ['A3', 'B3', 'C3', 'D3', 'E3'], correct: 4 },
    { q: 'Четвёртый вопрос?', options: ['A4', 'B4'], correct: 0 }
  ];

  test('increasing question count preserves all existing questions and appends clean empty slots', () => {
    const snapshotBefore = JSON.stringify(initialQuestions);
    const resized = QuizBuilderModel.resizeQuestionList(initialQuestions, 6, 5);

    assert.equal(JSON.stringify(initialQuestions), snapshotBefore, 'input must not be mutated');
    assert.equal(resized.length, 6);
    assert.deepEqual(resized.slice(0, 4), initialQuestions);
    assert.deepEqual(resized[4], { q: '', options: ['', '', '', '', ''], correct: 0 });
    assert.deepEqual(resized[5], { q: '', options: ['', '', '', '', ''], correct: 0 });
  });

  test('decreasing question count trims from the end without wiping remaining items', () => {
    const resized = QuizBuilderModel.resizeQuestionList(initialQuestions, 3, 4);

    assert.equal(resized.length, 3);
    assert.deepEqual(resized[0], initialQuestions[0]);
    assert.deepEqual(resized[1], initialQuestions[1]);
    assert.deepEqual(resized[2], initialQuestions[2]);
  });
});

describe('QuizBuilderModel non-destructive bulk answer count resizing', () => {
  const sampleQuestions = [
    { q: 'Q1', options: ['O1', 'O2', 'O3', 'O4'], correct: 3 },
    { q: 'Q2', options: ['X1', 'X2', 'X3', 'X4'], correct: 1 },
    { q: 'Q3', options: ['Y1', 'Y2'], correct: 1 }
  ];

  test('increasing bulk option count preserves question text, existing answers, and correct indices', () => {
    const before = JSON.stringify(sampleQuestions);
    const updated = QuizBuilderModel.applyBulkOptionCount(sampleQuestions, 5);

    assert.equal(JSON.stringify(sampleQuestions), before, 'input must not be mutated');
    assert.equal(updated.length, 3);
    assert.deepEqual(updated[0], { q: 'Q1', options: ['O1', 'O2', 'O3', 'O4', ''], correct: 3 });
    assert.deepEqual(updated[1], { q: 'Q2', options: ['X1', 'X2', 'X3', 'X4', ''], correct: 1 });
    assert.deepEqual(updated[2], { q: 'Q3', options: ['Y1', 'Y2', '', '', ''], correct: 1 });
  });

  test('decreasing bulk option count trims excess slots and clamps out-of-range correct index safely', () => {
    const updated = QuizBuilderModel.applyBulkOptionCount(sampleQuestions, 3);

    assert.equal(updated.length, 3);
    // Q1 had correct=3, now clamped to 2 (last remaining valid index)
    assert.deepEqual(updated[0], { q: 'Q1', options: ['O1', 'O2', 'O3'], correct: 2 });
    // Q2 had correct=1, preserved untouched
    assert.deepEqual(updated[1], { q: 'Q2', options: ['X1', 'X2', 'X3'], correct: 1 });
    // Q3 had 2 options, expanded cleanly to 3 with empty slot
    assert.deepEqual(updated[2], { q: 'Q3', options: ['Y1', 'Y2', ''], correct: 1 });
  });

  test('counts non-empty trimmed options accurately for undo hints', () => {
    assert.equal(QuizBuilderModel.countTrimmedNonEmptyOptions(sampleQuestions, 2), 4);
    assert.equal(QuizBuilderModel.countTrimmedNonEmptyOptions(sampleQuestions, 4), 0);
  });
});

describe('QuizBuilderModel item removal & inference helpers', () => {
  test('removeQuestionAt respects MIN_QUESTIONS and preserves remaining items', () => {
    const three = [
      { q: 'A', options: ['1', '2'], correct: 0 },
      { q: 'B', options: ['1', '2'], correct: 1 },
      { q: 'C', options: ['1', '2'], correct: 0 }
    ];
    const blocked = QuizBuilderModel.removeQuestionAt(three, 1);
    assert.equal(blocked.removed, false);
    assert.equal(blocked.questions.length, 3);

    const four = [...three, { q: 'D', options: ['1', '2'], correct: 1 }];
    const ok = QuizBuilderModel.removeQuestionAt(four, 1);
    assert.equal(ok.removed, true);
    assert.deepEqual(ok.questions.map(x => x.q), ['A', 'C', 'D']);
  });

  test('removeOptionAt adjusts correct index cleanly', () => {
    const q = { q: 'Test', options: ['A', 'B', 'C', 'D'], correct: 2 };
    const r1 = QuizBuilderModel.removeOptionAt(q, 1);
    assert.equal(r1.removed, true);
    assert.deepEqual(r1.question.options, ['A', 'C', 'D']);
    assert.equal(r1.question.correct, 1);

    const r2 = QuizBuilderModel.removeOptionAt(r1.question, 1);
    assert.equal(r2.removed, true);
    assert.deepEqual(r2.question.options, ['A', 'D']);
    assert.equal(r2.question.correct, 0);

    const r3 = QuizBuilderModel.removeOptionAt(r2.question, 0);
    assert.equal(r3.removed, false);
  });

  test('inferCommonOptionCount detects uniform vs mixed option counts', () => {
    const uniform = [
      { q: '1', options: ['a', 'b', 'c'], correct: 0 },
      { q: '2', options: ['a', 'b', 'c'], correct: 1 }
    ];
    const mixed = [
      { q: '1', options: ['a', 'b'], correct: 0 },
      { q: '2', options: ['a', 'b', 'c'], correct: 1 }
    ];
    assert.equal(QuizBuilderModel.inferCommonOptionCount(uniform), 3);
    assert.equal(QuizBuilderModel.inferCommonOptionCount(mixed), null);
  });
});
