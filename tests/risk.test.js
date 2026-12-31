import { test } from "node:test";
import assert from "node:assert/strict";
import { assessRisk } from "../lib/risk.js";
import { groupAlerts } from "../lib/alerts.js";

const pos = (symbol, value, extra = {}) => ({ symbol, quantity: 1, avgPrice: value, last: value, profile: { name: symbol, sector: `S-${symbol}` }, ...extra });
const many = (n, each) => Array.from({ length: n }, (_, i) => pos(`F${i}`, each));
const titles = (r) => r.findings.map((f) => f.title);

test("a company above 10% is flagged, exactly 10% is not", () => {
  assert.deepEqual(titles(assessRisk([pos("BIG", 20), ...many(10, 8)])), ["BIG is 20.0% of your portfolio"]);
  assert.deepEqual(titles(assessRisk(many(10, 10))), []);
});

test("a sector above 25% is flagged and lists its stocks, largest first", () => {
  const bank = { profile: { name: "x", sector: "Banks" } };
  const r = assessRisk([pos("A", 9, bank), pos("B", 10, bank), pos("C", 8, bank), ...many(10, 7.3)]);
  assert.deepEqual(titles(r), ["Banks is 27.0% of your portfolio"]);
  assert.deepEqual(r.findings[0].items, ["B 10.0%", "A 9.0%", "C 8.0%"]);
});

test("a large ETF is reported as a fund, not as a single-company risk", () => {
  for (const name of ["Nippon India ETF Nifty 50 BeES", "Angel One Gold ETF"]) {
    const r = assessRisk([pos("FUND", 40, { profile: { name, sector: null } }), ...many(10, 6)]);
    assert.deepEqual(titles(r), ["Funds and ETFs are 40.0% of your portfolio"]);
  }
});

test("losses are measured from the buy price and grouped, worst first", () => {
  const r = assessRisk([pos("L1", 80, { avgPrice: 100 }), pos("L2", 50, { avgPrice: 100 }), pos("OK", 81, { avgPrice: 100 }), ...many(12, 80)]);
  assert.deepEqual(titles(r), ["2 holdings are 20% or more below your buy price"]);
  assert.deepEqual(r.findings[0].items, ["L2 −50%", "L1 −20%"]);
});

test("holdings without a price are left out, never counted as zero", () => {
  const r = assessRisk([pos("NOPRICE", 5, { last: null }), ...many(10, 10)]);
  assert.deepEqual(r.leftOut, ["NOPRICE"]);
  assert.equal(titles(r).length, 0);
  assert.deepEqual(assessRisk([pos("X", 5, { last: undefined })]).findings, []);
});

test("unknown sectors are disclosed", () => {
  const r = assessRisk([pos("U", 8, { profile: null }), ...many(10, 9.2)]);
  assert.deepEqual(titles(r), ["8.0% has no known sector"]);
});

test("one alert per stock, and a larger holding ranks above the same move in a small one", () => {
  const s = (symbol, changePct, flags) => ({ symbol, changePct, flags });
  const a = groupAlerts([s("QUIET", 0.1, []), s("SMALL", 4, ["+4.0% today"]), s("LARGE", -4, ["-4.0% today", "volume 2.0x normal"])], { SMALL: 0.5, LARGE: 15 });
  assert.deepEqual(a.map((x) => x.symbol), ["LARGE", "SMALL"]);
  assert.equal(a[0].text, "-4.0% today · volume 2.0x normal");
});
