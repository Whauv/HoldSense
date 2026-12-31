// Service worker: keeps your holdings (symbol, quantity, average price) and builds live insights.
// Holdings come from content.js on your Angel One page. Prices come from Yahoo.

import { buildInsight, marketSummary, STALE_MINUTES } from "./lib/insights.js";
import { fetchMany, fetchProfile, fetchHistory, mapSymbols, INDEX } from "./lib/yahoo.js";
import { groupAlerts } from "./lib/alerts.js";
import { assessRisk, isFund } from "./lib/risk.js";
import { start, replay, sessions, closeOn, currentFall, fallFinding } from "./lib/drawdown.js";
import { decide } from "./lib/notify.js";
import { momentumScore, rankMomentum, addRecord, scorecard } from "./lib/momentum.js";
import { marketStatus, istDateKey } from "./lib/market.js";

const CACHE_MS = 60_000;
const DAY_MS = 86_400_000;
const KEEP_DAYS = 260; // trading days of closes kept, enough to catch up after a long break
const CHECK_MINUTES = 5;
let cache = null; // { at, result }

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "HOLDINGS_EXTRACTED") {
    saveHoldings(message.payload.holdings, message.payload.note).then(() => sendResponse({ saved: true }));
    return true;
  }
  if (message.type === "TEST_NOTIFICATION") {
    notify({ id: "test", title: "HoldSense notifications work", message: "You'll see pop-ups like this while Edge is running and the market is open." })
      .then(() => sendResponse({ ok: true }), (e) => sendResponse({ error: e.message }));
    return true;
  }
  if (message.type === "GET_INSIGHTS") {
    getInsights(!!message.force)
      .then(sendResponse)
      .catch((e) => sendResponse({ error: e.message }));
    return true;
  }
  return false;
});

// Check every few minutes, even with the panel closed. Edge has to be running.
chrome.alarms.get("check").then((a) => a || chrome.alarms.create("check", { periodInMinutes: CHECK_MINUTES }));
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "check") checkAndNotify().catch((e) => console.warn("Check failed:", e.message));
});
chrome.notifications.onClicked.addListener((id) => {
  chrome.notifications.clear(id);
  chrome.tabs.create({ url: "https://www.angelone.in/trade/" });
});

const notify = ({ id, title, message }) =>
  chrome.notifications.create(id, { type: "basic", iconUrl: chrome.runtime.getURL("icons/icon128.png"), title, message });

async function checkAndNotify() {
  if (marketStatus() !== "open") return;
  const { notifyOn = true, notifyState } = await chrome.storage.local.get(["notifyOn", "notifyState"]);
  if (!notifyOn) return;
  const d = await getInsights(false);
  if (!d.fresh) return; // no holdings yet, a holiday, or old prices
  const { messages, state } = decide({ day: istDateKey(Date.now()), fall: d.fall, stocks: d.stocks, weights: d.weights }, notifyState);
  for (const m of messages) {
    await chrome.notifications.clear(m.id); // so a repeat shows as a new pop-up
    await notify(m);
  }
  await chrome.storage.local.set({ notifyState: state });
}

async function saveHoldings(holdings, note = null) {
  await chrome.storage.local.set({ readerNote: note });
  cache = null;
  const clean = (holdings || []).filter((h) => h.symbol && h.quantity > 0 && h.avgPrice > 0);
  const { holdings: prev } = await chrome.storage.local.get("holdings");
  if (clean.length === 0) return; // keep the last good read
  if (JSON.stringify(prev) === JSON.stringify(clean)) return; // no change, skip the write
  await chrome.storage.local.set({ holdings: clean, holdingsUpdatedAt: Date.now() });
  cache = null;
}

