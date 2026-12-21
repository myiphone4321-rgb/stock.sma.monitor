/* SMA Monitor — app.js
   Reads static JSON written by fetch_and_update.py, renders iOS-style cards.
   Card colouring rules:
     - crossed SMA today or yesterday   → green  (recent-green)
     - crossed SMA 2 days ago           → yellow (recent-yellow)
     - crossed SMA 3+ days ago          → orange (older), hidden under accordion
     - never crossed in stored window   → neutral (no-cross), hidden under accordion
*/

const STATUS_URL = "data/status.json";
const PRICE_DIR  = "data/prices/";

let chartInstance = null;
let allStocks     = [];

/* ── helpers ──────────────────────────────────────────────────────────── */

function fmtPrice(n) {
  if (n == null) return "—";
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(d) {
  if (!d) return "—";
  return d;
}

function safeFilename(ticker) {
  return ticker.replace(/\./g, "_").replace(/[/\s]/g, "_");
}

/* Returns how many calendar days ago `dateStr` (YYYY-MM-DD) was.
   Uses the local clock so it matches what users see on their device. */
function daysAgo(dateStr) {
  if (!dateStr) return Infinity;
  const then = new Date(dateStr + "T00:00:00");
  const now  = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.round((now - then) / 86400000);
}

/* Card class based on most-recent cross date. */
function cardClass(stock) {
  const d = stock.last_cross_date;
  if (!d) return "no-cross";
  const age = daysAgo(d);
  if (age <= 1) return "recent-green";
  if (age <= 2) return "recent-yellow";
  return "older";
}

/* Whether this card belongs in the "recent" (visible) group. */
function isRecent(stock) {
  const cls = cardClass(stock);
  return cls === "recent-green" || cls === "recent-yellow";
}

/* ── badge ────────────────────────────────────────────────────────────── */

function statusBadge(status) {
  if (!status || status === "unknown") {
    return `<span class="status-badge unknown">—</span>`;
  }
  const cls   = status === "above" ? "above" : "below";
  const label = status === "above" ? "▲ Above SMA" : "▼ Below SMA";
  return `<span class="status-badge ${cls}">${label}</span>`;
}

/* ── single card HTML ─────────────────────────────────────────────────── */

function cardHTML(s) {
  const cls = cardClass(s);
  return `
    <div class="stock-card ${cls}" tabindex="0" role="button"
         aria-label="Open chart for ${s.ticker}"
         data-ticker="${s.ticker}">
      <div style="flex:1; min-width:0;">
        <div class="ticker-name">${s.ticker}</div>
        <div class="ticker-price">${fmtPrice(s.price)}</div>
        <div class="badge-row">
          <span style="font-size:11px;color:var(--text-tertiary);align-self:center;">SMA20</span>
          ${statusBadge(s.status20)}
          <span style="font-size:11px;color:var(--text-tertiary);align-self:center;margin-left:4px;">SMA50</span>
          ${statusBadge(s.status50)}
        </div>
      </div>
      <div class="last-cross-cell">
        <span class="cross-label">Last cross</span>
        <span class="cross-value">${fmtDate(s.last_cross_date)}</span>
      </div>
    </div>`;
}

/* ── render a market section ──────────────────────────────────────────── */

function renderSection(containerId, countId, stocks) {
  const container = document.getElementById(containerId);
  const countEl   = document.getElementById(countId);
  countEl.textContent = stocks.length;

  if (stocks.length === 0) {
    container.innerHTML =
      `<div class="empty-state">No tickers yet. Add some in the <strong>Watchlists</strong> tab.</div>`;
    return;
  }

  const recent = stocks.filter(isRecent);
  const older  = stocks.filter(s => !isRecent(s));

  let html = "";

  // Recent cards — always visible
  if (recent.length > 0) {
    html += `<div class="stock-list" id="${containerId}-recent">` +
            recent.map(cardHTML).join("") +
            `</div>`;
  }

  // Older cards — under accordion
  if (older.length > 0) {
    const btnId  = `${containerId}-toggle`;
    const listId = `${containerId}-older`;
    html += `
      <button class="earlier-toggle" id="${btnId}"
              aria-expanded="false" aria-controls="${listId}">
        Earlier crossers (${older.length})
        <span class="chevron" aria-hidden="true">&#8964;</span>
      </button>
      <div class="earlier-list" id="${listId}" aria-hidden="true">
        <div class="stock-list">
          ${older.map(cardHTML).join("")}
        </div>
      </div>`;
  }

  if (recent.length === 0 && older.length === 0) {
    html = `<div class="empty-state">No cross data yet.</div>`;
  }

  container.innerHTML = html;

  // Accordion logic
  if (older.length > 0) {
    const btn  = document.getElementById(`${containerId}-toggle`);
    const list = document.getElementById(`${containerId}-older`);
    btn.addEventListener("click", () => {
      const opening = !btn.classList.contains("open");
      btn.classList.toggle("open", opening);
      list.classList.toggle("open", opening);
      btn.setAttribute("aria-expanded", opening);
      list.setAttribute("aria-hidden", !opening);
    });
  }

  // Card click → chart modal
  container.querySelectorAll(".stock-card").forEach(card => {
    const open = () => openModal(card.dataset.ticker);
    card.addEventListener("click", open);
    card.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
    });
  });
}

