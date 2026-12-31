# Do simple buy and sell rules work on NSE stocks?

**Short answer:** one rule, momentum, passed the mark set in advance. Its edge over simply holding the same stocks is too small to call proven. The other three ideas failed. None of this is investment advice.

## Pass mark, fixed before seeing results
1. Beat a Nifty index fund, after costs and tax, in both 2012-2018 and 2019-2026.
2. Beat buying and holding the same stocks in 2019-2026.

## Results: yearly return after costs and tax, and worst fall

| Rule | 2012-2018 | 2019-2026 | Verdict |
|---|---|---|---|
| Nifty index fund | 11.7% (-22%) | 11.2% (-36%) | benchmark |
| Hold the same stocks | 19.3% (-19%) | 15.3% (-40%) | benchmark |
| Momentum: 20 strongest over 12 months | 22.3% (-27%) | 17.9% (-38%) | pass |
| Momentum, no buying in falling markets | 21.6% (-17%) | 16.7% (-36%) | pass |
| Exit 20% below peak | 13.5% (-16%) | 13.7% (-22%) | fail |
| Exit below the 200-day average | 11.8% (-16%) | 12.9% (-21%) | fail |
| Buy the dip: 20 weakest over 6 months | 10.9% (-35%) | 10.3% (-42%) | fail |

The two exit rules roughly halved the worst fall in 2019-2026, but gave up return to do it.

## Why momentum is not proven
- **The edge could be luck.** Its monthly edge over holding has a t-statistic of 0.99 early and 0.38 late. About 2 is convincing.
- **It is sensitive to settings.** Using 6 months instead of 12 cut the later return from 17.9% to 9.7%.
- **The edge shrinks without the biggest winners.** With the top 20 removed, it trailed holding in the later period (10.4% against 11.5%).
- **It fell about as far as the market**, and lagged the index fund in 2019, 2020 and 2025.

In its favour, it beat 93% of random rankings in the later period, and beat holding in 95% of random 58-stock portfolios. Those portfolios share many stocks, so they are not 60 independent tests.

## Limits
- **Hindsight in the stock list.** It is 139 large companies from around 2012, chosen from memory. Eleven, including failures such as DHFL, are missing from Yahoo. That flatters every stock strategy against the index fund; comparing with "hold the same stocks" is fairer.
- Costs are 0.25% per side. Tax is 20% short-term and 12.5% long-term throughout, ignoring the yearly exemption. Dividends are reinvested untaxed.
- Three demergers and two bad index-fund prices were corrected. Smaller data errors may remain.

## Run it
```powershell
pip install yfinance pandas numpy
python research/data.py <cache folder>
python research/backtest.py <cache folder>
python research/robustness.py <cache folder>
```
