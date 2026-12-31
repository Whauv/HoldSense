import { test } from "node:test";
import assert from "node:assert/strict";
import { start, replay, currentFall, fallFinding, sessions } from "../lib/drawdown.js";

const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07"];
const ser = (...p) => Object.fromEntries(p.map((v, i) => [days[i], v]).filter(([, v]) => v != null));
const TODAY = "2026-12-08";
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("missed days are replayed, so a peak in between counts", () => {
  const series = { A: ser(100, 120, 130, 110, 104) };
  const { state } = replay(start(days[0], { A: 1000 }), series, TODAY);
  near(state.peak, 130); assert.equal(state.peakDate, days[2]); near(state.index, 104);
  near(currentFall(state, series, { A: 104 }), -20);
});

test("selling half the portfolio is not a fall, and adding money doesn't hide one", () => {
  const series = { A: ser(100, 90), B: ser(100, 90) };
  const { state } = replay(start(days[0], { A: 1000, B: 1000 }), series, days[2]);
  const last = { A: 90, B: 90 };
  near(currentFall(state, series, last), -10);
  near(currentFall({ ...state, values: { A: 900 } }, series, last), -10);
  near(currentFall({ ...state, values: { A: 90000, B: 900 } }, series, last), -10);
});

test("larger holdings count for more", () => {
  const series = { BIG: ser(100, 80), SMALL: ser(100, 100) };
  near(replay(start(days[0], { BIG: 900, SMALL: 100 }), series, days[2]).state.index, 82);
});

test("replaying twice changes nothing, and today's unfinished day is excluded", () => {
  const series = { A: ser(100, 90, 50) };
  const once = replay(start(days[0], { A: 1 }), series, days[2]).state;
  assert.equal(once.date, days[1]);
  assert.deepEqual(replay(once, series, days[2]).state, once);
  assert.deepEqual(sessions(series, days[1]), [days[0]]);
});

test("a possible demerger is left out and disclosed, in history and live", () => {
  const series = { A: ser(100, 35, 35), B: ser(100, 100, 100) };
  const { state } = replay(start(days[0], { A: 500, B: 500 }), series, TODAY);
  near(state.index, 100);
  assert.match(fallFinding(state, 0).detail, /A on 2026-12-02.*fall is larger/);
  near(currentFall(start(days[0], { A: 500, B: 500 }), series, { A: 35, B: 100 }), 0);
});

test("missing prices pause the update instead of inventing a fall", () => {
  const s = start(days[0], { A: 500, B: 500 });
  const r = replay(s, { A: ser(100, 50) }, TODAY);
  assert.equal(r.stuck, true); assert.equal(r.state, s);
  assert.equal(currentFall(s, { A: ser(100), B: ser(100) }, { A: 50 }), null);
  // One missing day for one stock keeps its last price.
  near(replay(s, { A: ser(100, null, 110), B: ser(100, 100, 100) }, TODAY).state.index, 105);
});

test("warning levels at 5% and 10%", () => {
  const s = start(days[0], { A: 1 });
  assert.deepEqual([0, -4.9, -5, -9.94, -9.96, -25].map((f) => fallFinding(s, f).level), ["ok", "ok", "medium", "medium", "high", "high"]);
  assert.equal(fallFinding(s, null).level, "info");
});

test("a stock that stops trading doesn't freeze the warning, and is disclosed", () => {
  const s = start(days[0], { GONE: 500, B: 500 });
  const series = { B: ser(100, 90, 90, 90, 90) };
  assert.equal(replay(s, series, "2026-12-08").stuck, true);
  const r = replay(s, series, "2026-12-09");
  assert.equal(r.stuck, false); near(r.state.index, 90);
  assert.match(fallFinding(r.state, 0).detail, /GONE/);
});
