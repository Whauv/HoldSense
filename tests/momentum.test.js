import { test } from "node:test";
import assert from "node:assert/strict";
import { momentumScore, rankMomentum, addRecord, scorecard, LOOKBACK } from "../lib/momentum.js";

const DAY = 86_400_000;
const item = (symbol, score, extra = {}) => ({ symbol, score, ...extra });

test("score covers 12 months and leaves out the latest month", () => {
  const c = Array(LOOKBACK + 1).fill(100);
  c[LOOKBACK - 21] = 150;              // one month ago
  c[LOOKBACK] = 999;                   // today must not matter
  assert.equal(momentumScore(c).score, 50);
});

test("new listings and possible demergers are not scored", () => {
  assert.match(momentumScore(Array(LOOKBACK).fill(100)).reason, /less than a year/);
  const c = Array(LOOKBACK + 1).fill(100).fill(35, 100);
  assert.match(momentumScore(c).reason, /demerger/);
  // A fall before the 12-month window is irrelevant.
  assert.equal(momentumScore([500, ...Array(LOOKBACK + 1).fill(100)]).score, 0);
});

test("companies split into thirds, funds left out", () => {
  const r = rankMomentum([...[5, 60, -10, 30, 20, -40, 0].map((s, i) => item(`C${i}`, s)), item("GOLD", 90, { fund: true })]);
  const names = (g) => r.groups[g].map((x) => x.symbol);
  assert.deepEqual([names("Strong"), names("Middle"), names("Weak")], [["C1", "C3"], ["C4", "C0", "C6"], ["C2", "C5"]]);
  assert.deepEqual(r.unranked, [{ symbol: "GOLD", reason: "fund or ETF" }]);
});

test("too few companies are not ranked", () => {
  const r = rankMomentum([item("A", 1), item("B", 2)]);
  assert.equal(r.groups.Strong.length, 0);
  assert.equal(r.unranked.length, 2);
});

test("records are saved weekly, not on every refresh", () => {
  const rec = (d) => ({ at: d * DAY, groups: { A: "Strong" }, prices: { A: 1 } });
  let h = [];
  for (const d of [0, 1, 6, 7, 13, 14]) h = addRecord(h, rec(d));
  assert.deepEqual(h.map((r) => r.at / DAY), [0, 7, 14]);
  assert.equal(addRecord([], { at: 0, groups: {}, prices: {} }).length, 0);
});

test("scorecard compares the following 4 weeks and ignores long gaps", () => {
  const rec = (d, a, b) => ({ at: d * DAY, groups: { A: "Strong", B: "Weak" }, prices: { A: a, B: b } });
  assert.equal(scorecard([rec(0, 100, 100), rec(7, 105, 100)]).periods, 0);
  const s = scorecard([rec(0, 100, 100), rec(28, 110, 95)]);
  assert.deepEqual([s.periods, Math.round(s.strong), Math.round(s.weak)], [1, 10, -5]);
  assert.equal(scorecard([rec(0, 100, 100), rec(200, 300, 95)]).periods, 0);
});
