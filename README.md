# HoldSense

A read-only Microsoft Edge extension. It reads your holdings from the Angel One page you already have open, gets live NSE prices, and shows insights in a side panel. It never places orders and does not give buy or sell advice.

This is an independent personal project. It is not affiliated with or endorsed by Angel One.

## Install in Edge

1. Open `edge://extensions`
2. Turn on **Developer mode** (bottom left)
3. Click **Load unpacked** and select this folder
4. Open Angel One's portfolio page, then click the HoldSense icon in the toolbar

## What you see

- **Market status**: open, closed or weekend (Indian time)
- **Warnings**: no prices yet, old prices, or no trading data today (holiday or before open)
- **Nifty today** and **your holdings today** in rupees
- **Alerts**: big moves, volume spikes, moves in the last 30 minutes, and moves against the Nifty
- **Table**: last price, change, vs Nifty, last 30 minutes, day-range position, volume, your P&L today, and a trend label

The panel refreshes every 30 seconds. Trend labels describe both the day and the last 30 minutes, so a stock that is bouncing after a fall is shown as "fall, bouncing", not "falling".

## Files

- `manifest.json`: permissions (Angel One pages, Yahoo Finance, side panel)
- `content.js`: reads holdings from the Angel One page and sends only symbol, quantity and average price
- `background.js`: stores holdings, fetches prices, builds insights (cached 60 s)
- `lib/insights.js`: insight rules
- `lib/yahoo.js`: live price fetch, 4 symbols at a time
- `lib/market.js`: market hours and holiday check in IST
- `side-panel/`: the panel UI
- `tests/insights.test.js`: 12 tests for the rules and previous close

## Run tests

```powershell
node --test tests/insights.test.js
```

## Privacy

- Your holdings are stored in the extension's local storage on this computer.
- Prices are requested from Yahoo Finance by symbol. Yahoo can see which stocks you look up, but not your quantities, buy prices or login.
- Nothing is sent to any other server.

## Limits and known risks

- **The page reader depends on Angel One's layout.** It finds columns by header text, and has been confirmed on the live equity holdings page (December 2026). If the layout changes, the panel says which column it could not read, with digits masked.
- **Angel One's terms** restrict copying their information. Check them before relying on this, and confirm with Angel One if unsure.
- **Yahoo data** is unofficial and may be delayed or rate-limited.
- **Volume comparison** is less reliable early in the session.
- **Not included yet:** risk checks, and buy and sell suggestions.