/* ── today's crosses tape ─────────────────────────────────────────────── */

function renderTape(stocks) {
  const track = document.getElementById("tape-track");
  const recent = stocks.filter(s => daysAgo(s.last_cross_date) <= 1);

  if (recent.length === 0) {
    track.innerHTML = `<span class="tape-empty">No SMA crosses in the last trading day.</span>`;
    return;
  }

  track.innerHTML = recent.map(s => {
    const up = s.status20 === "above" || s.status50 === "above";
    const arrow = up
      ? `<span class="arrow-up">▲</span>`
      : `<span class="arrow-down">▼</span>`;
    return `<span class="tape-item">${arrow} ${s.ticker}</span>`;
  }).join("");
}

/* ── error banner ─────────────────────────────────────────────────────── */

function showErrorBanner(failedTickers) {
  if (!failedTickers || failedTickers.length === 0) return;
  const banner = document.getElementById("error-banner");
  document.getElementById("error-text").textContent =
    "Error fetching data for: " + failedTickers.join(", ");
  banner.hidden = false;
}

/* ── chart modal ──────────────────────────────────────────────────────── */

async function openModal(ticker) {
  const stock = allStocks.find(s => s.ticker === ticker);
  if (!stock) return;

  document.getElementById("modal-title").textContent = ticker;
  document.getElementById("modal-sub").textContent =
    stock.market === "il" ? "Tel Aviv Stock Exchange" : "US Market";
  document.getElementById("stat-price").textContent = fmtPrice(stock.price);
  document.getElementById("stat-sma20").textContent = fmtPrice(stock.sma20);
  document.getElementById("stat-sma50").textContent = fmtPrice(stock.sma50);

  const overlay = document.getElementById("modal-overlay");
  overlay.hidden = false;
  document.getElementById("modal-close").focus();

  try {
    const res  = await fetch(`${PRICE_DIR}${safeFilename(ticker)}.json`);
    const data = await res.json();
    drawChart(data.history);
  } catch (err) {
    console.error("Failed to load price history for", ticker, err);
  }
}

function closeModal() {
  document.getElementById("modal-overlay").hidden = true;
  if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
}

