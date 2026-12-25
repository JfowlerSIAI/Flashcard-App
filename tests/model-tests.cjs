'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { setImmediate: drain } = require('node:timers/promises');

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

// Send one keydown to the page, with an optional focused element and held keys.
function press(app, key, active, held) {
  app.document.activeElement = active;
  let prevented = false;
  app.handleKeydown({ key, ...held, preventDefault() { prevented = true; } });
  return prevented;
}

// The footer hint: ← / → move, Space or Enter flips, 1 = Easy, 2 = Medium, 3 = Hard.
async function checkKeyboard() {
  const storage = new Map();
  const page = await visit(storage);
  const { app, elements } = page;
  equal(press(app, 'ArrowRight'), false, 'Keys do nothing before a module opens');
  await openModule(page, 'alpha', 'one');

  equal(press(app, 'ArrowRight'), true, 'Right arrow is handled');
  equal(app.currentCardId(), 'b', 'Right arrow moves to the next card');
  equal(press(app, 'ArrowLeft'), true, 'Left arrow is handled');
  press(app, 'ArrowLeft');
  equal(app.currentCardId(), 'd', 'Left arrow wraps from the first card to the last');
  equal(press(app, ' '), true, 'Space is handled');
  equal([elements.cardText.textContent, elements.cardSide.textContent], ['d answer', 'Answer'],
    'Space shows the answer');
  press(app, 'Enter');
  equal([elements.cardText.textContent, elements.cardSide.textContent], ['d', 'Question'],
    'Enter turns back to the question');

  press(app, '1');
  press(app, 'ArrowRight');
  press(app, '2');
  press(app, 'ArrowRight');
  press(app, '3');
  equal(ratings(elements), ['Easy: 1', 'Medium: 1', 'Hard: 1'], '1, 2 and 3 rate Easy, Medium and Hard');
  equal(JSON.parse(storage.get(progressKey)).confidence, { d: 'easy', a: 'medium', b: 'hard' },
    'Keyboard ratings are saved by card ID');

  const select = { tagName: 'SELECT' };
  equal(press(app, 'ArrowRight', select), false, 'Arrows are left to a focused dropdown');
  press(app, '1', select);
  equal(app.currentCardId(), 'b', 'A focused dropdown keeps the current card');
  equal(ratings(elements), ['Easy: 1', 'Medium: 1', 'Hard: 1'], 'Digits typed in a dropdown do not rate');

  const button = { tagName: 'BUTTON' };
  equal(press(app, ' ', button), false, 'Space is left to a focused button');
  equal(press(app, 'Enter', button), false, 'Enter is left to a focused button');
  equal(elements.cardText.textContent, 'b', 'A focused button does not also flip the card');
  elements.card.tagName = 'BUTTON';
  equal(press(app, ' ', elements.card), true, 'Space on the focused card is handled');
  equal(elements.cardText.textContent, 'b answer', 'Space on the focused card flips it once');

  equal(press(app, 'k'), false, 'Other keys are ignored');
  equal(ratings(elements), ['Easy: 1', 'Medium: 1', 'Hard: 1'], 'Other keys leave ratings alone');

  equal(press(app, 'Enter', { tagName: 'A' }), false, 'Enter is left to a focused link, such as the skip link');
  equal(elements.cardText.textContent, 'b answer', 'A focused link does not also flip the card');
  // With Ctrl, Alt or Cmd held, these keys change browser tab or go back a page.
  for (const modifier of ['ctrlKey', 'altKey', 'metaKey']) {
    const held = { [modifier]: true };
    const taken = ['1', '2', 'ArrowLeft', 'ArrowRight', 'Enter'].filter(key => press(app, key, undefined, held));
    equal([taken, elements.cardText.textContent, ...ratings(elements)], [[], 'b answer', 'Easy: 1', 'Medium: 1', 'Hard: 1'],
      'Browser shortcuts with ' + modifier + ' are left to the browser');
  }
}

