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
- **Portfolio fall**: how far your portfolio is below its peak since tracking began. Amber from 5%, red from 10%. It follows the performance of what you hold, so buying, selling or adding money doesn't count as a gain or loss
- **Pop-up notifications**: when the portfolio fall passes 5% or 10%, or a holding of at least 1% of your portfolio moves 5% or more in a day. Checked every 5 minutes while the market is open, even with the panel closed. They show names and percentages, never rupee amounts, and can be switched off in the panel
- **Risk checks**: a company above 10% of your portfolio, a sector above 25%, and holdings 20% or more below your buy price. Click one for details
- **Top alerts**: one line per stock, ranked by the size of the move, unusual volume and how much of it you hold. The top 5 show first
- **Momentum rank (experimental)**: your companies split into Strong, Middle and Weak by how they did over the past year, compared with each other. HoldSense saves the ranks weekly and shows how Strong and Weak did 4 weeks later
- **Table**: last price, change, vs Nifty, last 30 minutes, day-range position, volume, your P&L today, and a trend label

The panel refreshes every 30 seconds. Trend labels describe both the day and the last 30 minutes, so a stock that is bouncing after a fall is shown as "fall, bouncing", not "falling".

## Files

- `manifest.json`: permissions (Angel One pages, Yahoo Finance, side panel, storage, timed checks, notifications)
- `content.js`: reads holdings from the Angel One page and sends only symbol, quantity and average price
- `background.js`: stores holdings, fetches prices, builds insights (cached 60 s)
- `lib/insights.js`: insight rules
- `lib/alerts.js`: groups and ranks alerts
- `lib/drawdown.js`: tracks the portfolio's fall from its peak
- `lib/notify.js`: decides what is worth a pop-up
- `lib/momentum.js`: momentum rank and its weekly tracking
- `lib/risk.js`: risk checks. Change the limits in `LIMITS`
- `lib/yahoo.js`: prices, company names and sectors, 4 symbols at a time
- `lib/market.js`: market hours and holiday check in IST
- `side-panel/`: the panel UI
- `tests/`: tests for the insight rules, alerts and risk checks
- `research/`: tests of buy and sell rules on past prices, with findings. Not used by the extension

## Run tests

```powershell
npm test
```

## Privacy

- Your holdings are stored in the extension's local storage on this computer.
- Prices and sectors are requested from Yahoo Finance by symbol. Yahoo can see which stocks you look up, but not your quantities, buy prices or login.
- Nothing is sent to any other server.

## Limits and known risks

- **The page reader depends on Angel One's layout.** It finds columns by header text, and has been confirmed on the live equity holdings page (December 2026). If the layout changes, the panel says which column it could not read, with digits masked.
- **Angel One's terms** restrict copying their information. Check them before relying on this, and confirm with Angel One if unsure.
- **Yahoo data** is unofficial and may be delayed or rate-limited.
- **Volume comparison** is less reliable early in the session.
- **Risk limits** are common defaults, not tailored advice. ETFs are recognised by name and left out of the company and sector limits, although a sector ETF still adds to that sector's risk.
- **The portfolio fall starts from the day you install this version**, so earlier falls aren't included. Peaks use closing prices. On a day you trade, the figure can shift slightly. A one-day fall of 35% or more is left out as a possible demerger and named in the details, so a real crash that large would be missed.
- **Pop-ups need Edge to be running**, and Windows must allow notifications from it. They use the holdings from your last visit to the Angel One page. Prices can be delayed, so a pop-up can arrive late. Don't rely on them as your only protection.
- **Momentum rank is not a buy or sell signal.** Its edge was not proven in [tests on past prices](research/README.md). Funds, new listings and stocks with a one-day fall of 35% or more are not ranked, because a demerger looks the same as a crash. Removing the extension deletes the saved ranks and the portfolio's peak.
- **Not included yet:** buy and sell suggestions.
