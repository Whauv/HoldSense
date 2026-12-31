/**
 * Content script: reads the holdings table on Angel One's page. Read-only.
 *
 * Columns are found by their header text, never guessed from the size of a number.
 * If the headers aren't recognised nothing is saved, and the panel says so.
 */

const HEADERS = {
  symbol: /^(symbol|stock|stocks|stock name|scrip|scrip name|company|company name|name|instrument)$/,
  quantity: /^(qty|quantity|net qty|total qty|shares)$/,
  avgPrice: /^(avg|average|avg price|average price|avg cost|average cost|buy avg|buy price|avg buy price)$/,
};
const SYMBOL = /^(?=.*[A-Z])[A-Z0-9][A-Z0-9&-]{0,19}$/;

const normalise = (s) => s.toLowerCase().replace(/\(.*?\)|[₹.:]/g, " ").replace(/\s+/g, " ").trim();

function toNumber(text) {
  const t = text.replace(/[₹,\s]/g, "");
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

// Each separate piece of text in a cell. Reading them apart matters: Angel One puts the row's hover
// menu inside the Avg. Price cell, so the cell's combined text is menu labels plus the price.
function textPieces(cell) {
  const out = [];
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const t = walker.currentNode.textContent.trim();
    if (t) out.push(t);
  }
  return out;
}

// The one number in a cell. Two different numbers means we can't tell which is right, so read none.
function cellNumber(cell) {
  const nums = [...new Set(textPieces(cell).map(toNumber).filter((n) => n != null))];
  return nums.length === 1 ? nums[0] : null;
}

// What a cell looks like with every digit replaced by 9, so a failure can be reported without values.
const shape = (cell) => textPieces(cell).join(" | ").replace(/\d/g, "9").slice(0, 80) || "(empty)";

function mapColumns(cells) {
  const names = cells.map((c) => normalise(c.textContent));
  const cols = {};
  for (const [field, re] of Object.entries(HEADERS)) {
    cols[field] = names.findIndex((n) => re.test(n));
    if (cols[field] === -1) return null;
  }
  return cols;
}

function extractHoldings() {
  const holdings = [];
  let unread = 0;
  let foundTable = false;
  let reason = "";

  for (const table of document.querySelectorAll('table, [role="table"], [role="grid"]')) {
    let cols = null;
    for (const row of table.querySelectorAll('tr, [role="row"]')) {
      const cells = [...row.querySelectorAll('th, td, [role="columnheader"], [role="cell"], [role="gridcell"]')];
      if (!cols) {
        cols = mapColumns(cells);
        if (cols) foundTable = true;
        continue;
      }
      if (cells.length <= Math.max(...Object.values(cols))) continue; // spacer or footer row
      const name = textPieces(cells[cols.symbol])[0];
      if (!name || /^total/i.test(name)) continue;
      const symbol = name.replace(/-EQ$/, "");
      const quantity = cellNumber(cells[cols.quantity]);
      if (quantity === 0) continue; // sold today, no longer held
      const avgPrice = cellNumber(cells[cols.avgPrice]);
      if (SYMBOL.test(symbol) && quantity > 0 && avgPrice > 0) holdings.push({ symbol, quantity, avgPrice });
      else {
        unread += 1;
        if (!reason) {
          reason = !SYMBOL.test(symbol) ? "the stock name is not an NSE symbol"
            : !(quantity > 0) ? `quantity looks like "${shape(cells[cols.quantity])}"`
              : `average price looks like "${shape(cells[cols.avgPrice])}"`;
        }
      }
    }
  }

  let note = null;
  if (unread) note = `${unread} row${unread === 1 ? "" : "s"} on the holdings page could not be read and ${unread === 1 ? "is" : "are"} not included (${reason}; digits shown as 9).`;
  else if (!foundTable && location.pathname.includes("/portfolio")) {
    note = "The portfolio page is open, but no holdings table was recognised.";
  }
  return { holdings, note, foundTable };
}

let lastSent = "";
function sendHoldings() {
  const { holdings, note } = extractHoldings();
  if (holdings.length === 0 && !note) return;
  const key = JSON.stringify([holdings, note]);
  if (key === lastSent) return;
  lastSent = key;
  chrome.runtime.sendMessage({ type: "HOLDINGS_EXTRACTED", payload: { holdings, note } });
}

// Read at most once every 1.5 s. The timer is not restarted by new changes: live prices change
// constantly, and restarting it would postpone the read for as long as the market is open.
let timer = null;
function scheduleSend() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    sendHoldings();
  }, 1500);
}

scheduleSend();
new MutationObserver(scheduleSend).observe(document.body, { subtree: true, childList: true });