async function checkEmptyModule() {
  const storage = new Map();
  const page = await visit(storage, []);
  await openModule(page, 'alpha', 'one');
  const { app, elements } = page;
  const message = 'No cards available for this module.';
  equal(elements.cardText.textContent, message, 'An empty module says it has no cards');
  equal(elements.statusPosition.textContent, 'Card 0 of 0', 'An empty module shows no position');
  equal([elements.hardBtn.disabled, elements.flipBtn.disabled, elements.resetBtn.disabled],
    [true, true, true], 'An empty module keeps study buttons disabled');
  app.setConfidence('hard');
  app.nextCard();
  app.flipCard();
  equal(press(app, '3'), false, 'Shortcuts do nothing in an empty module');
  equal(elements.cardText.textContent, message, 'Card actions leave the empty message in place');
  equal(storage.has(progressKey), false, 'An empty module saves no progress');
}

/* The checks above call the app's functions directly. Those below start the app from index.html, as
 * a browser does, and use only the page's own buttons, menus and keys. Nothing reaches the network. */

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const html = read('index.html');
const published = {}; // the real files in data/, under the names the app asks for
for (const name of fs.readdirSync(path.join(__dirname, '../data'))) {
  if (name.endsWith('.json')) published['data/' + name] = read('data/' + name);
}

const deck = ids => JSON.stringify({ cards: [...ids].map(id => ({ id, front: id, back: id + ' answer' })) });
const example = {
  'data/courses.json': JSON.stringify([
    { id: 'alpha', title: 'Alpha 101', modules: [
      { id: 'one', title: 'Module 1', file: 'one.json' }, { id: 'two', title: 'Module 2', file: 'two.json' }] },
    { id: 'beta', title: 'Beta 202', modules: [{ id: 'one', title: 'Beta Module 1', file: 'two.json' }] },
    { id: 'gamma', title: 'Gamma 303', modules: [] }, // how the README says to start a course
  ]),
  'data/one.json': deck('abcde'),
  'data/two.json': deck('xyz'),
};

const optionsIn = markup => [...markup.matchAll(/<option value="([^"]*)">([^<]*)/g)]
  .map(([, value, textContent]) => ({ value, textContent }));

function pageElement(tagName, attributes = '', text = '', options = []) {
  const handlers = {};
  const given = {};
  let value = options[0]?.value;
  return {
    tagName, textContent: text.trim(), disabled: /\sdisabled\b/.test(attributes),
    get options() { return options; },
    set innerHTML(markup) { options = optionsIn(markup); value = options[0].value; },
    appendChild(child) { if (child.tagName === 'option') options.push(child); },
    get value() { return value; },
    set value(next) { value = options.some(option => option.value === next) ? next : ''; }, // as a real menu does
    setAttribute(name, next) { given[name] = next; },
    getAttribute: name => given[name],
    addEventListener(type, handler) { handlers[type] = handler; },
    fire(type, event = { target: this }) { return handlers[type](event); },
  };
}

