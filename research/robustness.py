"""Try to break the momentum result. Usage: python research/robustness.py <cache folder>"""
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from backtest import PERIODS, hold_all, load, ranked, simulate

LATE = PERIODS["2019-2026"]
mom = lambda px: px.shift(21) / px.shift(252) - 1


def pair(args):
    """Momentum versus holding, on one random set of stocks, for each period."""
    cache, seed, size, slots = args
    px, fund = load(cache); rng = np.random.default_rng(seed)
    sub = px[sorted(rng.choice(px.columns, size, replace=False))]; out = []
    for d in PERIODS.values():
        m, h = simulate(sub, ranked(sub, mom(sub), slots), *d, slots), simulate(sub, hold_all(sub), *d, size)
        out += [m["cagr"], h["cagr"], m["dd"], h["dd"]]
    return out


def lucky(args):
    """Same method, but stocks are ranked by random numbers that change as slowly as momentum does."""
    cache, seed = args; px, _ = load(cache); rng = np.random.default_rng(seed)
    fake = mom(px).to_numpy()[:, rng.permutation(px.shape[1])]
    score = px * 0 + np.nan_to_num(fake)
    return [simulate(px, ranked(px, score, 20), *d, 20)["cagr"] for d in PERIODS.values()]


def main(cache):
    px, fund = load(cache); F = fund.to_frame()
    real = [simulate(px, ranked(px, mom(px), 20), *d, 20) for d in PERIODS.values()]
    hold = [simulate(px, hold_all(px), *d, px.shape[1]) for d in PERIODS.values()]
    for p, m, h in zip(PERIODS, real, hold):
        x = (np.log(m["nav"]).resample("ME").last().diff() - np.log(h["nav"]).resample("ME").last().diff()).dropna()
        print(f"{p}: monthly edge over holding, t-statistic {x.mean() / x.std() * len(x) ** .5:.2f} (about 2 or more is convincing)")
    with ProcessPoolExecutor(6) as ex:
        luck = np.array(list(ex.map(lucky, [(cache, s) for s in range(60)])))
        for i, p in enumerate(PERIODS):
            print(f"{p}: momentum {real[i]['cagr']:.1f}%, random ranking median {np.median(luck[:, i]):.1f}%, momentum beats {np.mean(luck[:, i] < real[i]['cagr']):.0%} of 60")
        for slots in (20, 40):
            r = np.array(list(ex.map(pair, [(cache, s, 58, slots) for s in range(60)])))
            f = [simulate(F, hold_all(F), *d, 1)["cagr"] for d in PERIODS.values()]
            print(f"\n60 random 58-stock portfolios, keeping the {slots} strongest:")
            for i, p in enumerate(PERIODS):
                m, h, dm, dh = r[:, 4 * i: 4 * i + 4].T
                print(f"  {p}: median {np.median(m):.1f}% vs holding all 58 {np.median(h):.1f}% | beats holding {np.mean(m > h):.0%}, beats fund {np.mean(m > f[i]):.0%} | worst fall {np.median(dm):.0f}% vs {np.median(dh):.0f}%")
    print("\nWithout the stocks that rose most (removes hindsight from the list):")
    for k in (5, 10, 20):
        row = []
        for d in PERIODS.values():
            w = px.loc[d[0]:d[1]]; gone = (w.iloc[-1] / w.bfill().iloc[0]).nlargest(k).index; s = px.drop(columns=gone)
            row.append(f"{simulate(s, ranked(s, mom(s), 20), *d, 20)['cagr']:.1f}% vs holding {simulate(s, hold_all(s), *d, s.shape[1])['cagr']:.1f}%")
        print(f"  top {k} removed: early {row[0]} | late {row[1]}")


if __name__ == "__main__":
    main(sys.argv[1])
