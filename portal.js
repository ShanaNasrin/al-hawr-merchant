// Al-Hawr merchant portal, connected to Supabase (see config.js and schema.sql)
var S={open:true,tab:"orders",cat:"All",orders:[],menu:[]},R=null;
function mapOrder(r){return{id:r.id,name:r.customer_name,items:r.items,total:+r.total,pickup:r.pickup||"",note:r.note||"",status:r.status,t:Date.parse(r.created_at),ready:r.ready_at?Date.parse(r.ready_at):null}}
function mapItem(r){return{id:r.id,cat:r.category,name:r.name,price:+r.price,on:r.available}}
function fail(){toast("Couldn’t save. Check your connection and try again.")}
function $(id){return document.getElementById(id)}
function money(v){return"$"+v.toFixed(2).replace(/\.00$/,"")}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function toast(m){var t=$("toast");t.textContent=m;t.hidden=false;clearTimeout(toast.h);toast.h=setTimeout(function(){t.hidden=true},2600)}
function mins(t){return Math.max(0,Math.round((Date.now()-t)/60000))}
function by(st){return S.orders.filter(function(o){return o.status===st})}
function head(eb,title,extra){return'<div class="head"><div><p class="eb">'+eb+"</p><h2>"+title+"</h2></div>"+(extra||"")+"</div>"}