// files replaces example files with other text, a promise of text, an Error (offline) or undefined (not found).
// storage: null is a browser that refuses to store anything.
async function openPage({ storage = new Map(), files = {}, dark = false, random = Math.random, count } = {}) {
  const elements = {};
  for (const match of html.matchAll(/<(\w+)([^>]*\sid="([\w-]+)"[^>]*)>([^<]*)/g)) {
    const [, tag, attributes, id, text] = match;
    const options = tag === 'select' ? optionsIn(html.slice(match.index).split('</select>')[0]) : [];
    elements[id] = pageElement(tag.toUpperCase(), attributes, text, options);
  }
  const root = pageElement('HTML');
  const document = Object.assign(pageElement('#document'), {
    documentElement: root, createElement: tagName => ({ tagName }), getElementById: id => elements[id] ?? null,
  });
  const store = () => {
    if (!storage) throw new Error('Storage is refused');
    return storage;
  };
  const app = vm.createContext({
    document,
    console: { error() {}, warn() {} },
    window: {
      confirm: () => true,
      matchMedia: query => ({ matches: dark && query === '(prefers-color-scheme: dark)' }),
      goatcounter: count && { count }, // never the real counter
    },
    localStorage: {
      getItem: key => store().get(key) ?? null,
      setItem: (key, value) => store().set(key, value),
      removeItem: key => store().delete(key),
    },
    async fetch(url) {
      const body = await (url in files ? files[url] : example[url]);
      if (body instanceof Error) throw body;
      // A server's "not found" page can itself be valid JSON.
      return { ok: body !== undefined, status: 404, json: async () => JSON.parse(body ?? '[]') };
    },
  });
  vm.runInContext('Math', app).random = random;
  vm.runInContext(source, app, { filename: 'app.js' });
  await document.fire('DOMContentLoaded');

  const text = id => elements[id].textContent;
  const controls = Object.keys(elements).filter(id => ['BUTTON', 'SELECT'].includes(elements[id].tagName));
  const page = {
    storage,
    controls,
    card: () => [text('cardText'), text('cardSide'), text('statusPosition')],
    ratings: () => ratings(elements),
    theme: () => [root.getAttribute('data-theme'), text('themeToggle').replace(/^\W+/, ''),
      elements.themeToggle.getAttribute('aria-pressed')],
    working: () => controls.filter(id => !elements[id].disabled),
    menu: id => elements[id].options.map(option => option.textContent),
    chosen: id => elements[id].value,
    async choose(id, label) {
      const menu = elements[id];
      const option = menu.options.find(({ textContent }) => textContent === label);
      assert.ok(option && !menu.disabled, 'The page offers ' + label);
      if (option.value === menu.value) return; // picking the same option again is not a change
      menu.value = option.value;
      menu.fire('change');
      await drain();
    },
    click(id) { if (!elements[id].disabled) elements[id].fire('click'); },
    press(key) { document.fire('keydown', { key, preventDefault() {} }); },
    // The questions in deck order, read by pressing Next until the first card returns.
    walk() {
      const total = Number(text('statusPosition').split(' of ')[1]);
      return Array.from({ length: total }, () => {
        const question = text('cardText');
        page.click('nextBtn');
        return question;
      }).join('');
    },
  };
  return page;
}

async function openDeck(options) {
  const page = await openPage(options);
  await page.choose('courseSelect', 'Alpha 101');
  await page.choose('moduleSelect', 'Module 1');
  return page;
}

// Repeatable random numbers (Park and Miller's generator).
function seeded(seed = 1) {
  return () => (seed = seed * 48271 % 2147483647) / 2147483647;
}

const beforeCourse = ['themeToggle', 'courseSelect']; // the only controls that work before a course is chosen
const beforeModule = [...beforeCourse, 'moduleSelect']; // and before a module opens
const noRatings = ['Easy: 0', 'Medium: 0', 'Hard: 0'];
const welcome = ['Choose a course and module to begin.', '', 'Card 0 of 0'];
const pickModule = ['Select a module to begin.', '', 'Card 0 of 0'];

