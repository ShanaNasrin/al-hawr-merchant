// Al-Hawr merchant portal, connected to Supabase (see config.js and supabase/portal-upgrade.sql).
// Plain JavaScript, no build step. Sections: helpers · data · orders · order form · menu · insights · events · boot.

/* ───────────────────────── helpers ───────────────────────── */
var S = {
  open: true, tab: "orders", orderView: "live", orders: [], menu: [],
  cat: "All", q: "", prep: {}, fresh: {}, hasDesc: false, hasTrack: false, hasSource: false,
  sound: localStorage.getItem("hawrSound") === "on"
};
var R = null; // the restaurant row
var STATUS = { new: "New", prep: "Preparing", ready: "Ready", done: "Picked up", declined: "Declined" };
var SOURCE = { online: "Online", phone: "Phone", "walk-in": "Walk-in" };
var PREP = [10, 15, 20, 30, 45];

function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function money(v) { return "$" + (Math.round((+v || 0) * 100) / 100).toFixed(2); }
function mins(t) { return Math.max(0, Math.round((Date.now() - t) / 60000)); }
function clock(t) { return new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
function ago(t) { var m = mins(t); return m < 1 ? "just now" : m < 60 ? m + " min ago" : clock(t); }
function by(st) { return S.orders.filter(function (o) { return o.status === st; }); }
function find(id) { return S.orders.filter(function (o) { return String(o.id) === String(id); })[0]; }
function dish(id) { return S.menu.filter(function (m) { return String(m.id) === String(id); })[0]; }
function count(items) { return items.reduce(function (s, i) { return s + (+i.q || 0); }, 0); }
function cats() { return S.menu.map(function (m) { return m.cat; }).filter(function (c, i, a) { return c && a.indexOf(c) === i; }); }
function typing() { var a = document.activeElement; return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); }
var ICON = {
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg>',
  phone: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>',
  orders: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v8M7 7h4M17 3c-2 2-2 7 0 9v9"/></svg>',
  chart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/></svg>',
  belloff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l2 2H8M10 21h4M3 3l18 18"/></svg>'
};

function toast(msg, action) {
  var t = $("toast");
  t.innerHTML = "<span>" + esc(msg) + "</span>" + (action ? '<button type="button">' + esc(action.label) + "</button>" : "");
  t.hidden = false;
  if (action) t.querySelector("button").onclick = function () { t.hidden = true; action.run(); };
  clearTimeout(toast.h);
  toast.h = setTimeout(function () { t.hidden = true; }, action ? 6000 : 2800);
}
function fail(r) {
  console.error(r && r.error);
  toast("Couldn’t save. Check your connection and try again.");
}
// Supabase says a column is missing → the upgrade SQL hasn't been run yet.
function missingColumn(err, col) { return err && /column|schema cache/i.test(err.message || "") && new RegExp(col).test(err.message || ""); }

/* ───────────────────────── data ───────────────────────── */
function mapOrder(r) {
  return {
    id: r.id, name: r.customer_name || "", phone: r.phone || "", items: Array.isArray(r.items) ? r.items : [],
    total: +r.total || 0, pickup: r.pickup || "", note: r.note || "", status: r.status || "new",
    source: r.source || "online", token: r.track_token || null,
    t: Date.parse(r.created_at), ready: r.ready_at ? Date.parse(r.ready_at) : null
  };
}
function mapItem(r) {
  if ("description" in r) S.hasDesc = true;
  return { id: r.id, cat: r.category || "Other", name: r.name, price: +r.price, on: r.available, desc: r.description || "" };
}
function upsertOrder(row) {
  if ("track_token" in row) S.hasTrack = true;
  if ("source" in row) S.hasSource = true;
  var o = mapOrder(row), i = S.orders.findIndex(function (x) { return x.id === o.id; });
  if (i < 0) S.orders.unshift(o); else S.orders[i] = o;
  S.orders.sort(function (a, b) { return b.t - a.t; });
  return { order: o, isNew: i < 0 };
}
function trackUrl(o) {
  if (!o.token) return "";
  var base = (window.SITE_URL || "").replace(/\/+$/, "");
  return base ? base + "/track.html?t=" + o.token : "";
}

function setStatus(o, status, readyAt, quiet) {
  var prev = { status: o.status, ready: o.ready };
  o.status = status; if (readyAt) o.ready = readyAt;
  render(); if (openOrderId === o.id) showOrder(o.id);
  var patch = { status: status };
  if (readyAt) patch.ready_at = new Date(readyAt).toISOString();
  sb.from("orders").update(patch).eq("id", o.id).then(function (r) {
    if (r.error) { o.status = prev.status; o.ready = prev.ready; render(); fail(r); }
  });
  if (quiet) return;
  var undo = { label: "Undo", run: function () { setStatus(o, prev.status, prev.ready, true); toast("Order #" + o.id + " moved back to " + STATUS[prev.status]); } };
  var msg = { prep: "Order #" + o.id + " accepted", ready: "Order #" + o.id + " is ready for pickup", done: "Order #" + o.id + " picked up", declined: "Order #" + o.id + " declined" }[status];
  if (msg) toast(msg, status === "prep" ? null : undo);
}

/* ───────────────────────── alerts ───────────────────────── */
var audio = null, rung = {}, lastRing = 0;
// One short notification "ding" (two soft notes, under half a second).
function chime() {
  if (!S.sound || Date.now() - lastRing < 2000) return; // several orders at once still ring once
  lastRing = Date.now();
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
    [[988, 0], [1319, 0.12]].forEach(function (n) {
      var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + n[1];
      o.frequency.value = n[0]; o.type = "sine";
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + 0.4);
    });
  } catch (e) {}
}
// Ring for a customer order only the first time this page sees it.
function notifyNew(o) {
  if (rung[o.id] || o.status !== "new") return false;
  rung[o.id] = 1; chime(); return true;
}

