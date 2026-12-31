import { test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "../lib/notify.js";

const run = (o, state) => decide({ day: "d1", fall: null, stocks: [], weights: {}, ...o }, state);
const stocks = (o) => ({ stocks: Object.entries(o).map(([symbol, changePct]) => ({ symbol, changePct })), weights: Object.fromEntries(Object.keys(o).map((s) => [s, 5])) });

test("a fall notifies once at 5% and once at 10%, not on every check", () => {
  let state; const got = [];
  for (const fall of [2, 5, 5.4, 4.9, 5.1, 10, 9.8, 10.2, 12]) {
    const r = run({ fall }, state); state = r.state; got.push(r.messages.length);
  }
  assert.deepEqual(got, [0, 1, 0, 0, 0, 1, 0, 0, 0]);
});

test("a fall can notify again after a real recovery, even days later", () => {
  let { state } = run({ fall: 11 });
  ({ state } = run({ fall: 8.9, day: "d2" }, state));
  assert.equal(run({ fall: 10.5, day: "d3" }, state).messages.length, 1);
  ({ state } = run({ fall: 3 }, state));
  assert.match(run({ fall: 6 }, state).messages[0].message, /closer/);
});

test("a missing fall figure neither notifies nor resets", () => {
  const { state } = run({ fall: 11 });
  const r = run({ fall: null }, state);
  assert.deepEqual([r.messages.length, r.state.stage], [0, 2]);
});

test("each stock notifies once per direction per day", () => {
  let r = run(stocks({ A: 5.2 }));
  assert.equal(r.messages[0].title, "A +5.2% today");
  r = run(stocks({ A: 7 }), r.state); assert.equal(r.messages.length, 0);
  r = run(stocks({ A: -6 }), r.state); assert.equal(r.messages[0].title, "A −6.0% today");
  r = run(stocks({ A: 6 }), r.state); assert.equal(r.messages.length, 0);
  assert.equal(run({ ...stocks({ A: 6 }), day: "d2" }, r.state).messages.length, 1);
});

test("small moves and tiny holdings stay quiet", () => {
  assert.equal(run(stocks({ A: 4.9, B: null })).messages.length, 0);
  assert.equal(run({ stocks: [{ symbol: "T", changePct: 20 }], weights: { T: 0.9 } }).messages.length, 0);
});

test("many moves become one pop-up, with no rupee amounts", () => {
  const { messages } = run(stocks({ A: 5, B: -9, C: 6, D: 7, E: 8, F: 5.5 }));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].message, "B −9.0%, E +8.0%, D +7.0%, C +6.0% and 2 more");
  assert.doesNotMatch(JSON.stringify(messages), /₹/);
});
