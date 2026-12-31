// Experimental momentum rank: how each holding's past year compares with your other holdings.
// This is the rule from research/, which is not proven. It is a description, not a buy or sell signal.

export const LOOKBACK = 252; // trading days, about 12 months
export const SKIP = 21;      // leave out the latest month, as in the tested rule
export const MIN_RANKED = 6; // fewer than this can't be split into meaningful thirds
export const SPLIT_DROP = 0.35;
export const FOLLOW_DAYS = 28;

// closes: adjusted daily closes, oldest first. Returns { score } in percent, or { reason } if unusable.
export function momentumScore(closes) {
  const c = closes.filter((x) => x > 0);
  if (c.length <= LOOKBACK) return { score: null, reason: "less than a year of prices" };
  const w = c.slice(-1 - LOOKBACK);
  for (let i = 1; i < w.length; i++) {
    // A demerger looks like a crash in the price, although holders received other shares.
    if (w[i] / w[i - 1] - 1 <= -SPLIT_DROP) return { score: null, reason: "very large one-day fall, possibly a demerger" };
  }
  return { score: (w[w.length - 1 - SKIP] / w[0] - 1) * 100, reason: null };
}

// items: [{ symbol, score, reason, fund }]. Funds are left out because the rule was tested on companies only.
export function rankMomentum(items) {
  const unranked = [];
  const ok = [];
  for (const i of items) {
    if (i.fund) unranked.push({ symbol: i.symbol, reason: "fund or ETF" });
    else if (i.score == null) unranked.push({ symbol: i.symbol, reason: i.reason || "no price history" });
    else ok.push({ symbol: i.symbol, score: i.score });
  }
  ok.sort((a, b) => b.score - a.score || a.symbol.localeCompare(b.symbol));
  if (ok.length < MIN_RANKED) {
    unranked.push(...ok.map((i) => ({ symbol: i.symbol, reason: `needs at least ${MIN_RANKED} companies to compare` })));
    return { groups: { Strong: [], Middle: [], Weak: [] }, unranked };
  }
  const third = Math.round(ok.length / 3);
  return {
    groups: { Strong: ok.slice(0, third), Middle: ok.slice(third, ok.length - third), Weak: ok.slice(ok.length - third) },
    unranked,
  };
}

// Save at most one record every 7 days: { at, groups: { SYM: "Strong" }, prices: { SYM: 123.4 } }.
export function addRecord(history, record) {
  const last = history[history.length - 1];
  if (!Object.keys(record.groups).length || (last && record.at - last.at < 6.5 * 86_400_000)) return history;
  return [...history, record];
}

// How Strong and Weak holdings did over the 4 weeks after each record, averaged over all records.
export function scorecard(history) {
  const out = { records: history.length, since: history[0]?.at ?? null, periods: 0, strong: null, weak: null };
  const totals = { Strong: [], Weak: [] };
  for (const [i, from] of history.entries()) {
    const to = history.slice(i + 1).find((r) => r.at - from.at >= (FOLLOW_DAYS - 1) * 86_400_000);
    if (!to || to.at - from.at > 2 * FOLLOW_DAYS * 86_400_000) continue; // panel wasn't opened for weeks
    const avg = {};
    for (const g of ["Strong", "Weak"]) {
      const r = Object.keys(from.groups)
        .filter((s) => from.groups[s] === g && from.prices[s] > 0 && to.prices[s] > 0)
        .map((s) => (to.prices[s] / from.prices[s] - 1) * 100)
        .filter((v) => v > -SPLIT_DROP * 100);
      if (r.length) avg[g] = r.reduce((a, b) => a + b, 0) / r.length;
    }
    if (avg.Strong == null || avg.Weak == null) continue;
    out.periods += 1;
    totals.Strong.push(avg.Strong); totals.Weak.push(avg.Weak);
  }
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  if (out.periods) { out.strong = mean(totals.Strong); out.weak = mean(totals.Weak); }
  return out;
}
