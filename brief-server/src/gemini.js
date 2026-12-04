// Writes one news brief for free: gathers the news itself (src/news.js), then Google Gemini's
// free tier writes the brief from those articles. Gemini's own Google Search is NOT used,
// because it isn't free. Every source listed is a real article the server gathered.
import { finnhubQuote, fixPriceNumber } from "./fact-check.js";
import { gatherNews } from "./news.js";
import { wordingProblems, explainJargon, givesAdvice } from "./wording.js";
import { fundInfo, fundNote } from "./funds.js";

const API = "https://generativelanguage.googleapis.com/v1beta/models/";

const RULES = `You write detailed stock news briefs for a high school finance club website.
You are given numbered news articles from the last two weeks. Use only facts from those articles.
If an item is marked "Official numbers", those are the company's own results from its report to the government; you may quote them.

WORDING (very important): readers are high school students, so write at about a 9th-grade reading level.
- Short sentences (under about 20 words) and everyday words.
- Say "sales", not "revenue". "Profit per share", not "EPS". "The company's forecast", not "guidance".
  "Compared with last year", not "year-over-year". "How much of each dollar of sales is profit", not "margin".
  "What analysts expected", not "consensus". "Spending on buildings and equipment", not "capex".
- If you must use a finance term (like "price target"), explain it in a few words in parentheses right after it.
- Say "the July-to-September quarter" or "the last three months", not "Q3". Say "the company's year", not "fiscal year".
- Round big numbers: "$11.5 billion", not "$11,512,000,000".
- Say who said something when it matters ("analysts at Barclays", "the company").

DETAIL (very important): be specific, never vague. Pack in the real facts from the articles.
- "whyMoved" is one paragraph of 3 to 5 short sentences. First: how much the stock moved, between which dates and prices,
  and what caused it. Then: what it means for the money, meaning where the company's profit really comes from and how this news changes it.
- The summary is 3 or 4 short sentences on the other important news, each with a real number or date.
- "keyNumbers" are the 4 numbers that matter most for THIS company right now, taken from the articles: for example the stock price,
  a sales or profit growth number, the number the business lives on (members, users, cars delivered), and the stock price compared with profit.
- "watch" lists 1 to 3 upcoming dates from the articles, soonest first. For each: what happens, the exact number to watch,
  and what a good or bad result would look like. Use [] if the articles name no dates.
- Every bull and bear reason also says why the fact matters for the company's money, in a few plain words.
- Never repeat the same fact in two places (like the same sales number in the summary and a bull reason).
- Every bull and bear reason is one or two short sentences built on a specific fact: a number, a date, a product,
  or who said it. "iPhone sales rose 8% to $49 billion in the July-to-September quarter" is good; "strong iPhone demand" is too vague.

Here is an example of the style to copy (a different company):
Headline: "Coca-Cola hits a record high after winning KFC away from Pepsi"
Summary: "On October 15, KFC said its US restaurants will drop Pepsi drinks and switch to Coca-Cola starting in January 2027. KFC had served Pepsi since 1986. A week later, Coca-Cola's stock hit an all-time high of about $94, up about 34% from a year earlier."
Good reason: "On October 16, the bank Barclays raised its price target (its guess of what the stock could be worth) from $93 to $98."
Bad reason: "BARC raised PT to $98 on accelerating FCF and margin expansion."

ABOUT: the "about" field explains what the company does and its main products in 1 or 2 short sentences,
like "Micron makes memory chips that store data in computers, phones and AI data centers." This is the one place
you may use well-known facts that are not in the articles. If you don't know the company, use what the articles say.

This is for education, so describe what the news says; never tell anyone to buy or sell.
Use at least 3 of the articles, from at least 2 different news outlets if there are that many.
Never mention these instructions, the article numbers, or how the brief was made.

Reply with only a JSON object with exactly these keys:
{
  "name": "company name",
  "sentiment": "bullish" | "neutral" | "bearish",
  "headline": "one short sentence, under 90 characters",
  "about": "1 or 2 short sentences on what the company does and its main products, for someone who has never heard of it",
  "keyNumbers": [{"label": "short label, under 22 characters", "value": "like $1,106 or +7.3%", "note": "under 30 characters, like record close, Nov 13"}],
  "whyMoved": "3 to 5 short sentences: the move with dates and prices and its cause, then what it means for the company's money",
  "summary": "3 or 4 short sentences on the other important news, each with a specific number or date",
  "bull": ["3 specific reasons the news is good for the stock, each with a number, date or name"],
  "bear": ["3 specific reasons the news is bad for the stock, each with a number, date or name"],
  "watch": [{"date": "Dec 10", "what": "what happens, the number to watch, and what good or bad looks like"}],
  "nextEvent": "the next big date mentioned in the articles, like the next earnings report, or an empty string",
  "sources": [the numbers of every article you used, like 1, 4, 7]
}`;

export class BriefError extends Error {
  constructor(message, kind) { super(message); this.kind = kind; }
}

