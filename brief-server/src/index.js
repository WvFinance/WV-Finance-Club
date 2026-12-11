// WV Finance Club brief server.
// GET /brief?symbol=NASDAQ:AMD returns a news brief in the same shape as data/news.json.
// Briefs are saved for a day so the same stock is only written once a day.
import { writeBrief } from "./gemini.js";
import { checkFeeds } from "./news.js";
import { handleSuggest } from "./suggest.js";
import { handleSupabase } from "./proxy.js";
import { handleCongress } from "./congress.js";
import { findListing } from "./funds.js";
import { handleRatings } from "./ratings.js";

// Saved instant briefs. "brief2:" since the fuller format (key numbers, why it moved, what to watch), so old-format copies aren't served.
const BRIEF_KEY = "brief2:";
const DAY = 24 * 60 * 60;

function cors(env, origin) {
  // ALLOWED_ORIGIN can list several addresses, separated by commas.
  const allowed = String(env.ALLOWED_ORIGIN || "").split(",").map((s) => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin || "");
  return {
    "Access-Control-Allow-Origin": ok ? origin : allowed[0],
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

const today = () => new Date().toISOString().slice(0, 10);

// Adds 1 to a daily counter unless it's already at the limit. Returns false at the limit.
async function countUp(env, key, limit) {
  const used = Number(await env.BRIEFS.get(key)) || 0;
  if (used >= limit) return false;
  await env.BRIEFS.put(key, String(used + 1), { expirationTtl: 2 * DAY });
  return true;
}
async function countDown(env, key) {
  const used = Number(await env.BRIEFS.get(key)) || 0;
  if (used > 0) await env.BRIEFS.put(key, String(used - 1), { expirationTtl: 2 * DAY });
}

// Keeps the last 20 failed briefs (ticker, time, reason) for 2 days, so the
// Test brief server workflow can show why a brief failed. No user info is kept.
async function logFailure(env, ticker, reason) {
  try {
    const list = (await env.BRIEFS.get("errors", "json")) || [];
    list.unshift({ ticker, at: new Date().toISOString(), reason: String(reason).slice(0, 200) });
    await env.BRIEFS.put("errors", JSON.stringify(list.slice(0, 20)), { expirationTtl: 2 * DAY });
  } catch {}
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });
}

// Closing-price timer. GitHub often starts its scheduled "Update prices" job an hour or more late,
// so the evening recap missed the site. Cloudflare's timer (wrangler.toml [triggers]) runs on time
// and asks GitHub to start that job right after the close. Needs the GH_DISPATCH_TOKEN secret
// (a GitHub key allowed to run Actions on this repo). Only fires between 4:35 and 5:20pm New York time,
// so the two UTC times in wrangler.toml work in both winter and summer.
const PRICE_JOB = "https://api.github.com/repos/WvFinance/WV-Finance-Club/actions/workflows/update-prices.yml/dispatches";

function newYorkMinutes(date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(date);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return get("hour") * 60 + get("minute");
}

