// Side panel: asks the background worker for insights and redraws every 30 seconds.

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

  $("alerts").innerHTML = d.alerts.length
    ? d.alerts.map((a) => `<div class="alert"><b>${esc(a.symbol)}</b>: ${esc(a.flag)}</div>`).join("")
    : `<div class="alert ok">Nothing unusual right now.</div>`;

  $("body").innerHTML = `
    <table>
      <thead><tr>
        <th class="l">Stock</th><th>Last</th><th>Change</th><th>vs Nifty</th><th>30 min</th>
        <th>Range</th><th>Volume</th><th>Your P&amp;L today</th><th class="l">Trend</th>
      </tr></thead>
      <tbody>${d.stocks.map(row).join("")}</tbody>
    </table>`;
  $("status").className = "status ok";
  $("status").textContent = `✓ ${d.stocks.length} holding${d.stocks.length === 1 ? "" : "s"} tracked`;
}

function row(s) {
  if (s.error) {
    return `<tr><td class="l"><b>${esc(s.symbol)}</b></td><td colspan="8" class="muted">no data: ${esc(s.error)}</td></tr>`;
  }
  return `<tr>
    <td class="l"><b>${esc(s.symbol)}</b></td>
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

$("refresh").addEventListener("click", () => refresh(true));
refresh();
setInterval(() => refresh(false), 30_000);