function drawChart(history) {
  const ctx = document.getElementById("price-chart").getContext("2d");
  if (chartInstance) chartInstance.destroy();

  chartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels: history.map(h => h.date),
      datasets: [
        {
          label: "Close",
          data: history.map(h => h.close),
          borderColor: "#0a84ff",
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.05,
        },
        {
          label: "SMA 20",
          data: history.map(h => h.sma20),
          borderColor: "#34c759",
          borderWidth: 1.5,
          pointRadius: 0,
          tension: 0.05,
        },
        {
          label: "SMA 50",
          data: history.map(h => h.sma50),
          borderColor: "#ff9500",
          borderWidth: 1.5,
          pointRadius: 0,
          tension: 0.05,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        x: {
          ticks: {
            color: "#8e8e93",
            maxTicksLimit: 7,
            font: { family: "var(--font-mono)", size: 10 },
          },
          grid: { color: "rgba(142,142,147,0.15)" },
        },
        y: {
          ticks: {
            color: "#8e8e93",
            font: { family: "var(--font-mono)", size: 10 },
          },
          grid: { color: "rgba(142,142,147,0.15)" },
        },
      },
    },
  });
}

/* ── bootstrap ────────────────────────────────────────────────────────── */

async function init() {
  try {
    const res = await fetch(STATUS_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    document.getElementById("updated-at").textContent = data.generated_at
      ? new Date(data.generated_at).toLocaleString()
      : "never";

    allStocks = data.stocks || [];

    const us = allStocks.filter(s => s.market === "us");
    const il = allStocks.filter(s => s.market === "il");

    renderSection("us-list", "us-count", us);
    renderSection("il-list", "il-count", il);
    statusLoaded = true;
    updateTape();
    showErrorBanner(data.fetch_errors || []);

  } catch (err) {
    console.error("Failed to load data/status.json:", err);
    document.getElementById("updated-at").textContent = "no data yet";
    document.getElementById("tape-track").innerHTML =
      `<span class="tape-empty">No data yet — run the fetch workflow once to populate.</span>`;
  }
}

/* ── modal event listeners ────────────────────────────────────────────── */

document.getElementById("modal-close").addEventListener("click", closeModal);
document.getElementById("modal-overlay").addEventListener("click", e => {
  if (e.target.id === "modal-overlay") closeModal();
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape") closeModal();
});

/* ════════════════════════════════════════════════════════════════════════
   SMA-TABS-PATCH v1 — tabs (US / Tel Aviv / Watchlists) + watchlist manager
   ════════════════════════════════════════════════════════════════════════ */

const GH_OWNER          = "myiphone4321-rgb";
const GH_REPO           = "stock.sma.monitor";
const GH_WATCHLIST_PATH = "docs/data/watchlist.json";
const GH_WORKFLOW_FILE  = "fetch.yml";
const TOKEN_KEY         = "sma_monitor_gh_token";

const TAB_IDS = ["us", "il", "watchlists"];
const MARKETS = ["us", "il"];
let currentTab   = "us";
let statusLoaded = false;

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

/* ── tabs ─────────────────────────────────────────────────────────────── */

/* The tape shows only the market of the active tab, and is hidden on the
   Watchlists tab. */
function updateTape() {
  const tape = document.querySelector(".tape");
  if (currentTab === "watchlists") { if (tape) tape.hidden = true; return; }
  if (tape) tape.hidden = false;
  if (!statusLoaded) return;
  renderTape(allStocks.filter(s => s.market === currentTab));
}

function showTab(tab, updateHash) {
  currentTab = TAB_IDS.includes(tab) ? tab : "us";

  document.querySelectorAll(".tab-btn").forEach(btn => {
    const on = btn.dataset.tab === currentTab;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
  document.querySelectorAll(".tab-panel").forEach(p => {
    p.hidden = p.id !== "panel-" + currentTab;
  });

  updateTape();
  if (currentTab === "watchlists") wlEnsureLoaded();

  if (updateHash) {
    try { history.replaceState(null, "", "#" + currentTab); } catch (e) { /* ignore */ }
  }
}

function initTabs() {
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => showTab(btn.dataset.tab, true));
  });
  window.addEventListener("hashchange", () => {
    showTab(location.hash.replace("#", ""), false);
  });
  showTab(location.hash.replace("#", ""), false);
}