// Names and sectors rarely change: keep them 30 days, and retry unknown symbols after a day.
// A failed lookup isn't saved, so it is tried again on the next refresh.
async function getProfiles(symbols) {
  const { profiles = {} } = await chrome.storage.local.get("profiles");
  const fresh = (p) => p && Date.now() - p.at < (p.data ? 30 * DAY_MS : DAY_MS);
  const needed = symbols.filter((s) => !fresh(profiles[s]));
  if (needed.length) {
    await mapSymbols(needed, async (s) => {
      try {
        profiles[s] = { at: Date.now(), data: await fetchProfile(s) };
      } catch { /* try again next refresh */ }
    });
    await chrome.storage.local.set({ profiles });
  }
  return Object.fromEntries(symbols.map((s) => [s, profiles[s]?.data || null]));
}

// A year of prices is only fetched once per stock per day. A failed request is tried again next refresh.
async function getScores(symbols, save = true) {
  const { scores: saved = {} } = await chrome.storage.local.get("scores");
  const day = istDateKey(Date.now());
  const scores = Object.fromEntries(symbols.filter((s) => saved[s]?.day === day && saved[s].recent).map((s) => [s, saved[s]]));
  const needed = symbols.filter((s) => !scores[s]);
  if (needed.length) {
    await mapSymbols(needed, async (s) => {
      try {
        const rows = await fetchHistory(s);
        scores[s] = { day, ...momentumScore(rows.map((r) => r[1])), recent: Object.fromEntries(rows.slice(-KEEP_DAYS)) };
      } catch { /* try again next refresh */ }
    });
    if (save) await chrome.storage.local.set({ scores });
  }
  return scores;
}

// Rank the holdings, and save the ranks and prices once a week so the rule can be judged later.
async function getMomentum(symbols, scores, profiles, lastBy) {
  const ranked = rankMomentum(symbols.map((s) => ({ symbol: s, fund: isFund(profiles[s]?.name), ...scores[s] })));
  const groups = {};
  for (const [g, items] of Object.entries(ranked.groups)) for (const i of items) groups[i.symbol] = g;

  const { momentumHistory = [] } = await chrome.storage.local.get("momentumHistory");
  let history = momentumHistory;
  // Don't save a week when many requests failed. A few holdings may never have a Yahoo price.
  if (symbols.filter((s) => scores[s] && lastBy[s] > 0).length >= symbols.length * 0.9) {
    history = addRecord(momentumHistory, { at: Date.now(), groups, prices: lastBy });
    if (history !== momentumHistory) await chrome.storage.local.set({ momentumHistory: history });
  }
  return { ...ranked, bySymbol: groups, scorecard: scorecard(history) };
}

// Track how far the portfolio is below its peak. See lib/drawdown.js for why trades don't affect it.
async function getFall(holdings, scores, lastBy) {
  const series = Object.fromEntries(Object.entries(scores).map(([s, v]) => [s, v.recent]));
  const today = istDateKey(Date.now());
  let { fallState: state = null } = await chrome.storage.local.get("fallState");

  // Stocks sold since the last visit still count up to the last close, so their prices are needed too.
  if (state) {
    const sold = Object.keys(state.values).filter((s) => !series[s]);
    if (sold.length) for (const [s, v] of Object.entries(await getScores(sold, false))) series[s] = v.recent;
    const oldest = Object.values(series).map((p) => Object.keys(p)[0]).filter(Boolean).sort()[0];
    if (oldest && state.date < oldest) state = null; // away for over a year: start again
  }
  const valuesAt = (day) => Object.fromEntries(holdings
    .map((h) => [h.symbol, h.quantity * closeOn(series[h.symbol], day)]).filter(([, v]) => v > 0));

  if (state) {
    const r = replay(state, series, today);
    if (r.stuck) return fallFinding(state, null);
    state = r.state;
  } else {
    if (holdings.filter((h) => series[h.symbol]).length < holdings.length * 0.9) return null;
    const day = sessions(series, today).at(-1);
    if (!day) return null;
    state = start(day, {});
  }
  state = { ...state, values: valuesAt(state.date) };
  await chrome.storage.local.set({ fallState: state });
  const show = (d) => new Date(d).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  return fallFinding(state, currentFall(state, series, lastBy), show);
}

