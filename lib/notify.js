// Decides which events are worth a pop-up. Pure: the caller shows the messages and saves the state.
// Messages carry names and percentages only, never rupee amounts, because they can show on a lock screen.

import { EARLY_PCT, LIMIT_PCT } from "./drawdown.js";

export const MOVE_PCT = 5;    // a holding's move today
export const MIN_WEIGHT = 1;  // ignore holdings below this share of the portfolio
const REARM = 1;              // the fall must ease by this much before the same level can notify again
const MAX_NAMES = 4;

const stageOf = (fall) => (fall >= LIMIT_PCT ? 2 : fall >= EARLY_PCT ? 1 : 0);
const signed = (v) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}%`;

/**
 * input: { day, fall, stocks: [{ symbol, changePct }], weights }   fall is percent below peak, or null
 * state: { day, moved: { SYM: 1 | -1 | 2 }, stage }               2 = already notified both ways today
 */
export function decide({ day, fall, stocks, weights }, state = {}) {
  const messages = [];
  let stage = state.stage || 0;
  if (fall != null) {
    const now = stageOf(fall);
    if (now > stage) {
      stage = now;
      messages.push({
        id: "fall",
        title: `Your portfolio is ${fall.toFixed(1)}% below its peak`,
        message: now === 2 ? `Past your ${LIMIT_PCT}% limit. Consider pausing new purchases and reviewing what you hold.` : `Getting closer to your ${LIMIT_PCT}% limit.`,
      });
    } else if (now < stage && fall < (stage === 2 ? LIMIT_PCT : EARLY_PCT) - REARM) stage = now;
  }

  const moved = state.day === day ? { ...state.moved } : {};
  const fresh = stocks
    .filter((s) => Math.abs(s.changePct || 0) >= MOVE_PCT && (weights[s.symbol] || 0) >= MIN_WEIGHT)
    .filter((s) => moved[s.symbol] !== 2 && moved[s.symbol] !== Math.sign(s.changePct))
    .sort((a, b) => Math.abs(b.changePct) * weights[b.symbol] - Math.abs(a.changePct) * weights[a.symbol]);
  for (const s of fresh) moved[s.symbol] = moved[s.symbol] ? 2 : Math.sign(s.changePct);
  if (fresh.length === 1) {
    messages.push({ id: "moves", title: `${fresh[0].symbol} ${signed(fresh[0].changePct)} today`, message: `It is ${weights[fresh[0].symbol].toFixed(1)}% of your portfolio.` });
  } else if (fresh.length) {
    const more = fresh.length - MAX_NAMES;
    messages.push({
      id: "moves",
      title: `${fresh.length} of your stocks moved sharply today`,
      message: fresh.slice(0, MAX_NAMES).map((s) => `${s.symbol} ${signed(s.changePct)}`).join(", ") + (more > 0 ? ` and ${more} more` : ""),
    });
  }
  return { messages, state: { day, moved, stage } };
}