/* ── GitHub API helpers ───────────────────────────────────────────────── */

function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ""; } catch (e) { return ""; }
}
function setToken(v) {
  try {
    if (v) localStorage.setItem(TOKEN_KEY, v); else localStorage.removeItem(TOKEN_KEY);
  } catch (e) { /* storage unavailable */ }
}

async function gh(path, opts) {
  opts = opts || {};
  const token = getToken();
  const headers = {
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) headers["Authorization"] = "Bearer " + token;
  if (opts.body) headers["Content-Type"] = "application/json";

  const res = await fetch("https://api.github.com" + path, {
    method: opts.method || "GET",
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    cache: "no-store",
  });
  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json()).message || ""; } catch (e) { /* no body */ }
    const err = new Error(detail || ("HTTP " + res.status));
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return null;
  return res.json();
}

function b64decode(s) {
  const bin = atob(s.replace(/\s/g, ""));
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin);
}

/* Same layout as the hand-edited file: one line per market. */
function formatWatchlist(obj) {
  const lines = MARKETS.map(k =>
    `  "${k}": [${(obj[k] || []).map(t => JSON.stringify(t)).join(", ")}]`
  );
  Object.keys(obj).filter(k => !MARKETS.includes(k)).forEach(k => {
    lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(obj[k])}`);
  });
  return "{\n" + lines.join(",\n") + "\n}\n";
}

/* ── watchlist manager state ──────────────────────────────────────────── */

const WL = {
  loaded: false,
  loading: false,
  loadError: "",
  base:    { us: [], il: [] },          // what is saved on GitHub
  added:   { us: [], il: [] },          // staged additions
  removed: { us: new Set(), il: new Set() }, // staged deletions
  tickers: null,                        // { us: [[sym, name]], il: [...] }
  tickersState: "idle",                 // idle | loading | ready | missing
  nameMap: { us: new Map(), il: new Map() },
  suggestions: { us: [], il: [] },
  active: { us: -1, il: -1 },
  saving: false,
  connected: false,
};

function wlEffective(m) {
  return WL.base[m].filter(t => !WL.removed[m].has(t)).concat(WL.added[m]);
}
function wlPending() {
  return MARKETS.reduce((n, m) => n + WL.added[m].length + WL.removed[m].size, 0);
}

/* ── loading ──────────────────────────────────────────────────────────── */

async function wlLoadBase() {
  let data = null;
  // When connected, read straight from GitHub so we never show a stale copy.
  if (getToken()) {
    try {
      const f = await gh(`/repos/${GH_OWNER}/${GH_REPO}/contents/${GH_WATCHLIST_PATH}`);
      data = JSON.parse(b64decode(f.content));
    } catch (e) {
      console.warn("Could not read watchlist from GitHub, using published copy:", e);
    }
  }
  if (!data) {
    const res = await fetch("data/watchlist.json?_=" + Date.now(), { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    data = await res.json();
  }
  WL.base.us = Array.isArray(data.us) ? data.us.slice() : [];
  WL.base.il = Array.isArray(data.il) ? data.il.slice() : [];
}

async function wlLoadTickers() {
  if (WL.tickersState !== "idle") return;
  WL.tickersState = "loading";
  try {
    const res = await fetch("data/tickers.json");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const d = await res.json();
    WL.tickers = { us: d.us || [], il: d.il || [] };
    MARKETS.forEach(m => {
      WL.tickers[m].forEach(row => WL.nameMap[m].set(row[0], row[1] || ""));
    });
    WL.tickersState = "ready";
  } catch (e) {
    console.warn("tickers.json not available:", e);
    WL.tickersState = "missing";
  }
  wlRender();
}

async function wlEnsureLoaded() {
  wlRenderToken();
  if (!WL.loaded && !WL.loading) {
    WL.loading = true;
    WL.loadError = "";
    wlRender();
    try {
      await wlLoadBase();
      WL.loaded = true;
    } catch (e) {
      WL.loadError = "Couldn't load the watchlist (" + e.message + "). Switch tabs and back to retry.";
    }
    WL.loading = false;
    wlRender();
  }
  wlLoadTickers();
}

/* ── rendering ────────────────────────────────────────────────────────── */

function wlRow(m, t, kind) {
  const name = WL.nameMap[m].get(t) || "";
  const tag = kind === "added"
    ? `<span class="wl-tag new">New</span>`
    : kind === "removed" ? `<span class="wl-tag del">Removed</span>` : "";
  const btn = kind === "removed"
    ? `<button type="button" class="wl-row-btn undo" data-action="undo" aria-label="Undo remove ${escapeHtml(t)}">Undo</button>`
    : `<button type="button" class="wl-row-btn" data-action="remove" aria-label="Remove ${escapeHtml(t)}">✕</button>`;
  return `<li class="wl-row ${kind}" data-market="${m}" data-ticker="${escapeHtml(t)}">
      <div class="wl-row-main">
        <span class="wl-sym">${escapeHtml(t)}</span>
        ${name ? `<span class="wl-name">${escapeHtml(name)}</span>` : ""}
      </div>${tag}${btn}</li>`;
}

function wlRender() {
  MARKETS.forEach(m => {
    const listEl = document.getElementById(`wl-${m}-list`);
    document.getElementById(`wl-${m}-count`).textContent = wlEffective(m).length;

    if (WL.loading) {
      listEl.innerHTML = `<li class="wl-empty">Loading…</li>`;
    } else if (!WL.loaded) {
      listEl.innerHTML = "";
    } else {
      const rows = WL.base[m].map(t => wlRow(m, t, WL.removed[m].has(t) ? "removed" : "normal"))
        .concat(WL.added[m].map(t => wlRow(m, t, "added")));
      listEl.innerHTML = rows.length ? rows.join("") : `<li class="wl-empty">No stocks yet.</li>`;
    }
  });

  document.getElementById("wl-load-msg").textContent = WL.loadError;
  document.getElementById("wl-hint").hidden = WL.tickersState !== "missing";

  const n = wlPending();
  const bar = document.getElementById("wl-savebar");
  bar.hidden = n === 0;
  document.getElementById("wl-save-text").textContent =
    n + (n === 1 ? " pending change" : " pending changes");
  document.getElementById("wl-save").disabled = WL.saving;
  document.getElementById("wl-discard").disabled = WL.saving;
  document.getElementById("wl-save").textContent = WL.saving ? "Saving…" : "Save changes";
}

function wlMsg(m, text, kind) {
  const el = document.getElementById(`wl-${m}-msg`);
  el.textContent = text || "";
  el.className = "wl-msg" + (kind ? " " + kind : "");
}

function wlRenderToken() {
  WL.connected = !!getToken();
  const pill = document.getElementById("wl-token-status");
  pill.textContent = WL.connected ? "Connected" : "Not connected";
  pill.classList.toggle("on", WL.connected);
  document.getElementById("wl-token-row").hidden    = WL.connected;
  document.getElementById("wl-token-help").hidden   = WL.connected;
  document.getElementById("wl-token-forget").hidden = !WL.connected;
}

/* ── staging add / remove ─────────────────────────────────────────────── */

function wlNormalize(m, raw) {
  let t = String(raw || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!t) return { error: "Type a ticker or pick one from the list." };

  if (m === "il") {
    if (!t.endsWith(".TA")) t += ".TA";
    if (!/^[A-Z0-9&-]{1,12}\.TA$/.test(t)) return { error: "That doesn't look like a TASE symbol." };
  } else {
    if (t.endsWith(".TA")) return { error: "That's a Tel Aviv symbol — add it in the Tel Aviv list." };
    t = t.replace(/\./g, "-");               // BRK.B -> BRK-B (Yahoo style)
    if (!/^[A-Z0-9-]{1,10}$/.test(t)) return { error: "That doesn't look like a US ticker." };
  }
  return { ticker: t };
}

function wlStage(m, raw, fromList) {
  if (!WL.loaded) { wlMsg(m, "Still loading the watchlist…", "err"); return false; }
  const r = wlNormalize(m, raw);
  if (r.error) { wlMsg(m, r.error, "err"); return false; }
  const t = r.ticker;

  if (WL.removed[m].has(t)) {                 // re-adding something staged for deletion
    WL.removed[m].delete(t);
    wlMsg(m, `${t} restored.`, "ok");
  } else if (WL.base[m].includes(t) || WL.added[m].includes(t)) {
    wlMsg(m, `${t} is already in the list.`, "err");
    return false;
  } else {
    WL.added[m].push(t);
    const unknown = !fromList && WL.tickersState === "ready" && !WL.nameMap[m].has(t);
    wlMsg(m, unknown
      ? `${t} added (not in the suggestion list — it's checked on the next data refresh).`
      : `${t} added.`, "ok");
  }
  wlRender();
  return true;
}