async function getInsights(force) {
  const { holdings = [], readerNote = null } = await chrome.storage.local.get(["holdings", "readerNote"]);
  if (holdings.length === 0) {
    return { needHoldings: true, note: readerNote };
  }
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.result;

  const symbols = [...new Set(holdings.map((h) => h.symbol))];
  const byHolding = Object.fromEntries(holdings.map((h) => [h.symbol, h]));
  const [market, profiles] = await Promise.all([fetchMany([...symbols, INDEX]), getProfiles(symbols)]);

  // Nifty change today
  const idx = market[INDEX];
  let indexChange = null;
  if (idx && !idx.error && idx.bars.length) {
    const prevClose = idx.daily.closes.filter((x) => x != null).slice(-2)[0];
    const last = idx.bars[idx.bars.length - 1].close;
    indexChange = prevClose ? ((last - prevClose) / prevClose) * 100 : null;
  }

  const stocks = symbols.map((sym) => {
    const m = market[sym];
    if (!m || m.error) {
      return { symbol: sym, error: m?.error || "no data", flags: [] };
    }
    return buildInsight({
      symbol: sym,
      bars: m.bars,
      daily: m.daily,
      indexChange,
      holding: byHolding[sym],
    });
  });

  // Data freshness: the newest bar should be from today and recent during market hours.
  const newest = Math.max(0, ...Object.values(market).filter((m) => !m.error).flatMap((m) =>
    m.bars.map((b) => b.time)));
  const status = marketStatus();
  const fresh = status === "open" && istDateKey(newest) === istDateKey(Date.now()) && Date.now() - newest <= STALE_MINUTES * 60_000;
  let warning = null;
  if (newest === 0) {
    warning = "No live prices came back. Yahoo may be rate-limiting; try again shortly.";
  } else if (istDateKey(newest) !== istDateKey(Date.now())) {
    warning = "No trading data for today yet (market holiday or before the open). Every figure below is from the last session.";
  } else if (status === "open" && Date.now() - newest > STALE_MINUTES * 60_000) {
    warning = `Prices are more than ${STALE_MINUTES} minutes old.`;
  }

  const missing = stocks.filter((s) => s.heldValueChange == null).map((s) => s.symbol);
  if (newest > 0 && missing.length) {
    warning = [warning, `Your total and risk checks leave out ${missing.join(", ")}: no price data.`].filter(Boolean).join(" ");
  }
  if (readerNote) warning = [warning, readerNote].filter(Boolean).join(" ");

  stocks.sort((a, b) => (b.changePct == null) - (a.changePct == null) || Math.abs(b.changePct || 0) - Math.abs(a.changePct || 0));
  const portfolioChange = stocks.reduce((s, x) => s + (x.heldValueChange || 0), 0);

  const lastBy = Object.fromEntries(stocks.map((s) => [s.symbol, s.last]));
  const risk = assessRisk(symbols.map((s) => ({ ...byHolding[s], last: lastBy[s], profile: profiles[s] })));
  const scores = await getScores(symbols);
  const momentum = await getMomentum(symbols, scores, profiles, lastBy);
  const fall = await getFall(holdings, scores, lastBy);

  const result = {
    generatedAt: new Date().toISOString(),
    marketStatus: status,
    warning,
    indexChangePct: indexChange != null ? Math.round(indexChange * 100) / 100 : null,
    summary: marketSummary(indexChange, stocks),
    portfolioChangeToday: Math.round(portfolioChange * 100) / 100,
    stocks,
    alerts: groupAlerts(stocks, risk.weights),
    risks: fall ? [fall, ...risk.findings] : risk.findings,
    momentum,
    fresh,
    fall: fall?.fall ?? null,
    weights: risk.weights,
  };
  cache = { at: Date.now(), result };
  return result;
}
