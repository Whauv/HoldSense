// Side panel: asks the background worker for insights and redraws every 30 seconds.

const TOP_ALERTS = 5;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (v, d = 2) => (v == null ? "–" : Number(v).toFixed(d));
const pct = (v) => (v == null ? "–" : (v >= 0 ? "+" : "") + Number(v).toFixed(2) + "%");
const money = (v) => (v == null ? "–" : (v >= 0 ? "+" : "−") + "₹" + Math.round(Math.abs(v)).toLocaleString("en-IN"));
const cls = (v) => (v == null ? "muted" : v > 0 ? "up" : v < 0 ? "down" : "");

async function refresh(force = false) {
  let res;
  try {
    res = await chrome.runtime.sendMessage({ type: "GET_INSIGHTS", force });
  } catch (e) {
    return showError("Extension could not reach its background worker: " + e.message);
  }
  if (!res) return showError("No response from background worker.");
  if (res.error) return showError(res.error);
  if (res.needHoldings) return showNeedHoldings(res.note);
  render(res);
}

function showNeedHoldings(note) {
  $("risks").innerHTML = $("alerts").innerHTML = $("momentum").innerHTML = "";
  $("updated").textContent = "";
  $("warning").textContent = note || "";
  $("warning").style.display = note ? "block" : "none";
  $("status").className = "status waiting";
  $("status").textContent = note ? "Holdings page found, but it could not be read" : "Open your Angel One portfolio page";
  $("body").innerHTML = `<div class="empty">${note ? "Send the yellow message above to get this fixed. It contains none of your values."
    : "Open your holdings page on Angel One in any tab. This panel will read it automatically. No typing needed."}</div>`;
}

function showError(msg) {
  $("status").className = "status error";
  $("status").textContent = "Something went wrong";
  $("body").innerHTML = `<div class="empty">${esc(msg)}</div>`;
}