function wlRemove(m, t) {
  const addedIdx = WL.added[m].indexOf(t);
  if (addedIdx >= 0) WL.added[m].splice(addedIdx, 1);   // un-stage a new one
  else WL.removed[m].add(t);                            // stage deletion of a saved one
  wlMsg(m, "");
  wlRender();
}
function wlUndo(m, t) {
  WL.removed[m].delete(t);
  wlRender();
}

/* ── autocomplete ─────────────────────────────────────────────────────── */

function wlSuggest(m, query) {
  const q = query.trim().toUpperCase();
  if (!q || !WL.tickers) return [];
  const have = new Set(wlEffective(m));
  const starts = [], names = [];

  for (const row of WL.tickers[m]) {
    const sym = row[0];
    if (have.has(sym)) continue;
    const bare = m === "il" ? sym.replace(/\.TA$/, "") : sym;
    if (bare.startsWith(q)) starts.push({ sym, bare, name: row[1] || "" });
    else if ((row[1] || "").toUpperCase().includes(q)) names.push({ sym, bare, name: row[1] || "" });
  }
  starts.sort((a, b) => a.bare.length - b.bare.length || a.bare.localeCompare(b.bare));
  return starts.concat(names).slice(0, 8);
}

function wlShowSuggest(m) {
  const input = document.getElementById(`wl-${m}-input`);
  const ul    = document.getElementById(`wl-${m}-suggest`);
  const items = wlSuggest(m, input.value);
  WL.suggestions[m] = items;
  WL.active[m] = -1;

  if (items.length === 0) {
    ul.hidden = true; ul.innerHTML = "";
    input.setAttribute("aria-expanded", "false");
    return;
  }
  ul.innerHTML = items.map((it, i) =>
    `<li role="option" id="wl-${m}-opt-${i}" data-ticker="${escapeHtml(it.sym)}">
       <span class="sym">${escapeHtml(it.bare)}</span>
       <span class="nm">${escapeHtml(it.name)}</span>
     </li>`).join("");
  ul.hidden = false;
  input.setAttribute("aria-expanded", "true");
}

