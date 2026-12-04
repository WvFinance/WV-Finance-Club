// Gathers recent news about a stock from free public feeds (no keys, no cost):
// Google News, Bing News and Yahoo Finance, plus official numbers from the SEC (sec.js).
// Used by the brief server before Gemini writes the brief.

import { isWeakSource } from "./fact-check.js";
import { secLookup, secFacts, companyNames } from "./sec.js";

const UA = "Mozilla/5.0 (compatible; WVFC-brief-server/1.0; +https://wvfinance.github.io)";
const DAYS = 14;
const QUIET_DAYS = 60;      // a small company with little news gets a brief from up to 2 months back
const MAX_ARTICLES = 15;
const FULL_TEXT = 6;        // how many articles to read in full
const PAGE_CAP = 200000;    // most characters read from one article page
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "Mon D, YYYY", the date style the site uses.
export function fmtDate(d) {
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decode(s) {
  return (s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
}
const stripTags = s => decode(s).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
};

async function get(url, ms = 6000, cap = 400000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, "Accept": "application/rss+xml, application/xml, text/html;q=0.9, */*;q=0.8" }, signal: ctrl.signal });
    if (!r.ok) throw new Error(`${r.status} from ${new URL(url).hostname}`);
    return await readCapped(r, cap);
  } finally {
    clearTimeout(t);
  }
}

// Reads at most `max` characters so a huge page can't use up the server's time.
async function readCapped(res, max) {
  if (!res.body) return (await res.text()).slice(0, max);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let out = "";
  while (out.length < max) {
    const { done, value } = await reader.read();
    if (done) break;
    out += dec.decode(value, { stream: true });
  }
  reader.cancel().catch(() => {});
  return out.slice(0, max);
}

export function parseGoogleNews(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    const outlet = stripTags(tag(it, "source"));
    let title = stripTags(tag(it, "title"));
    if (outlet && title.endsWith(" - " + outlet)) title = title.slice(0, -(outlet.length + 3));
    return { title, url: decode(tag(it, "link")).trim(), outlet, published: new Date(stripTags(tag(it, "pubDate"))), summary: "" };
  });
}

// Bing links point to bing.com/news/apiclick.aspx?...&url=<real article>; keep the real link.
export function parseBing(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    let url = decode(tag(it, "link")).trim();
    try { const real = new URL(url).searchParams.get("url"); if (real && /^https?:\/\//.test(real)) url = real; } catch {}
    return {
      title: stripTags(tag(it, "title")),
      url,
      outlet: stripTags(tag(it, "News:Source")) || "Bing News",
      published: new Date(stripTags(tag(it, "pubDate"))),
      summary: stripTags(tag(it, "description")).slice(0, 600),
    };
  });
}

export function parseYahoo(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => ({
    title: stripTags(tag(it, "title")),
    url: decode(tag(it, "link")).trim(),
    outlet: "Yahoo Finance",
    published: new Date(stripTags(tag(it, "pubDate"))),
    summary: stripTags(tag(it, "description")).slice(0, 600),
  }));
}

// Keeps recent, real, non-duplicate articles, newest first.
export function cleanArticles(lists, now = new Date(), max = MAX_ARTICLES, days = DAYS) {
  const cutoff = now.getTime() - days * 86400000;
  const seen = new Set();
  const out = [];
  // Each feed newest first, then take turns between feeds so every brief gets a mix of outlets.
  const queues = lists.map(l => l.filter(a => a.title && /^https?:\/\//.test(a.url) && a.published.getTime() >= cutoff)
    .sort((x, y) => y.published - x.published));
  while (out.length < max && queues.some(q => q.length)) {
    for (const q of queues) {
      const a = q.shift();
      if (!a) continue;
      const key = a.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 70);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...a, date: fmtDate(a.published) });
      if (out.length >= max) break;
    }
  }
  return out.sort((x, y) => y.published - x.published);
}

