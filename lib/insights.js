// Insight rules: describe what the market is doing now, from fixed rules.
// These are descriptions, not buy or sell advice, and they cannot predict the next move.

export const BIG_MOVE_PCT = 3.0;       // |change today| at or above this is flagged
export const VOLUME_SPIKE_RATIO = 1.5; // today's volume so far vs a normal full day
export const RECENT_BARS = 6;          // 6 five-minute bars = last 30 minutes
export const FULL_SESSION_BARS = 75;   // NSE 9:15-15:30 in 5-minute bars
export const STALE_MINUTES = 15;       // latest bar older than this during market hours = stale

const pct = (a, b) => (b ? ((a - b) / b) * 100 : null);

export function previousClose(dailyCloses) {
  const c = dailyCloses.filter((x) => x != null);
  return c.length >= 2 ? c[c.length - 2] : null; // last full session before today
}

export function averageDailyVolume(dailyVolumes) {
  let v = dailyVolumes.filter((x) => x != null);
  if (v.length > 1) v = v.slice(0, -1); // drop today's partial day
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

// Labels are chosen so a stock never reads "falling" while it is rising over the last 30 minutes.
export function trendLabel(change, recent) {
  if (change == null) return "unknown";
  if (change >= BIG_MOVE_PCT) return recent != null && recent < 0 ? "rise, pulling back" : "strong rise";
  if (change <= -BIG_MOVE_PCT) return recent != null && recent > 0 ? "fall, bouncing" : "strong fall";
  if (change > 0.3) return recent != null && recent < 0 ? "rising, slipping" : "rising";
  if (change < -0.3) return recent != null && recent > 0 ? "falling, recovering" : "falling";
  return "flat";
}

/**
 * bars: [{ high, low, close, volume }] for today, oldest first, with close present.
 * daily: { closes: [], volumes: [] } for the last ~10 sessions.
 */
export function buildInsight({ symbol, bars, daily, indexChange = null, holding = null }) {
  const out = {
    symbol, last: null, prevClose: null, changePct: null, vsNiftyPct: null,
    dayHigh: null, dayLow: null, positionInRange: null, recent30mPct: null,
    volumeRatio: null, heldQty: 0, heldValueChange: null, trend: "unknown",
    flags: [], error: null,
  };
  const valid = (bars || []).filter((b) => b && b.close != null);
  if (valid.length === 0) {
    out.error = "no intraday data";
    return out;
  }

  const last = valid[valid.length - 1].close;
  const prev = previousClose(daily?.closes || []);
  const change = prev ? pct(last, prev) : null;
  const high = Math.max(...valid.map((b) => b.high ?? b.close));
  const low = Math.min(...valid.map((b) => b.low ?? b.close));
  const range = high - low;
  const pos = range > 0 ? ((last - low) / range) * 100 : null;
  const recent = valid.length > RECENT_BARS
    ? pct(last, valid[valid.length - 1 - RECENT_BARS].close)
    : null;

  const todayVol = valid.reduce((s, b) => s + (b.volume || 0), 0);
  const avgVol = averageDailyVolume(daily?.volumes || []);
  let volRatio = null;
  if (avgVol) {
    const expected = avgVol * Math.min(valid.length, FULL_SESSION_BARS) / FULL_SESSION_BARS;
    volRatio = expected ? todayVol / expected : null;
  }

  const vsNifty = change != null && indexChange != null ? change - indexChange : null;

  Object.assign(out, {
    last: round(last, 2), prevClose: prev != null ? round(prev, 2) : null,
    changePct: change != null ? round(change, 2) : null,
    vsNiftyPct: vsNifty != null ? round(vsNifty, 2) : null,
    dayHigh: round(high, 2), dayLow: round(low, 2),
    positionInRange: pos != null ? round(pos, 1) : null,
    recent30mPct: recent != null ? round(recent, 2) : null,
    volumeRatio: volRatio != null ? round(volRatio, 2) : null,
    trend: trendLabel(change, recent),
  });

  if (holding && prev) {
    out.heldQty = holding.quantity;
    out.heldValueChange = round((last - prev) * holding.quantity, 2);
  }

  if (change != null && Math.abs(change) >= BIG_MOVE_PCT) {
    out.flags.push(`${signed(change)}% today`);
  }
  if (volRatio != null && volRatio >= VOLUME_SPIKE_RATIO) {
    out.flags.push(`volume ${volRatio.toFixed(1)}x normal`);
  }
  if (recent != null && Math.abs(recent) >= 1.0) {
    out.flags.push(`${signed(recent)}% in 30 min`);
  }
  // Fixed: only warn "still falling" when the last 30 minutes are also down.
  if (pos != null && change != null && change < 0 && pos <= 10 && (recent == null || recent < 0)) {
    out.flags.push("near day's low, still falling");
  }
  // Fixed: only warn "near high" when the last 30 minutes are also up.
  if (pos != null && change != null && change > 0 && pos >= 90 && (recent == null || recent > 0)) {
    out.flags.push("near day's high");
  }
  // A big move already says this, so only add it when the day's move alone looks ordinary.
  if (vsNifty != null && Math.abs(vsNifty) >= 2.0 && Math.abs(change) < BIG_MOVE_PCT) {
    out.flags.push(`${Math.abs(vsNifty).toFixed(1)} points ${vsNifty > 0 ? "ahead of" : "behind"} Nifty`);
  }
  return out;
}

export function marketSummary(indexChange, insights) {
  const valid = insights.filter((i) => i.changePct != null);
  if (valid.length === 0) return "No live data yet.";
  const up = valid.filter((i) => i.changePct > 0).length;
  const down = valid.filter((i) => i.changePct < 0).length;
  const mood = up > down * 1.5 ? "mostly up" : down > up * 1.5 ? "mostly down" : "mixed";
  const idx = indexChange != null ? `Nifty ${signed(indexChange)}%` : "Nifty unavailable";
  return `${idx}. Your stocks are ${mood} (${up} up, ${down} down).`;
}

function round(v, d) {
  const f = 10 ** d;
  return Math.round(v * f) / f;
}

function signed(v) {
  return (v >= 0 ? "+" : "") + v.toFixed(1);
}