async function startPriceJob(env, when) {
  const m = newYorkMinutes(when);
  if (m < 16 * 60 + 35 || m > 17 * 60 + 20) return console.log(`Price timer: ${Math.floor(m / 60)}:${m % 60} in New York, not after the close, skipped`);
  if (!env.GH_DISPATCH_TOKEN) return console.log("Price timer: GH_DISPATCH_TOKEN secret is not set, skipped");
  const res = await fetch(PRICE_JOB, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "wvfc-brief-server", "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "main" }),
  });
  console.log(`Price timer: GitHub answered ${res.status}${res.ok ? " (price job started)" : ": " + (await res.text()).slice(0, 200)}`);
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(startPriceJob(env, new Date(event.scheduledTime)));
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    // On simplestreet.com.co the server sits under /api (simplestreet.com.co/api/brief).
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) url.pathname = url.pathname.slice(4) || "/";
    const db = await handleSupabase(request, env, url);
    if (db) return db;
    const headers = cors(env, request.headers.get("Origin"));
    if (request.method === "OPTIONS") return new Response(null, { headers });
    const suggest = await handleSuggest(request, env, url, json, headers);
    if (suggest) return suggest;
    const congress = await handleCongress(request, env, url, json, headers);
    if (congress) return congress;
    const ratings = await handleRatings(request, env, url, json, headers);
    if (ratings) return ratings;
    if (url.pathname === "/news-check") {
      // Test page for the Test brief server workflow. No AI, but it calls the SEC and the
      // news sites, so it's capped per day to keep the server in good standing with them.
      const t = (url.searchParams.get("symbol") || "AAPL").toUpperCase().split(":").pop();
      if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(t)) return json({ error: "bad ticker" }, 400, headers);
      if (!(await countUp(env, "checks:" + today(), Number(env.CHECK_LIMIT || 30)))) return json({ error: "Feed checks are used up for today." }, 429, headers);
      return json(await checkFeeds(t, (await findListing(t).catch(() => null))?.name), 200, headers);
    }
    if (url.pathname === "/recent-errors") return json((await env.BRIEFS.get("errors", "json")) || [], 200, headers);
    if (url.pathname !== "/brief") return json({ error: "not found" }, 404, headers);

    const symbol = (url.searchParams.get("symbol") || "").toUpperCase();
    if (!/^([A-Z]{1,10}:)?[A-Z][A-Z0-9.\-]{0,9}$/.test(symbol)) return json({ error: "That doesn't look like a stock ticker." }, 400, headers);
    const ticker = symbol.split(":").pop();

    const saved = await env.BRIEFS.get(BRIEF_KEY + ticker, "json");
    if (saved) return json(saved, 200, headers);

    // Daily limits, checked only once the news is in (typos and stocks with no news don't count):
    // DAILY_LIMIT new briefs a day for the whole site, and VISITOR_LIMIT for any one internet
    // address, so nobody can use up the whole day's briefs. A school shares one address.
    const day = today();
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const counted = [];
    const beforeAI = async () => {
      if (!(await countUp(env, `visitor:${day}:${ip}`, Number(env.VISITOR_LIMIT || 25)))) throw Object.assign(new Error("visitor limit"), { kind: "visitor" });
      counted.push(`visitor:${day}:${ip}`);
      if (!(await countUp(env, "count:" + day, Number(env.DAILY_LIMIT || 40)))) throw Object.assign(new Error("daily limit"), { kind: "daily" });
      counted.push("count:" + day);
    };

    // The ticker's row on the site's stock list: tells funds (ETFs) apart and gives the name.
    const listing = await findListing(ticker).catch(() => null);

    try {
      const b = await writeBrief(env.GEMINI_API_KEY, symbol, env.GEMINI_MODEL || "gemini-3.5-flash-lite", { beforeAI, listing, kv: env.BRIEFS, finnhubKey: env.FINNHUB_KEY });
      const brief = { ticker, symbol, ...b, updatedAt: new Date().toISOString(), auto: true, writer: "Gemini" };
      await env.BRIEFS.put(BRIEF_KEY + ticker, JSON.stringify(brief), { expirationTtl: DAY });
      return json(brief, 200, headers);
    } catch (e) {
      console.error(symbol, e.message || e);
      if (e.kind !== "no-news") await logFailure(env, ticker, `${e.kind || "error"}: ${e.message || e}`);
      // No brief was written, so give back anything already counted.
      if (["limit-minute", "daily", "visitor", "no-news"].includes(e.kind)) for (const k of counted) await countDown(env, k);
      if (e.kind === "no-news") {
        // A real ticker just has quiet news; only a ticker that isn't on the list might be a typo.
        if (listing) return json({ error: `We couldn't find any news about ${listing.name} (${ticker}) from the last two months, so there's no brief yet. Try again in a few days.` }, 404, headers);
        return json({ error: `We couldn't find enough recent news for ${ticker}. Make sure you typed the stock's ticker symbol, not the company name (for example NFLX for Netflix).` }, 404, headers);
      }
      if (e.kind === "limit-minute") return json({ error: "Lots of people are asking for briefs right now. Try again in a minute." }, 429, headers);
      if (e.kind === "limit-day" || e.kind === "daily") return json({ error: "We've written all the free briefs we can for today. Try again tomorrow." }, 429, headers);
      if (e.kind === "visitor") return json({ error: "This network has asked for a lot of new briefs today. Try again tomorrow." }, 429, headers);
      return json({ error: "The brief couldn't be written right now. Try again in a minute.", reason: String(e.message || e).slice(0, 160) }, 502, headers);
    }
  },
};
