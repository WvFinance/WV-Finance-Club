// Member accounts: log in and a watchlist saved to the account. My Portfolio shows the trading game stocks (paper.js).
// Logins and data live in Supabase. Each table's row rules only let a member read and change their own rows.
(function(){
"use strict";
const CFG=window.WVFC_CONFIG||{};
const $=s=>document.querySelector(s);
function toast(msg){const t=$("#toast");t.textContent=msg;t.classList.add("show");clearTimeout(toast._t);toast._t=setTimeout(()=>t.classList.remove("show"),2400);}
const root=document.documentElement;
const msg=$("#gate-msg");

// Visitors without a login look around as a guest. The sign in box opens only when they ask for it
// (Sign in button, or a members-only part like Paper Trading). School web filters block sites that open on a password box.
function guest(){root.classList.remove("unlocked");root.classList.add("guest");window.WVFC_APP&&window.WVFC_APP.setSchool("guest");}
function closeSignin(){root.classList.remove("signin");}
if(!window.supabase||!CFG.supabaseUrl||!CFG.supabaseKey){guest();window.WVFC_SIGNIN=()=>{};return;}
// Two logins can live in this browser: the main one (the email and password people type) and, if they made one,
// their second account (class or personal, supabase/two-accounts.sql). The page logs in to the second one for them.
const dbMain=window.supabase.createClient(CFG.supabaseUrl,CFG.supabaseKey);
const dbSecond=window.supabase.createClient(CFG.supabaseUrl,CFG.supabaseKey,{auth:{storageKey:"ss-second-auth"}});
let db=dbMain;
// Names only, never emails: if a public list (leaderboards, Feed, friends, invites) ever sends back a name that
// looks like an email, show just the part before the @. The database cleans names too (supabase/no-emails.sql).
const noEmail=n=>{const t=String(n==null?"":n).replace(/([^\s@<>()+]*)(\+[^\s@<>()]*)?@[^\s@<>()]*/g,"$1").replace(/@/g,"").replace(/\s+/g," ").replace(/^[\s,;:()]+|[\s,;:()]+$/g,"").slice(0,30);return t||"Investor";};
window.WVFC_NO_EMAIL=noEmail;
const PUBLIC_NAMES=new Set(["paper_board","friends_board","feed_friends","accept_invite","challenge_board"]);
const scrub=d=>typeof d==="string"?(d.includes("@")?noEmail(d):d):Array.isArray(d)?d.map(scrub):
  d&&typeof d==="object"?Object.fromEntries(Object.entries(d).map(([k,v])=>[k,typeof v==="string"&&v.includes("@")?noEmail(v):scrub(v)])):d;
for(const c of [dbMain,dbSecond]){const rpc=c.rpc.bind(c);
  c.rpc=(fn,...a)=>{const q=rpc(fn,...a);return PUBLIC_NAMES.has(fn)?q.then(r=>r&&r.data!=null?{...r,data:scrub(r.data)}:r):q;};}
const getActive=()=>{try{return localStorage.getItem("ss.active");}catch(e){return null;}};
const setActive=a=>{try{if(a)localStorage.setItem("ss.active",a);else localStorage.removeItem("ss.active");localStorage.removeItem("wvfc.theme");}catch(e){}};
// An invite link (?invite=code) is kept until the visitor logs in or signs up, then makes them friends.
try{const inv=new URLSearchParams(location.search).get("invite");
  if(inv&&/^[a-z0-9]{4,16}$/i.test(inv)){localStorage.setItem("ss.invite",inv.toLowerCase());history.replaceState(null,"",location.pathname+location.hash);}}catch(e){}
const pendingInvite=()=>{try{return localStorage.getItem("ss.invite");}catch(e){return null;}};
let user=null;

/* ---------- Log in and create account ---------- */
// Steps: "login", "choose" (Join a class, Just me or I'm a teacher), then "class", "me" or "teacher" (the sign-up form).
let mode="login",kind="class";
const card=$("#gate-form");
function setMode(m){mode=m;const login=m==="login",choose=m==="choose",signup=m==="class"||m==="me"||m==="teacher",teach=m==="teacher";
  $("#g-choose").hidden=!choose;$("#g-fields").hidden=choose;card.classList.toggle("wide",choose);
  $("#g-back").hidden=!signup;
  const tag=$("#g-tag");tag.hidden=!signup;tag.textContent=m==="class"?"Join a class":teach?"I'm a teacher":"Just me";tag.classList.toggle("g",m==="class"||teach);
  $("#auth-title").textContent=login?"Log in":m==="class"?"Join your class":teach?"Start your class":"Start investing on your own";
  $("#auth-go").textContent=login?"Log in":"Create account";
  $("#auth-name").placeholder=teach?"Like Ms. Lee":"First name and last initial, like Sam R.";$("#g-namehint").hidden=teach;
  $("#l-club").hidden=m!=="class";$("#g-found").hidden=true;$("#l-name").hidden=!signup;$("#l-cname").hidden=!teach;$("#l-sname").hidden=!teach;
  $("#l-email").textContent=m==="class"?"School email":"Email";
  $("#auth-email").placeholder=m==="class"?"you@school.org":"you@email.com";
  $("#auth-pass").setAttribute("autocomplete",login?"current-password":"new-password");
  $("#auth-pass").placeholder=login?"Your password":"At least 8 characters";
  const hint=$("#g-hint");hint.hidden=!signup;hint.textContent=m==="class"?"Don't have a code? Ask your teacher or club leader.":teach?"You'll get a class code right away. Give it to your students so they can join.":"Joining a class later? You can add a class code anytime from your Home page.";
  $("#auth-q").textContent=login?"New here?":"Already have an account?";
  $("#auth-switch").textContent=login?"Create an account":"Log in";
  msg.textContent="";
  if(m==="class")$("#auth-club").focus();else if(teach)$("#auth-cname").focus();else if(m==="me")$("#auth-name").focus();}
function openSignin(m){
  const pw=$("#auth-pass");if(pw.type!=="password")pw.type="password";
  root.classList.add("signin");setMode(m==="choose"?"choose":"login");
  if(m!=="choose")$("#auth-email").focus();}
window.WVFC_SIGNIN=openSignin;
$("#signin-btn").addEventListener("click",()=>openSignin("login"));
document.addEventListener("click",e=>{const b=e.target.closest("[data-signin]");if(b)openSignin(b.dataset.signin);});
$("#gate-close").addEventListener("click",closeSignin);
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&root.classList.contains("signin"))closeSignin();});
$("#auth-switch").addEventListener("click",()=>setMode(mode==="login"?"choose":"login"));
$("#g-back").addEventListener("click",()=>setMode("choose"));
document.querySelectorAll(".gchoice").forEach(b=>b.addEventListener("click",()=>{kind=b.dataset.kind;
  document.querySelectorAll(".gchoice").forEach(x=>x.setAttribute("aria-checked",String(x===b)));}));
