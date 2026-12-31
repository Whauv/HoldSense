// How far the portfolio is below its peak, measured by performance rather than rupee value.
//
// An index starts at 100 and moves only with the prices of what you hold. Buying, selling or adding
// money changes what is held from then on, but never moves the index, so a sale can't look like a loss.
//
// state: { since, date, index, peak, peakDate, values, skipped }
//   date   = last finished trading day included        values  = rupees held in each stock at that close
//   series = { SYM: { "2026-12-30": adjusted close } }

export const LIMIT_PCT = 10;
export const EARLY_PCT = 5;
export const SPLIT_DROP = 0.35; // a one-day fall this large may be a demerger, so it is left out and disclosed
const MIN_COVERAGE = 0.9;       // don't update from prices for only part of the portfolio...
const GIVE_UP_DAYS = 7;         // ...unless they stay missing: a merged or delisted stock never comes back

const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

// Finished trading days: before today, with a price for at least half the stocks.
export function sessions(series, today) {
  const count = {};
  const all = Object.values(series);
  for (const s of all) for (const d of Object.keys(s)) if (d < today) count[d] = (count[d] || 0) + 1;
  return Object.keys(count).filter((d) => count[d] >= all.length / 2).sort();
}

// Latest close on or before a day, no more than 10 days old.
export function closeOn(prices, day) {
  for (let t = Date.parse(day), i = 0; i <= 10; i++) {
    const p = prices?.[new Date(t - i * 86_400_000).toISOString().slice(0, 10)];
    if (p > 0) return p;
  }
  return null;
}

export function start(date, values) {
  return { since: date, date, index: 100, peak: 100, peakDate: date, values, skipped: [] };
}

// Bring the index up to the last finished day, one day at a time so a peak in between isn't missed.
// Returns { state, stuck }. stuck means too many prices are missing to update honestly.
export function replay(state, series, today) {
  const total = sum(state.values);
  const base = {};
  for (const s of Object.keys(state.values)) base[s] = closeOn(series[s], state.date);
  const held = Object.keys(state.values).filter((s) => base[s]);
  const covered = held.reduce((a, s) => a + state.values[s], 0);
  const waited = (Date.parse(today) - Date.parse(state.date)) / 86_400_000;
  if (total && covered < total * MIN_COVERAGE && (waited <= GIVE_UP_DAYS || !held.length)) return { state, stuck: true };

  const next = { ...state, skipped: [...state.skipped] };
  for (const s of Object.keys(state.values)) if (!base[s]) next.skipped.push({ symbol: s, day: state.date });
  const growth = Object.fromEntries(held.map((s) => [s, 1]));
  const prev = { ...base };
  for (const day of sessions(series, today).filter((d) => d > state.date)) {
    for (const s of held) {
      const p = series[s][day];
      if (!(p > 0)) continue;
      const r = p / prev[s] - 1;
      if (r <= -SPLIT_DROP) next.skipped.push({ symbol: s, day });
      else growth[s] *= 1 + r;
      prev[s] = p;
    }
    if (covered) next.index = state.index * held.reduce((a, s) => a + state.values[s] * growth[s], 0) / covered;
    if (next.index > next.peak) { next.peak = next.index; next.peakDate = day; }
    next.date = day;
  }
  return { state: next, stuck: false };
}

// Percent below the peak right now, using live prices for today's move. Never positive.
export function currentFall(state, series, last) {
  let before = 0;
  let now = 0;
  for (const [s, v] of Object.entries(state.values)) {
    const close = closeOn(series[s], state.date);
    if (!close || !(last[s] > 0)) continue;
    const r = last[s] / close;
    before += v;
    now += v * (r - 1 <= -SPLIT_DROP ? 1 : r);
  }
  if (!before || before < sum(state.values) * MIN_COVERAGE) return null;
  return Math.min(0, (state.index * now / before / state.peak - 1) * 100);
}

export function fallFinding(state, fall, formatDay = (d) => d) {
  if (fall == null) {
    return { level: "info", title: "Portfolio fall: not enough prices right now", detail: "It will update when prices load again.", items: [] };
  }
  const f = Math.round(Math.max(0, -fall) * 10) / 10;
  const skipped = state.skipped.map((s) => `${s.symbol} on ${formatDay(s.day)}`);
  const left = skipped.length ? ` Left out, because of missing prices or a possible demerger: ${skipped.join(", ")}. If that was a real loss, the fall is larger than shown.` : "";
  const about = `Peak: ${formatDay(state.peakDate)}. Tracked since ${formatDay(state.since)}. Buying and selling don't count as gains or losses.${left}`;
  if (f >= LIMIT_PCT) {
    return { level: "high", title: `Your portfolio is ${f.toFixed(1)}% below its peak`, detail: `Past your ${LIMIT_PCT}% limit. The plan at this point is to pause new purchases and review what you hold. ${about}`, items: [], fall: f };
  }
  if (f >= EARLY_PCT) {
    return { level: "medium", title: `Your portfolio is ${f.toFixed(1)}% below its peak`, detail: `Getting closer to your ${LIMIT_PCT}% limit. ${about}`, items: [], fall: f };
  }
  return { level: "ok", title: f ? `Portfolio is ${f.toFixed(1)}% below its peak, within your ${LIMIT_PCT}% limit` : "Portfolio is at its peak since tracking began", detail: about, items: [], fall: f };
}
