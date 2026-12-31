// Live prices from Yahoo Finance's public chart endpoint (no account, may be delayed a few minutes).
// Called from the background worker, which has host permission for this domain.

import { istDateKey } from "./market.js";

const BASE = "https://query1.finance.yahoo.com/v8/finance/chart/";
const SEARCH = "https://query1.finance.yahoo.com/v1/finance/search";
export const INDEX = "^NSEI"; // Nifty 50

// Keep only sessions before the latest bar's day, then add that day once. Yahoo sometimes leaves
// today's daily row out or empty, which would otherwise shift "previous close" back a day.
export function normaliseDaily(times, closes, volumes, lastBar) {
  const today = istDateKey(lastBar.time);
  const prior = times
    .map((t, i) => ({ day: istDateKey(t * 1000), close: closes[i], volume: volumes[i] }))
    .filter((d) => d.day < today && d.close != null);
  return {
    closes: [...prior.map((d) => d.close), lastBar.close],
    volumes: [...prior.map((d) => d.volume), 0],
  };
}

const toYahoo = (sym) => (sym.startsWith("^") || sym.endsWith(".NS") ? sym : `${sym}.NS`);

async function getJson(url, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Returns { bars, daily, barTimes, error } for one symbol.
export async function fetchSymbol(sym) {
  const ticker = toYahoo(sym);
  try {
    const [intra, daily] = await Promise.all([
      getJson(`${BASE}${encodeURIComponent(ticker)}?range=1d&interval=5m`),
      getJson(`${BASE}${encodeURIComponent(ticker)}?range=10d&interval=1d`),
    ]);
    const ir = intra?.chart?.result?.[0];
    const dr = daily?.chart?.result?.[0];
    if (!ir || !ir.timestamp || !ir.indicators?.quote?.[0]) {
      throw new Error(intra?.chart?.error?.description || "no intraday data");
    }
    const q = ir.indicators.quote[0];
    const bars = ir.timestamp.map((t, i) => ({
      time: t * 1000,
      high: q.high[i], low: q.low[i], close: q.close[i], volume: q.volume[i],
    })).filter((b) => b.close != null);
    if (bars.length === 0) throw new Error("no intraday data");
    const dq = dr?.indicators?.quote?.[0] || {};
    return {
      bars,
      daily: normaliseDaily(dr?.timestamp || [], dq.close || [], dq.volume || [], bars[bars.length - 1]),
      error: null,
    };
  } catch (e) {
    return { bars: [], daily: { closes: [], volumes: [] }, error: e.message };
  }
}

// Company name and sector. Funds have a name but no sector. Returns null if Yahoo doesn't know the symbol.
export async function fetchProfile(sym) {
  const ticker = toYahoo(sym);
  const res = await getJson(`${SEARCH}?q=${encodeURIComponent(ticker)}&quotesCount=5&newsCount=0`);
  const q = res?.quotes?.find((x) => x.symbol === ticker);
  return q ? { name: q.longname || q.shortname || "", sector: q.sector || null } : null;
}

// Two years of daily closes by Indian date, oldest first, adjusted for splits and dividends.
// Throws if the request fails.
export async function fetchHistory(sym) {
  const res = await getJson(`${BASE}${encodeURIComponent(toYahoo(sym))}?range=2y&interval=1d`);
  const r = res?.chart?.result?.[0];
  const closes = r?.indicators?.adjclose?.[0]?.adjclose || [];
  return (r?.timestamp || []).map((t, i) => [istDateKey(t * 1000), closes[i]]).filter(([, c]) => c > 0);
}

// Run fn over symbols with a small concurrency limit so we don't hammer Yahoo.
export async function mapSymbols(symbols, fn, concurrency = 4) {
  const results = {};
  let next = 0;
  async function worker() {
    while (next < symbols.length) {
      const sym = symbols[next++];
      results[sym] = await fn(sym);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, symbols.length) }, worker));
  return results;
}

export const fetchMany = (symbols) => mapSymbols(symbols, fetchSymbol);