document.querySelectorAll(".gchoice").forEach(b=>b.addEventListener("dblclick",()=>setMode(kind)));
$("#g-continue").addEventListener("click",()=>setMode(kind));
const AUTH_ERR=[[/invalid login credentials/i,"That email and password don't match. Try again."],
  [/email not confirmed/i,"Confirm your email first. Check your inbox for the link."],[/password should be|weak password/i,"Pick a longer password, at least 8 characters."],
  [/already registered|already been registered/i,"That email already has an account. Log in, then add your other account from the Class / Personal switcher at the top."],[/rate limit|too many/i,"Too many tries. Wait a minute and try again."],[/club password|school code|class code/,"That's not a class code. Ask your teacher or club leader for it."],[/database error saving new user/i,"That class code or email wasn't accepted. Check both and try again."],[/fetch|network/i,"Couldn't reach the login server. Check your internet and try again."]];
// New class accounts need their school's code (from their teacher). This first look only gives a clear message;
// the real check happens inside the database (supabase/district.sql and supabase/individual.sql).
async function checkSchool(code,email){
  if(!code)throw new Error("class code");
  const{data,error}=await db.rpc("school_for_code",{c:code});
  if(error)throw error;
  const s=data&&data[0];if(!s)throw new Error("class code");
  const dom=String(s.email_domain||"").replace(/^@/,"").toLowerCase();
  if(email&&dom&&!email.toLowerCase().endsWith("@"+dom))throw new Error(`Use your ${s.name} school email (it ends in @${dom}).`);
  return s;
}
// Shows which club a code belongs to while it's typed.
let codeT=null;
$("#auth-club").addEventListener("input",()=>{clearTimeout(codeT);const f=$("#g-found"),code=$("#auth-club").value.trim().toLowerCase();
  if(code.length<4){f.hidden=true;return;}
  codeT=setTimeout(async()=>{try{const s=await checkSchool(code,"");f.textContent="✓ "+s.name;f.className="gfound";}catch(e){f.textContent="That's not a class code yet. Check it with your teacher.";f.className="gfound bad";}f.hidden=false;},350);});
