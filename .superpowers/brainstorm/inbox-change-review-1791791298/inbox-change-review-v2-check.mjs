import assert from 'node:assert/strict';
const html = await Bun.file(`${import.meta.dir}/content/inbox-per-entry-review-v2.html`).text();
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const elements = new Map();
let focused;
const document = {
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, { focus() { focused = id; }, setAttribute() {}, removeAttribute() {} });
    return elements.get(id);
  },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  addEventListener() {},
};
// Exercise the mockup's actual decision/navigation logic without launching a browser.
const body = script.replace(/reset\(\);\s*$/, 'render = () => {}; reset(); export const app = { reset, decide, items: () => items, selected: () => selected, select: i => {selected=i;} };');
// Load the local prototype as a module with rendering stubbed; no eval/Function.
await Bun.write(`${import.meta.dir}/inbox-change-review-v2-fixture.mjs`, body);
globalThis.document = document;
const { app } = await import('./inbox-change-review-v2-fixture.mjs');
assert.ok(html.indexOf('<label class="comment-label"') < html.indexOf('<div class="actions">'));
app.items()[0].comment = 'Keep the diff readable.';
app.decide('accept');
assert.equal(app.selected(), 1);
assert.equal(app.items()[0].decision, 'accept');
assert.equal(app.items()[0].comment, 'Keep the diff readable.');
app.decide('reject');
assert.equal(app.selected(), 2);
app.decide('refine');
assert.equal(app.selected(), 2);
assert.equal(focused, 'comment');
app.items()[2].comment = 'Explain the intended scroll behavior.';
app.decide('refine');
assert.equal(app.selected(), 3);
app.items()[4].status = 'planning';
app.decide('accept');
assert.equal(app.selected(), 5);
app.decide('reject');
assert.equal(app.selected(), 5);
assert.equal(focused, 'submit');
assert.equal(app.items()[4].status, 'planning');
app.select(0);
app.decide(null);
assert.equal(app.selected(), 0);
app.select(5);
app.decide('accept');
assert.equal(app.selected(), 0);
assert.equal(app.items()[1].decision, 'reject');
console.log('Passed: comment-before-actions, retained comments, action auto-advance, required Refine comment, skip staged/settled entries, wraparound, final Submit focus, clear decision stays put. No browser launched.');