function wlHideSuggest(m) {
  const ul = document.getElementById(`wl-${m}-suggest`);
  ul.hidden = true;
  document.getElementById(`wl-${m}-input`).setAttribute("aria-expanded", "false");
  WL.active[m] = -1;
}

function wlSetActive(m, idx) {
  const ul = document.getElementById(`wl-${m}-suggest`);
  const input = document.getElementById(`wl-${m}-input`);
  WL.active[m] = idx;
  ul.querySelectorAll("li").forEach((li, i) => li.classList.toggle("active", i === idx));
  if (idx >= 0) {
    input.setAttribute("aria-activedescendant", `wl-${m}-opt-${idx}`);
    const li = ul.children[idx];
    if (li && li.scrollIntoView) li.scrollIntoView({ block: "nearest" });
  } else {
    input.removeAttribute("aria-activedescendant");
  }
}

function wlPick(m, sym) {
  if (wlStage(m, sym, true)) {
    document.getElementById(`wl-${m}-input`).value = "";
    wlHideSuggest(m);
  }
}

function wlSubmitTyped(m) {
  const input = document.getElementById(`wl-${m}-input`);
  if (wlStage(m, input.value, false)) {
    input.value = "";
    wlHideSuggest(m);
  }
}

function wlBindInput(m) {
  const input = document.getElementById(`wl-${m}-input`);
  const ul    = document.getElementById(`wl-${m}-suggest`);

  input.addEventListener("input", () => { wlMsg(m, ""); wlShowSuggest(m); });
  input.addEventListener("focus", () => { if (input.value.trim()) wlShowSuggest(m); });
  input.addEventListener("blur",  () => wlHideSuggest(m));

  input.addEventListener("keydown", e => {
    const n = WL.suggestions[m].length;
    const open = !ul.hidden && n > 0;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) wlShowSuggest(m);
      if (WL.suggestions[m].length) wlSetActive(m, (WL.active[m] + 1) % WL.suggestions[m].length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (open) wlSetActive(m, WL.active[m] <= 0 ? n - 1 : WL.active[m] - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && WL.active[m] >= 0) wlPick(m, WL.suggestions[m][WL.active[m]].sym);
      else wlSubmitTyped(m);
    } else if (e.key === "Escape") {
      if (open) { e.stopPropagation(); wlHideSuggest(m); }
    }
  });

  // mousedown (not click) so it fires before the input's blur hides the list
  ul.addEventListener("mousedown", e => {
    const li = e.target.closest("li[data-ticker]");
    if (!li) return;
    e.preventDefault();
    wlPick(m, li.dataset.ticker);
  });
}