const authErr=e=>{const m=String(e&&e.message||e);const hit=AUTH_ERR.find(([r])=>r.test(m));return hit?hit[1]:m;};
card.addEventListener("submit",async e=>{e.preventDefault();
  if(mode==="choose")return setMode(kind);
  const email=$("#auth-email").value.trim(),password=$("#auth-pass").value,name=$("#auth-name").value.trim(),go=$("#auth-go");
  msg.textContent="";
  const need=!email||!/^\S+@\S+\.\S+$/.test(email)?"Type your email.":password.length<8?(mode==="login"?"Type your password.":"Pick a password with at least 8 characters."):
    mode!=="login"&&!name?"Type your name.":mode==="class"&&!$("#auth-club").value.trim()?"Type your class code.":
    mode==="teacher"&&$("#auth-cname").value.trim().length<2?"Type a name for your class.":mode==="teacher"&&$("#auth-sname").value.trim().length<2?"Type the name of your school.":"";
  if(need){msg.textContent=need;return;}
  go.disabled=true;
  try{
    let r;
    // A new login always opens its main account, and forgets any second account saved in this browser.
    setActive(null);try{await dbSecond.auth.signOut({scope:"local"});}catch(e){}
    if(mode==="login")r=await db.auth.signInWithPassword({email,password});
    else if(mode==="class"){const code=$("#auth-club").value.trim().toLowerCase();await checkSchool(code,email);
      // The database checks the class code again when the account is made, so this check can't be skipped.
      r=await db.auth.signUp({email,password,options:{data:{school_code:code,name}}});}
    else if(mode==="teacher"){
      // The database makes the class and its code when the account is made (supabase/teacher-classes.sql).
      r=await db.auth.signUp({email,password,options:{data:{account:"teacher",name,class_name:$("#auth-cname").value.trim(),school_name:$("#auth-sname").value.trim()}}});
      if(r.error&&/database error/i.test(r.error.message||""))throw new Error("Teacher sign-up isn't turned on yet. Try again soon.");
      if(!r.error)try{sessionStorage.setItem("ss.newclass","1");}catch(e){}}
    else r=await db.auth.signUp({email,password,options:{data:{account:"individual",name}}});
    if(r.error){if(mode==="me"&&/class code|school code|database error/i.test(r.error.message||""))throw new Error("Just me accounts aren't turned on yet. Try again soon, or join with a class code.");throw r.error;}
    if(!r.data.session){setMode("login");msg.textContent="Account made. Check your email for the confirm link, then log in.";return;}
    try{localStorage.removeItem("wvfc.theme");}catch(e){}
    // Reload so the charts draw at full size.
    location.reload();
  }catch(err){msg.textContent=authErr(err);card.classList.remove("shake");void card.offsetWidth;card.classList.add("shake");}
  finally{go.disabled=false;}
});
document.addEventListener("click",async e=>{
  if(!e.target.closest("#logout"))return;
  e.stopImmediatePropagation();
  setActive(null);
  try{await dbSecond.auth.signOut({scope:"local"});}catch(err){}
  try{await dbMain.auth.signOut();}catch(err){}
  location.replace(location.pathname);
},true);