/* ───────────────────────── shell ───────────────────────── */
function render() {
  var nNew = by("new").length, nLive = nNew + by("prep").length + by("ready").length;
  $("store").setAttribute("aria-checked", S.open);
  $("store").classList.toggle("paused", !S.open);
  $("storeTxt").textContent = S.open ? (innerWidth < 480 ? "Open" : "Accepting orders") : "Paused";
  $("sound").setAttribute("aria-pressed", S.sound);
  $("sound").innerHTML = S.sound ? ICON.bell : ICON.belloff;
  $("sound").setAttribute("aria-label", S.sound ? "New-order sound on" : "New-order sound off");
  var tabs = [["orders", "Orders", ICON.orders, nNew], ["menu", "Menu", ICON.menu, 0], ["insights", "Insights", ICON.chart, 0]];
  $("nav").innerHTML = tabs.map(function (t) {
    return '<button type="button" class="navb" data-tab="' + t[0] + '" aria-current="' + (S.tab === t[0] ? "page" : "false") + '">' + t[2] +
      "<span>" + t[1] + "</span>" + (t[3] ? '<b class="badge">' + t[3] + "</b>" : "") + "</button>";
  }).join("");
  document.title = (nNew ? "(" + nNew + ") New order · " : "") + "Al-Hawr Merchant Portal";
  var y = window.scrollY;
  $("view").innerHTML = S.tab === "orders" ? ordersV(nLive) : S.tab === "menu" ? menuV() : insightsV();
  window.scrollTo(0, y);
}
function head(title, sub, actions) {
  return '<div class="phead"><div><h1>' + title + "</h1>" + (sub ? '<p class="sub">' + sub + "</p>" : "") + "</div>" +
    (actions ? '<div class="pact">' + actions + "</div>" : "") + "</div>";
}

/* ───────────────────────── orders ───────────────────────── */
function ordersV(nLive) {
  var done = by("done"), sales = done.reduce(function (s, o) { return s + o.total; }, 0);
  var sub = nLive + " active · " + done.length + " picked up today · " + money(sales);
  var seg = '<div class="seg" role="tablist"><button type="button" role="tab" data-oview="live" aria-selected="' + (S.orderView === "live") + '">Live</button>' +
    '<button type="button" role="tab" data-oview="history" aria-selected="' + (S.orderView === "history") + '">Today’s history</button></div>';
  var html = head("Orders", sub, seg + '<button class="btn primary" type="button" data-act="new-order">' + ICON.plus + 'New order<kbd>N</kbd></button>');
  if (!S.open) html += '<div class="banner warn"><div><b>Your store is paused.</b> Customers can’t place orders on the website.</div><button class="btn sm" type="button" data-act="reopen">Start accepting orders</button></div>';
  if (S.orderView === "history") return html + historyV();
  return html + '<div class="board">' +
    col("New", "new", "Waiting for you", "No new orders. They appear here the moment a customer sends one — with a sound if it’s turned on.") +
    col("Preparing", "prep", "In the kitchen", "Accepted orders show here while they’re being made.") +
    col("Ready", "ready", "Waiting for pickup", "Orders you mark ready wait here until the customer collects them.") + "</div>";
}
function col(title, st, hint, empty) {
  var l = by(st);
  if (st !== "new") l = l.slice().sort(function (a, b) { return (a.ready || a.t) - (b.ready || b.t); });
  else l = l.slice().sort(function (a, b) { return a.t - b.t; });
  return '<section class="col ' + st + '" aria-label="' + title + '"><header><h2>' + title + '<span class="n">' + l.length + "</span></h2><small>" + hint + "</small></header>" +
    (l.length ? l.map(card).join("") : '<div class="empty">' + empty + "</div>") + "</section>";
}
function timing(o) {
  if (o.status === "new") { var late = mins(o.t) >= 5; return '<span class="chip' + (late ? " late" : "") + '">' + (late ? "Waiting " : "") + ago(o.t) + "</span>"; }
  if (o.status === "prep" && o.ready) {
    var left = Math.round((o.ready - Date.now()) / 60000);
    return left < 0 ? '<span class="chip late">' + -left + " min overdue</span>" : '<span class="chip blue">Ready in ' + Math.max(1, left) + " min</span>";
  }
  if (o.status === "ready") return '<span class="chip green">Ready ' + (o.ready ? ago(Math.min(o.ready, Date.now())) : "") + "</span>";
  return '<span class="chip">' + clock(o.t) + "</span>";
}
function card(o) {
  var shown = o.items.slice(0, 3), more = o.items.length - shown.length;
  var acts = "";
  if (o.status === "new") {
    var p = S.prep[o.id] || 15;
    acts = '<div class="preptime" role="group" aria-label="Prep time">' + PREP.slice(0, 4).map(function (m) {
      return '<button type="button" data-prep="' + m + '" data-id="' + o.id + '" aria-pressed="' + (p === m) + '">' + m + "m</button>";
    }).join("") + "</div>" +
      '<div class="acts"><button class="btn primary" type="button" data-act="accept" data-id="' + o.id + '">Accept · ' + p + ' min</button>' +
      '<button class="btn quiet danger" type="button" data-act="decline" data-id="' + o.id + '" aria-label="Decline order ' + o.id + '">Decline</button></div>';
  } else if (o.status === "prep") {
    acts = '<div class="acts"><button class="btn green" type="button" data-act="ready" data-id="' + o.id + '">Mark ready</button>' +
      '<button class="btn quiet" type="button" data-act="later" data-id="' + o.id + '" title="Add 5 minutes">+5 min</button></div>';
  } else if (o.status === "ready") {
    acts = '<div class="acts"><button class="btn dark" type="button" data-act="done" data-id="' + o.id + '">Picked up</button></div>';
  }
  return '<article class="card ' + o.status + (S.fresh[o.id] ? " fresh" : "") + '">' +
    '<button type="button" class="cardhit" data-open="' + o.id + '" aria-label="Open order ' + o.id + " from " + esc(o.name) + '"></button>' +
    '<div class="row"><div><span class="oid">#' + o.id + "</span> <b class=\"cname\">" + esc(o.name || "Guest") + "</b></div>" + timing(o) + "</div>" +
    '<div class="meta">' + (o.source !== "online" ? '<span class="src">' + SOURCE[o.source] + "</span>" : "") + "<span>Pickup: " + esc(o.pickup || "ASAP") + "</span></div>" +
    '<ul class="lines">' + shown.map(function (i) { return "<li><b>" + i.q + "×</b>" + esc(i.n) + "</li>"; }).join("") +
    (more > 0 ? '<li class="more">+ ' + more + " more item" + (more > 1 ? "s" : "") + "</li>" : "") + "</ul>" +
    (o.note ? '<p class="note">“' + esc(o.note) + "”</p>" : "") +
    (trackUrl(o) && o.status !== "done" && o.status !== "declined" ? '<button type="button" class="copyl" data-copy="' + esc(trackUrl(o)) + '">' + ICON.copy + "Copy tracking link</button>" : "") +
    '<div class="row foot"><span class="mute">' + count(o.items) + " item" + (count(o.items) === 1 ? "" : "s") + " · pay at pickup</span><b>" + money(o.total) + "</b></div>" + acts + "</article>";
}
function historyV() {
  var day = new Date(); day.setHours(0, 0, 0, 0);
  var l = S.orders.filter(function (o) { return o.t >= day.getTime(); });
  if (!l.length) return '<div class="empty big">No orders yet today.</div>';
  return '<div class="table"><div class="tr th"><span>Order</span><span>Customer</span><span>Placed</span><span>Status</span><span class="r">Total</span></div>' +
    l.map(function (o) {
      return '<button type="button" class="tr" data-open="' + o.id + '"><span class="oid">#' + o.id + "</span><span>" + esc(o.name || "Guest") +
        (o.source !== "online" ? ' <small class="src">' + SOURCE[o.source] + "</small>" : "") + "</span><span>" + clock(o.t) + '</span><span><i class="st ' + o.status + '">' +
        STATUS[o.status] + '</i></span><span class="r">' + money(o.total) + "</span></button>";
    }).join("") + "</div>";
}

