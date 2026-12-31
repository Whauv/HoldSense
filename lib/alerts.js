// One alert per stock, most important first.

import { BIG_MOVE_PCT, VOLUME_SPIKE_RATIO } from "./insights.js";

// Bigger moves, unusual volume and larger holdings rank higher. weightPct is the share of the portfolio.
export function alertScore(s, weightPct = 0) {
  const move = Math.abs(s.changePct || 0) / BIG_MOVE_PCT;
  const recent = Math.abs(s.recent30mPct || 0) >= 1 ? Math.abs(s.recent30mPct) / 2 : 0;
  const volume = (s.volumeRatio || 0) >= VOLUME_SPIKE_RATIO ? 0.5 : 0;
  return (move + recent + volume) * (1 + Math.min(weightPct, 20) / 10);
}

export function groupAlerts(stocks, weights = {}) {
  return stocks
    .filter((s) => s.flags?.length)
    .map((s) => ({
      symbol: s.symbol,
      direction: Math.sign(s.changePct || 0),
      text: s.flags.join(" · "),
      score: alertScore(s, weights[s.symbol]),
    }))
    .sort((a, b) => b.score - a.score);
}