async function start(){
  let session=null;try{({data:{session}}=await db.auth.getSession());}catch(e){}
  if(!session){guest();
    if(pendingInvite()){kind="me";document.querySelectorAll(".gchoice").forEach(x=>x.setAttribute("aria-checked",String(x.dataset.kind==="me")));openSignin("choose");
      $("#g-choose .gsub").textContent="A friend invited you! How do you want to use Simple Street?";}
    else setMode("login");return;}
  user=session.user;root.classList.remove("guest");root.classList.add("unlocked");
  // Open the second account if that's the one picked last, and it really belongs to this login.
  window.WVFC_LINK_READY=dbMain.rpc("linked_account").then(({data,error})=>error?null:data,()=>null);
  if(getActive()==="second"){
    let sec=null;try{({data:{session:sec}}=await dbSecond.auth.getSession());}catch(e){}
    const link=await window.WVFC_LINK_READY;
    if(sec&&link&&link.main&&link.other_id===sec.user.id){db=dbSecond;user=sec.user;}
    else setActive(null);
  }
  acceptInvite();
  window.WVFC_ROLE_READY=loadSchool();loadWatch();
  // The trading game (paper.js) may load after this runs, so it can also read WVFC_SESSION.
  window.WVFC_SESSION={db,user};
  document.dispatchEvent(new CustomEvent("wvfc:login",{detail:{db,user}}));
}

async function acceptInvite(){
  const c=pendingInvite();if(!c)return;
  const{data,error}=await db.rpc("accept_invite",{c});
  // If the friends feature isn't set up yet, keep the invite and try again next time.
  if(error&&/function|schema cache|does not exist/i.test(error.message||""))return;
  try{localStorage.removeItem("ss.invite");}catch(e){}
  if(error){toast(error.message);return;}
  if(data)toast(`You and ${data} are now friends on Simple Street!`);
}

/* ---------- Which school the member belongs to ---------- */
// Accounts made before schools existed have no profile row; they're Waubonsie.
// Teachers and the admin also get the Students tab (staff.js). The admin can switch to view any school.
async function loadSchool(){
  let school="wvhs",role="student";
  const link=await window.WVFC_LINK_READY;
  // Seen from the second account, "me" and "other" swap.
  window.WVFC_LINK=!link?null:db===dbSecond?{...link,me:link.other,other:link.me,second:true}:{...link,second:false};
  // A profile with no school is a "Just me" account (supabase/individual.sql).
  try{const{data,error}=await db.from("profiles").select("school_id,role").maybeSingle();if(!error&&data){school=data.school_id||"me";if(data.role)role=data.role;}}catch(e){}
  // A class a teacher made on the site isn't in data/schools.json, so its name (and, for its teacher, its code)
  // comes from the database (supabase/teacher-classes.sql). Before that file is run this just finds nothing.
  window.WVFC_CLASSES=[];window.WVFC_CLASS=null;
  if(school!=="me")try{const{data}=await db.rpc("my_class");if(data&&data[0]){window.WVFC_CLASS=data[0];window.WVFC_CLASSES.push(data[0]);}}catch(e){}
  window.WVFC_ROLE=role;window.WVFC_INDIVIDUAL=school==="me"&&role!=="admin";
  logVisit();
  window.WVFC_NAME=(n=>n.includes("@")?noEmail(n):n)(String(user.user_metadata&&user.user_metadata.name||"").trim());
  if(school==="me"&&role==="admin")school="wvhs";
  if(role==="admin")school=await adminSchoolPick(school);
  if(role==="teacher"){$("#tab-mine").hidden=true;$("#tab-trade").textContent="Class Trading";
    // Teachers already have the News tab, so the Class Portfolio menu skips its own News page for them (Charlie, 2026-12-03).
    const cn=document.querySelector('#pf-menu [data-view="classnews"]');if(cn)cn.hidden=true;}
  if(role==="teacher"||role==="admin"){$("#tab-staff").hidden=role!=="admin";
    window.WVFC_STAFF={db,role,school};document.dispatchEvent(new CustomEvent("wvfc:staff",{detail:window.WVFC_STAFF}));}
  // The admin's personal account gets a Users tab with every personal account (users.js, supabase/personal-users.sql).
  if(window.WVFC_INDIVIDUAL)db.rpc("users_admin").then(({data})=>{if(data!==true)return;$("#tab-users").hidden=false;
    window.WVFC_USERS={db};document.dispatchEvent(new CustomEvent("wvfc:users",{detail:window.WVFC_USERS}));},()=>{});
  setupSwitch();
  window.WVFC_APP&&window.WVFC_APP.setSchool(school);
  return role;
}
// Counts this account as a visitor today, once a day (supabase/usage.sql). Only the day is saved, for the admin's weekly users count.
function logVisit(){try{const k="ss.visit."+user.id,t=new Date().toLocaleDateString("en-CA",{timeZone:"America/Chicago"});
  if(localStorage.getItem(k)===t)return;db.rpc("log_visit").then(r=>{if(!r.error)try{localStorage.setItem(k,t);}catch(e){}},()=>{});}catch(e){}}