// Every button and menu does what its label says.
async function checkControls() {
  const page = await openPage({ random: seeded() });
  equal([page.card(), page.working()], [welcome, beforeCourse], 'A first visit asks for a course');
  equal(page.menu('courseSelect'), ['Select a course…', 'Alpha 101', 'Beta 202', 'Gamma 303'], 'Course menu');
  await page.choose('courseSelect', 'Alpha 101');
  equal([page.card(), page.working()], [pickModule, beforeModule], 'A course asks for a module');
  equal(page.menu('moduleSelect'), ['Select a module…', 'Module 1', 'Module 2'], 'Module menu');
  await page.choose('moduleSelect', 'Module 1');
  equal([page.card(), page.working()], [['a', 'Question', 'Card 1 of 5'], page.controls],
    'A module opens on its first question, with every control working');

  page.click('flipBtn');
  equal(page.card(), ['a answer', 'Answer', 'Card 1 of 5'], 'Flip shows the answer');
  page.click('card');
  equal(page.card(), ['a', 'Question', 'Card 1 of 5'], 'Clicking the card turns it back');

  page.click('nextBtn');
  page.click('shuffleBtn');
  const position = page.card()[2];
  const shuffled = page.walk();
  equal([position, [...shuffled].sort().join(''), shuffled === 'abcde'], ['Card 1 of 5', 'abcde', false],
    'Shuffle deals the same cards in another order');
  page.click('easyBtn');
  equal(page.walk(), shuffled, 'Rating a card does not undo a shuffle');
  page.click('resetBtn');
  equal([page.walk(), page.ratings()], ['abcde', noRatings], 'Reset module undoes the shuffle and clears the ratings');

  page.click('nextBtn');
  page.click('mediumBtn');
  page.press('ArrowRight');
  page.click('easyBtn');
  page.press('ArrowRight');
  page.click('hardBtn');
  equal(page.card(), ['d', 'Question', 'Card 4 of 5'], 'Next and the right arrow move on');
  page.click('prevBtn');
  equal(page.card(), ['c', 'Question', 'Card 3 of 5'], 'Previous moves back');
  equal(page.ratings(), ['Easy: 1', 'Medium: 1', 'Hard: 1'], 'Each rating is counted once');

  // b is medium, c easy and d hard. Unrated a and e sort with medium.
  for (const [label, order] of [
    ['Hardest first', 'dabec'], ['Medium first', 'abedc'], ['Easiest first', 'cabed'], ['No sorting', 'abcde'],
  ]) {
    page.click('nextBtn');
    await page.choose('sortOrder', label);
    equal([page.card()[2], page.walk()], ['Card 1 of 5', order], label);
  }

  await page.choose('sortOrder', 'Hardest first');
  page.click('nextBtn');
  page.click('resetBtn');
  equal([page.card(), page.ratings(), page.chosen('sortOrder')],
    [['a', 'Question', 'Card 1 of 5'], noRatings, 'off'], 'Reset module clears the sorting too');
  page.click('easyBtn');
  equal(page.walk(), 'abcde', 'After a reset, ratings no longer sort the deck');

  await page.choose('sortOrder', 'Hardest first');
  await page.choose('courseSelect', 'Gamma 303');
  equal([page.card(), page.ratings(), page.chosen('sortOrder'), page.working()],
    [pickModule, noRatings, 'off', beforeModule], 'Changing course clears the old deck, its position and its ratings');
  equal(page.menu('moduleSelect'), ['Select a module…'], 'A course with no modules yet');
  await page.choose('courseSelect', 'Alpha 101');
  await page.choose('moduleSelect', 'Module 1');
  await page.choose('moduleSelect', 'Module 2');
  equal([page.card(), page.chosen('sortOrder')], [['x', 'Question', 'Card 1 of 3'], 'off'],
    'Each module has its own sorting');
  page.click('hardBtn');
  await page.choose('courseSelect', 'Select a course…');
  equal([page.card(), page.ratings(), page.menu('moduleSelect'), page.working()],
    [welcome, noRatings, ['Select a module…'], beforeCourse], 'Clearing the course returns to the start');
}

// However a student reaches a card, it starts on its question.
async function checkQuestionFirst() {
  for (const [name, move] of Object.entries({
    Next: page => page.click('nextBtn'),
    Previous: page => page.click('prevBtn'),
    Shuffle: page => page.click('shuffleBtn'),
    'Reset module': page => page.click('resetBtn'),
    Sorting: page => page.choose('sortOrder', 'Hardest first'),
    'Another module': page => page.choose('moduleSelect', 'Module 2'),
  })) {
    const page = await openDeck();
    page.click('flipBtn');
    await move(page);
    equal(page.card()[1], 'Question', name + ' shows a question, not an answer');
  }

  // In a sorted deck a rating can move the card, and another card takes its place.
  const page = await openDeck();
  await page.choose('sortOrder', 'Hardest first');
  page.click('flipBtn');
  page.click('hardBtn');
  equal(page.card(), ['a answer', 'Answer', 'Card 1 of 5'], 'A rated card that keeps its place stays on its answer');
  page.click('easyBtn');
  equal(page.card(), ['b', 'Question', 'Card 1 of 5'], 'A card that takes its place shows a question, not an answer');
}