/* ───────────────────────── drawer ───────────────────────── */
var openOrderId = null, lastFocus = null;
function drawer(html, keepFocus) {
  var d = $("drawer"), wasOpen = !d.hidden;
  if (!wasOpen) lastFocus = document.activeElement;
  d.innerHTML = html; d.hidden = false; $("scrim").hidden = false;
  document.body.classList.add("locked");
  if (keepFocus) return;
  var f = d.querySelector("[autofocus]") || d.querySelector(".dclose");
  if (f) setTimeout(function () { f.focus(); }, 30);
}
function closeDrawer() {
  $("drawer").hidden = true; $("scrim").hidden = true; openOrderId = null; form = null;
  document.body.classList.remove("locked");
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
}
function dhead(title, sub) {
  return '<div class="dhead"><div><h2 id="dtitle">' + title + "</h2>" + (sub ? '<p class="sub">' + sub + "</p>" : "") + '</div><button type="button" class="icon dclose" data-act="close" aria-label="Close">' + ICON.x + "</button></div>";
}

/* Order detail */
function showOrder(id, created) {
  var o = find(id); if (!o) return;
  openOrderId = o.id; form = null;
  var url = trackUrl(o), digits = o.phone.replace(/\D/g, "");
  var msg = "Hi " + (o.name || "") + ", thanks for your Al-Hawr order #" + o.id + ". Track it here: " + url;
  var track = !o.token ? '<p class="mute small">Tracking links turn on after you run <code>supabase/portal-upgrade.sql</code> in Supabase.</p>' :
    !url ? '<p class="mute small">Tracking ID ready. Add your website address as <code>SITE_URL</code> in config.js to share a tracking link.</p>' :
      '<div class="link"><span>' + esc(url) + '</span><button type="button" class="btn sm quiet" data-copy="' + esc(url) + '">' + ICON.copy + "Copy</button></div>" +
      (digits ? '<div class="share"><a class="btn sm quiet" href="sms:' + esc(o.phone) + "?&body=" + encodeURIComponent(msg) + '">Send by SMS</a><a class="btn sm quiet" target="_blank" rel="noopener" href="https://wa.me/' + digits + "?text=" + encodeURIComponent(msg) + '">Send on WhatsApp</a></div>' : "");
  var acts = "";
  if (o.status === "new") {
    var p = S.prep[o.id] || 15;
    acts = '<label class="lab">Prep time</label><div class="preptime wide" role="group" aria-label="Prep time">' + PREP.map(function (m) {
      return '<button type="button" data-prep="' + m + '" data-id="' + o.id + '" aria-pressed="' + (p === m) + '">' + m + " min</button>";
    }).join("") + '</div><div class="acts"><button class="btn primary lg" type="button" data-act="accept" data-id="' + o.id + '">Accept order</button><button class="btn quiet danger lg" type="button" data-act="decline" data-id="' + o.id + '">Decline</button></div>';
  } else if (o.status === "prep") acts = '<div class="acts"><button class="btn green lg" type="button" data-act="ready" data-id="' + o.id + '">Mark ready</button><button class="btn quiet lg" type="button" data-act="later" data-id="' + o.id + '">+5 min</button></div>';
  else if (o.status === "ready") acts = '<div class="acts"><button class="btn dark lg" type="button" data-act="done" data-id="' + o.id + '">Customer picked up</button></div>';
  else acts = '<div class="acts"><button class="btn quiet lg" type="button" data-act="reopen-order" data-id="' + o.id + '">Move back to ' + (o.status === "done" ? "Ready" : "New") + "</button></div>";
  var steps = ["new", "prep", "ready", "done"], at = steps.indexOf(o.status);
  drawer(dhead("Order #" + o.id, '<i class="st ' + o.status + '">' + STATUS[o.status] + "</i> · " + SOURCE[o.source] + " · placed " + clock(o.t)) +
    '<div class="dbody">' +
    (created ? '<div class="banner ok"><b>Order #' + o.id + " created.</b> " + (url ? "Share the tracking link with the customer." : "It’s in Preparing.") + "</div>" : "") +
    (o.status !== "declined" ? '<ol class="progress">' + steps.map(function (s, i) { return '<li class="' + (i < at ? "done" : i === at ? "now" : "") + '">' + STATUS[s] + "</li>"; }).join("") + "</ol>" : "") +
    '<section class="dsec"><h3>Customer</h3><div class="kv"><span>Name</span><b>' + esc(o.name || "Guest") + "</b></div>" +
    (o.phone ? '<div class="kv"><span>Phone</span><a href="tel:' + esc(o.phone) + '">' + ICON.phone + esc(o.phone) + "</a></div>" : "") +
    '<div class="kv"><span>Pickup</span><b>' + esc(o.pickup || "As soon as possible") + "</b></div>" +
    (o.status === "prep" && o.ready ? '<div class="kv"><span>Ready by</span><b>' + clock(o.ready) + "</b></div>" : "") + "</section>" +
    '<section class="dsec"><h3>Items</h3><ul class="dlines">' + o.items.map(function (i) {
      return "<li><b>" + i.q + "×</b><span>" + esc(i.n) + "</span><span>" + money(i.q * (+i.p || 0)) + "</span></li>";
    }).join("") + '</ul><div class="kv total"><span>Total · pay at pickup</span><b>' + money(o.total) + "</b></div>" +
    (o.note ? '<p class="note">“' + esc(o.note) + "”</p>" : "") + "</section>" +
    '<section class="dsec"><h3>Customer tracking</h3>' + (o.token ? '<div class="kv"><span>Tracking ID</span><b>#' + o.id + "</b></div>" : "") + track + "</section>" +
    "</div>" +
    '<div class="dfoot">' + acts + (o.status !== "done" && o.status !== "declined" ? '<button class="btn link" type="button" data-act="edit-order" data-id="' + o.id + '">' + ICON.edit + "Edit order</button>" : "") + "</div>");
}