// Admin only: a "Viewing" menu at the top to look at any school as if logged in there.
async function adminSchoolPick(own){
  let schools=[];try{const r=await fetch("data/schools.json",{cache:"no-cache"});schools=(await r.json()).schools||[];}catch(e){}
  // Plus every class a teacher made on the site.
  try{const{data}=await db.rpc("admin_classes");window.WVFC_ALL_CLASSES=data||[];
    for(const c of data||[])if(!schools.some(s=>s.id===c.id)){schools.push({id:c.id,name:c.name});window.WVFC_CLASSES.push(c);}}catch(e){}
  if(!schools.length)return own;
  let pick=own;try{const v=localStorage.getItem("wvfc.viewSchool");if(schools.some(s=>s.id===v))pick=v;}catch(e){}
  const sel=$("#school-pick");
  sel.replaceChildren(...schools.map(s=>{const o=document.createElement("option");o.value=s.id;o.textContent=s.name;o.selected=s.id===pick;return o;}));
  window.WVFC_CLASS=(window.WVFC_ALL_CLASSES||[]).find(c=>c.id===pick)||null;
  sel.addEventListener("change",()=>{try{localStorage.setItem("wvfc.viewSchool",sel.value);}catch(e){}location.reload();});
  $("#school-pick-wrap").hidden=false;
  return pick;
}

/* ---------- Class / Personal switcher (supabase/two-accounts.sql) ---------- */
// One email, two accounts: the one they log in with, and a second one of the other kind with its own
// $50,000, stocks and friends. Hidden until two-accounts.sql has been run.
const KIND_NAME={class:"class",personal:"personal"};
function setupSwitch(){
  const L=window.WVFC_LINK,box=$("#acct-switch");if(!L)return;
  box.querySelectorAll("button").forEach(b=>{const k=b.dataset.acct,here=k===L.me;
    b.setAttribute("aria-pressed",String(here));
    const has=here||k===L.other;b.classList.toggle("add",!has);
    b.textContent=(has?"":"+ ")+(k==="class"?"Class":"Personal");
    b.title=here?`You're in your ${KIND_NAME[k]} account`:has?`Switch to your ${KIND_NAME[k]} account`:`Add a ${KIND_NAME[k]} account`;
    b.onclick=()=>{if(here)return;if(has)switchTo(k).catch(err=>toast(String(err&&err.message||err)));else openAdd(k);};});
  box.hidden=false;
  // Personal Home: "Join a class" now adds a class account and keeps the personal one.
  if(L.other)$("#join-class").hidden=true,$("#join-class").dataset.off="1";
  else $("#join-text").textContent="Add your class code to make a class account too. It has its own $50,000 and your school's leaderboard. Your personal account stays the same, and you can switch between them at the top.";
}
async function switchTo(kind){
  const L=window.WVFC_LINK;
  if(L.second){setActive("main");location.replace(location.pathname);return;}
  let sec=null;try{({data:{session:sec}}=await dbSecond.auth.getSession());}catch(e){}
  if(!(sec&&sec.user.id===L.other_id)){
    const{data,error}=await dbMain.rpc("second_account_key");if(error)throw error;
    const r=await dbSecond.auth.signInWithPassword({email:data.email,password:data.password});if(r.error)throw r.error;}
  setActive("second");location.replace(location.pathname);
}
async function addSecond(kind,code){
  const{data,error}=await dbMain.rpc("add_second_account",{kind,code:code||null,display_name:window.WVFC_NAME||null});
  if(error)throw error;
  const r=await dbSecond.auth.signInWithPassword({email:data.email,password:data.password});if(r.error)throw r.error;
  toast(kind==="class"?`Your ${data.school||"class"} account is ready!`:"Your personal account is ready!");
  setActive("second");setTimeout(()=>location.replace(location.pathname),900);
}
let addKind="personal";
function openAdd(kind){addKind=kind;const f=$("#acct-pop");
  $("#ap-title").textContent=kind==="class"?"Add a class account":"Add a personal account";
  $("#ap-text").textContent=kind==="class"?"Type the class code from your teacher or club leader. Your class account gets its own $50,000 and your school's leaderboard. Your personal account stays the same.":
    "Your personal account gets its own $50,000 to practice with, its own stocks and the public leaderboard. Your class account stays the same, and you can switch between them here anytime.";
  $("#ap-code").hidden=kind!=="class";$("#ap-msg").textContent="";f.hidden=false;
  (kind==="class"?$("#ap-code"):$("#ap-go")).focus();}
