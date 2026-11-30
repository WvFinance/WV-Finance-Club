// Checks the numbers in a brief against real closing prices, and drops weak news sources.
// Used by the free morning refresh (scripts/morning-briefs.mjs save) and the instant brief server.
// No packages needed, so it runs anywhere.

// Sites and article types that aren't news: price "predictions", copied or machine-written
// round-ups, and market-data pages that guess. A brief can't use them as a source.
const WEAK_SITES = /(^|\.)(blockchain\.news|coincodex\.com|tradersunion\.com|traders-union\.com|biggo\.com|vistapglobal\.com|stocksregister\.com|marketbeat\.com\/instant-alerts|newsbreak\.com|financefeeds\.com|coinpedia\.org|changelly\.com|benzinga\.com\/insights|thecryptobasic\.com|ad-hoc-news\.de)$/i;
const WEAK_OUTLETS = /^(blockchain\.news|coincodex|traders union|biggo( finance)?|vista partners|stocks register|newsbreak|coinpedia|changelly|the crypto basic|ad-hoc-news)$/i;
const WEAK_TITLES = /\bprice predictions?\b|\bprice forecast\b|\bprediction(s)? (for )?20\d\d\b|\bcould (soar|skyrocket|explode|hit \$)|\b(buy|sell) (it )?now\b|\bto buy (now|before)\b|\bmillionaire\b/i;

function host(url) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } }
function hostPath(url) { try { const u = new URL(url); return u.hostname.replace(/^www\./, "") + u.pathname; } catch { return ""; } }

// True for a source a brief shouldn't lean on. Google News links hide the real site, so the outlet
// name and title are checked too.
export function isWeakSource(s) {
  if (!s) return true;
  const h = host(s.url || ""), hp = hostPath(s.url || "");
  return WEAK_SITES.test(h) || WEAK_SITES.test(hp.split("/").slice(0, 2).join("/")) || WEAK_OUTLETS.test(String(s.outlet || "").trim()) || WEAK_TITLES.test(String(s.title || ""));
}

export function splitSources(sources) {
  const kept = [], dropped = [];
  for (const s of sources || []) (isWeakSource(s) ? dropped : kept).push(s);
  return { kept, dropped };
}