// From the module's own order, a fair shuffle deals the 3 x 2 x 1 = 6 orders of three cards equally often:
// here about 2,000 times each. The usual unfair one, swapping every card with any other, is about 220 out.
async function checkShuffle() {
  const page = await openDeck({ files: { 'data/one.json': deck('abc') }, random: seeded() });
  const dealt = {};
  for (let i = 0; i < 12000; i++) {
    page.click('resetBtn');
    page.click('shuffleBtn');
    const order = page.walk();
    dealt[order] = (dealt[order] ?? 0) + 1;
  }
  equal(Object.keys(dealt).sort(), ['abc', 'acb', 'bac', 'bca', 'cab', 'cba'], 'Shuffle deals every order');
  equal(Object.entries(dealt).filter(([, times]) => Math.abs(times - 2000) > 150), [], 'Shuffle favours no order');
}

async function checkTheme() {
  const key = 'flashcards:v1:theme';
  const light = ['light', 'Dark', 'false']; // the button names the other theme and is pressed in dark mode
  const dark = ['dark', 'Light', 'true'];
  for (const [saved, systemDark, theme, message] of [
    [null, false, light, 'A first visit follows a light system setting'],
    [null, true, dark, 'A first visit follows a dark system setting'],
    ['light', true, light, 'A saved light theme wins over the system setting'],
    ['dark', false, dark, 'A saved dark theme wins over the system setting'],
    ['sepia', true, dark, 'An unknown saved theme is ignored'],
  ]) {
    equal((await openPage({ storage: new Map([[key, saved]]), dark: systemDark })).theme(), theme, message);
  }
  const page = await openPage();
  page.click('themeToggle');
  equal([page.theme(), page.storage.get(key)], [dark, 'dark'], 'The theme button switches to dark and saves it');
  page.click('themeToggle');
  equal([page.theme(), page.storage.get(key)], [light, 'light'], 'The theme button switches back');
}

// A student who leaves after any step comes back to the same place.
async function checkComingBack() {
  const page = await openDeck({ random: seeded() });
  const { storage } = page;
  const at = (id, position) => [id, 'Question', `Card ${position} of 5`];
  for (const [step, take, card, sorting] of [
    ['Hard', () => page.click('hardBtn'), at('a', 1), 'off'],
    ['Previous', () => page.click('prevBtn'), at('e', 5), 'off'],
    ['Easy', () => page.click('easyBtn'), at('e', 5), 'off'],
    ['Hardest first', () => page.choose('sortOrder', 'Hardest first'), at('a', 1), 'hard'],
    ['Medium first', () => page.choose('sortOrder', 'Medium first'), at('b', 1), 'medium'],
    ['Easiest first', () => page.choose('sortOrder', 'Easiest first'), at('e', 1), 'easy'],
    ['No sorting', () => page.choose('sortOrder', 'No sorting'), at('a', 1), 'off'],
    ['Next', () => page.click('nextBtn'), at('b', 2), 'off'],
    ['Shuffle', () => page.click('shuffleBtn'), at('a', 1), 'off'],
    ['choosing only a course', () => page.choose('courseSelect', 'Beta 202'), pickModule, 'off'],
  ]) {
    await take();
    const later = await openPage({ storage: new Map(storage) });
    equal([later.card(), later.chosen('sortOrder')], [card, sorting], 'Coming back after ' + step);
  }

  // Card e, rated easy, may leave the deck and return.
  const without = await openDeck({ storage, files: { 'data/one.json': deck('abcd') } });
  equal(without.ratings(), ['Easy: 0', 'Medium: 0', 'Hard: 1'], 'A rating is not counted while its card is out of the deck');
  const again = await openDeck({ storage });
  equal(again.ratings(), ['Easy: 1', 'Medium: 0', 'Hard: 1'], 'It counts again when the card returns');

  // The last-visit note and progress as today's app writes them, so a later change cannot strand a student.
  const progress = '{"confidence":{"x":"easy","z":"hard"},"sortOrder":"hard","lastIndex":2,'
    + '"updatedAt":"2026-12-01T15:00:00.000Z"}';
  for (const [note, course, moduleId, card, message] of [
    ['{"courseId":"beta","moduleId":"one"}', 'beta', 'one', ['x', 'Question', 'Card 3 of 3'], 'The last place reopens'],
    ['{"courseId":"beta","moduleId":"gone"}', 'beta', '', pickModule, 'A module since removed leaves its course chosen'],
    ['{"courseId":"gone","moduleId":"one"}', '', '', welcome, 'A course since removed starts afresh'],
    ['null', '', '', welcome, 'An empty note starts afresh'],
    ['{', '', '', welcome, 'A damaged note starts afresh'],
  ]) {
    const later = await openPage({ storage: new Map([[sessionKey, note], ['flashcards:v1:beta:one', progress]]) });
    equal([later.chosen('courseSelect'), later.chosen('moduleSelect'), later.card()], [course, moduleId, card], message);
  }
}

