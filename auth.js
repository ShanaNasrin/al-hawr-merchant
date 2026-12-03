// Merchant login with Supabase Auth. Accounts are created by the admin in Supabase, not on this page.
function $(id){return document.getElementById(id)}
var ready=!/YOUR-/.test(window.SUPABASE_URL);
if(!ready){$("lerr").textContent="Supabase isn’t set up yet. Add your project URL and anon key in config.js."}
else sb.auth.getSession().then(function(r){if(r.data.session)location.replace("index.html")});

$("loginForm").addEventListener("submit",function(ev){
  ev.preventDefault();if(!ready)return;
  var email=$("le").value.trim().toLowerCase(),pw=$("lp").value,err=$("lerr");
  if(!email||!pw){err.textContent="Enter your email and password.";return}
  var b=$("lbtn");b.disabled=true;b.textContent="Logging in…";err.textContent="";
  sb.auth.signInWithPassword({email:email,password:pw}).then(function(r){
    if(r.error){b.disabled=false;b.textContent="Log in";err.textContent=/invalid login/i.test(r.error.message)?"Wrong email or password. Check them and try again.":/confirm/i.test(r.error.message)?"This account isn’t confirmed yet. Contact the portal administrator.":r.error.message;return}
    location.replace("index.html");
  });
});