/* ───────────────────────── order form (new + edit) ───────────────────────── */
var form = null; // { id?, source, name, phone, pickup, note, prep, lines:{menuId:q}, extra:[non-menu lines], q, cat }
function newOrder() {
  form = { source: "phone", name: "", phone: "", pickup: "As soon as possible", note: "", prep: 15, lines: {}, extra: [], q: "", cat: "All" };
  openOrderId = null; drawOrderForm(true);
}
function editOrder(o) {
  form = { id: o.id, source: o.source, name: o.name, phone: o.phone, pickup: o.pickup, note: o.note, lines: {}, extra: [], q: "", cat: "All" };
  o.items.forEach(function (i) {
    var m = (i.id && dish(i.id)) || S.menu.filter(function (x) { return x.name === i.n; })[0];
    if (m) form.lines[m.id] = (form.lines[m.id] || 0) + (+i.q || 1); else form.extra.push({ n: i.n, q: +i.q || 1, p: +i.p || 0 });
  });
  openOrderId = null; drawOrderForm(true);
}
function formItems() {
  return Object.keys(form.lines).filter(function (k) { return form.lines[k] > 0 && dish(k); }).map(function (k) {
    var m = dish(k); return { id: m.id, n: m.name, q: form.lines[k], p: m.price };
  }).concat(form.extra);
}
function formTotal() { return formItems().reduce(function (s, i) { return s + i.q * i.p; }, 0); }
function drawOrderForm(first) {
  var f = form, items = formItems(), isNew = !f.id;
  var pick = ["As soon as possible", "In 15 minutes", "In 30 minutes", "In 1 hour"];
  var list = S.menu.filter(function (m) {
    return (f.cat === "All" || m.cat === f.cat) && (!f.q || (m.name + " " + m.cat).toLowerCase().indexOf(f.q.toLowerCase()) >= 0);
  });
  var html = dhead(isNew ? "New order" : "Edit order #" + f.id, isNew ? "For phone and walk-in customers. It goes straight to Preparing." : "Changes show on the customer’s tracking page.") +
    '<form class="dbody oform" id="oform" novalidate>' +
    (isNew ? '<div class="seg full" role="radiogroup" aria-label="Order type">' + ["phone", "walk-in"].map(function (s) {
      return '<button type="button" role="radio" data-src="' + s + '" aria-checked="' + (f.source === s) + '">' + SOURCE[s] + " order</button>";
    }).join("") + "</div>" : "") +
    '<div class="grid2"><div><label class="lab" for="fn">Customer name</label><input class="inp" id="fn" value="' + esc(f.name) + '" autocomplete="off" placeholder="e.g. Nadia" ' + (first ? "autofocus" : "") + "></div>" +
    '<div><label class="lab" for="fp">Phone <span class="opt">' + (f.source === "walk-in" ? "optional" : "for tracking and calls") + '</span></label><input class="inp" id="fp" type="tel" value="' + esc(f.phone) + '" autocomplete="off" placeholder="(503) 555-0100"></div></div>' +
    '<label class="lab">Pickup</label><div class="chips">' + pick.map(function (p) {
      return '<button type="button" class="chipb" data-pick="' + esc(p) + '" aria-pressed="' + (f.pickup === p) + '">' + (p === "As soon as possible" ? "ASAP" : p) + "</button>";
    }).join("") + '<input class="inp sm" id="fpick" aria-label="Other pickup time" placeholder="Other, e.g. 7:30 pm" value="' + esc(pick.indexOf(f.pickup) < 0 ? f.pickup : "") + '"></div>' +
    (isNew ? '<label class="lab">Ready in</label><div class="preptime wide">' + PREP.map(function (m) {
      return '<button type="button" data-fprep="' + m + '" aria-pressed="' + (f.prep === m) + '">' + m + " min</button>";
    }).join("") + "</div>" : "") +
    '<label class="lab">Order <span class="opt">' + (items.length ? count(items) + " item" + (count(items) === 1 ? "" : "s") : "") + "</span></label>" +
    (items.length ? '<ul class="cart">' + items.map(function (i, ix) {
      var key = i.id != null ? 'data-line="' + i.id + '"' : 'data-extra="' + (ix - (items.length - f.extra.length)) + '"';
      return '<li><span class="nm">' + esc(i.n) + '<small>' + money(i.p) + ' each</small></span><span class="step"><button type="button" ' + key + ' data-d="-1" aria-label="One less ' + esc(i.n) + '">' + ICON.minus + "</button><b>" + i.q +
        '</b><button type="button" ' + key + ' data-d="1" aria-label="One more ' + esc(i.n) + '">' + ICON.plus + '</button></span><span class="amt">' + money(i.q * i.p) + "</span></li>";
    }).join("") + "</ul>" : '<div class="empty sm">Tap dishes below to add them.</div>') +
    '<div class="picker"><div class="search">' + ICON.search + '<input id="fq" type="search" placeholder="Search dishes" value="' + esc(f.q) + '" aria-label="Search dishes"></div>' +
    '<div class="chips scroll">' + ["All"].concat(cats()).map(function (c) {
      return '<button type="button" class="chipb" data-fcat="' + esc(c) + '" aria-pressed="' + (f.cat === c) + '">' + esc(c) + "</button>";
    }).join("") + "</div>" +
    '<div class="dishes">' + (list.length ? list.map(function (m) {
      var q = f.lines[m.id] || 0;
      return '<button type="button" class="dishb' + (q ? " in" : "") + '" data-add="' + m.id + '"' + (m.on ? "" : ' disabled title="Sold out"') + "><span>" + esc(m.name) + "</span><small>" + (m.on ? money(m.price) : "Sold out") + "</small>" + (q ? '<b class="qb">' + q + "</b>" : "") + "</button>";
    }).join("") : '<p class="mute small">No dishes match “' + esc(f.q) + "”.</p>") + "</div></div>" +
    '<label class="lab" for="fnote">Note <span class="opt">optional</span></label><textarea class="inp" id="fnote" rows="2" placeholder="Allergies, extra sauce…">' + esc(f.note) + "</textarea>" +
    '<p class="err" id="ferr" role="alert"></p></form>' +
    '<div class="dfoot sum"><div><small>Total · pay at pickup</small><b>' + money(formTotal()) + '</b></div><button class="btn primary lg" type="submit" form="oform"' + (items.length ? "" : " disabled") + ">" + (isNew ? "Create order" : "Save changes") + "</button></div>";
  // Re-render keeps scroll and focus, so typing and tapping feel continuous.
  var d = $("drawer"), body = d.querySelector(".dbody"), st = body ? body.scrollTop : 0, ae = document.activeElement, sel = null;
  if (ae && d.contains(ae)) sel = ae.id ? "#" + ae.id : [].slice.call(ae.attributes).filter(function (a) { return /^data-/.test(a.name); }).map(function (a) { return "[" + a.name + '="' + a.value + '"]'; }).join("") || null;
  drawer(html, !first);
  if (first) return;
  d.querySelector(".dbody").scrollTop = st;
  var el = sel && d.querySelector(sel);
  if (el) { el.focus({ preventScroll: true }); if (el.value != null && el.setSelectionRange) try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
}
function readForm() {
  form.name = $("fn").value.trim(); form.phone = $("fp").value.trim(); form.note = $("fnote").value.trim();
  var other = $("fpick").value.trim(); if (other) form.pickup = other;
}
function saveForm() {
  readForm();
  var f = form, items = formItems(), err = $("ferr");
  if (!items.length) { err.textContent = "Add at least one dish."; return; }
  if (!f.name) { err.textContent = "Enter the customer’s name so staff can call it out."; $("fn").focus(); return; }
  if (f.source === "phone" && f.phone.replace(/\D/g, "").length < 7) { err.textContent = "Enter a phone number for phone orders."; $("fp").focus(); return; }
  var total = Math.round(formTotal() * 100) / 100;
  var row = { customer_name: f.name, phone: f.phone, pickup: f.pickup || "As soon as possible", note: f.note, items: items, total: total };
  var btn = document.querySelector('[form="oform"]'); btn.disabled = true; btn.textContent = "Saving…";
  var q;
  if (f.id) q = sb.from("orders").update(row).eq("id", f.id).select().single();
  else {
    row.restaurant_id = R.id; row.status = "prep"; row.ready_at = new Date(Date.now() + f.prep * 60000).toISOString(); row.source = f.source;
    q = sb.from("orders").insert(row).select().single().then(function (r) {
      if (r.error && missingColumn(r.error, "source")) { delete row.source; return sb.from("orders").insert(row).select().single(); }
      return r;
    });
  }
  q.then(function (r) {
    if (r.error) { btn.disabled = false; btn.textContent = f.id ? "Save changes" : "Create order"; err.textContent = "Couldn’t save: " + r.error.message; return; }
    if (!r.data.source && row.source) r.data.source = row.source;
    var res = upsertOrder(r.data); render();
    if (f.id) { toast("Order #" + res.order.id + " updated"); showOrder(res.order.id); }
    else showOrder(res.order.id, true);
  });
}

/* ───────────────────────── menu ───────────────────────── */
function menuV() {
  var off = S.menu.filter(function (m) { return !m.on; }).length, cs = cats();
  var q = S.q.toLowerCase();
  var list = S.menu.filter(function (m) {
    return (S.cat === "All" || (S.cat === "Sold out" ? !m.on : m.cat === S.cat)) && (!q || (m.name + " " + m.cat + " " + m.desc).toLowerCase().indexOf(q) >= 0);
  });
  var html = head("Menu", S.menu.length + " dishes · " + (off ? off + " sold out" : "everything available"),
    '<button class="btn primary" type="button" data-act="new-item">' + ICON.plus + "Add dish</button>") +
    '<div class="tools"><div class="search">' + ICON.search + '<input id="mq" type="search" placeholder="Search the menu" value="' + esc(S.q) + '" aria-label="Search the menu"></div>' +
    '<div class="chips scroll">' + ["All"].concat(cs, off ? ["Sold out"] : []).map(function (c) {
      var n = c === "All" ? S.menu.length : c === "Sold out" ? off : S.menu.filter(function (m) { return m.cat === c; }).length;
      return '<button type="button" class="chipb' + (c === "Sold out" ? " warn" : "") + '" data-cat="' + esc(c) + '" aria-pressed="' + (S.cat === c) + '">' + esc(c) + " <span>" + n + "</span></button>";
    }).join("") + "</div></div>";
  if (!list.length) return html + '<div class="empty big">' + (S.menu.length ? "No dishes match your search." : 'Your menu is empty. <button class="btn primary sm" type="button" data-act="new-item">Add your first dish</button>') + "</div>";
  var groups = {};
  list.forEach(function (m) { (groups[m.cat] = groups[m.cat] || []).push(m); });
  return html + Object.keys(groups).sort(function (a, b) { return cs.indexOf(a) - cs.indexOf(b); }).map(function (c) {
    var g = groups[c], allOn = g.every(function (m) { return m.on; });
    return '<section class="mgroup"><header><h2>' + esc(c) + ' <span class="n">' + g.length + "</span></h2>" +
      '<button type="button" class="btn link sm" data-catall="' + esc(c) + '" data-on="' + !allOn + '">' + (allOn ? "Mark all sold out" : "Mark all available") + "</button></header>" +
      '<div class="mlist">' + g.map(function (m) {
        return '<div class="mitem' + (m.on ? "" : " off") + '"><button type="button" class="mhit" data-item="' + m.id + '" aria-label="Edit ' + esc(m.name) + '"></button>' +
          '<div class="nm"><b>' + esc(m.name) + "</b>" + (m.desc ? "<small>" + esc(m.desc) + "</small>" : "") + "</div>" +
          '<span class="price">' + money(m.price) + "</span>" +
          '<label class="avail"><span>' + (m.on ? "Available" : "Sold out") + '</span><button type="button" class="sw" role="switch" aria-checked="' + m.on + '" data-avail="' + m.id + '" aria-label="' + esc(m.name) + ' available"></button></label>' +
          '<span class="icon ghost" aria-hidden="true">' + ICON.edit + "</span></div>";
      }).join("") + "</div></section>";
  }).join("");
}
function itemForm(m) {
  var isNew = !m, cs = cats();
  m = m || { name: "", cat: S.cat !== "All" && S.cat !== "Sold out" ? S.cat : cs[0] || "", price: "", desc: "", on: true };
  drawer(dhead(isNew ? "Add a dish" : "Edit dish", isNew ? "It shows on the website menu right away." : "Changes show on the website right away.") +
    '<form class="dbody" id="iform" novalidate data-id="' + (isNew ? "" : m.id) + '">' +
    '<label class="lab" for="in">Name</label><input class="inp" id="in" value="' + esc(m.name) + '" required maxlength="80" autofocus placeholder="e.g. Chicken Shawarma">' +
    '<div class="grid2"><div><label class="lab" for="ic">Category</label><select class="inp" id="ic">' + cs.map(function (c) {
      return "<option" + (c === m.cat ? " selected" : "") + ">" + esc(c) + "</option>";
    }).join("") + '<option value="__new">+ New category…</option></select><input class="inp" id="icn" placeholder="New category name" hidden maxlength="40"></div>' +
    '<div><label class="lab" for="ip">Price</label><div class="money"><span>$</span><input class="inp" id="ip" type="number" inputmode="decimal" min="0" step="0.01" value="' + esc(m.price) + '" required placeholder="0.00"></div></div></div>' +
    (S.hasDesc || isNew ? '<label class="lab" for="idesc">Description <span class="opt">optional</span></label><textarea class="inp" id="idesc" rows="3" maxlength="300" placeholder="What’s in it, how it’s served">' + esc(m.desc) + "</textarea>" : "") +
    '<div class="kv toggle"><span><b>Available to order</b><small>Turn off when it’s sold out today.</small></span><button type="button" class="sw" role="switch" id="ia" aria-checked="' + m.on + '" aria-label="Available"></button></div>' +
    '<p class="err" id="ierr" role="alert"></p>' +
    (isNew ? "" : '<div class="danger-zone" id="dz"><button type="button" class="btn link danger" data-act="ask-delete">Delete this dish</button></div>') +
    "</form>" +
    '<div class="dfoot"><button class="btn quiet lg" type="button" data-act="close">Cancel</button><button class="btn primary lg" type="submit" form="iform">' + (isNew ? "Add dish" : "Save changes") + "</button></div>");
  if (!cs.length) { $("ic").value = "__new"; $("icn").hidden = false; }
}
function saveItem() {
  var fm = $("iform"), id = fm.dataset.id, err = $("ierr");
  var name = $("in").value.trim(), cat = $("ic").value === "__new" ? $("icn").value.trim() : $("ic").value, price = parseFloat($("ip").value);
  var desc = $("idesc") ? $("idesc").value.trim() : "", on = $("ia").getAttribute("aria-checked") === "true";
  if (!name) { err.textContent = "Give the dish a name."; $("in").focus(); return; }
  if (!cat) { err.textContent = "Choose or type a category."; ($("icn").hidden ? $("ic") : $("icn")).focus(); return; }
  if (isNaN(price) || price < 0) { err.textContent = "Enter a price of $0 or more."; $("ip").focus(); return; }
  var dupe = S.menu.filter(function (m) { return m.name.toLowerCase() === name.toLowerCase() && String(m.id) !== id; })[0];
  if (dupe) { err.textContent = "There’s already a dish called " + dupe.name + "."; $("in").focus(); return; }
  var row = { name: name, category: cat, price: Math.round(price * 100) / 100, available: on };
  if (S.hasDesc || desc) row.description = desc;
  var btn = document.querySelector('[form="iform"]'); btn.disabled = true; btn.textContent = "Saving…";
  function send(r) {
    return id ? sb.from("menu_items").update(r).eq("id", id).select().single() : sb.from("menu_items").insert(Object.assign({ restaurant_id: R.id }, r)).select().single();
  }
  send(row).then(function (r) {
    if (r.error && missingColumn(r.error, "description")) { delete row.description; return send(row).then(function (r2) { if (!r2.error) toast("Saved. Run portal-upgrade.sql to keep descriptions."); return r2; }); }
    return r;
  }).then(function (r) {
    if (r.error) { btn.disabled = false; btn.textContent = id ? "Save changes" : "Add dish"; err.textContent = "Couldn’t save: " + r.error.message; return; }
    var it = mapItem(r.data), i = S.menu.findIndex(function (m) { return m.id === it.id; });
    if (i < 0) S.menu.push(it); else S.menu[i] = it;
    closeDrawer(); render(); toast(id ? it.name + " saved" : it.name + " added to " + it.cat);
  });
}
function deleteItem(id) {
  var m = dish(id); if (!m) return;
  sb.from("menu_items").delete().eq("id", m.id).then(function (r) {
    if (r.error) return fail(r);
    S.menu = S.menu.filter(function (x) { return x.id !== m.id; });
    closeDrawer(); render(); toast(m.name + " deleted");
  });
}
function setAvail(list, on) {
  var prev = list.map(function (m) { return m.on; });
  list.forEach(function (m) { m.on = on; }); render();
  sb.from("menu_items").update({ available: on }).in("id", list.map(function (m) { return m.id; })).then(function (r) {
    if (r.error) { list.forEach(function (m, i) { m.on = prev[i]; }); render(); fail(r); }
  });
  toast(list.length === 1 ? list[0].name + (on ? " is available" : " marked sold out") : list.length + " dishes " + (on ? "available" : "marked sold out"),
    { label: "Undo", run: function () { list.forEach(function (m, i) { m.on = prev[i]; }); render(); prev.forEach(function (p, i) { sb.from("menu_items").update({ available: p }).eq("id", list[i].id).then(function () {}); }); } });
}

/* ───────────────────────── insights ───────────────────────── */
function insightsV() {
  var day = new Date(); day.setHours(0, 0, 0, 0);
  var today = S.orders.filter(function (o) { return o.t >= day.getTime(); });
  var d = today.filter(function (o) { return o.status === "done"; }), sales = d.reduce(function (s, o) { return s + o.total; }, 0);
  var dec = today.filter(function (o) { return o.status === "declined"; }).length, all = today.length;
  var hrs = []; for (var k = 7; k >= 0; k--) { var h = new Date(Date.now() - k * 3600000).getHours(); hrs.push({ h: h, v: 0 }); }
  d.forEach(function (o) { hrs.forEach(function (b) { if (new Date(o.t).getHours() === b.h && Date.now() - o.t < 8 * 3600000) b.v += o.total; }); });
  var mx = Math.max.apply(null, hrs.map(function (b) { return b.v; })) || 1;
  var cnt = {}; d.forEach(function (o) { o.items.forEach(function (i) { cnt[i.n] = (cnt[i.n] || 0) + i.q; }); });
  var top = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; }).slice(0, 6), tmx = top.length ? cnt[top[0]] : 1;
  var src = {}; today.forEach(function (o) { src[o.source] = (src[o.source] || 0) + 1; });
  return head("Today", new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })) +
    '<div class="stats">' +
    stat(money(sales), "Sales", "from picked-up orders") + stat(d.length, "Orders completed", all + " placed today") +
    stat(d.length ? money(sales / d.length) : "—", "Average order", "") + stat(all ? Math.round((all - dec) / all * 100) + "%" : "—", "Accepted", dec ? dec + " declined" : "none declined") + "</div>" +
    '<div class="two"><section class="panel"><h2>Sales by hour</h2><div class="chart">' + hrs.map(function (b) {
      return '<div title="' + money(b.v) + '"><span class="v">' + (b.v ? money(b.v).replace(".00", "") : "") + '</span><i style="height:' + Math.round(b.v / mx * 140) + 'px"></i><span>' + ((b.h % 12) || 12) + (b.h < 12 ? "a" : "p") + "</span></div>";
    }).join("") + '</div></section><section class="panel"><h2>Best sellers</h2>' + (top.length ? '<ol class="rank">' + top.map(function (n) {
      return '<li><span>' + esc(n) + '</span><b>' + cnt[n] + '</b><i style="width:' + Math.round(cnt[n] / tmx * 100) + '%"></i></li>';
    }).join("") + "</ol>" : '<p class="mute">Your best sellers show here after the first pickup.</p>') +
    (all ? '<h2 class="mt">Where orders came from</h2><div class="srcs">' + Object.keys(src).map(function (s) { return "<span><b>" + src[s] + "</b>" + SOURCE[s] + "</span>"; }).join("") + "</div>" : "") +
    "</section></div>";
}
function stat(v, l, s) { return '<div class="stat"><span>' + l + "</span><b>" + v + "</b>" + (s ? "<small>" + s + "</small>" : "") + "</div>"; }