// A browser set to refuse storage still allows a full session.
async function checkRefusedStorage() {
  const page = await openDeck({ storage: null });
  page.click('hardBtn');
  page.click('nextBtn');
  page.click('easyBtn');
  await page.choose('sortOrder', 'Easiest first');
  equal([page.walk(), page.ratings()], ['bcdea', ['Easy: 1', 'Medium: 0', 'Hard: 1']], 'Ratings and sorting work unsaved');
  page.click('resetBtn');
  equal([page.walk(), page.ratings()], ['abcde', noRatings], 'Reset module works unsaved');
  page.click('themeToggle');
  equal(page.theme()[0], 'dark', 'The theme button works unsaved');
}

async function checkFailedLoads() {
  const note = '{"courseId":"alpha","moduleId":"one"}';
  for (const [problem, body] of [['missing', undefined], ['unreachable', new Error('offline')], ['damaged', '{"cards":[']]) {
    const closed = await openPage({ storage: new Map([[sessionKey, note]]), files: { 'data/courses.json': body } });
    equal([closed.card()[0], closed.working()], ['Could not load course list.', beforeCourse],
      `The course list is ${problem}`);
    equal(closed.storage.get(sessionKey), note, `The last visit is kept when the course list is ${problem}`);

    const page = await openDeck({ files: { 'data/two.json': body } });
    page.click('hardBtn');
    await page.choose('moduleSelect', 'Module 2');
    equal([page.card(), page.ratings(), page.working()],
      [['Could not load this module.', '', 'Card 0 of 0'], noRatings, beforeModule], `A module file is ${problem}`);
    await page.choose('moduleSelect', 'Module 1');
    equal([page.card()[0], page.ratings()[2]], ['a', 'Hard: 1'], `Another module opens when one is ${problem}`);
  }
  const noList = await openDeck({ files: { 'data/one.json': '{"id":"one"}' } });
  equal(noList.card()[0], 'No cards available for this module.', 'A module file has no card list');

  let arrive;
  const page = await openDeck({ files: { 'data/two.json': new Promise(resolve => { arrive = resolve; }) } });
  await page.choose('moduleSelect', 'Module 2');
  equal(page.card(), ['Loading cards…', '', 'Card 0 of 0'], 'A slow module says it is loading');
  await page.choose('courseSelect', 'Select a course…');
  arrive(deck('xyz'));
  await drain();
  equal([page.card(), page.working()], [welcome, beforeCourse], 'A late module stays closed once the course is cleared');
}

// What the README says is counted and stored. The counter here is a stand-in that only keeps a list.
async function checkPrivacy() {
  const counted = [];
  const page = await openDeck({ count: ({ title, ...rest }) => { counted.push(rest); } });
  // Two cards are turned to their answer: the first by Flip, which then turns it back, and the second by a click.
  for (const id of ['flipBtn', 'hardBtn', 'flipBtn', 'nextBtn', 'card', 'easyBtn', 'prevBtn', 'shuffleBtn']) page.click(id);
  await page.choose('sortOrder', 'Easiest first');
  page.click('resetBtn');
  page.click('mediumBtn');
  page.click('themeToggle');
  await page.choose('moduleSelect', 'Module 2');
  page.click('nextBtn');
  const expected = ['module-open/alpha/one', 'flip', 'flip', 'module-open/alpha/two'];
  equal(counted, expected.map(name => ({ path: name, event: true })),
    'Only opening a module and turning a card to its answer are counted');
  equal([...page.storage.keys()].sort(),
    ['flashcards:v1:alpha:one', 'flashcards:v1:alpha:two', 'flashcards:v1:lastSession', 'flashcards:v1:theme'],
    'Only progress, the last visit and the theme are stored');

  const blocked = await openDeck({ count() { throw new Error('blocked'); } });
  blocked.click('flipBtn');
  equal(blocked.card(), ['a answer', 'Answer', 'Card 1 of 5'], 'A counter that fails does not interrupt studying');
}