// Brief ticker -> its row in data/prices.json.
const PRICE_ROW = { SP500: "^GSPC", NASDAQ: "^IXIC", DJIA: "^DJI", RUT: "^RUT", BTC: "BTC", ETH: "ETH" };
export function seriesFor(ticker, prices) {
  const row = prices?.closes?.[PRICE_ROW[ticker] || ticker];
  if (!row || !prices.dates) return null;
  return { dates: prices.dates, closes: row };
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_RE = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?\\s+(\\d{1,2})";

// "Nov 27" -> "2026-11-27", using the year of the newest price day (or the year before, for a December date in January).
function isoDay(mon, day, newest) {
  const m = MONTHS[mon.slice(0, 4).toLowerCase().replace(/\.$/, "")] || MONTHS[mon.slice(0, 3).toLowerCase()];
  if (!m) return null;
  let y = Number(newest.slice(0, 4));
  if (m > Number(newest.slice(5, 7)) + 1) y -= 1;
  return `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function num(s) {
  const m = String(s).replace(/[−–]/g, "-").match(/-?\$?\s*-?[\d,]*\.?\d+/);
  if (!m) return null;
  const v = Number(m[0].replace(/[$,\s]/g, ""));
  return Number.isFinite(v) ? v : null;
}

const fmt = v => v.toLocaleString("en-US", { maximumFractionDigits: 2 });

// Problems with the numbers in a brief, as plain sentences. Empty when everything matches.
// series: { dates: ["2026-11-27", ...], closes: [322.96, ...] } for this ticker (null = nothing to check against).
export function numberProblems(brief, series, { crypto = false } = {}) {
  if (!series || !series.dates?.length) return [];
  const problems = [];
  const { dates, closes } = series;
  const newest = dates.at(-1);
  const closeOn = d => { const i = dates.indexOf(d); return i >= 0 && closes[i] != null ? closes[i] : null; };
  const prevClose = d => { const i = dates.indexOf(d); for (let j = i - 1; j >= 0; j--) if (closes[j] != null) return closes[j]; return null; };
  let last = null, lastDay = null;
  for (let i = closes.length - 1; i >= 0; i--) if (closes[i] != null) { last = closes[i]; lastDay = dates[i]; break; }
  if (last == null) return [];
  // Crypto trades all day and night, so its "close" depends on the hour; give it more room.
  const priceRoom = crypto ? 0.05 : 0.01;
  const dateIn = text => { const m = String(text || "").match(new RegExp(MONTH_RE, "i")); return m ? isoDay(m[1], m[2], newest) : null; };

  for (const k of brief.keyNumbers || []) {
    const label = String(k.label || ""), value = String(k.value || ""), note = String(k.note || "");
    // The price itself: "Stock price $322.96" or "Index level 7,297.49".
    if (/^(stock )?price$|index level|^level$|^share price$/i.test(label.trim()) && !/%/.test(value)) {
      const v = num(value);
      if (v == null || v <= 0) continue;
      const d = dateIn(note);
      const real = d && closeOn(d) != null ? closeOn(d) : last;
      const room = /about|~|around/i.test(value) ? Math.max(priceRoom, 0.03) : priceRoom;
      if (Math.abs(v / real - 1) > room) problems.push(`"${label}" says ${value}, but the close on ${d && closeOn(d) != null ? d : lastDay} was ${fmt(real)}. Use the real closing price.`);
    }
    // One day's move: label is the day ("Friday", "Today", "Nov 27") and the value is a %.
    if (/%/.test(value) && /^(today|monday|tuesday|wednesday|thursday|friday|on (mon|tues|wednes|thurs|fri)day)$|^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}$/i.test(label.trim())) {
      const v = num(value);
      const d = dateIn(label) || (/today/i.test(label) ? newest : null) || (() => {
        // "Friday": the newest price day that is a Friday.
        const want = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].findIndex(w => label.toLowerCase().includes(w));
        for (let i = dates.length - 1; i >= 0; i--) if (new Date(dates[i] + "T12:00:00Z").getUTCDay() === want) return dates[i];
        return null;
      })();
      const c = d && closeOn(d), p = d && prevClose(d);
      if (v != null && c && p) {
        const real = (c / p - 1) * 100;
        if (Math.abs(v - real) > (crypto ? 1.5 : 0.15)) problems.push(`"${label}" says ${value}, but ${d}'s close-to-close move was ${real >= 0 ? "+" : ""}${real.toFixed(2)}%.`);
      }
    }
  }

  // Prices named with a date in the text: "fell from $346.19 on November 13 to $310.53 on November 20".
  const text = [brief.headline, brief.whyMoved, brief.summary, ...(brief.bull || []), ...(brief.bear || []),
    ...(brief.keyNumbers || []).map(k => `${k.value} ${k.note || ""}`)].filter(Boolean).join(" \n ");
  const priceOnDay = new RegExp(`(\\$\\s?[\\d,]+(?:\\.\\d+)?|\\b\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?\\b)(?:\\s*(?:a share|per share|points))?\\s+(?:on|by|at the close on|at Friday's close,?)\\s+(?:\\w+day,?\\s+)?${MONTH_RE}`, "gi");
  for (const m of text.matchAll(priceOnDay)) {
    const v = num(m[1]), d = isoDay(m[2], m[3], newest), c = d && closeOn(d);
    if (v == null || !c) continue;
    // Point changes ("+114.71 points on Nov 27") aren't the level; only compare numbers near the close.
    if (v < c * 0.5 || v > c * 1.5) continue;
    if (Math.abs(v / c - 1) > priceRoom) problems.push(`The text says ${m[1].trim()} on ${d}, but that day's close was ${fmt(c)}.`);
  }
  return [...new Set(problems)];
}

// Last close and the one before, from Finnhub (instant briefs only; the free key allows /quote).
export async function finnhubQuote(ticker, key) {
  if (!key) return null;
  const res = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(ticker)}&token=${encodeURIComponent(key)}`);
  if (!res.ok) return null;
  const q = await res.json();
  return q && q.c > 0 ? { price: q.c, prev: q.pc > 0 ? q.pc : null, at: q.t ? new Date(q.t * 1000) : new Date() } : null;
}

// Instant briefs: the "Stock price" key number must match the real price. A wrong one is replaced
// with the real price, so the site never shows a made-up price. Returns what was fixed.
export function fixPriceNumber(brief, quote) {
  if (!quote) return [];
  const fixed = [];
  for (const k of brief.keyNumbers || []) {
    if (!/^(stock )?price$|^share price$/i.test(String(k.label || "").trim()) || /%/.test(k.value)) continue;
    const v = num(k.value);
    if (v != null && v > 0 && Math.abs(v / quote.price - 1) <= 0.03) continue;
    fixed.push(`${k.value} -> $${quote.price.toFixed(2)}`);
    k.value = "$" + quote.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    k.note = "latest price";
  }
  return fixed;
}