// The readable paragraphs of an article page, or "" if the site blocks us.
// Stops as soon as it has enough text, to stay inside the free server's short time limit.
export function articleText(html, max = 3000) {
  let out = "";
  for (const m of html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    if (m[1].length < 60) continue;
    const p = stripTags(m[1]);
    if (p.length > 60 && !/cookie|subscribe|sign in|newsletter|javascript/i.test(p)) out += (out ? " " : "") + p;
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}

// Tries a feed once more only if it failed fast (like a quick "busy" reply); a feed that
// hung until its time limit isn't tried again, so a brief never waits on it twice.
async function retryFast(f) {
  const start = Date.now();
  try { return await f(); }
  catch (e) { if (Date.now() - start > 2000) throw e; return f(); }
}

// Search words for Google and Bing: the company name when the SEC knows it ("Ford Motor" stock),
// so short tickers like F or ON don't pull in unrelated news. Yahoo searches by exact ticker.
const words = (t, name) => name ? `"${name}" stock` : `${t} stock`;

const google = q => retryFast(() => get(`https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:${DAYS}d`)}&hl=en-US&gl=US&ceid=US:en`, 6000)).then(parseGoogleNews);
const bing = q => retryFast(() => get(`https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&mkt=en-US`, 6000)).then(parseBing);
const yahoo = t => get(`https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(t)}&region=US&lang=en-US`).then(parseYahoo);

const FEEDS = {
  "Google News": (t, name) => google(words(t, name)),
  "Bing News": (t, name) => bing(words(t, name)),
  "Yahoo Finance": t => yahoo(t),
};

const lookup = ticker => secLookup(ticker).catch(e => { console.warn("SEC lookup failed:", String(e.message || e)); return null; });

// What each feed returned, for the /news-check test (no AI, no cost).
export async function checkFeeds(ticker, listName) {
  const company = await lookup(ticker);
  const searchName = company?.short || (listName ? companyNames(listName.replace(/\s+\d[\d.]*%.*$/, "")).short : undefined);
  const out = { company: company ? company.short : searchName ? `not found at the SEC (searching by list name "${searchName}")` : "not found at the SEC (searching by ticker)" };
  for (const [name, f] of Object.entries(FEEDS)) {
    try { const items = await f(ticker, searchName); out[name] = { items: items.length, recent: cleanArticles([items]).length, last60days: cleanArticles([items], new Date(), MAX_ARTICLES, QUIET_DAYS).length }; }
    catch (e) { out[name] = { error: String(e.message || e) }; }
  }
  try { const f = await secFacts(company); out.SEC = f ? f.text : "no recent quarterly numbers"; }
  catch (e) { out.SEC = { error: String(e.message || e) }; }
  return out;
}

// Labels each article with what it's about, so the brief can say which company the news is for.
const about = (topic, p) => p.then(list => list.map(a => ({ ...a, topic })));

// News for a fund (ETF): the fund itself, its theme ("space stocks") and its biggest holdings.
function fundFeeds(fund) {
  const self = `the fund itself (${fund.ticker})`;
  const lists = [about(self, google(`"${fund.name}"`)), about(self, yahoo(fund.ticker))];
  if (fund.search) lists.push(about(`the fund's theme (${fund.theme || fund.search})`, google(fund.search)), about(`the fund's theme (${fund.theme || fund.search})`, bing(fund.search)));
  for (const h of fund.holdings) {
    const topic = `${h.name} (${h.ticker}), one of the fund's biggest holdings`;
    lists.push(about(topic, yahoo(h.ticker)), about(topic, google(words(h.ticker, h.name))));
  }
  return lists;
}

// fund: from funds.js when the ticker is a fund, otherwise leave it out.
// name: the company name from the site's stock list, used to search when the SEC doesn't know
// the company (companies from other countries, like BTQ from Canada, file different reports).
// The list that comes back has .days: 14 normally, or 60 when the last two weeks had under 3 articles.
export async function gatherNews(ticker, fund = null, { name } = {}) {
  // Funds don't file company reports, so the SEC is only asked about companies.
  const company = fund ? null : await lookup(ticker);
  const searchName = company?.short || (name ? companyNames(name.replace(/\s+\d[\d.]*%.*$/, "")).short : undefined);
  const official = fund ? Promise.resolve(null) : secFacts(company).catch(e => { console.warn("SEC failed:", String(e.message || e)); return null; });
  const feeds = await Promise.allSettled(fund ? fundFeeds(fund) : Object.values(FEEDS).map(f => f(ticker, searchName)));
  for (const f of feeds) if (f.status === "rejected") console.warn("news feed failed:", String(f.reason));
  // Price "predictions" and copy-paste sites are left out before the AI ever sees them (fact-check.js).
  const lists = feeds.filter(f => f.status === "fulfilled").map(f => f.value.filter(a => !isWeakSource(a)));
  const max = fund ? MAX_ARTICLES + 3 : MAX_ARTICLES;
  let days = DAYS;
  let articles = cleanArticles(lists, new Date(), max, days);
  // Small companies can go weeks without news. Rather than no brief at all, look back further
  // in what the feeds already sent (no extra calls); the brief then says the news is older.
  if (articles.length < 3) { days = QUIET_DAYS; articles = cleanArticles(lists, new Date(), max, days); }

  // Google News links only redirect in a browser, so read full text from direct links (Yahoo, Bing).
  const direct = articles.filter(a => !/news\.google\.com/.test(a.url)).slice(0, FULL_TEXT);
  await Promise.allSettled(direct.map(async a => {
    const text = articleText(await get(a.url, 5000, PAGE_CAP));
    if (text.length > 200) a.text = text;
  }));
  // The company's official numbers go first, so the brief can quote real results.
  const facts = await official;
  const out = facts ? [facts, ...articles] : articles;
  out.days = days;
  return out;
}