function parsed(name) {
  try {
    return JSON.parse(published[name]);
  } catch (error) {
    throw new Error(name + ' is not valid JSON: ' + error.message);
  }
}

// Faults that would leave a card blank, impossible to rate on its own, or showing stray markup.
function cardFaults(file) {
  const { cards } = parsed('data/' + file);
  if (!Array.isArray(cards)) return ['no "cards" list'];
  const markup = /<\/?[a-z]+\d?\s*\/?>|&(?:amp|lt|gt|quot|nbsp|#\w+);|\*\*|\\[a-z([]|[\r\n\t]/i;
  return cards.flatMap((card, i) => {
    const faults = ['id', 'front', 'back'].filter(field => typeof card[field] !== 'string' || !card[field].trim())
      .map(field => `no text in "${field}"`);
    if (cards.findIndex(({ id }) => id === card.id) < i) faults.push('an id already used in this file');
    if (markup.test(card.front + ' ' + card.back)) faults.push('markup or a line break, which the page does not format');
    return faults.map(fault => `card ${i + 1} (${card.id}) has ${fault}`);
  });
}

async function checkPublishedDecks() {
  const courses = parsed('data/courses.json');
  const names = list => list.map(({ id, title }) => title ?? id);
  equal(names(courses.filter(({ modules }) => !Array.isArray(modules))), [], 'Every course has a list of modules');
  const modules = courses.flatMap(course => course.modules.map(module => ({ ...module, course })));
  const files = [...new Set(modules.map(({ file }) => file))];
  const repeated = list => list.filter((item, i) => list.indexOf(item) < i);
  equal(['data/courses.json', ...files.map(file => 'data/' + file)].sort(), Object.keys(published).sort(),
    'courses.json lists every module file in data/, spelled the same');
  const unnamed = [...courses, ...modules].filter(({ id, title }) => !id || !title);
  equal(names(unnamed), [], 'Every course and module has an id and title');
  equal(repeated(courses.map(({ id }) => id)), [], 'No two courses share an id');
  const progressKeys = modules.map(({ course, id }) => `flashcards:v1:${course.id}:${id}`);
  equal(repeated(progressKeys), [], 'No two modules share saved progress');
  const misfiled = modules.filter(({ id, file }) => parsed('data/' + file).id !== id);
  equal(names(misfiled), [], 'Every module opens the file with its own id');
  for (const file of files) equal(cardFaults(file), [], file);

  const page = await openPage({ files: published });
  for (const { course, title, file } of modules) {
    await page.choose('courseSelect', course.title);
    await page.choose('moduleSelect', title);
    const { cards } = parsed('data/' + file);
    const shown = cards.map(() => {
      const [front] = page.card();
      page.click('flipBtn');
      const [back] = page.card();
      page.click('nextBtn');
      return [front, back];
    });
    const name = `${course.title}, ${title}`;
    equal(shown, cards.map(({ front, back }) => [front, back]), name + ' shows every card');
    equal(page.card()[2], `Card ${Math.min(1, cards.length)} of ${cards.length}`,
      name + ' starts again after its last card');
  }
}

(async () => {
  await checkProgress();
  await checkSavedFormats();
  await checkKeyboard();
  await checkEmptyModule();
  await checkControls();
  await checkQuestionFirst();
  await checkShuffle();
  await checkTheme();
  await checkComingBack();
  await checkRefusedStorage();
  await checkFailedLoads();
  await checkPrivacy();
  await checkPublishedDecks();
  console.log(checks + ' model checks passed');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
