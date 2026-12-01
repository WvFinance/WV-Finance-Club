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
