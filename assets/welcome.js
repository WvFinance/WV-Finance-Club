// Welcome pop-up: one box after signing in with what to try first.
// It shows once per visit until they tick "Don't show this again" (saved in this browser, per account).
(function(){
"use strict";
const key=id=>"ss.welcome.off."+id;
function get(s,k){try{return s.getItem(k);}catch(e){return null;}}
function set(s,k,v){try{s.setItem(k,v);}catch(e){}}
let started=false;
async function start(detail){
  if(started)return;started=true;
  const user=detail&&detail.user;if(!user)return;
  if(get(localStorage,key(user.id))||get(sessionStorage,"ss.welcome.seen"))return;
  // Students only: teachers and the admin don't play the game.
  const role=await (window.WVFC_ROLE_READY||Promise.resolve("student"));
  if(role!=="student")return;
  // Wait for the opening animation to finish first.
  await new Promise(r=>{const t=setInterval(()=>{if(!document.getElementById("intro")){clearInterval(t);r();}},200);});
  set(sessionStorage,"ss.welcome.seen","1");
  show(user.id);
}
function show(id){
  const wrap=document.createElement("div");wrap.className="welc";
  wrap.innerHTML='<div class="welc-box" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="welc-h">'+
    '<h2 id="welc-h">Welcome to Simple Street!</h2><ul>'+
    '<li>You start with $50,000 in pretend money.</li>'+
    '<li>Search any stock to read a simple brief.</li>'+
    '<li>Practice buying and selling in Paper Trading.</li>'+
    '<li>Check the Leaderboard to see how you rank.</li></ul>'+
    '<button class="btn primary" type="button">Got it</button>'+
    '<label class="dsa"><input type="checkbox"> Don\'t show this again</label></div>';
  const box=wrap.querySelector("input");
  const close=()=>{if(box.checked)set(localStorage,key(id),"1");wrap.remove();removeEventListener("keydown",esc);};
  const esc=e=>{if(e.key==="Escape")close();};
  wrap.querySelector("button").addEventListener("click",close);
  addEventListener("keydown",esc);
  document.body.appendChild(wrap);
  wrap.firstChild.focus();
}
if(window.WVFC_SESSION)start(window.WVFC_SESSION);
document.addEventListener("wvfc:login",e=>start(e.detail));
})();
// Teacher Guide pop-up: once per teacher account, the first time they sign in after starting a class.
// Shows their class code and the few things a teacher needs. Closing it starts the teacher tour (tour.js waits for .welc).
(function(){
"use strict";
const key=id=>"ss.tguide.done."+id;
function get(k){try{return localStorage.getItem(k);}catch(e){return "1";}}
function set(k){try{localStorage.setItem(k,"1");}catch(e){}}
function show(id,code){
  const wrap=document.createElement("div");wrap.className="welc";
  wrap.innerHTML='<div class="welc-box tguide" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="tg-h">'+
    '<h2 id="tg-h">Welcome, teacher!</h2>'+
    '<div class="tgcode"><span class="cblabel">Class code</span><span class="cbcode"></span><button type="button" class="btn small tgcopy">Copy</button></div>'+
    '<ol class="tgsteps">'+
    '<li><b>Give students the code.</b> They tap Sign in, then Create an account, then Join a class, and type it.</li>'+
    '<li><b>Class Trading:</b> buy and sell stocks for your Class Portfolio.</li>'+
    '<li><b>Students:</b> see every student and every trade they make.</li>'+
    '<li><b>Leaderboard:</b> your class ranked by how much their $50,000 has grown.</li></ol>'+
    '<p class="tgnote">Everything is pretend money. Students can\'t lose real money.</p>'+
    '<button class="btn primary tggo" type="button">Got it, show me around</button>'+
    '<a class="tgmore" href="schools/#guide" target="_blank" rel="noopener">Read the full Teacher Guide</a></div>';
  wrap.querySelector(".cbcode").textContent=code||"";
  if(!code)wrap.querySelector(".tgcode").hidden=true;
  const copy=wrap.querySelector(".tgcopy");
  copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(code);copy.textContent="Copied!";}catch(e){copy.textContent=code;}setTimeout(()=>{copy.textContent="Copy";},1800);});
  const close=()=>{if(id)set(key(id));wrap.remove();removeEventListener("keydown",esc);};
  const esc=e=>{if(e.key==="Escape")close();};
  wrap.querySelector(".tggo").addEventListener("click",close);
  addEventListener("keydown",esc);
  document.body.appendChild(wrap);wrap.firstChild.focus();
}
window.SS_TEACHER_GUIDE={show};
let started=false;
async function start(detail){
  if(started)return;started=true;
  const user=detail&&detail.user;if(!user||get(key(user.id)))return;
  const role=await (window.WVFC_ROLE_READY||Promise.resolve("student"));
  if(role!=="teacher")return;
  await new Promise(r=>{const t=setInterval(()=>{if(!document.getElementById("intro")){clearInterval(t);r();}},200);});
  const c=window.WVFC_CLASS;show(user.id,c&&c.code);
}
if(window.WVFC_SESSION)start(window.WVFC_SESSION);
document.addEventListener("wvfc:login",e=>start(e.detail));
})();
