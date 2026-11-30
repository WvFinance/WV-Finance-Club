// Free morning refresh: Claude (the scheduled task in Charlie's Claude account) writes the briefs itself,
// with no API key, and this script keeps them in exactly the same format as the paid weekly refresh.
//
//   node scripts/morning-briefs.mjs rules        the brief instructions (the same ones the API refresh uses)
//   node scripts/morning-briefs.mjs list         every brief to check, with when it was last written
//                                                (the market, every Class Portfolio stock, and stocks people own in Paper Trading)
//   node scripts/morning-briefs.mjs save <dir>   checks <dir>/<TICKER>.json files and puts them into data/news.json
//                                                Before noon (Chicago) it also marks every brief as checked today,
//                                                so a skipped brief (no new news) shows today's date on the site.
//   node scripts/morning-briefs.mjs checked      marks every brief as checked for news today (no rewrite)
//   node scripts/morning-briefs.mjs recap <file> checks the after-close market recap (the "Why" on the Portfolio tab)
//                                                and puts it into data/news.json as "market"
//
// Run from brief-server/. Needs no packages.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { SYSTEM, parseBrief } from "../src/brief-format.js";
import { briefJobs, mergeBrief } from "../src/jobs.js";
import { allPicks } from "./picks.mjs";
import { numberProblems, seriesFor, splitSources } from "../src/fact-check.js";

const NEWS = new URL("../../data/news.json", import.meta.url);
const news = JSON.parse(readFileSync(NEWS, "utf8"));
const [mode, dir] = process.argv.slice(2);
const picks = allPicks();
const jobs = briefJobs(news, picks);

// Stocks people own in Paper Trading get briefs too. data/owned.json is saved every weekday by the
// "Update prices" workflow (supabase/owned-stocks.sql: tickers and owner counts only, most-owned first, at most 40).
function ownedTickers() {
  try {
    const f = new URL("../../data/owned.json", import.meta.url);
    if (!existsSync(f)) return [];
    return (JSON.parse(readFileSync(f, "utf8")).tickers || []).filter(x => x && /^[A-Z][A-Z0-9.\-]{0,9}$/.test(x.ticker));
  } catch (e) { return []; }
}
const MARKET_TICKERS = new Set(jobs.map(j => j.ticker));
for (const o of ownedTickers()) {
  if (MARKET_TICKERS.has(o.ticker) || jobs.some(j => j.ticker === o.ticker)) continue;
  jobs.push({ ticker: o.ticker, subject: `${o.ticker} (owned by ${o.owners} Paper Trading ${o.owners === 1 ? "player" : "players"})`,
    base: news.briefs.find(b => b.ticker === o.ticker) || { ticker: o.ticker, symbol: o.ticker } });
}

// "checkedAt" = the last time someone looked for news about this stock. When there was no new news the brief
// is left alone (its updatedAt stays old), but the site shows "Checked <today> · no new news since <updatedAt>".
function markAllChecked() {
  const now = new Date().toISOString();
  let n = 0;
  for (const j of jobs) {
    const b = news.briefs.find(x => x.ticker === j.ticker);
    if (b) { b.checkedAt = now; n++; }
  }
  return n;
}
// The morning task checks every brief; the evening task only rewrites the market ones.
const chicagoHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(new Date()));

