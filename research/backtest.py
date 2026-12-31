"""Test simple buy/sell rules after costs and tax. Usage: python research/backtest.py <cache folder> [--quick]

Pass mark, fixed before any result was seen:
  1. beats a Nifty index fund, after costs and tax, in BOTH periods; and
  2. beats buying and holding the same stocks in the later period.
Signals use closing prices at the end of each week. Trades happen at the NEXT day's close.
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

COST = 0.0025            # per side: brokerage, STT, stamp duty, exchange fees and slippage
STCG, LTCG = 0.20, 0.125  # today's rates, applied throughout; yearly exemption ignored for every strategy
CASH = 0.04              # yearly return on uninvested cash
PERIODS = {"2012-2018": ("2012-01-01", "2018-12-31"), "2019-2026": ("2019-01-01", "2026-12-31")}
# Shareholders received shares in the split-off company, so the price drop was not a loss.
DEMERGERS = {"VEDL": "2026-04-30", "TMPV": "2025-10-14", "ADANIENT": "2015-06-03"}


def load(cache):
    px = pd.read_pickle(Path(cache) / "prices.pkl")
    px.loc["2019-12-19":"2019-12-20", "NIFTYBEES"] *= 10  # Yahoo mis-scaled two days around the unit split
    for s, d in DEMERGERS.items():
        i = px.index.get_loc(pd.Timestamp(d))
        px.iloc[:i, px.columns.get_loc(s)] *= px[s].iloc[i] / px[s].iloc[i - 1]
    px = px.ffill()
    return px.drop(columns=["NIFTYBEES", "^NSEI"]), px["NIFTYBEES"]


def simulate(px, decide, start, end, slots, cost=COST):
    """decide(day_index, held set) -> (set to sell, ordered list to buy)."""
    P = px.to_numpy(); idx = px.index
    a, b = idx.searchsorted(pd.Timestamp(start)), idx.searchsorted(pd.Timestamp(end), "right") - 1
    week = idx.isocalendar().week.to_numpy()
    cash, pos, nav, trades = 1.0, {}, [], 0       # pos: column -> [shares, cost basis, day bought]
    gains = {"st": 0.0, "lt": 0.0}; pending = None; daily = (1 + CASH) ** (1 / 250)

    def sell(j, t):
        nonlocal cash, trades
        sh, basis, t0 = pos.pop(j); got = sh * P[t, j] * (1 - cost)
        gains["st" if (idx[t] - idx[t0]).days <= 365 else "lt"] += got - basis
        cash += got; trades += 1

    def settle():
        """Pay tax on net gains; short-term losses may offset long-term gains; losses carry forward."""
        nonlocal cash
        st, lt = gains["st"], gains["lt"]
        if st < 0 < lt: used = min(-st, lt); st += used; lt -= used
        cash -= max(st, 0) * STCG + max(lt, 0) * LTCG
        gains["st"], gains["lt"] = min(st, 0), min(lt, 0)

    # Decide on the last close before the start, so every strategy is invested from day one.
    pending = decide(a - 1, set())
    for t in range(a, b + 1):
        cash *= daily
        if pending:
            out, buy = pending
            for j in out: sell(j, t)
            value = cash + sum(p[0] * P[t, j] for j, p in pos.items())
            for j in buy[: slots - len(pos)]:
                spend = min(value / slots, cash)
                if spend < value / slots * 0.2 or not P[t, j] > 0: continue
                pos[j] = [spend * (1 - cost) / P[t, j], spend, t]; cash -= spend; trades += 1
            pending = None
        if idx[t].month == 4 and idx[t - 1].month == 3: settle()
        nav.append(cash + sum(p[0] * P[t, j] for j, p in pos.items()))
        if t < b and week[t] != week[t + 1]: pending = decide(t, set(pos))
    for j in list(pos): sell(j, b)
    settle(); nav[-1] = cash
    nav = pd.Series(nav, idx[a:b + 1]); yrs = (nav.index[-1] - nav.index[0]).days / 365.25
    return {"cagr": (nav.iloc[-1] ** (1 / yrs) - 1) * 100, "dd": (nav / nav.cummax() - 1).min() * 100,
            "trades": trades / yrs, "nav": nav}


# --- rules -----------------------------------------------------------------------------------------
def hold_all(px):
    ok = px.notna().to_numpy(); first = []
    def decide(t, held):
        if first: return None
        first.append(1); return set(), list(np.flatnonzero(ok[t]))
    return decide


def trend(px, days=200):
    """Hold a stock while it is above its long average; exit when it falls below."""
    above = (px > px.rolling(days).mean()).to_numpy()
    return lambda t, held: ({j for j in held if not above[t, j]}, [j for j in np.flatnonzero(above[t]) if j not in held])


def ranked(px, score, slots, market=None, ascending=False):
    """Hold the best-ranked stocks; sell once a stock drops out of the top 2 x slots."""
    S = (score if not ascending else -score).to_numpy()
    def decide(t, held):
        order = [j for j in np.argsort(-np.nan_to_num(S[t], nan=-1e9)) if S[t, j] == S[t, j]]
        keep = set(order[: 2 * slots])
        buy = [] if market is not None and not market[t] else [j for j in order[:slots] if j not in held]
        return {j for j in held if j not in keep}, buy
    return decide


def trailing_stop(px, drop=0.20, days=200):
    """Buy above the long average; sell after a fall of `drop` from the highest close since buying."""
    P = px.to_numpy(); above = (px > px.rolling(days).mean()).to_numpy(); peak = {}
    def decide(t, held):
        out = set()
        for j in held:
            peak[j] = max(peak.get(j, 0), np.nanmax(P[max(t - 5, 0): t + 1, j]))
            if P[t, j] < peak[j] * (1 - drop): out.add(j)
        for j in set(peak) - (held - out): del peak[j]
        return out, [j for j in np.flatnonzero(above[t]) if j not in held]
    return decide


def main(cache):
    px, fund = load(cache); n = px.shape[1]; F = fund.to_frame()
    mkt = (fund > fund.rolling(200).mean()).to_numpy()
    mom = lambda look: px.shift(21) / px.shift(look) - 1
    rules = {
        "Nifty index fund": (F, lambda: hold_all(F), 1),
        "Hold the same stocks": (px, lambda: hold_all(px), n),
        "Trend: exit below 200-day average": (px, lambda: trend(px), n),
        "Trailing stop: exit 20% below peak": (px, lambda: trailing_stop(px), n),
        "Momentum: 20 strongest over 12 months": (px, lambda: ranked(px, mom(252), 20), 20),
        "Momentum, no buying in falling markets": (px, lambda: ranked(px, mom(252), 20, mkt), 20),
        "Buy the dip: 20 weakest over 6 months": (px, lambda: ranked(px, px / px.shift(126) - 1, 20, ascending=True), 20),
    }
    res = {}
    print(f"{'':42}" + "".join(f"{p:>30}" for p in PERIODS) + f"\n{'after costs and tax':42}" + f"{'yearly  worst fall trades/yr':>30}" * 2)
    for name, (data, make, slots) in rules.items():
        res[name] = {p: simulate(data, make(), *d, slots) for p, d in PERIODS.items()}
        print(f"{name:42}" + "".join(f"{r['cagr']:>12.1f}%{r['dd']:>9.0f}%{r['trades']:>8.0f}" for r in res[name].values()))
    early, late = PERIODS; f, h = res["Nifty index fund"], res["Hold the same stocks"]
    print()
    for name in list(rules)[2:]:
        r = res[name]
        a, b, c = r[early]["cagr"] > f[early]["cagr"], r[late]["cagr"] > f[late]["cagr"], r[late]["cagr"] > h[late]["cagr"]
        print(f"{'PASS' if a and b and c else 'FAIL'}  {name}: beats fund early={a} late={b}, beats holding late={c}")
    if "--quick" in sys.argv: return
    print("\nMomentum settings (yearly return early / late)")
    for look in (126, 189, 252):
        print(f"  {look // 21:>2} months:", "  ".join(f"{k} stocks {x[0]:.1f}/{x[1]:.1f}" for k in (10, 20, 30)
              for x in [[simulate(px, ranked(px, mom(look), k), *d, k)["cagr"] for d in PERIODS.values()]]))
    print("Trend settings:", "  ".join(f"{k}d {x[0]:.1f}/{x[1]:.1f}" for k in (100, 150, 250)
          for x in [[simulate(px, trend(px, k), *d, n)["cagr"] for d in PERIODS.values()]]))
    print("Momentum at double costs:", "/".join(f"{simulate(px, ranked(px, mom(252), 20), *d, 20, COST * 2)['cagr']:.1f}" for d in PERIODS.values()))
    y = pd.DataFrame({k: res[k][p]["nav"].resample("YE").last().pipe(lambda s: s / s.shift().fillna(1) - 1) for k in
         ("Nifty index fund", "Hold the same stocks", "Momentum: 20 strongest over 12 months") for p in [late]}) * 100
    y.index = y.index.year; y.columns = ["fund", "hold", "momentum"]; print("\nYear by year\n", y.round(1).to_string())


if __name__ == "__main__":
    main(sys.argv[1])
