// Service worker: keeps your holdings (symbol, quantity, average price) and builds live insights.
// Holdings come from content.js on your Angel One page. Prices come from Yahoo.

import { buildInsight, marketSummary, STALE_MINUTES } from "./lib/insights.js";
import { fetchMany, INDEX } from "./lib/yahoo.js";
import { marketStatus, istDateKey } from "./lib/market.js";

const CACHE_MS = 60_000;
let cache = null; // { at, result }

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "HOLDINGS_EXTRACTED") {
    saveHoldings(message.payload.holdings, message.payload.note).then(() => sendResponse({ saved: true }));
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

async function getInsights(force) {
  const { holdings = [], readerNote = null } = await chrome.storage.local.get(["holdings", "readerNote"]);
  if (holdings.length === 0) {
    return { needHoldings: true, note: readerNote };
  }
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.result;

  const symbols = [...new Set(holdings.map((h) => h.symbol))];
  const byHolding = Object.fromEntries(holdings.map((h) => [h.symbol, h]));
  const market = await fetchMany([...symbols, INDEX]);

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
    warning = [warning, `Your total leaves out ${missing.join(", ")}: no price data.`].filter(Boolean).join(" ");
  }
  if (readerNote) warning = [warning, readerNote].filter(Boolean).join(" ");

  stocks.sort((a, b) => (b.changePct == null) - (a.changePct == null) || Math.abs(b.changePct || 0) - Math.abs(a.changePct || 0));
  const portfolioChange = stocks.reduce((s, x) => s + (x.heldValueChange || 0), 0);

  const result = {
    generatedAt: new Date().toISOString(),
    marketStatus: status,
    warning,
    indexChangePct: indexChange != null ? Math.round(indexChange * 100) / 100 : null,
    summary: marketSummary(indexChange, stocks),
    portfolioChangeToday: Math.round(portfolioChange * 100) / 100,
    stocks,
    alerts: stocks.flatMap((s) => (s.flags || []).map((f) => ({ symbol: s.symbol, flag: f }))),
  };
  cache = { at: Date.now(), result };
  return result;
}