function render(){
  var nNew=by("new").length;
  $("sw").setAttribute("aria-checked",S.open);
  $("store").className="store"+(S.open?"":" paused");
  $("storeTxt").textContent=S.open?"Accepting orders":"Paused";
  var tabs=[["orders","Orders"+(nNew?'<span class="badge">'+nNew+"</span>":"")],["menu","Menu"],["insights","Insights"]];
  $("nav").innerHTML=tabs.map(function(t){return'<button class="tab" role="tab" data-tab="'+t[0]+'" aria-selected="'+(S.tab===t[0])+'">'+t[1]+"</button>"}).join("");
  document.title=(nNew?"("+nNew+") ":"")+"Al-Hawr Merchant Portal";
  $("view").innerHTML=S.tab==="orders"?ordersV():S.tab==="menu"?menuV():insightsV();
}
function card(o){
  var late=o.status==="new"&&mins(o.t)>=5;
  var acts=o.status==="new"?
   '<div class="acts"><select data-prep="'+o.id+'" aria-label="Prep time"><option value="10">10 min</option><option value="15" selected>15 min</option><option value="20">20 min</option><option value="30">30 min</option></select><button class="btn gold" data-act="accept" data-id="'+o.id+'">Accept order</button><button class="btn bad" data-act="decline" data-id="'+o.id+'">Decline</button></div>':
   o.status==="prep"?'<button class="btn full" data-act="ready" data-id="'+o.id+'">Mark ready</button>':
   '<button class="btn full" data-act="done" data-id="'+o.id+'">Customer picked up</button>';
  var due=o.status==="prep"?'<span class="tag'+(Date.now()>o.ready?" late":"")+'">'+(Date.now()>o.ready?"Overdue "+mins(o.ready)+" min":"Ready in "+Math.max(1,Math.round((o.ready-Date.now())/60000))+" min")+"</span>":'<span class="tag'+(late?" late":"")+'">'+mins(o.t)+" min ago</span>";
  return'<div class="card '+o.status+'"><div class="row"><b>#'+o.id+" · "+esc(o.name)+"</b>"+due+'</div><div class="mute">Pickup: '+esc(o.pickup)+"</div><ul>"+
   o.items.map(function(i){return"<li><b>"+i.q+"×</b>"+esc(i.n)+"</li>"}).join("")+"</ul>"+
   (o.note?'<div class="note">Note: '+esc(o.note)+"</div>":"")+'<div class="row" style="margin-bottom:12px"><span class="mute">Pay at restaurant</span><b>'+money(o.total)+"</b></div>"+acts+"</div>";
}
function col(title,st,msg){
  var l=by(st);
  return'<section class="col"><h3>'+title+"<span>"+l.length+"</span></h3>"+(l.length?l.map(card).join(""):'<div class="empty">'+msg+"</div>")+"</section>";
}
function ordersV(){
  return(S.open?"":'<div class="banner"><b>Your store is paused.</b> Customers can’t place new orders. Turn on Accepting orders to reopen.</div>')+
   head("Pickup orders","Orders",'<span class="mute">'+by("done").length+' picked up today</span><button class="btn ghost" data-act="sim">Add test order</button>')+'<div class="cols">'+
   col("New","new","No new orders. They appear here the moment a customer sends one.")+col("Preparing","prep","Accept a new order to start preparing it.")+col("Ready for pickup","ready","Orders you mark ready wait here for the customer.")+"</div>";
}
function menuV(){
  var cats=["All"].concat(S.menu.map(function(m){return m.cat}).filter(function(c,i,a){return a.indexOf(c)===i}));
  var off=S.menu.filter(function(m){return!m.on}).length;
  return head("Your dishes","Menu",'<span class="mute">'+(off?off+" item"+(off>1?"s":"")+" unavailable":"All items available")+"</span>")+'<div class="filters">'+
   cats.map(function(c){return'<button class="tab" data-cat="'+c+'" aria-selected="'+(S.cat===c)+'">'+c+"</button>"}).join("")+"</div>"+
   S.menu.filter(function(m){return S.cat==="All"||m.cat===S.cat}).map(function(m){
    return'<div class="item'+(m.on?"":" off")+'"><div class="nm"><b>'+esc(m.name)+'</b><div class="mute">'+m.cat+'</div></div><label class="price">$<input type="number" min="0" step="0.5" value="'+m.price+'" data-price="'+m.id+'" aria-label="Price for '+esc(m.name)+'"></label><button class="sw" role="switch" aria-checked="'+m.on+'" data-avail="'+m.id+'" aria-label="'+esc(m.name)+' available"></button></div>';
   }).join("");
}
function insightsV(){
  var d=by("done"),sales=d.reduce(function(s,o){return s+o.total},0),all=S.orders.length,dec=by("declined").length;
  var hrs=[];for(var k=5;k>=0;k--){var e=Date.now()-k*3600000,h=new Date(e).getHours();hrs.push({h:h,v:0})}
  d.forEach(function(o){hrs.forEach(function(b){if(new Date(o.t).getHours()===b.h&&Date.now()-o.t<6*3600000)b.v+=o.total})});
  var mx=Math.max.apply(null,hrs.map(function(b){return b.v}))||1;
  var cnt={};d.forEach(function(o){o.items.forEach(function(i){cnt[i.n]=(cnt[i.n]||0)+i.q})});
  var top=Object.keys(cnt).sort(function(a,b){return cnt[b]-cnt[a]}).slice(0,5);
  return head("Performance","Today’s insights")+'<div class="stats"><div class="stat"><b>'+money(sales)+'</b>Sales</div><div class="stat"><b>'+d.length+'</b>Orders picked up</div><div class="stat"><b>'+(d.length?money(sales/d.length):"$0")+'</b>Average order</div><div class="stat"><b>'+(all?Math.round((all-dec)/all*100):100)+'%</b>Orders accepted</div></div>'+
   '<div class="two"><div class="panel"><h3>Sales by hour</h3><div class="chart">'+hrs.map(function(b){return"<div><span>"+(b.v?money(b.v):"")+'</span><i style="height:'+Math.round(b.v/mx*130)+'px"></i><span>'+((b.h%12)||12)+(b.h<12?"am":"pm")+"</span></div>"}).join("")+
   '</div></div><div class="panel"><h3>Best sellers</h3>'+(top.length?'<ol class="rank">'+top.map(function(n){return"<li><span>"+esc(n)+"</span><b>"+cnt[n]+" sold</b></li>"}).join("")+"</ol>":'<p class="mute">Best sellers show here after your first pickup.</p>')+"</div></div>";
}
function sim(){
  var av=S.menu.filter(function(m){return m.on});if(!av.length)return;
  var names=["Nadia H.","Chris P.","Omar A.","Julia W."],its=[],tot=0;
  for(var k=0;k<2;k++){var m=av[Math.floor(Math.random()*av.length)],q=1+Math.floor(Math.random()*2);its.push({n:m.name,q:q,p:m.price});tot+=m.price*q}
  sb.from("orders").insert({restaurant_id:R.id,customer_name:names[Math.floor(Math.random()*4)],items:its,total:tot,pickup:"As soon as possible"}).then(function(r){if(r.error)fail()});
}
function setStatus(o,status,ready){
  var prev=o.status,pr=o.ready;o.status=status;if(ready)o.ready=ready;render();
  var patch={status:status};if(ready)patch.ready_at=new Date(ready).toISOString();
  sb.from("orders").update(patch).eq("id",o.id).then(function(r){if(r.error){o.status=prev;o.ready=pr;render();fail()}});
}
document.addEventListener("click",function(e){
  var t=e.target.closest("[data-tab],[data-act],[data-cat],[data-avail],#sw,#logout");if(!t)return;
  if(t.id==="logout"){sb.auth.signOut().then(function(){location.replace("login.html")});return}
  if(t.id==="sw"){S.open=!S.open;toast(S.open?"Store is accepting orders":"Store paused");
    sb.from("restaurants").update({is_open:S.open}).eq("id",R.id).then(function(r){if(r.error){S.open=!S.open;render();fail()}})}
  else if(t.dataset.tab)S.tab=t.dataset.tab;
  else if(t.dataset.cat)S.cat=t.dataset.cat;
  else if(t.dataset.avail){
    var m=S.menu.filter(function(x){return x.id==t.dataset.avail})[0];m.on=!m.on;toast(m.name+(m.on?" is available":" marked unavailable"));
    sb.from("menu_items").update({available:m.on}).eq("id",m.id).then(function(r){if(r.error){m.on=!m.on;render();fail()}})}
  else{
    var a=t.dataset.act;if(a==="sim"){sim();return}
    var o=S.orders.filter(function(x){return x.id==t.dataset.id})[0];
    if(a==="accept"){var sel=document.querySelector('[data-prep="'+o.id+'"]');setStatus(o,"prep",Date.now()+(+sel.value)*60000);toast("Order #"+o.id+" accepted")}
    if(a==="decline"){setStatus(o,"declined");toast("Order #"+o.id+" declined")}
    if(a==="ready"){setStatus(o,"ready");toast("Order #"+o.id+" is ready")}
    if(a==="done"){setStatus(o,"done");toast("Order #"+o.id+" picked up")}
  }
  render();
});
document.addEventListener("change",function(e){
  var p=e.target.dataset.price;if(p===undefined)return;
  var v=parseFloat(e.target.value);if(isNaN(v)||v<0){toast("Enter a price of $0 or more");render();return}
  var m=S.menu.filter(function(x){return x.id==p})[0];m.price=v;
  sb.from("menu_items").update({price:v}).eq("id",m.id).then(function(r){if(r.error)fail();else toast("Price saved")});
});
setInterval(function(){if(S.tab==="orders"&&!document.activeElement.matches("select"))render()},30000);