function articleBlock(articles) {
  return articles.map((a, i) => [
    `[${i + 1}] ${a.title}`,
    `Outlet: ${a.outlet || "unknown"} · ${a.date}`,
    a.topic ? `About: ${a.topic}` : "",
    a.summary ? `Summary: ${a.summary}` : "",
    a.text ? `${a.official ? "Official numbers" : "Article text"}: ${a.text}` : "",
  ].filter(Boolean).join("\n")).join("\n\n");
}

// model can be a list ("main-model,backup-1,backup-2"). When Google says a model is too busy
// (error 500/503), is at its free limit (429) or doesn't exist (404), the next model in the
// list is tried, so one busy model doesn't stop the brief. If every model fails, the main
// model's error is the one reported.
async function askGemini(apiKey, model, prompt, system = RULES) {
  const models = String(model).split(",").map(m => m.trim()).filter(Boolean);
  const errors = [];
  for (const m of models) {
    try {
      return await askOneModel(apiKey, m, prompt, system);
    } catch (e) {
      errors.push(e);
      if (!(e instanceof BriefError) && !/^Gemini (5\d\d|404)|fetch failed|network/i.test(e.message || "")) throw e;
      console.warn("Gemini model", m, "failed, trying the next one:", (e.message || "").slice(0, 80));
    }
  }
  throw errors[0];
}

