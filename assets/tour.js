// Guided tour: dims the page, draws a box around one real button at a time, with an arrow and a
// short bubble saying what it does. Start it with window.SS_TOUR.start(). Steps that point at
// something hidden on this account (like the Class / Personal switch) are skipped.
(function(){
"use strict";
const $=s=>document.querySelector(s);
const role=()=>window.WVFC_ROLE||"student";
const teacher=()=>role()==="teacher";

// Two tours: one for students, one for teachers. Each step points at a real button.
const SEARCH={el:"#searchform",t:"Search any stock",b:"Type a company name or ticker, like Nike or NKE. You'll get its chart, a plain-English news brief and what the numbers mean."};
const STUDENT=[
  {t:"Welcome to Simple Street!",b:"You have $50,000 of pretend money to invest in real stocks. This quick tour shows you around. It takes about a minute."},
  SEARCH,
  {el:"#tab-mine",t:"My Portfolio",b:"Your home page: what your money is worth, a chart against the S&P 500, the stocks you own and your past trades."},
  {el:"#tab-trade",t:"Paper Trading",b:"Where you buy and sell. Type a ticker, pick Buy or Sell, and place your order. Prices are real, the money is pretend."},
  {el:"#tab-portfolio",t:"Class Portfolio",b:"The stocks your whole class owns together. Your teacher makes these trades. Tap the arrow to see the sector chart and class news."},
  {el:'#pv-overview a.btn[href="#ideas"]',t:"Submit Suggestion",b:"Think the class should buy a stock? Suggest it here and vote on your classmates' ideas. Votes are private."},
  {el:"#tab-news",t:"News",b:"Short, simple briefs on the market and popular stocks: what happened, why it matters and what to watch next."},
  {el:"#tab-feed",t:"Feed",b:"See your classmates' trades and why they made them, plus trades by Congress, CEOs and big investors."},
  {el:"#tab-discover",t:"Discover",b:"Looking for ideas? Browse industries, today's biggest movers, Top 3 Today and brand-new companies."},
  {el:"#tab-district",t:"Leaderboard",b:"See where you rank in your class. It's based on how much your $50,000 has grown."},
  {el:"#acct-switch",t:"Class or Personal",b:"Switch between your class account and your personal one. Each has its own $50,000."},
  {t:"You're all set!",b:"Try it now: search a company you know, read its brief, and make your first trade."}
];
const TEACHER=[
  {t:"Welcome, teacher!",b:"This quick tour shows what your students see and the tools only you have. It takes about a minute."},
  {el:"#tab-portfolio",t:"Class Portfolio",b:"The stocks your whole class owns together. Only you can buy and sell here. Tap the arrow for the sector chart and Club vs S&P 500."},
  {el:'#pv-overview a.btn[href="#ideas"]',t:"Submit Suggestion",b:"Students suggest stocks for the class to buy or topics to talk about, and vote on them. Votes are private. A fun way to pick what the class buys next."},
  {el:"#tab-trade",t:"Class Trading",b:"Buy and sell for the Class Portfolio at real prices."},
  {el:"#tab-staff",t:"Students",b:"Every student in your class and every trade they make. Tap a student to see what they own. View only."},
  {el:"#tab-district",t:"Leaderboard",b:"Your class ranked by how much each student's $50,000 has grown. Only names show, never emails."},
  SEARCH,
  {el:"#tab-news",t:"News",b:"Plain-English briefs on the market and popular stocks."},
  {el:"#tab-feed",t:"Feed",b:"Your students' trades with the reason they wrote for each one, plus trades by Congress, CEOs and big investors."},
  {el:"#tab-discover",t:"Discover",b:"Industries, today's biggest movers, Top 3 Today and new companies."},
  {t:"You're all set!",b:"Give your students your class code so they can join. For more, open the Teacher Guide at the bottom of any page."}
];
// Visitors who aren't signed in: how to look up a company, learn how it makes money, and get to paper trading.
// "open" runs before the step (it opens a real stock page), then the step waits for its box to show up.
const openApple=()=>{const a=window.WVFC_APP;if(a&&(a.tk()!=="AAPL"||$("#search").hidden))a.openStock("AAPL");};
const GUEST=[
  {t:"Welcome to Simple Street!",b:"Learn how companies make money, then practice investing with pretend money. This quick tour takes about a minute."},
  {el:"#searchform",t:"1. Look up a company",b:"Type a company name or its ticker, like Apple or AAPL. Let's open Apple."},
  {el:"#s-brief .about",alt:"#s-brief",open:openApple,t:"2. Learn how it makes money",b:"Every company gets a short brief in plain English. \"What they do\" explains how it makes money. Below it: why the price moved and reasons it could go up or down."},
  {el:"#s-trade",open:openApple,t:"3. Practice with paper money",b:"Think it's a good buy? Tap Buy to practice with pretend money. Prices are real, the money isn't."},
  {el:"#tab-trade",t:"4. Paper Trading",b:"Your trading game lives here. Make a free account and you start with $50,000 in pretend money."},
  {el:"#forschools-link",t:"Teachers: start here",b:"Tap Class to see how to start a class and get a class code."},
  {t:"You're all set!",b:"Open this tour again anytime with \"Take the tour\" at the bottom of the page."}
];
const val=v=>typeof v==="function"?v():v;
const find=s=>s.el&&($(s.el)||(s.alt&&$(s.alt)));
const shown=s=>{if(!s.el||s.open)return true;const e=$(s.el);if(!e||e.hidden)return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0;};

let steps=[],i=0,ui=null;
function build(){
  const css=document.createElement("style");css.textContent=`
.tr-shade{position:fixed;inset:0;z-index:9998;background:rgba(3,8,22,.62)}
.tr-hole{position:fixed;z-index:9999;border-radius:12px;box-shadow:0 0 0 9999px rgba(3,8,22,.62),0 0 0 3px #7fb0ff,0 0 18px 4px rgba(127,176,255,.55);pointer-events:none;transition:all .25s ease}
.tr-tip{position:fixed;z-index:10000;width:min(320px,calc(100vw - 24px));background:#fff;color:#10193a;border-radius:14px;padding:16px 16px 12px;box-shadow:0 12px 40px rgba(0,0,0,.45);font:15px/1.45 "IBM Plex Sans",system-ui,sans-serif;transition:top .25s ease,left .25s ease}
.tr-tip h4{margin:0 0 6px;font:800 18px/1.2 "Inter Tight",system-ui,sans-serif;color:#0b1530}
.tr-tip p{margin:0 0 12px}
.tr-arrow{position:absolute;width:16px;height:16px;background:#fff;transform:rotate(45deg);border-radius:3px}
.tr-row{display:flex;align-items:center;gap:8px}
.tr-n{font-size:13px;color:#5a6688;margin-right:auto}
.tr-btn{font:600 14px/1 "IBM Plex Sans",system-ui,sans-serif;border-radius:9px;padding:9px 14px;border:1px solid #cfd6e6;background:#fff;color:#10193a;cursor:pointer}
.tr-btn.go{background:#2f7bff;border-color:#2f7bff;color:#fff}
.tr-skip{position:absolute;top:4px;right:4px;border:0;background:none;color:#5a6688;font-size:24px;cursor:pointer;line-height:1;width:40px;height:40px;border-radius:10px}
.tr-btn,.tr-skip{min-height:40px}.tr-btn:focus-visible,.tr-skip:focus-visible{outline:3px solid #2f7bff;outline-offset:2px}
.tr-tip h4{padding-right:30px}
.tr-dsa{display:flex;align-items:center;gap:8px;margin:10px 0 0;font-size:14px;color:#5a6688;cursor:pointer}.tr-dsa input{width:18px;height:18px;margin:0;accent-color:#2f7bff}
.tr-dots{display:flex;gap:5px;margin:0 0 12px}.tr-dots i{width:7px;height:7px;border-radius:50%;background:#d5dbea}.tr-dots i.on{background:#2f7bff}`;
  document.head.append(css);
  const shade=document.createElement("div");shade.className="tr-shade";
  const hole=document.createElement("div");hole.className="tr-hole";
  const tip=document.createElement("div");tip.className="tr-tip";tip.setAttribute("role","dialog");tip.setAttribute("aria-modal","true");tip.setAttribute("aria-labelledby","tr-h");tip.setAttribute("aria-describedby","tr-p");
  tip.innerHTML=`<button class="tr-skip" type="button" aria-label="Close the tour">×</button><span class="tr-arrow" aria-hidden="true"></span><h4 id="tr-h"></h4><p id="tr-p"></p><div class="tr-dots" aria-hidden="true"></div><div class="tr-row"><span class="tr-n"></span><button class="tr-btn" type="button" data-a="back">Back</button><button class="tr-btn go" type="button" data-a="next">Next</button></div><label class="tr-dsa"><input type="checkbox"> Don't show this again</label>`;
  tip.querySelector(".tr-skip").onclick=stop;
  tip.querySelector('[data-a="back"]').onclick=()=>go(i-1);
  tip.querySelector('[data-a="next"]').onclick=()=>i>=steps.length-1?stop():go(i+1);
  document.body.append(shade,hole,tip);ui={shade,hole,tip};
  addEventListener("resize",place);addEventListener("scroll",()=>{if(ui&&!ui.tip.hidden)place();},{passive:true});addEventListener("keydown",e=>{if(!ui||ui.tip.hidden)return;if(e.key==="Escape"){e.stopImmediatePropagation();stop();return;}
    if(e.key==="Tab"){const f=[...ui.tip.querySelectorAll("button,input")].filter(b=>!b.hidden);const k=f.indexOf(document.activeElement);e.preventDefault();f[(k+(e.shiftKey?-1:1)+f.length)%f.length].focus();return;}
    if(/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||""))return;if(e.key==="ArrowRight")ui.tip.querySelector('[data-a="next"]').click();if(e.key==="ArrowLeft"&&i>0)go(i-1);});
}
let ticket=0;
async function go(n){i=Math.max(0,Math.min(n,steps.length-1));const s=steps[i],t=ui.tip,me=++ticket;
  if(s.open){s.open();for(let k=0;k<40&&!find(s);k++)await new Promise(r=>setTimeout(r,150));if(me!==ticket)return;}
  t.querySelector("h4").textContent=val(s.t);t.querySelector("p").textContent=val(s.b);
  t.querySelector(".tr-dots").innerHTML=steps.map((_,k)=>`<i class="${k===i?"on":""}"></i>`).join("");
  t.querySelector(".tr-n").textContent=`${i+1} of ${steps.length}`;
  t.querySelector('[data-a="back"]').hidden=i===0;
  t.querySelector('[data-a="next"]').textContent=i===0?"Start":i===steps.length-1?"Done":"Next";
  const e=find(s);if(e)e.scrollIntoView({block:e.offsetHeight>innerHeight*.5?"start":"center",inline:"center"});
  requestAnimationFrame(place);setTimeout(place,350);
  t.querySelector('[data-a="next"]').focus({preventScroll:true});}
function place(){if(!ui)return;const s=steps[i],t=ui.tip,h=ui.hole,a=t.querySelector(".tr-arrow");const e=find(s);
  const W=innerWidth,H=innerHeight,tw=t.offsetWidth,th=t.offsetHeight;
  if(!e){ui.shade.hidden=false;h.hidden=true;a.hidden=true;t.style.left=(W-tw)/2+"px";t.style.top=Math.max(12,(H-th)/2)+"px";return;}
  ui.shade.hidden=true;h.hidden=false;a.hidden=false;
  const r=e.getBoundingClientRect(),pad=6;
  h.style.left=r.left-pad+"px";h.style.top=r.top-pad+"px";h.style.width=r.width+pad*2+"px";h.style.height=r.height+pad*2+"px";
  const below=r.bottom+pad+14+th<H||r.top<th+30;
  const top=below?r.bottom+pad+14:r.top-pad-14-th;
  const cx=r.left+r.width/2,left=Math.max(12,Math.min(W-tw-12,cx-tw/2));
  t.style.left=left+"px";t.style.top=top+"px";
  a.style.left=Math.max(14,Math.min(tw-30,cx-left-8))+"px";a.style.top=below?"-7px":"";a.style.bottom=below?"":"-7px";}
const isGuest=()=>document.documentElement.classList.contains("guest")&&!window.WVFC_SESSION;
let back=null;
function start(){steps=(isGuest()?GUEST:teacher()?TEACHER:STUDENT).filter(shown);if(!ui)build();ui.tip.querySelector(".tr-dsa input").checked=off;back=document.activeElement;ui.tip.hidden=false;ui.hole.hidden=false;go(0);}
function stop(){if(!ui||ui.tip.hidden)return;ticket++;ui.tip.hidden=true;ui.hole.hidden=true;ui.shade.hidden=true;
  try{localStorage.setItem(doneKey(uid||"guest"),"1");}catch(e){}
  // "Don't show this again": also saved in the account, so it stays off on every computer and Chromebook.
  if(ui.tip.querySelector(".tr-dsa input").checked&&uid&&!off){off=true;const s=window.WVFC_SESSION;
    if(s&&s.db&&s.user&&s.user.id===uid)s.db.auth.updateUser({data:{tour_off:true}}).catch(()=>{});}
  if(back&&back.focus&&document.contains(back))back.focus({preventScroll:true});}
window.SS_TOUR={start,stop,go:n=>go(n)};

// Runs by itself once per account in each browser, the first time someone signs in (after the opening
// animation and, for students, after the welcome box is closed). Ticking "Don't show this again" turns it off
// in the account itself (user_metadata.tour_off), so a new computer won't show it either.
// The "Take the tour" link at the bottom always runs it again.
const doneKey=id=>"ss.tour.done."+id;
const getLS=k=>{try{return localStorage.getItem(k);}catch(e){return "1";}};
let uid=null,off=false;
async function auto(detail){
  const user=detail&&detail.user;if(!user||uid)return;uid=user.id;
  off=!!(user.user_metadata&&user.user_metadata.tour_off);
  if(off||getLS(doneKey(uid)))return;
  const r=await (window.WVFC_ROLE_READY||Promise.resolve("student"));
  if(r!=="student"&&r!=="teacher")return;
  await new Promise(ok=>{const t=setInterval(()=>{if(!$("#intro")&&!$(".welc")){clearInterval(t);ok();}},300);});
  setTimeout(start,600);}
document.addEventListener("click",e=>{const a=e.target.closest("[data-tour]");if(a){e.preventDefault();start();}});
// A visitor who isn't signed in gets the visitor tour once, on their first visit, after the opening animation.
(function guestAuto(){let n=0;const t=setInterval(()=>{n++;
  if(window.WVFC_SESSION||n>100){clearInterval(t);return;}
  const ready=isGuest()&&!$("#intro")&&window.WVFC_APP&&document.querySelector('.tabs .tab[aria-selected="true"]')&&!document.documentElement.classList.contains("signin");
  if(!ready)return;clearInterval(t);
  if(getLS(doneKey("guest")))return;
  setTimeout(()=>{if(isGuest()&&!window.WVFC_SESSION&&(!ui||ui.tip.hidden))start();},700);},300);})();
if(window.WVFC_SESSION)auto(window.WVFC_SESSION);
document.addEventListener("wvfc:login",e=>auto(e.detail));
})();
