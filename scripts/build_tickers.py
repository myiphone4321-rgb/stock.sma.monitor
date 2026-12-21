#!/usr/bin/env python3
"""
Builds docs/data/tickers.json — the list behind the autocomplete box in the
Watchlists tab.

    python scripts/build_tickers.py

Sources
  US        NASDAQ Trader symbol directory (all NASDAQ / NYSE / AMEX listings)
  Tel Aviv  Yahoo Finance screener through yfinance (needs yfinance >= 0.2.54:
            pip install -U yfinance), with a search-based fallback

Always merged in, so nothing you already track is ever missing:
  * the previous tickers.json
  * the symbols in docs/data/watchlist.json
  * scripts/extra_tickers.json (optional, your own additions), format:
        {"us": [["SYM", "Company name"]], "il": [["ABCD.TA", "Company name"]]}

Re-run it whenever you want fresh listings, then commit tickers.json.
"""
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "data" / "tickers.json"
WATCHLIST = ROOT / "docs" / "data" / "watchlist.json"
EXTRA = ROOT / "scripts" / "extra_tickers.json"

NASDAQ_FILES = [
    "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt",
    "https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt",
]
SKIP_NAME = re.compile(r"\b(warrants?|rights?|units?|preferred|notes?|debentures?)\b", re.I)


def load_json(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}


def fetch_text(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (sma-monitor)"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", "replace")


def parse_pipe(text):
    lines = [l for l in text.splitlines() if l.strip()]
    header = lines[0].split("|")
    for line in lines[1:]:
        if line.startswith("File Creation Time"):
            continue
        parts = line.split("|")
        if len(parts) == len(header):
            yield dict(zip(header, parts))


def us_from_nasdaq():
    out = {}
    for url in NASDAQ_FILES:
        try:
            text = fetch_text(url)
        except Exception as e:
            print(f"  ! could not download {url}: {e}")
            continue
        for row in parse_pipe(text):
            sym = (row.get("Symbol") or row.get("ACT Symbol") or "").strip().upper()
            full = (row.get("Security Name") or "").strip()
            if not sym or row.get("Test Issue") == "Y" or SKIP_NAME.search(full):
                continue
            sym = sym.replace(".", "-")           # Yahoo style: BRK.B -> BRK-B
            if not re.fullmatch(r"[A-Z0-9-]{1,10}", sym):
                continue
            out[sym] = full.split(" - ")[0].strip()
    return out


def il_from_screener():
    import yfinance as yf
    query = yf.EquityQuery("eq", ["exchange", "TLV"])
    out, offset, size = {}, 0, 250
    while True:
        resp = yf.screen(query, offset=offset, size=size,
                         sortField="intradaymarketcap", sortAsc=False)
        quotes = resp.get("quotes", [])
        for q in quotes:
            sym = q.get("symbol", "")
            if sym.endswith(".TA"):
                out[sym] = q.get("longName") or q.get("shortName") or ""
        offset += size
        if not quotes or offset >= resp.get("total", 0) or offset > 5000:
            break
        time.sleep(0.5)
    return out


def il_from_search():
    import string
    import yfinance as yf
    out = {}
    for ch in string.ascii_uppercase:
        try:
            res = yf.Search(f"{ch}.TA", max_results=25, news_count=0)
            for q in res.quotes:
                sym = q.get("symbol", "")
                if sym.endswith(".TA") and q.get("quoteType") == "EQUITY":
                    out[sym] = q.get("longname") or q.get("shortname") or ""
        except Exception:
            pass
        time.sleep(0.3)
    return out


def merge(*sources):
    merged = {}
    for src in sources:
        for sym, name in src.items():
            if sym not in merged or (name and not merged[sym]):
                merged[sym] = name
    return merged


def rows_to_dict(rows):
    return {r[0]: (r[1] if len(r) > 1 else "") for r in rows or []}


def main():
    prev = load_json(OUT)
    extra = load_json(EXTRA)
    wl = load_json(WATCHLIST)

    print("US: downloading NASDAQ Trader symbol lists ...")
    us_new = us_from_nasdaq()
    print(f"  {len(us_new)} symbols")

    print("Tel Aviv: querying Yahoo Finance screener ...")
    il_new = {}
    try:
        il_new = il_from_screener()
    except Exception as e:
        print(f"  ! screener failed ({e}); trying search fallback")
    if len(il_new) < 50:
        try:
            il_new = merge(il_new, il_from_search())
        except Exception as e:
            print(f"  ! search fallback failed ({e})")
    print(f"  {len(il_new)} symbols")

    us = merge(us_new, rows_to_dict(prev.get("us")), rows_to_dict(extra.get("us")),
               {t: "" for t in wl.get("us", [])})
    il = merge(il_new, rows_to_dict(prev.get("il")), rows_to_dict(extra.get("il")),
               {t: "" for t in wl.get("il", [])})

    result = {
        "us": [[s, n] for s, n in sorted(us.items())],
        "il": [[s, n] for s, n in sorted(il.items())],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(result, separators=(",", ":"), ensure_ascii=False),
                   encoding="utf-8")
    print(f"Wrote {OUT}  (US {len(result['us'])}, Tel Aviv {len(result['il'])}, "
          f"{OUT.stat().st_size // 1024} KB)")

    if len(il_new) < 50:
        print("\nNote: the Tel Aviv list looks incomplete. Update yfinance "
              "(pip install -U yfinance) and re-run, or add missing stocks to "
              "scripts/extra_tickers.json. Typing a symbol by hand always works.")
        return 1 if len(result["il"]) == 0 else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