if (mode === "rules") {
  console.log(SYSTEM);
} else if (mode === "list") {
  for (const j of jobs) {
    const b = j.base || {};
    const newest = (b.sources || []).map(s => s.date).filter(Boolean).join("; ");
    console.log([j.ticker, j.subject, `last written: ${b.updatedAt || (b.headline ? news.updated : "never, write it")}`,
      `last headline: ${b.headline || "-"}`, `source dates: ${newest || "-"}`, `next event: ${b.nextEvent || "-"}`].join("\n  "));
  }
} else if (mode === "save") {
  if (!dir) throw new Error("Use: save <folder with TICKER.json files>");
  let saved = 0, bad = 0;
  // Real closing prices to check each brief's numbers against: data/prices.json, or Yahoo's daily
  // chart for a stock that isn't in it (Paper Trading stocks). If neither can be read, prices aren't checked.
  const prices = JSON.parse(readFileSync(new URL("../../data/prices.json", import.meta.url), "utf8"));
  async function closesFor(ticker) {
    const s = seriesFor(ticker, prices);
    if (s) return s;
    try {
      const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker.replace(".", "-"))}?range=3mo&interval=1d`, { headers: { "User-Agent": "Mozilla/5.0" } });
      const r = (await res.json()).chart.result[0];
      const tz = r.meta.exchangeTimezoneName || "America/New_York";
      const day = t => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(t * 1000));
      return { dates: r.timestamp.map(day), closes: r.indicators.quote[0].close.map(c => c == null ? null : Math.round(c * 100) / 100) };
    } catch (e) {
      console.log(`${ticker}: no closing prices to check against (${e.message}), numbers not checked.`);
      return null;
    }
  }
  // No folder (every brief skipped as no new news) is fine: the briefs still get marked as checked below.
  const files = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith(".json")) : [];
  for (const f of files) {
    const ticker = f.slice(0, -5).toUpperCase();
    const job = jobs.find(j => j.ticker === ticker);
    try {
      if (!job) throw new Error("not a brief on the site");
      // Same checks as the paid refresh: all fields, a real sentiment, at least 3 sources, no unfinished drafts.
      const b = parseBrief(readFileSync(join(dir, f), "utf8"), 3);
      for (const k of ["bull", "bear"]) if (!Array.isArray(b[k]) || b[k].length < 2) throw new Error(`${k} needs 3 short reasons`);
      if (typeof b.about !== "string" || b.about.trim().length < 20) throw new Error('about needs 1 or 2 sentences on what the company does and its main products');
      // The fuller format (2026-11-16): key numbers, why it moved + what it means for the money, what to watch next.
      if (!Array.isArray(b.keyNumbers) || b.keyNumbers.filter(k => k && k.label && k.value).length < 3) throw new Error("keyNumbers needs 4 {label, value, note} numbers that matter for this company");
      if (typeof b.whyMoved !== "string" || b.whyMoved.trim().length < 150) throw new Error("whyMoved needs a 3 to 5 sentence paragraph: the move with dates and prices, its cause, and what it means for the money");
      if (!Array.isArray(b.watch) || b.watch.some(w => !w || !w.what)) throw new Error('watch must be a list of {date, what} (empty [] if no dates are known)');
      if (typeof b.nextEvent !== "string") throw new Error("nextEvent must be a string (empty if none)");
      if (b.headline.length > 100) throw new Error("headline is too long");
      // Fact check (2026-11-29): no price-prediction or copy-paste sites as sources, and every price,
      // index level and one-day % move must match the real close.
      const { kept, dropped } = splitSources(b.sources);
      if (dropped.length) console.log(`${ticker}: left out weak sources: ${dropped.map(s => s.outlet || s.url).join(", ")}`);
      if (kept.length < 3) throw new Error(`only ${kept.length} good sources after leaving out prediction and copy-paste sites (${dropped.map(s => s.outlet).join(", ")}). Use Reuters, AP, CNBC, Bloomberg, WSJ, Barron's, Yahoo Finance, MarketWatch, Investopedia, The Motley Fool or the company's own press release`);
      b.sources = kept;
      const wrong = numberProblems(b, await closesFor(ticker), { crypto: !!job.base?.crypto || ["BTC", "ETH"].includes(ticker) });
      if (wrong.length) throw new Error(`numbers don't match real closing prices: ${wrong.join(" ")}`);
      mergeBrief(news, job, b);
      saved++;
      console.log(`${ticker}: saved, ${b.sentiment}, ${b.sources.length} sources: ${b.headline}`);
    } catch (e) {
      bad++;
      console.log(`${ticker}: NOT saved (${e.message}). Fix the file and run save again.`);
    }
  }
  const checked = chicagoHour < 12 ? markAllChecked() : 0;
  if (saved || checked) {
    news.updated = new Date().toISOString().slice(0, 10);
    writeFileSync(NEWS, JSON.stringify(news, null, 1) + "\n");
  }
  console.log(`Saved ${saved} briefs, ${bad} need fixing.${checked ? ` Marked ${checked} briefs as checked today.` : ""}`);
  if (bad) process.exit(1);
} else if (mode === "checked") {
  const n = markAllChecked();
  news.updated = new Date().toISOString().slice(0, 10);
  writeFileSync(NEWS, JSON.stringify(news, null, 1) + "\n");
  console.log(`Marked ${n} briefs as checked today.`);
} else if (mode === "recap") {
  // The evening task writes { date, why, sources } after the market closes. The date must be the newest
  // day in data/prices.json, so the "Why" always matches the % moves shown next to it.
  if (!dir) throw new Error("Use: recap <file.json>");
  const prices = JSON.parse(readFileSync(new URL("../../data/prices.json", import.meta.url), "utf8"));
  const last = (prices.dates || []).at(-1);
  const r = JSON.parse(readFileSync(dir, "utf8"));
  const why = String(r.why || "").trim();
  const sentences = why.split(/(?<=[.!?])\s+(?=[A-Z0-9"])/).filter(Boolean);
  const problems = [];
  if (r.date !== last) problems.push(`date is ${r.date}, but the newest price day is ${last} (pull again, or wait for "Update closing prices")`);
  if (sentences.length < 2 || sentences.length > 4) problems.push(`why needs 2 to 4 sentences (has ${sentences.length})`);
  if (why.length > 520) problems.push(`why is too long (${why.length} characters, max 520)`);
  const sources = Array.isArray(r.sources) ? r.sources.filter(s => s && s.url && s.outlet && s.title) : [];
  if (sources.length < 2 || new Set(sources.map(s => s.outlet)).size < 2) problems.push("needs at least 2 sources from 2 different news sites");
  if (problems.length) { console.log(`Recap NOT saved: ${problems.join("; ")}. Fix the file and run recap again.`); process.exit(1); }
  news.market = { date: r.date, why, sources: sources.map(({ title, url, outlet, date }) => ({ title, url, outlet, date: date || "" })), updatedAt: new Date().toISOString() };
  writeFileSync(NEWS, JSON.stringify(news, null, 1) + "\n");
  console.log(`Recap saved for ${r.date}: ${why}`);
} else {
  console.error("Use: rules, list, save <dir>, checked or recap <file>");
  process.exit(1);
}
