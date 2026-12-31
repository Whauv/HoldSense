"""Download and check daily prices. Usage: python research/data.py <cache folder>

The universe is large NSE companies from around 2012, listed from memory and including ones that later
collapsed or left the Nifty, to limit survivorship bias. Companies Yahoo no longer carries are reported.
"""
import sys
from pathlib import Path

import pandas as pd

UNIVERSE = """RELIANCE TCS HDFCBANK ICICIBANK INFY ITC LT SBIN HINDUNILVR BHARTIARTL AXISBANK KOTAKBANK ONGC
SUNPHARMA MARUTI M&M TMPV NTPC POWERGRID COALINDIA BAJAJ-AUTO HEROMOTOCO WIPRO HCLTECH TECHM CIPLA DRREDDY LUPIN
ASIANPAINT ULTRACEMCO GRASIM AMBUJACEM ACC TATASTEEL JSWSTEEL HINDALCO VEDL SAIL NMDC JINDALSTEL BPCL IOC HINDPETRO
GAIL CAIRN TATAPOWER RELINFRA RPOWER ADANIPOWER ADANIENT ADANIPORTS BHEL BEL SIEMENS ABB CUMMINSIND CROMPTON
INDUSINDBK YESBANK PNB BANKBARODA CANBK UNIONBANK BANKINDIA IDBI FEDERALBNK HDFC IDFC RECLTD PFC LICHSGFIN
SHRIRAMFIN M&MFIN BAJFINANCE BAJAJFINSV BAJAJHLDNG DHFL SAMMAANCAP RELCAPITAL DLF UNITECH JPASSOCIAT JPPOWER GMRAIRPORT
SUZLON IDEA RCOM TATACOMM INDUSTOWER ZEEL SUNTV TITAN PIDILITIND DABUR MARICO COLPAL GODREJCP BRITANNIA NESTLEIND
UNITDSPR UBL TATACONSUM APOLLOHOSP DIVISLAB AUROPHARMA GLENMARK ZYDUSLIFE BIOCON RANBAXY PEL BOSCHLTD EICHERMOT
MOTHERSON BHARATFORG EXIDEIND ASHOKLEY MRF APOLLOTYRE CONCOR UPL TATACHEM GSFC OFSS MPHASIS HINDZINC NHPC
OIL PETRONET IGL VOLTAS HAVELLS PAGEIND INDHOTEL ADANITRANS FORTIS IFCI HDIL PUNJLLOYD LANCO""".split()


def main(cache):
    import yfinance as yf
    cache = Path(cache); cache.mkdir(parents=True, exist_ok=True)
    tickers = [f"{s}.NS" for s in UNIVERSE] + ["NIFTYBEES.NS", "^NSEI"]
    raw = yf.download(tickers, start="2010-06-01", interval="1d", auto_adjust=True, progress=False, threads=8)["Close"]
    raw.columns = [c.replace(".NS", "") for c in raw.columns]
    days = raw["^NSEI"].dropna().index
    px = raw.loc[days].dropna(axis=1, how="all")
    px.to_pickle(cache / "prices.pkl")
    missing = [s for s in UNIVERSE if s not in px or px[s].count() < 250]
    late = [s for s in UNIVERSE if s not in missing and px[s].first_valid_index() > pd.Timestamp("2012-06-01")]
    ended = [s for s in UNIVERSE if s not in missing and px[s].last_valid_index() < days[-10]]
    print("days", days[0].date(), "to", days[-1].date(), "| usable", len(UNIVERSE) - len(missing), "of", len(UNIVERSE))
    print("not available:", *missing); print("start late:", *late); print("ended early:", *ended)
    r = px.pct_change(fill_method=None)
    for s in px:
        for d, v in r[s][(r[s] > .6) | (r[s] < -.45)].items():
            print("jump", s, d.date(), f"{v:+.0%}")


if __name__ == "__main__":
    main(sys.argv[1])