/* ── save / discard ───────────────────────────────────────────────────── */

function wlSaveMsg(text, kind) {
  const el = document.getElementById("wl-save-msg");
  el.textContent = text || "";
  el.className = "wl-msg wl-save-msg" + (kind ? " " + kind : "");
}

async function wlSave() {
  if (WL.saving || wlPending() === 0) return;
  if (!getToken()) {
    wlSaveMsg("Connect your GitHub token (top of this tab) to save.", "err");
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }

  WL.saving = true;
  wlSaveMsg("Saving to GitHub…");
  wlRender();

  try {
    const repoPath = `/repos/${GH_OWNER}/${GH_REPO}`;
    const repo   = await gh(repoPath);
    const branch = repo.default_branch || "main";

    // Re-read the latest file and apply our staged changes on top of it,
    // so we never overwrite edits made elsewhere in the meantime.
    const file   = await gh(`${repoPath}/contents/${GH_WATCHLIST_PATH}?ref=${encodeURIComponent(branch)}`);
    const remote = JSON.parse(b64decode(file.content));

    MARKETS.forEach(m => {
      const list = (Array.isArray(remote[m]) ? remote[m] : []).filter(t => !WL.removed[m].has(t));
      WL.added[m].forEach(t => { if (!list.includes(t)) list.push(t); });
      remote[m] = list;
    });

    await gh(`${repoPath}/contents/${GH_WATCHLIST_PATH}`, {
      method: "PUT",
      body: {
        message: "Update watchlist via dashboard",
        content: b64encode(formatWatchlist(remote)),
        sha: file.sha,
        branch,
      },
    });

    // The list is saved. Now ask GitHub to run the data refresh.
    let refreshNote = " A data refresh was started; new stocks appear in the US / Tel Aviv tabs in about 2 minutes (reload the page then).";
    try {
      await gh(`${repoPath}/actions/workflows/${GH_WORKFLOW_FILE}/dispatches`, {
        method: "POST", body: { ref: branch },
      });
    } catch (e) {
      refreshNote = " But the data refresh couldn't be started (" + e.message +
        "). It will pick up the change on the next scheduled run, or start it from the Actions tab.";
    }

    WL.base.us = remote.us.slice();
    WL.base.il = remote.il.slice();
    MARKETS.forEach(m => { WL.added[m] = []; WL.removed[m].clear(); wlMsg(m, ""); });
    wlSaveMsg("Saved." + refreshNote, "ok");
  } catch (e) {
    let msg = e.message;
    if (e.status === 401) msg = "GitHub rejected the token. Forget it and connect a new one.";
    else if (e.status === 403 || e.status === 404) msg = "The token isn't allowed to write to this repo (needs Contents: Read and write).";
    else if (e.status === 409 || e.status === 422) msg = "The file changed on GitHub while saving. Try again.";
    wlSaveMsg("Save failed: " + msg, "err");
  }

  WL.saving = false;
  wlRender();
}