/* ───────────────────────── events ───────────────────────── */
document.addEventListener("click", function (e) {
  var t = e.target.closest("button, a[data-act]"); if (!t || t.disabled) return;
  var ds = t.dataset, a = ds.act;
  if (t.id === "logout") { sb.auth.signOut().then(function () { location.replace("login.html"); }); return; }
  if (t.id === "sound") { S.sound = !S.sound; localStorage.setItem("hawrSound", S.sound ? "on" : "off"); if (S.sound) chime(); toast(S.sound ? "Sound on for new orders" : "Sound off"); render(); return; }
  if (t.id === "store" || a === "reopen") {
    S.open = !S.open; render(); toast(S.open ? "Store is accepting orders" : "Store paused. The website won’t take new orders.");
    sb.from("restaurants").update({ is_open: S.open }).eq("id", R.id).then(function (r) { if (r.error) { S.open = !S.open; render(); fail(r); } });
    return;
  }
  if (ds.tab) { S.tab = ds.tab; render(); $("view").focus({ preventScroll: true }); window.scrollTo(0, 0); return; }
  if (ds.oview) { S.orderView = ds.oview; render(); return; }
  if (ds.open) { showOrder(ds.open); return; }
  if (ds.prep && ds.id) { S.prep[ds.id] = +ds.prep; render(); if (openOrderId == ds.id) showOrder(ds.id); return; }
  if (ds.copy) {
    (navigator.clipboard ? navigator.clipboard.writeText(ds.copy) : Promise.reject()).then(function () { toast("Tracking link copied"); }, function () { window.prompt("Copy the tracking link:", ds.copy); });
    return;
  }
  // menu
  if (ds.cat) { S.cat = ds.cat; render(); return; }
  if (ds.avail) { e.stopPropagation(); var m = dish(ds.avail); setAvail([m], !m.on); return; }
  if (ds.catall) { setAvail(S.menu.filter(function (m) { return m.cat === ds.catall; }), ds.on === "true"); return; }
  if (ds.item) { itemForm(dish(ds.item)); return; }
  if (t.id === "ia") { t.setAttribute("aria-checked", t.getAttribute("aria-checked") !== "true"); return; }
  // order form
  if (form) {
    if (ds.src || ds.pick || ds.fprep || ds.fcat || ds.add || ds.line || ds.extra != null) readForm();
    if (ds.src) { form.source = ds.src; return drawOrderForm(); }
    if (ds.pick) { form.pickup = ds.pick; $("fpick").value = ""; return drawOrderForm(); }
    if (ds.fprep) { form.prep = +ds.fprep; return drawOrderForm(); }
    if (ds.fcat) { form.cat = ds.fcat; return drawOrderForm(); }
    if (ds.add) { form.lines[ds.add] = (form.lines[ds.add] || 0) + 1; return drawOrderForm(); }
    if (ds.line) { form.lines[ds.line] = Math.max(0, (form.lines[ds.line] || 0) + (+ds.d)); return drawOrderForm(); }
    if (ds.extra != null) { var x = form.extra[+ds.extra]; x.q += +ds.d; if (x.q <= 0) form.extra.splice(+ds.extra, 1); return drawOrderForm(); }
  }
  if (!a) return;
  if (a === "close") return closeDrawer();
  if (a === "new-order") return newOrder();
  if (a === "new-item") return itemForm(null);
  if (a === "ask-delete") {
    $("dz").innerHTML = '<p><b>Delete ' + esc($("in").value || "this dish") + "?</b> It disappears from the website menu. Past orders keep their details.</p>" +
      '<div class="acts"><button type="button" class="btn quiet" data-act="keep">Keep it</button><button type="button" class="btn danger-solid" data-act="delete-item">Delete dish</button></div>';
    return;
  }
  if (a === "keep") return itemForm(dish($("iform").dataset.id));
  if (a === "delete-item") return deleteItem($("iform").dataset.id);
  var o = find(ds.id); if (!o) return;
  if (a === "accept") setStatus(o, "prep", Date.now() + (S.prep[o.id] || 15) * 60000);
  else if (a === "decline") setStatus(o, "declined");
  else if (a === "ready") setStatus(o, "ready", Date.now());
  else if (a === "done") setStatus(o, "done");
  else if (a === "later") { setStatus(o, "prep", Math.max(o.ready || Date.now(), Date.now()) + 5 * 60000, true); toast("Order #" + o.id + " now ready at " + clock(o.ready)); }
  else if (a === "reopen-order") setStatus(o, o.status === "done" ? "ready" : "new");
  else if (a === "edit-order") editOrder(o);
});
document.addEventListener("submit", function (e) {
  e.preventDefault();
  if (e.target.id === "oform") saveForm();
  if (e.target.id === "iform") saveItem();
});
document.addEventListener("input", function (e) {
  var id = e.target.id;
  if (id === "mq") { S.q = e.target.value; var pos = e.target.selectionStart; render(); var n = $("mq"); n.focus(); n.setSelectionRange(pos, pos); }
  if (id === "fq" && form) { readForm(); form.q = e.target.value; drawOrderForm(); }
  if (id === "fpick" && form && e.target.value.trim()) { document.querySelectorAll("[data-pick]").forEach(function (b) { b.setAttribute("aria-pressed", "false"); }); }
  if (/^(fn|fp|fnote|fpick)$/.test(id) && $("ferr")) $("ferr").textContent = "";
});
document.addEventListener("change", function (e) {
  if (e.target.id === "ic") { var n = e.target.value === "__new"; $("icn").hidden = !n; if (n) $("icn").focus(); }
});
$("scrim").addEventListener("click", closeDrawer);
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && !$("drawer").hidden) { closeDrawer(); return; }
  if ((e.key === "n" || e.key === "N") && !typing() && $("drawer").hidden && !e.metaKey && !e.ctrlKey && R) { e.preventDefault(); S.tab = "orders"; render(); newOrder(); }
  if (e.key === "/" && !typing() && S.tab === "menu" && $("drawer").hidden) { e.preventDefault(); $("mq").focus(); }
});
// Refresh timers on the board every 30 seconds.
setInterval(function () { if (S.tab === "orders" && !typing()) render(); }, 30000);

