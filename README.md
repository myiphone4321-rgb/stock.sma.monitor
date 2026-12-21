<!-- readme-v2 -->
# SMA Monitor

Tracks your watchlist of US and Tel Aviv Stock Exchange (TASE) tickers, and
shows which ones are currently trading above or below their 20-day and
50-day simple moving averages — and when they last crossed.

A GitHub Action fetches fresh prices twice a day and commits the results
straight into the repo. A static dashboard on GitHub Pages reads that data —
no server, no database, no build step.

## The dashboard

The dashboard has three tabs:

- **US** — your US stocks, with the most recent crossers at the top.
- **Tel Aviv** — your TASE stocks, same layout.
- **Watchlists** — add and remove stocks in both lists (see
  [Managing your watchlist](#managing-your-watchlist)).

The header stays visible on every tab. The scrolling tape under the tabs
shows only the stocks of the current tab's market that crossed in the latest
run, and is hidden on the Watchlists tab. The tab is kept in the URL
(`#us`, `#il`, `#watchlists`), so you can bookmark each one.

## How it's organized

```
docs/                       <- this is the GitHub Pages site root
  index.html                <- dashboard (US / Tel Aviv / Watchlists tabs)
  style.css
  app.js
  data/
    watchlist.json          <- YOUR list of tickers (edited from the Watchlists tab)
    tickers.json            <- generated: autocomplete list (symbols + names)
    status.json             <- generated: current SMA status per ticker
    prices/                 <- generated: per-ticker price history (for charts)
scripts/
  fetch_and_update.py       <- fetches prices, computes SMAs, writes docs/data/*
  build_tickers.py          <- builds docs/data/tickers.json for autocomplete
  extra_tickers.json        <- optional: your own extra autocomplete entries
.github/workflows/
  fetch.yml                 <- runs the fetch script twice a day automatically
requirements.txt
```

## One-time setup

1. **Push this project** to `myiphone4321-rgb/stock.sma.monitor` on GitHub
   (or wherever you keep it).

2. **Enable GitHub Pages**
   Repo → Settings → Pages → Source: "Deploy from a branch" → Branch:
   `main`, folder: `/docs` → Save.
   Your dashboard will be live at:
   `https://myiphone4321-rgb.github.io/stock.sma.monitor/`

3. **Check Actions permissions**
   Repo → Settings → Actions → General → "Workflow permissions" → make sure
   **"Read and write permissions"** is selected. This lets the scheduled
   workflow commit updated data back to the repo using the built-in
   `GITHUB_TOKEN` — the *scheduled fetching* needs no token from you.

4. **Run it once manually** so there's data to look at right away:
   Repo → Actions → "Fetch stock data" → Run workflow.
   After it finishes (~1–2 min), refresh the dashboard.

5. **(Optional) Build the autocomplete list** so the Watchlists tab can
   suggest stocks as you type:

   ```bash
   pip install -U yfinance
   python scripts/build_tickers.py
   ```

   Commit and push the resulting `docs/data/tickers.json`. See
   [Autocomplete list](#autocomplete-list).

6. **(Optional) Connect a GitHub token** if you want to add and remove stocks
   from the dashboard itself. See [Managing your watchlist](#managing-your-watchlist).

From here the data updates itself.

## Managing your watchlist

### From the dashboard (Watchlists tab)

Open the **Watchlists** tab. It shows your US and Tel Aviv lists, each with
its own **Add** box and a ✕ next to every stock.

- **Add:** start typing a ticker or a company name and pick from the
  dropdown (arrow keys + Enter, or click). Typing a symbol that isn't in the
  list and pressing Add also works. Tel Aviv symbols get `.TA` added
  automatically, and US symbols like `BRK.B` are written as `BRK-B`.
- **Delete:** press ✕. Press **Undo** on a removed stock to bring it back.
- **Changes are staged.** Added stocks are marked *New* and removed ones are
  struck through, but nothing is saved until you press **Save changes**
  (or **Discard** to drop them).
- **Saving** commits `docs/data/watchlist.json` to the repo and starts the
  "Fetch stock data" workflow, so new stocks have data about 2 minutes later.
  Reload the page then. The save is applied on top of the latest file on
  GitHub, so it won't overwrite edits made elsewhere in the meantime.

**One-time token setup (needed only to save):** the page has no server, so it
saves through the GitHub API using a token you create.

1. Go to <https://github.com/settings/personal-access-tokens/new>.
2. Name it (e.g. `sma-monitor`) and choose an expiration.
3. Repository access → **Only select repositories** → `stock.sma.monitor`.
4. Repository permissions → **Contents: Read and write** and
   **Actions: Read and write**.
5. Generate the token and copy it right away — GitHub shows it only once.
6. On the dashboard, open **Watchlists**, paste it into the **GitHub access**
   box and press **Connect**.

The token is stored only in that browser's local storage and is never
committed to the repo. On another device or browser, paste it again. **Forget
token** removes it. When the token expires, create a new one the same way.
Anyone can *view* the dashboard, but only someone with the token can change
the list.

### By editing the file

You can still edit `docs/data/watchlist.json` directly on GitHub (or locally
and push):

```json
{
  "us": ["AAPL", "MSFT", "NVDA"],
  "il": ["TEVA.TA", "ICL.TA", "POLI.TA"]
}
```

- US tickers: plain symbol, e.g. `"TSLA"`.
- TASE tickers: append `.TA`, e.g. `"TEVA.TA"` — that's the standard Yahoo
  Finance suffix for Tel Aviv Stock Exchange listings, which is what the
  fetch script uses.

Whatever's in this file is picked up automatically on the next scheduled
run (or the next manual run). Removing a ticker also deletes its stored
price history on the next run.

## Autocomplete list

The suggestions in the Watchlists tab come from `docs/data/tickers.json`
(`{"us": [["AAPL", "Apple Inc."], ...], "il": [["TEVA.TA", "Teva ..."], ...]}`).
Build or refresh it with:

```bash
python scripts/build_tickers.py
```

- **US** symbols come from the NASDAQ Trader symbol directory (NASDAQ, NYSE
  and AMEX listings).
- **Tel Aviv** symbols come from the Yahoo Finance screener via `yfinance`
  (needs `yfinance >= 0.2.54`; run `pip install -U yfinance`).
- Everything already in the old `tickers.json`, in `watchlist.json`, and in
  `scripts/extra_tickers.json` is always kept, so nothing you track ever
  drops out of the list.

To add stocks the sources miss, create `scripts/extra_tickers.json`:

```json
{
  "us": [["SYM", "Company name"]],
  "il": [["ABCD.TA", "Company name"]]
}
```

then run the script again and commit `docs/data/tickers.json`. If the file is
missing, the Watchlists tab still works — you just won't get suggestions.

## When it runs

Two scheduled runs a day (times are UTC, so they shift slightly across DST,
which is fine since we only need each day's closing price):

- **~16:00 UTC, Sun–Thu** — shortly after the Tel Aviv Stock Exchange closes
- **~21:30 UTC, Mon–Fri** — shortly after the US market closes

You can also trigger a run manually any time from the Actions tab, and saving
a change on the Watchlists tab starts one automatically.

## Data retention

Each run keeps roughly the **last 6 months (135 trading days)** of price
history per ticker and discards anything older — that's the file written to
`docs/data/prices/<TICKER>.json`. Tickers removed from the watchlist have
their stored files deleted entirely on the next run.

## How "crossed" is determined

For each ticker, the script compares the daily close to SMA20 and SMA50 and
labels each day "above" or "below". The **last cross date** is the most
recent day that label flipped. The dashboard sorts each market tab so
whichever stocks crossed most recently (on either SMA) appear at the top.
The scrolling ticker tape highlights anything that crossed in *today's* run
specifically, for the market of the tab you're on.

## Running it locally

```bash
pip install -r requirements.txt
python scripts/fetch_and_update.py
```

Then serve the dashboard from inside `docs/`:

```bash
cd docs
python -m http.server
```

and open <http://localhost:8000>. (Opening `docs/index.html` straight from
disk can fail because browsers often block `fetch()` of local JSON files
under `file://`.) Saving from the Watchlists tab still goes to GitHub, not to
your local files.

## Notes

- Price data comes from Yahoo Finance via the `yfinance` library — free, no
  API key needed, but not guaranteed real-time or 100% uptime. If a ticker
  fails to fetch on a given run, it's skipped and retried on the next run.
  A mistyped symbol added from the Watchlists tab shows up this way.
- Deleted stocks stay visible in the US / Tel Aviv tabs until the next data
  refresh finishes.
- This is informational only, not investment advice.