function wlDiscard() {
  if (WL.saving) return;
  MARKETS.forEach(m => { WL.added[m] = []; WL.removed[m].clear(); wlMsg(m, ""); });
  wlSaveMsg("");
  wlRender();
}

/* ── token connect / forget ───────────────────────────────────────────── */

function wlTokenMsg(text, kind) {
  const el = document.getElementById("wl-token-msg");
  el.textContent = text || "";
  el.className = "wl-msg" + (kind ? " " + kind : "");
}

async function wlConnect() {
  const input = document.getElementById("wl-token-input");
  const btn   = document.getElementById("wl-token-save");
  const value = input.value.trim();
  if (!value) { wlTokenMsg("Paste your token first.", "err"); return; }

  setToken(value);
  btn.disabled = true;
  wlTokenMsg("Checking…");
  try {
    const repo = await gh(`/repos/${GH_OWNER}/${GH_REPO}`);
    if (repo.permissions && repo.permissions.push === false) {
      throw Object.assign(new Error("This token can read the repo but not write to it."), { status: 0 });
    }
    input.value = "";
    wlTokenMsg("Connected.", "ok");
    // Reload the list from GitHub so it is the freshest copy (unless edits are staged).
    if (wlPending() === 0) {
      try { await wlLoadBase(); WL.loaded = true; WL.loadError = ""; } catch (e) { /* keep old */ }
    }
  } catch (e) {
    setToken("");
    wlTokenMsg(
      e.status === 401 ? "GitHub rejected this token."
      : e.status === 404 ? "This token has no access to the repository."
      : e.message, "err");
  }
  btn.disabled = false;
  wlRenderToken();
  wlRender();
}

function wlForget() {
  setToken("");
  wlTokenMsg("Token removed from this browser.", "ok");
  wlRenderToken();
}

/* ── bootstrap for the Watchlists tab ─────────────────────────────────── */

function initWatchlistManager() {
  MARKETS.forEach(wlBindInput);

  document.getElementById("panel-watchlists").addEventListener("click", e => {
    const addBtn = e.target.closest(".wl-add-btn");
    if (addBtn) { wlSubmitTyped(addBtn.dataset.market); return; }

    const rowBtn = e.target.closest(".wl-row-btn");
    if (rowBtn) {
      const row = rowBtn.closest(".wl-row");
      const m = row.dataset.market, t = row.dataset.ticker;
      if (rowBtn.dataset.action === "undo") wlUndo(m, t); else wlRemove(m, t);
    }
  });

  document.getElementById("wl-save").addEventListener("click", wlSave);
  document.getElementById("wl-discard").addEventListener("click", wlDiscard);
  document.getElementById("wl-token-save").addEventListener("click", wlConnect);
  document.getElementById("wl-token-forget").addEventListener("click", wlForget);
  document.getElementById("wl-token-input").addEventListener("keydown", e => {
    if (e.key === "Enter") { e.preventDefault(); wlConnect(); }
  });

  // Don't lose staged changes by accident.
  window.addEventListener("beforeunload", e => {
    if (wlPending() > 0) { e.preventDefault(); e.returnValue = ""; }
  });

  wlRenderToken();
}

init();
initTabs();
initWatchlistManager();