/* ───────────────────────── boot ───────────────────────── */
function loadOrders() {
  var day = new Date(); day.setHours(0, 0, 0, 0);
  return Promise.all([
    sb.from("orders").select("*").eq("restaurant_id", R.id).gte("created_at", day.toISOString()),
    sb.from("orders").select("*").eq("restaurant_id", R.id).in("status", ["new", "prep", "ready"])
  ]).then(function (q) {
    var seen = {};
    S.orders = (q[0].data || []).concat(q[1].data || []).filter(function (x) { return seen[x.id] ? false : (seen[x.id] = 1); }).map(function (r) {
      if ("track_token" in r) S.hasTrack = true; return mapOrder(r);
    }).sort(function (a, b) { return b.t - a.t; });
  });
}
async function boot() {
  if (/YOUR-/.test(window.SUPABASE_URL)) { $("view").innerHTML = '<div class="banner warn">Supabase isn’t set up yet. Add your project URL and anon key in config.js.</div>'; return; }
  var s = await sb.auth.getSession();
  if (!s.data.session) { location.replace("login.html"); return; }
  var r = await sb.from("restaurants").select("*").eq("owner_id", s.data.session.user.id).maybeSingle();
  if (r.error || !r.data) { $("view").innerHTML = '<div class="banner warn"><b>No restaurant is linked to this account.</b> Ask the portal administrator to add one in Supabase.</div>'; return; }
  R = r.data; S.open = R.is_open; if (!/^al.?hawr$/i.test(R.name)) $("rname").textContent = R.name;
  var m = await sb.from("menu_items").select("*").eq("restaurant_id", R.id).order("category").order("id");
  S.menu = (m.data || []).map(mapItem);
  await loadOrders();
  S.orders.forEach(function (o) { rung[o.id] = 1; }); // orders already waiting at login don't ring
  render();
  sb.channel("orders-" + R.id).on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: "restaurant_id=eq." + R.id }, function (p) {
    if (!p.new || !p.new.id) return;
    var res = upsertOrder(p.new);
    if (res.isNew && notifyNew(res.order)) { S.fresh[res.order.id] = 1; setTimeout(function () { delete S.fresh[res.order.id]; }, 4000); toast("New order from " + (res.order.name || "a customer"), { label: "View", run: function () { showOrder(res.order.id); } }); }
    render(); if (openOrderId === res.order.id) showOrder(res.order.id);
  }).subscribe();
  // Safety net if the live connection drops (sleeping tablet, flaky Wi-Fi).
  // Orders found this way also ring once, in case the live message was missed.
  function refresh() {
    loadOrders().then(function () { S.orders.forEach(notifyNew); render(); });
  }
  setInterval(function () { if (!typing()) refresh(); }, 60000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
}
boot();