$("#ap-cancel").addEventListener("click",()=>{$("#acct-pop").hidden=true;});
$("#acct-pop").addEventListener("submit",async e=>{e.preventDefault();
  const code=$("#ap-code").value.trim(),m=$("#ap-msg"),b=$("#ap-go");m.textContent="";
  if(addKind==="class"&&!code){m.textContent="Type your class code.";return;}
  b.disabled=true;try{await addSecond(addKind,code);}catch(err){m.textContent=String(err&&err.message||err);b.disabled=false;}
});

/* ---------- Join a class later (Home page of a Just me account) ---------- */
$("#join-class").addEventListener("submit",async e=>{e.preventDefault();
  const code=$("#join-code").value.trim(),jm=$("#join-msg"),b=$("#join-go");jm.textContent="";
  if(!code){jm.textContent="Type your class code.";return;}
  b.disabled=true;
  try{
    // With two accounts turned on, this makes a separate class account. Before that, the personal account joins the class.
    if(window.WVFC_LINK){await addSecond("class",code);return;}
    const{data,error}=await db.rpc("join_class",{c:code});if(error)throw error;
    toast(`You joined ${data}!`);try{localStorage.removeItem("wvfc.theme");}catch(e){}setTimeout(()=>location.reload(),900);}
  catch(err){jm.textContent=String(err&&err.message||err);b.disabled=false;}
});

/* ---------- Watchlist saved to the account ---------- */
let savedWatch=new Set();
async function loadWatch(){
  const{data,error}=await db.from("watchlist").select("symbol").order("added_at",{ascending:false});
  if(error){toast("Your saved watchlist couldn't be loaded.");return;}
  const list=data.map(r=>r.symbol);
  let local=[];try{local=JSON.parse(localStorage.getItem("wvfc.watch")||"[]");}catch(e){}
  // First login on this device: keep the stocks already saved here.
  if(!list.length&&local.length){savedWatch=new Set();window.WVFC_ACCOUNT.saveWatch(local);return;}
  savedWatch=new Set(list);window.WVFC_APP&&window.WVFC_APP.setWatch(list);
}
window.WVFC_ACCOUNT={async saveWatch(list){
  if(!user)return;const want=new Set(list);
  const add=list.filter(s=>!savedWatch.has(s)),drop=[...savedWatch].filter(s=>!want.has(s));savedWatch=want;
  try{
    if(add.length){const{error}=await db.from("watchlist").upsert(add.map(symbol=>({symbol})),{onConflict:"user_id,symbol"});if(error)throw error;}
    if(drop.length){const{error}=await db.from("watchlist").delete().in("symbol",drop);if(error)throw error;}
  }catch(e){toast("Your watchlist couldn't be saved. Try again.");}
}};

start();
})();