function render(d) {
  const statusCls = d.marketStatus === "open" ? "open" : "closed";
  $("market").className = "pill " + statusCls;
  $("market").textContent = "market " + d.marketStatus;
  $("updated").textContent = "Updated " + new Date(d.generatedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST · auto-refresh 30 s";

  const warn = $("warning");
  warn.textContent = d.warning || "";
  warn.style.display = d.warning ? "block" : "none";

  $("summary").textContent = d.summary;
  $("nifty").textContent = pct(d.indexChangePct);
  $("nifty").className = "v " + cls(d.indexChangePct);
  $("pchange").textContent = money(d.portfolioChangeToday);
  $("pchange").className = "v " + cls(d.portfolioChangeToday);

  // Redrawing would close any list you've opened, so remember which ones are open.
  const open = new Set([...document.querySelectorAll("details[open]")].map((e) => e.dataset.key));
  $("risks").innerHTML = d.risks.map(risk).join("")
    || `<div class="alert ok">All checks are within your limits.</div>`;
  const alerts = d.alerts.map(alert);
  $("alerts").innerHTML = alerts.length
    ? alerts.slice(0, TOP_ALERTS).join("") + more(alerts.slice(TOP_ALERTS))
    : `<div class="alert ok">Nothing unusual right now.</div>`;
  $("momentum").innerHTML = momentum(d.momentum);
  for (const e of document.querySelectorAll("details")) e.open = open.has(e.dataset.key);

  $("body").innerHTML = `
    <table>
      <thead><tr>
        <th class="l">Stock</th><th>Last</th><th>Change</th><th>vs Nifty</th><th>30 min</th>
        <th>Range</th><th>Volume</th><th>Your P&amp;L today</th><th class="l">Trend</th>
      </tr></thead>
      <tbody>${d.stocks.map((s) => row(s, d.momentum.bySymbol[s.symbol])).join("")}</tbody>
    </table>`;
  $("status").className = "status ok";
  $("status").textContent = `✓ ${d.stocks.length} holding${d.stocks.length === 1 ? "" : "s"} tracked`;
}

function alert(a) {
  const dir = a.direction > 0 ? "rise" : a.direction < 0 ? "fall" : "";
  return `<div class="alert ${dir}"><b>${esc(a.symbol)}</b> ${esc(a.text)}</div>`;
}

function more(rest) {
  return rest.length ? `<details data-key="alerts"><summary>${rest.length} more</summary>${rest.join("")}</details>` : "";
}

function risk(r) {
  const items = r.items.length ? `<div class="detail">${r.items.map(esc).join(", ")}</div>` : "";
  return `<details class="alert ${r.level}" data-key="${esc(r.title.replace(/[\d.]+/g, ""))}">
    <summary>${esc(r.title)}</summary><div class="detail">${esc(r.detail)}</div>${items}</details>`;
}

function momentum(m) {
  const line = (name, note, items) => items.length
    ? `<details class="alert info" data-key="m-${name}"><summary><b>${name}</b> · ${items.length} ${note}</summary>
        <div class="detail">${items.map(esc).join(", ")}</div></details>` : "";
  const list = (g) => m.groups[g].map((i) => `${i.symbol} ${i.score >= 0 ? "+" : "−"}${Math.abs(i.score).toFixed(0)}%`);
  const c = m.scorecard;
  const date = (t) => new Date(t).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
  const track = !c.records ? "Tracking starts once prices have loaded."
    : !c.periods ? `Tracking since ${date(c.since)}. First result after 4 weeks.`
      : `4 weeks later, on average: Strong ${pct(c.strong)}, Weak ${pct(c.weak)} (${c.periods} check${c.periods === 1 ? "" : "s"} since ${date(c.since)}). Too short to prove anything.`;
  return line("Strong", "holdings that rose most in a year", list("Strong"))
    + line("Middle", "holdings in between", list("Middle"))
    + line("Weak", "holdings that rose least or fell", list("Weak"))
    + line("Not ranked", "left out", m.unranked.map((u) => `${u.symbol} (${u.reason})`))
    + `<div class="detail">Compared with your other holdings, leaving out the latest month. Not a buy or sell signal: in tests on past prices its edge was not proven. ${esc(track)}</div>`;
}

function row(s, rank) {
  if (s.error) {
    return `<tr><td class="l"><b>${esc(s.symbol)}</b></td><td colspan="8" class="muted">no data: ${esc(s.error)}</td></tr>`;
  }
  return `<tr>
    <td class="l"><b>${esc(s.symbol)}</b>${rank ? `<div class="rank">${rank}</div>` : ""}</td>
    <td>${fmt(s.last)}</td>
    <td class="${cls(s.changePct)}">${pct(s.changePct)}</td>
    <td class="${cls(s.vsNiftyPct)}">${pct(s.vsNiftyPct)}</td>
    <td class="${cls(s.recent30mPct)}">${pct(s.recent30mPct)}</td>
    <td>${s.positionInRange == null ? "–" : Math.round(s.positionInRange) + "%"}</td>
    <td>${s.volumeRatio == null ? "–" : fmt(s.volumeRatio, 1) + "x"}</td>
    <td class="${cls(s.heldValueChange)}">${money(s.heldValueChange)}</td>
    <td class="l">${esc(s.trend)}</td>
  </tr>`;
}

chrome.storage.local.get("notifyOn").then(({ notifyOn = true }) => { $("notify").checked = notifyOn; });
$("notify").addEventListener("change", (e) => chrome.storage.local.set({ notifyOn: e.target.checked }));
$("notify-test").addEventListener("click", async () => {
  const res = await chrome.runtime.sendMessage({ type: "TEST_NOTIFICATION" });
  $("notify-note").textContent = res?.error ? `Could not send it: ${res.error}`
    : "Test sent. If nothing appeared, turn on notifications for Microsoft Edge in Windows Settings and check that Do not disturb is off.";
});

$("refresh").addEventListener("click", () => refresh(true));
refresh();
setInterval(() => refresh(false), 30_000);
