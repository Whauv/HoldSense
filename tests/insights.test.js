import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInsight, trendLabel, previousClose, averageDailyVolume, marketSummary } from "../lib/insights.js";
import { marketStatus } from "../lib/market.js";
import { normaliseDaily } from "../lib/yahoo.js";

const bar = (close, extra = {}) => ({ high: close, low: close, close, volume: 13000, ...extra });
const daily = (prev, vol = 1_000_000) => ({ closes: Array(9).fill(100).concat([prev]), volumes: Array(10).fill(vol) });

test("change and relative strength vs Nifty", () => {
  const i = buildInsight({ symbol: "X", bars: [bar(101), bar(104)], daily: daily(100), indexChange: 1 });
  assert.equal(i.last, 104);
  assert.equal(i.changePct, 4);
  assert.equal(i.vsNiftyPct, 3);
  assert.ok(i.flags.includes("big move today (+4.0%)"));
});

test("holding value change uses prev close", () => {
  const i = buildInsight({ symbol: "X", bars: [bar(100), bar(102)], daily: daily(100), holding: { quantity: 10, avgPrice: 90 } });
  assert.equal(i.heldValueChange, 20);
});

test("no bars gives an error, not a crash", () => {
  const i = buildInsight({ symbol: "X", bars: [], daily: daily(100) });
  assert.equal(i.error, "no intraday data");
  assert.equal(i.changePct, null);
});

test("ALERT FIX: a stock rising over 30 min near its low is NOT called 'still falling'", () => {
  // Fell 9.6% early, then rose over the last 30 minutes (the case that was wrong before).
  const closes = [95, 90, 90, 90, 90, 90, 90, 90.4];
  const i = buildInsight({ symbol: "R", bars: closes.map((c) => bar(c, { high: 99 })), daily: daily(100) });
  assert.ok(i.recent30mPct > 0);
  assert.ok(!i.flags.some((f) => f.includes("still falling")), JSON.stringify(i.flags));
  assert.equal(i.trend, "fall, bouncing");
});

test("ALERT FIX: a stock falling over 30 min near its low IS flagged", () => {
  const closes = [100, 96, 95, 94, 93, 92, 91, 90];
  const i = buildInsight({ symbol: "F", bars: closes.map((c) => bar(c, { high: 100 })), daily: daily(100) });
  assert.ok(i.recent30mPct < 0);
  assert.ok(i.flags.some((f) => f.includes("still falling")), JSON.stringify(i.flags));
});

test("big drop that is bouncing is labelled honestly, not 'flat'", () => {
  const closes = [100, 94, 94, 94, 94, 94, 94, 94.2];
  const i = buildInsight({ symbol: "B", bars: closes.map((c) => bar(c)), daily: daily(100) });
  assert.equal(i.trend, "fall, bouncing");
});

test("trend labels", () => {
  assert.equal(trendLabel(5, -1), "rise, pulling back");
  assert.equal(trendLabel(5, 1), "strong rise");
  assert.equal(trendLabel(-5, -1), "strong fall");
  assert.equal(trendLabel(0, 0), "flat");
  assert.equal(trendLabel(null, 1), "unknown");
});

test("volume spike flagged", () => {
  const bars = Array(75).fill(0).map(() => bar(100, { volume: 60_000 }));
  const i = buildInsight({ symbol: "V", bars, daily: daily(100) });
  assert.ok(i.volumeRatio > 1.5);
  assert.ok(i.flags.some((f) => f.startsWith("volume")));
});

test("range position and helpers", () => {
  assert.equal(previousClose([1, 2, 3]), 2);
  assert.equal(previousClose([5]), null);
  assert.equal(averageDailyVolume([1, 2, 3]), 1.5); // today dropped
  const i = buildInsight({ symbol: "P", bars: [{ high: 111, low: 104, close: 110 }], daily: daily(100) });
  assert.equal(i.positionInRange, Math.round(((110 - 104) / (111 - 104)) * 1000) / 10);
});

test("summary wording", () => {
  const ins = [{ changePct: 1 }, { changePct: 2 }];
  assert.match(marketSummary(0.5, ins), /mostly up/);
  assert.match(marketSummary(null, []), /No live data/);
});

test("market status by IST time", () => {
  // 2026-12-28 is a Monday. 11:00 IST = 05:30 UTC.
  assert.equal(marketStatus(new Date("2026-12-28T05:30:00Z")), "open");
  // 16:00 IST = 10:30 UTC
  assert.equal(marketStatus(new Date("2026-12-28T10:30:00Z")), "closed");
  // Saturday 2026-12-26 11:00 IST
  assert.equal(marketStatus(new Date("2026-12-26T05:30:00Z")), "closed (weekend)");
});

test("previous close is right whether today's daily row is present, empty or missing", () => {
  const t = (d) => Date.parse(`2026-12-${d}T03:45:00Z`) / 1000;
  const lastBar = { time: Date.parse("2026-12-29T09:00:00Z"), close: 120 };
  const prev = (days, closes) => previousClose(normaliseDaily(days.map(t), closes, closes.map(() => 5), lastBar).closes);
  assert.equal(prev([24, 28, 29], [100, 110, 119]), 110);
  assert.equal(prev([24, 28, 29], [100, 110, null]), 110);
  assert.equal(prev([24, 28], [100, 110]), 110);
});