async function boot(){
  if(/YOUR-/.test(window.SUPABASE_URL)){$("view").innerHTML='<div class="banner"><b>Supabase isn’t set up yet.</b> Add your project URL and anon key in config.js.</div>';return}
  var s=await sb.auth.getSession();
  if(!s.data.session){location.replace("login.html");return}
  var r=await sb.from("restaurants").select("*").eq("owner_id",s.data.session.user.id).maybeSingle();
  if(r.error||!r.data){$("view").innerHTML='<div class="banner"><b>No restaurant found for this account.</b> Run schema.sql in Supabase, then sign up again.</div>';return}
  R=r.data;S.open=R.is_open;document.querySelector(".logo small").textContent=R.name;
  var day=new Date();day.setHours(0,0,0,0);
  var q=await Promise.all([
    sb.from("menu_items").select("*").eq("restaurant_id",R.id).order("id"),
    sb.from("orders").select("*").eq("restaurant_id",R.id).gte("created_at",day.toISOString()),
    sb.from("orders").select("*").eq("restaurant_id",R.id).in("status",["new","prep","ready"])]);
  S.menu=(q[0].data||[]).map(mapItem);
  var seen={};S.orders=(q[1].data||[]).concat(q[2].data||[]).filter(function(x){return seen[x.id]?false:(seen[x.id]=1)}).map(mapOrder).sort(function(a,b){return b.t-a.t});
  render();
  sb.channel("orders-"+R.id).on("postgres_changes",{event:"*",schema:"public",table:"orders",filter:"restaurant_id=eq."+R.id},function(p){
    if(!p.new||!p.new.id)return;var o=mapOrder(p.new),i=S.orders.findIndex(function(x){return x.id===o.id});
    if(i<0){S.orders.unshift(o);if(o.status==="new")toast("New order from "+o.name)}else S.orders[i]=o;
    render();
  }).subscribe();
}
boot();
