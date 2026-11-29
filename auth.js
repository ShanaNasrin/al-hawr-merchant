// Log in and sign up with Supabase Auth.
function $(id){return document.getElementById(id)}
function show(mode){
  var login=mode==="login";
  $("loginForm").hidden=!login;$("signupForm").hidden=login;
  $("tLogin").setAttribute("aria-selected",login);$("tSignup").setAttribute("aria-selected",!login);
  $("title").textContent=login?"Welcome back":"Create your account";
  ["lerr","serr"].forEach(function(id){$(id).textContent="";$(id).style.color=""});
}
$("tLogin").onclick=function(){show("login")};
$("tSignup").onclick=function(){show("signup")};
var ready=!/YOUR-/.test(window.SUPABASE_URL);
if(!ready){$("lerr").textContent="Supabase isn’t set up yet. Add your project URL and anon key in config.js."}
else sb.auth.getSession().then(function(r){if(r.data.session)location.replace("index.html")});

$("loginForm").addEventListener("submit",function(ev){
  ev.preventDefault();if(!ready)return;
  var email=$("le").value.trim().toLowerCase(),pw=$("lp").value,err=$("lerr");
  if(!email||!pw){err.textContent="Enter your email and password.";return}
  sb.auth.signInWithPassword({email:email,password:pw}).then(function(r){
    if(r.error){err.textContent=/invalid login/i.test(r.error.message)?"Wrong email or password. Check them and try again.":/confirm/i.test(r.error.message)?"Confirm your email first. Check your inbox for the link.":r.error.message;return}
    location.replace("index.html");
  });
});

$("signupForm").addEventListener("submit",function(ev){
  ev.preventDefault();if(!ready)return;
  var rest=$("sr").value.trim(),name=$("sn").value.trim(),email=$("se").value.trim().toLowerCase(),pw=$("sp").value,err=$("serr");
  err.style.color="";
  if(!rest||!name){err.textContent="Enter the restaurant name and your name.";return}
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){err.textContent="Enter a valid email address.";return}
  if(pw.length<8){err.textContent="Password must be at least 8 characters.";return}
  if(pw!==$("sc").value){err.textContent="Passwords don’t match.";return}
  sb.auth.signUp({email:email,password:pw,options:{data:{restaurant:rest,name:name}}}).then(function(r){
    if(r.error){err.textContent=/already/i.test(r.error.message)?"That email already has an account. Use Log in instead.":r.error.message;return}
    if(r.data.session){location.replace("index.html");return}
    err.style.color="var(--green)";err.textContent="Account created. Check your email for a confirmation link, then log in.";
  });
});
