"use strict";

// Run with node --test tests/module-switch.test.cjs (Node 18+).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { setImmediate: drain } = require("node:timers/promises");

const source = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");
const moduleId = "module-11";
const sharedId = "m11-card-001";
const courses = ["fin6300", "fin3320"].map(id => ({
  id, modules: [{ id: moduleId, file: id + ".json" }],
}));
const progress = course => "flashcards:v1:" + course + ":" + moduleId;
const session = "flashcards:v1:lastSession";
const working = { id: sharedId, front: "Working capital" };
const dividend = { id: sharedId, front: "Dividend policy" };

function element() {
  const handlers = {};
  return {
    addEventListener(type, fn) { handlers[type] = fn; },
    fire(type) { return handlers[type]({ target: this }); },
    appendChild() {}, setAttribute() {},
  };
}

async function start(storage = new Map()) {
  const ui = {};
  const document = Object.assign(element(), {
    documentElement: element(),
    createElement: element,
    getElementById: id => ui[id] ??= element(),
  });
  const requests = [];
  const events = [];
  const errors = [];
  vm.runInNewContext(source, {
    document,
    window: { goatcounter: { count: event => events.push(event.path) } },
    console: { error: (...args) => errors.push(args) },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    fetch(url) {
      if (url === "data/courses.json") return { ok: true, json: () => courses };
      return new Promise(resolve => requests.push({
        url,
        async finish(...cards) {
          resolve({ ok: true, json: () => ({ cards }) });
          await drain(); // Let all already-queued promise continuations run.
        },
        async fail() {
          resolve({ ok: false, status: 503 });
          await drain();
        },
      }));
    },
  }, { filename: "app.js" });

  const ready = document.fire("DOMContentLoaded");
  await drain(); // A restored session may itself be waiting for a deck.
  function select(course) {
    ui.courseSelect.value = course;
    ui.courseSelect.fire("change");
    ui.moduleSelect.value = moduleId;
    ui.moduleSelect.fire("change");
    const request = requests.at(-1);
    assert.equal(request.url, "data/" + course + ".json");
    return request;
  }
  return { ui, storage, events, errors, requests, ready, select };
}

test("late success cannot replace the question being rated or change its course", async () => {
  const { select, ui, storage, events } = await start();
  const old = select("fin6300");
  await select("fin3320").finish(dividend, { id: "extra", front: "Payout" });
  assert.equal(ui.cardText.textContent, dividend.front);
  await old.finish(working);
  assert.equal(ui.cardText.textContent, dividend.front);
  assert.equal(ui.statusPosition.textContent, "Card 1 of 2");
  assert.deepEqual(events, ["module-open/fin3320/module-11"]);
  assert.equal(ui.hardBtn.disabled, false);
  ui.hardBtn.fire("click");
  assert.equal(storage.has(progress("fin6300")), false);
  assert.deepEqual(JSON.parse(storage.get(progress("fin3320"))).confidence, { [sharedId]: "hard" });
  assert.deepEqual(JSON.parse(storage.get(session)), { courseId: "fin3320", moduleId });

  const reload = await start(storage);
  assert.equal(reload.requests[0].url, "data/fin3320.json");
  await reload.requests[0].finish(dividend);
  await reload.ready;
  assert.equal(reload.ui.cardText.textContent, dividend.front);
  assert.equal(reload.ui.statusHard.textContent, "Hard: 1");
});

test("late failure leaves the new deck usable", async () => {
  const { select, ui, errors } = await start();
  const old = select("fin6300");
  await select("fin3320").finish(dividend);
  await old.fail();
  assert.equal(ui.cardText.textContent, dividend.front);
  assert.equal(ui.hardBtn.disabled, false);
  assert.equal(errors.length, 0);
});

test("returning to the same selection still invalidates its earlier request", async () => {
  const { select, ui, events } = await start();
  const first = select("fin6300");
  const middle = select("fin3320");
  const last = select("fin6300");
  await first.finish(working);
  assert.equal(ui.hardBtn.disabled, true);
  assert.equal(ui.cardText.textContent, "Loading cards…");
  await last.finish({ ...working, front: "Updated working capital" });
  await middle.finish(dividend);
  assert.equal(ui.cardText.textContent, "Updated working capital");
  assert.deepEqual(events, ["module-open/fin6300/module-11"]);
});

test("a current failure still reports an error with ratings disabled", async () => {
  const { select, ui, errors } = await start();
  await select("fin3320").fail();
  assert.equal(ui.cardText.textContent, "Could not load this module.");
  assert.equal(ui.hardBtn.disabled, true);
  assert.equal(errors.length, 1);
});
