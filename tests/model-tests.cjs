'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let checks = 0;
function equal(actual, expected, message) {
  checks++;
  assert.deepEqual(actual, expected, message);
}

const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const modules = [{ id: 'one', file: 'one.json' }, { id: 'two', file: 'two.json' }];
const courses = [{ id: 'alpha', modules }, { id: 'beta', modules }];
const progressKey = 'flashcards:v1:alpha:one';
const sessionKey = 'flashcards:v1:lastSession';

// Use a fresh page per visit, sharing only the student's saved strings.
async function visit(storage, ids = ['a', 'b', 'c', 'd']) {
  const elements = {};
  const cards = ids.map(id => ({ id, front: id, back: id + ' answer' }));
  const app = vm.createContext({
    window: { confirm: () => true },
    document: {
      addEventListener() {},
      getElementById(id) {
        elements[id] = { appendChild() {} };
        return elements[id];
      },
      createElement: () => ({}),
    },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    fetch: async url => ({
      ok: true,
      json: async () => url === 'data/courses.json' ? courses : { cards },
    }),
  });
  vm.runInContext(source, app, { filename: 'app.js' });
  app.cacheElements();
  await app.loadCourses();
  await app.restoreLastSession();
  return { app, elements };
}

async function openModule({ app, elements }, course, moduleId) {
  app.selectCourse(course);
  elements.moduleSelect.value = moduleId;
  await app.selectModule(moduleId);
}

function ratings(elements) {
  return [elements.statusEasy.textContent, elements.statusMedium.textContent,
    elements.statusHard.textContent];
}

async function checkProgress() {
  const storage = new Map();
  const page = await visit(storage);
  await openModule(page, 'alpha', 'one');
  const { app, elements } = page;
  app.setConfidence('hard');
  app.setConfidence('easy');
  app.nextCard();
  app.setConfidence('medium');
  app.nextCard();
  app.setConfidence('hard');
  equal(ratings(elements), ['Easy: 1', 'Medium: 1', 'Hard: 1'], 'A new rating replaces the old one');
  equal(JSON.parse(storage.get(progressKey)).confidence, { a: 'easy', b: 'medium', c: 'hard' },
    'Ratings are saved by card ID');

  // Unrated d stays in the same group as medium b, in module order.
  for (const [order, sequence] of [
    ['hard', 'cbda'], ['medium', 'bdca'], ['easy', 'abdc'], ['off', 'abcd'],
  ]) {
    app.changeSortOrder(order);
    let seen = '';
    for (let i = 0; i < 4; i++) {
      seen += app.currentCardId();
      app.nextCard();
    }
    equal(seen, sequence, order + ' order');
    equal(app.currentCardId(), sequence[0], 'Next wraps in ' + order + ' order');
  }

  vm.runInContext('Math.random = () => 0', app);
  app.shuffleCards();
  equal(app.currentCardId(), 'b', 'Shuffle changes the active deck');
  equal(JSON.parse(storage.get(progressKey)).confidence, { a: 'easy', b: 'medium', c: 'hard' },
    'Shuffle preserves saved ratings by ID');
  app.changeSortOrder('hard');
  app.previousCard();
  app.flipCard();
  equal(elements.cardText.textContent, 'a answer', 'Previous wraps to the last sorted card');
  const resumed = await visit(storage);
  equal(resumed.elements.sortOrder.value, 'hard', 'Restore the sort preference');
  equal(resumed.elements.statusPosition.textContent, 'Card 4 of 4', 'Restore the saved index');
  equal(resumed.elements.cardText.textContent, 'a', 'Restore the question in sorted order');

  const reordered = await visit(storage, ['d', 'c', 'a', 'b']);
  equal(reordered.app.currentCardId(), 'a', 'Easy rating follows the card after a deck edit');
  reordered.app.nextCard();
  equal(reordered.app.currentCardId(), 'c', 'Hard rating follows the card after a deck edit');

  for (const [course, moduleId] of [['alpha', 'two'], ['beta', 'one']]) {
    await openModule(page, course, moduleId);
    equal(ratings(elements), ['Easy: 0', 'Medium: 0', 'Hard: 0'], 'Independent progress for ' + course + moduleId);
    app.setConfidence('medium');
  }
  await openModule(page, 'alpha', 'one');
  app.changeSortOrder('hard');
  app.nextCard();
  app.window.confirm = () => false;
  app.resetProgress();
  equal(app.currentCardId(), 'b', 'Cancelled reset keeps the current card');
  equal(ratings(elements), ['Easy: 1', 'Medium: 1', 'Hard: 1'], 'Cancelled reset keeps ratings');
  app.window.confirm = () => true;
  app.resetProgress();
  equal(storage.has(progressKey), false, 'Remove only the selected module on confirmation');
  equal(elements.sortOrder.value, 'off', 'Clear sorting');
  equal(elements.statusPosition.textContent, 'Card 1 of 4', 'Return to the beginning');
  for (const key of ['flashcards:v1:alpha:two', 'flashcards:v1:beta:one']) {
    equal(JSON.parse(storage.get(key)).confidence, { a: 'medium' }, 'Preserve ' + key);
  }
}

async function checkSavedFormats() {
  const storage = new Map([[sessionKey, JSON.stringify({ courseId: 'alpha', moduleId: 'one' })]]);
  storage.set(progressKey, JSON.stringify({ known: ['b'], review: ['a'], lastIndex: 99 }));
  const { app, elements } = await visit(storage);
  equal(app.currentCardId(), 'd', 'A shortened deck clamps the saved position');
  equal(ratings(elements), ['Easy: 1', 'Medium: 0', 'Hard: 1'], 'Read legacy ratings');
  app.setConfidence('medium');
  equal(JSON.parse(storage.get(progressKey)).confidence, { b: 'easy', a: 'hard', d: 'medium' },
    'Saving after migration preserves both legacy ratings');

  for (const raw of ['{', JSON.stringify({ lastIndex: -1, sortOrder: 'unknown' })]) {
    storage.set(progressKey, raw);
    const restored = await visit(storage);
    equal(restored.app.currentCardId(), 'a', 'Invalid progress starts on the first card');
    equal(restored.elements.sortOrder.value, 'off', 'Unknown sorting falls back to module order');
  }
}

(async () => {
  await checkProgress();
  await checkSavedFormats();
  console.log(checks + ' model checks passed');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