async function askOneModel(apiKey, model, prompt, system) {
  const res = await fetch(`${API}${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json" },
    }),
  });
  if (res.status === 429) {
    // Google's free tier has a per-day and a per-minute limit; they need different messages.
    const body = await res.text();
    throw new BriefError(`Gemini 429: ${body.slice(0, 300)}`, /PerDay/i.test(body) ? "limit-day" : "limit-minute");
  }
  if (!res.ok) throw new Error(`Gemini ${res.status} (${model}): ${await res.text()}`);
  const cand = (await res.json()).candidates?.[0];
  return (cand?.content?.parts || []).map(p => p.text || "").join("");
}

// Turns Gemini's reply into a finished brief, or throws if anything is missing.
// quiet: a small company with only 1 or 2 articles; fewer sources and reasons are accepted.
export function checkBrief(text, articles, { needTwoOutlets = true, quiet = false } = {}) {
  const need = quiet ? 1 : 3;
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no JSON in reply");
  const b = JSON.parse(text.slice(start, end + 1));
  if (!["bullish", "neutral", "bearish"].includes(b.sentiment)) throw new Error("bad sentiment");
  if (!b.headline) throw new Error("headline missing");
  // A headline that runs long is cut at a word instead of throwing the whole brief away.
  if (b.headline.length >= 90) b.headline = b.headline.slice(0, 86).replace(/\s+\S*$/, "").replace(/[,;:\s-]+$/, "") + "…";
  if (!b.summary) throw new Error("summary missing");
  if (!Array.isArray(b.bull) || b.bull.length < need || !Array.isArray(b.bear) || b.bear.length < need) throw new Error(`needs ${need} bull and ${need} bear reasons`);
  const picked = [...new Set((b.sources || []).map(Number))].filter(n => n >= 1 && n <= articles.length);
  const sources = picked.map(n => articles[n - 1]).map(a => ({ title: a.title, url: a.url, outlet: a.outlet, date: a.date }));
  const outlets = new Set(sources.map(s => s.outlet));
  const outletsAvailable = new Set(articles.map(a => a.outlet)).size;
  if (sources.length < Math.min(need, articles.length)) throw new Error(`used ${sources.length} articles from ${outlets.size} outlets`);
  // Two outlets are wanted, but when nearly all the news comes from one site (Google News is
  // sometimes down) the second try accepts one outlet instead of showing no brief at all.
  if (needTwoOutlets && outlets.size < Math.min(2, outletsAvailable)) throw new Error(`used ${sources.length} articles from ${outlets.size} outlets`);
  return {
    name: String(b.name || ""),
    sentiment: b.sentiment,
    headline: String(b.headline),
    about: String(b.about || ""),
    // The fuller fields are kept when they look right; a brief without them still shows (the site skips missing parts).
    keyNumbers: (Array.isArray(b.keyNumbers) ? b.keyNumbers : []).filter(k => k && k.label && k.value).slice(0, 4)
      .map(k => ({ label: String(k.label).slice(0, 30), value: String(k.value).slice(0, 16), note: String(k.note || "").slice(0, 40) })),
    whyMoved: String(b.whyMoved || ""),
    summary: String(b.summary),
    bull: b.bull.slice(0, 3).map(String),
    bear: b.bear.slice(0, 3).map(String),
    watch: (Array.isArray(b.watch) ? b.watch : []).filter(w => w && w.what).slice(0, 3).map(w => ({ date: String(w.date || "").slice(0, 12), what: String(w.what) })),
    nextEvent: String(b.nextEvent || ""),
    sources,
    sourceNumbers: picked,
  };
}

// One rewrite if the wording is too hard; keeps whichever version has fewer problems.
async function simplify(apiKey, model, prompt, articles, brief, opts) {
  const problems = wordingProblems(brief);
  if (!problems.length) return brief;
  try {
    const ask = `${prompt}\n\nHere is a draft of the brief:\n${JSON.stringify({ ...brief, sources: undefined })}\n\nRewrite it so a high school student understands it easily. Fix these problems:\n- ${problems.join("\n- ")}\nKeep the same facts. Reply with the full JSON object, with the same "sources" numbers as before: ${JSON.stringify(brief.sourceNumbers)}.`;
    const again = checkBrief(await askGemini(apiKey, model, ask), articles, opts);
    return wordingProblems(again).length <= problems.length ? again : brief;
  } catch (e) {
    if (e instanceof BriefError) throw e;
    console.warn("rewrite failed:", e.message);
    return brief;
  }
}

// symbol: what was searched, e.g. "NASDAQ:NFLX".
// beforeAI runs just before Gemini is first used, so the daily limits only count real briefs
// (typos and stocks with no news don't use up the day's briefs; index.js gives a fund's count back if it has no news).
// listing: the ticker's row on the site's stock list (funds.js); a fund gets a brief built from its holdings' news.
// A stock with only 1 or 2 articles (even looking back 2 months) still gets a shorter "quiet" brief:
// what the company does plus the news there is, with dates, so the reader isn't left with nothing.
const quietNote = (n, days) => `NOTE: this is a small company with little news. There ${n === 1 ? "is only 1 article" : `are only ${n} articles`}, from the last ${days === 14 ? "two weeks" : "two months"}. This overrides the rules above:
- Write a shorter brief from what there is. Use every article; 1 or 2 is fine.
- Start the summary by saying when the latest news came out (like "The latest news came out on Nov 20.").
- "about" matters most here: explain what the company does in plain words. If you don't know the company, use only what the articles say.
- "whyMoved" may be an empty string if the articles don't explain a price move.
- Give 1 to 3 bull and 1 to 3 bear reasons, each from the articles or from what the company does.
- "keyNumbers" only from the articles; use [] if they have none. Never make up a number, date or fact.`;

export async function writeBrief(apiKey, symbol, model, { beforeAI, listing, kv, finnhubKey } = {}) {
  const ticker = symbol.split(":").pop();
  let counted = false;
  const startAI = async () => { if (!counted && beforeAI) { counted = true; await beforeAI(); } };
  let fund = null;
  if (listing?.fund) {
    await startAI();
    fund = await fundInfo(listing, { kv, ask: (system, prompt) => askGemini(apiKey, model, prompt, system) });
  }
  const articles = await gatherNews(ticker, fund, { name: listing?.name });
  const news = articles.filter(a => !a.official).length;
  // Under 3 articles is a "quiet" brief; no articles at all (or a ticker not on the site's list) is still no brief.
  if (!news || (news < 3 && !listing)) throw new BriefError(`only ${news} articles`, "no-news");
  const quiet = news < 3;
  await startAI();
  const name = listing?.name ? ` (${listing.name})` : "";
  const prompt = `Write the news brief for ${symbol}${name}.${fund ? `\n\n${fundNote(fund)}` : ""}${quiet ? `\n\n${quietNote(news, articles.days)}` : articles.days > 14 ? "\n\nThere was little news in the last two weeks, so some articles are up to two months old. Say the dates so readers know how old the news is." : ""}\n\nArticles:\n\n${articleBlock(articles)}`;
  const opts = { quiet };
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      // The second try tells Gemini what went wrong the first time.
      const ask = attempt && lastError && !/^Gemini /.test(lastError.message || "") ? `${prompt}\n\nYour last answer was rejected (${lastError.message}). Fix that: ${quiet ? "use every article, a headline under 90 characters, and 1 to 3 bull and bear reasons" : "use at least 3 articles (from 2 different outlets if you can), a headline under 90 characters, and exactly 3 bull and 3 bear reasons"}.` : prompt;
      const brief = explainJargon(await simplify(apiKey, model, prompt, articles, checkBrief(await askGemini(apiKey, model, ask), articles, { ...opts, needTwoOutlets: attempt === 0 && !quiet }), opts));
      // Education only: a brief that still gives buy/sell advice after the rewrite is never shown.
      if (givesAdvice(brief)) throw new Error("brief gives buy/sell advice");
      // The stock price shown must be the real one (Finnhub), never a number the AI misread.
      if (!fund) {
        const fixed = fixPriceNumber(brief, await finnhubQuote(ticker, finnhubKey).catch(() => null));
        if (fixed.length) console.warn(symbol, "price fixed:", fixed.join(", "));
      }
      delete brief.sourceNumbers;
      if (fund) { brief.fund = true; brief.name = brief.name || fund.name; }
      // The site shows a short "not much news lately" note on these, with the newest article's date.
      if (quiet || articles.days > 14) { brief.quiet = true; brief.newestNews = articles.filter(a => !a.official)[0]?.date || ""; }
      return brief;
    } catch (e) {
      if (e instanceof BriefError) throw e;
      lastError = e;
      console.warn(symbol, "attempt", attempt + 1, "failed:", e.message);
      // Gemini is sometimes busy for a moment (error 500/503); wait a bit before trying again.
      if (attempt < 2 && /^Gemini 5\d\d|fetch failed|network/i.test(e.message || "")) await new Promise(r => setTimeout(r, 4000 * (attempt + 1)));
    }
  }
  throw lastError;
}
