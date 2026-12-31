// Portfolio risk checks from fixed limits. They describe concentration and losses; they are not advice.

export const LIMITS = {
  stockPct: 10,       // one company, share of portfolio value
  sectorPct: 25,      // one sector, share of portfolio value
  lossPct: 20,        // below your buy price
  minHoldings: 5,
  unknownPct: 5,      // mention holdings with no known sector above this share
};

// Compare the figure that is shown, so "10.0%" is never reported as above a 10% limit.
const round1 = (v) => Math.round(v * 10) / 10;

export const isFund = (name) => /\b(ETF|BeES|fund)\b/i.test(name || "");

/**
 * positions: [{ symbol, quantity, avgPrice, last, profile: { name, sector } | null }]
 * Positions without a price are left out of every percentage and listed in leftOut.
 */
export function assessRisk(positions, limits = LIMITS) {
  const priced = positions.filter((p) => p.last > 0);
  const leftOut = positions.filter((p) => !(p.last > 0)).map((p) => p.symbol);
  const total = priced.reduce((s, p) => s + p.last * p.quantity, 0);
  if (!total) return { findings: [], weights: {}, leftOut };

  const share = (p) => (p.last * p.quantity / total) * 100;
  const weights = Object.fromEntries(priced.map((p) => [p.symbol, share(p)]));
  const findings = [];
  const list = (items) => items.sort((a, b) => b.v - a.v).map((i) => i.text);

  const funds = [];
  const unknown = [];
  const sectors = {};
  for (const p of priced) {
    const w = weights[p.symbol];
    const item = { v: w, text: `${p.symbol} ${w.toFixed(1)}%` };
    if (isFund(p.profile?.name)) {
      funds.push(item);
      continue;
    }
    if (round1(w) > limits.stockPct) {
      findings.push({ level: "high", size: w, title: `${p.symbol} is ${w.toFixed(1)}% of your portfolio`, detail: `Above your ${limits.stockPct}% limit for one company.`, items: [] });
    }
    if (p.profile?.sector) (sectors[p.profile.sector] ||= []).push(item);
    else unknown.push(item);
  }

  const sum = (items) => items.reduce((s, i) => s + i.v, 0);
  for (const [sector, items] of Object.entries(sectors)) {
    const w = sum(items);
    if (round1(w) > limits.sectorPct) {
      findings.push({ level: "high", size: w, title: `${sector} is ${w.toFixed(1)}% of your portfolio`, detail: `Above your ${limits.sectorPct}% limit for one sector.`, items: list(items) });
    }
  }

  const losers = priced
    .map((p) => ({ symbol: p.symbol, v: (1 - p.last / p.avgPrice) * 100 }))
    .filter((p) => round1(p.v) >= limits.lossPct)
    .map((p) => ({ v: p.v, text: `${p.symbol} −${p.v.toFixed(0)}%` }));
  if (losers.length) {
    findings.push({ level: "medium", size: losers.length, title: `${losers.length} holding${losers.length === 1 ? " is" : "s are"} ${limits.lossPct}% or more below your buy price`, detail: "Check whether your reasons for holding still apply.", items: list(losers) });
  }
  if (positions.length < limits.minHoldings) {
    findings.push({ level: "medium", size: 0, title: `Only ${positions.length} holding${positions.length === 1 ? "" : "s"}`, detail: "Your results depend heavily on a few names.", items: [] });
  }
  if (round1(sum(unknown)) > limits.unknownPct) {
    findings.push({ level: "info", size: sum(unknown), title: `${sum(unknown).toFixed(1)}% has no known sector`, detail: "Left out of the sector check.", items: list(unknown) });
  }
  if (funds.length) {
    findings.push({ level: "info", size: sum(funds), title: `Funds and ETFs are ${sum(funds).toFixed(1)}% of your portfolio`, detail: "Not counted in the company and sector limits, because each holds many assets or tracks a commodity.", items: list(funds) });
  }

  const order = { high: 0, medium: 1, info: 2 };
  findings.sort((a, b) => order[a.level] - order[b.level] || b.size - a.size);
  return { findings, weights, leftOut };
}
