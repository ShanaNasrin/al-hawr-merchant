// Al-Hawr merchant portal, connected to Supabase (see config.js and supabase/portal-upgrade.sql).
// Plain JavaScript, no build step. Sections: helpers · data · orders · order form · menu · insights · events · boot.

/* ───────────────────────── helpers ───────────────────────── */
var S = {
  open: true, tab: "orders", orderView: "live", orders: [], menu: [], res: [], resView: "upcoming", resMissing: false,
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
  cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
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
  var nRes = pendingRes().length;
  var tabs = [["orders", "Orders", ICON.orders, nNew], ["res", "Reservations", ICON.cal, nRes], ["menu", "Menu", ICON.menu, 0], ["insights", "Insights", ICON.chart, 0]];
  $("nav").innerHTML = tabs.map(function (t) {
    return '<button type="button" class="navb" data-tab="' + t[0] + '" aria-current="' + (S.tab === t[0] ? "page" : "false") + '">' + t[2] +
      "<span>" + t[1] + "</span>" + (t[3] ? '<b class="badge">' + t[3] + "</b>" : "") + "</button>";
  }).join("");
  var nAll = nNew + nRes;
  document.title = (nAll ? "(" + nAll + ") " + (nNew ? "New order · " : "Table request · ") : "") + "Al-Hawr Merchant Portal";
  if (S.tab === "res" && S.resView === "settings") keepSettings();
  var y = window.scrollY;
  $("view").innerHTML = S.tab === "orders" ? ordersV(nLive) : S.tab === "res" ? resV() : S.tab === "menu" ? menuV() : insightsV();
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
  $("drawer").hidden = true; $("scrim").hidden = true; openOrderId = null; openResId = null; form = null; rform = null;
  document.body.classList.remove("locked");
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
}
function dhead(title, sub) {
  return '<div class="dhead"><div><h2 id="dtitle">' + title + "</h2>" + (sub ? '<p class="sub">' + sub + "</p>" : "") + '</div><button type="button" class="icon dclose" data-act="close" aria-label="Close">' + ICON.x + "</button></div>";
}

/* Order detail */
function showOrder(id, created) {
  var o = find(id); if (!o) return;
  openOrderId = o.id; openResId = null; form = null;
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

/* ───────────────────────── reservations ───────────────────────── */
// Table bookings from the website (website: supabase/reservations.sql;
// availability, hours, blocks and staff actions: supabase/reservation-booking.sql).
// Statuses: pending → confirmed / declined; cancelled. Confirmed and pending hold seats.
var RSTATUS = { pending: "Waiting", confirmed: "Confirmed", declined: "Declined", cancelled: "Cancelled", completed: "Closed", no_show: "No-show" };
var EARLY = 15 * 60000; // a booking can be closed from 15 minutes before its time
function started(r) { return r.at - EARLY <= Date.now(); }
var DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
var openResId = null, rform = null; // rform: the booking being created/edited
function pad(n) { return String(n).padStart(2, "0"); }
function ymd(t) { var d = new Date(t); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function hm(s) { return String(s || "").slice(0, 5); }                 // "19:00:00" → "19:00"
function hmClock(s) { var p = hm(s).split(":"); return clock(new Date(2000, 0, 1, +p[0], +p[1]).getTime()); }
function mapRes(r) {
  var d = String(r.requested_date || "").split("-"), t = String(r.requested_time || "00:00").split(":");
  return {
    id: r.id, name: r.guest_name || "", phone: r.phone || "", email: r.email || "", party: +r.party_size || 1,
    date: r.requested_date, time: hm(r.requested_time), at: new Date(+d[0], +d[1] - 1, +d[2], +t[0] || 0, +t[1] || 0).getTime(),
    note: r.note || "", status: r.status || "pending", t: Date.parse(r.created_at), changed: r.updated_at ? Date.parse(r.updated_at) : null,
    closed: r.closed_at ? Date.parse(r.closed_at) : null
  };
}
function upsertRes(row) {
  var x = mapRes(row), i = S.res.findIndex(function (r) { return r.id === x.id; });
  if (i < 0) S.res.push(x); else S.res[i] = x;
  return { res: x, isNew: i < 0 };
}
function findRes(id) { return S.res.filter(function (r) { return String(r.id) === String(id); })[0]; }
function rid(r) { return "R-" + r.id; }
function seatsFree(n) { return n <= 0 ? "No seats are free" : n === 1 ? "Only 1 seat is free" : "Only " + n + " seats are free"; }
function guests(n) { return n + (n === 1 ? " guest" : " guests"); }
function dayKey(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
function dayName(t) {
  var diff = Math.round((dayKey(t) - dayKey(Date.now())) / 86400000);
  if (diff === 0) return "Today"; if (diff === 1) return "Tomorrow"; if (diff === -1) return "Yesterday";
  return new Date(t).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}
function longDate(t) { return new Date(t).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" }); }
function stamp(t) { return new Date(t).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); }
function when(r) { return dayName(r.at) + " · " + clock(r.at); }
function pendingRes() { return S.res.filter(function (r) { return r.status === "pending" && r.at >= dayKey(Date.now()); }); }
function rpcMissing(err) { return err && (err.code === "PGRST202" || /could not find the function/i.test(err.message || "")); }
var SETUP = 'Run <code>supabase/reservation-booking.sql</code> in Supabase → SQL Editor, then reload this page.';

function loadRes() {
  var iso = ymd(Date.now() - 30 * 86400000);
  return sb.from("reservations").select("*").eq("restaurant_id", R.id).gte("requested_date", iso).order("requested_date").order("requested_time").then(function (r) {
    if (r.error) { S.resMissing = true; return; }
    S.resMissing = false;
    S.res = (r.data || []).map(mapRes);
    return loadToday();
  });
}
// Seats free at each time today, for staff answering the phone.
function loadToday() {
  var day = ymd(Date.now()), dow = (new Date().getDay() + 6) % 7 + 1, next = ymd(Date.now() + 86400000);
  return Promise.all([
    sb.rpc("staff_reservation_times", { p_date: day }),
    sb.from("reservation_hours").select("first_seating,last_seating").eq("restaurant_id", R.id).eq("weekday", dow).order("first_seating"),
    sb.from("reservation_blocks").select("starts_at,ends_at,seats,reason").eq("restaurant_id", R.id).lt("starts_at", next + "T00:00").gte("ends_at", day + "T00:00")
  ]).then(function (q) {
    S.todaySlots = q[0].error ? null : q[0].data || [];
    S.resRpc = !rpcMissing(q[0].error);
    S.todayHours = q[1].error ? null : (q[1].data || []).map(function (h) { return { f: hm(h.first_seating), l: hm(h.last_seating) }; });
    S.todayBlocks = q[2].error ? [] : (q[2].data || []).filter(function (b) { return b.seats == null; });
  });
}
// "HH:MM" today → timestamp
function todayAt(t) { var p = t.split(":"), d = new Date(); d.setHours(+p[0], +p[1], 0, 0); return d.getTime(); }
// One line saying whether bookings are open today and when they close.
function todayLine() {
  var hrs = S.todayHours; if (!hrs || R.accept_reservations === false) return "";
  var now = Date.now(), hold = (R.res_minutes || 90) * 60000;
  var list = hrs.map(function (h) { return hmClock(h.f) + "–" + hmClock(h.l); }).join(" and ");
  var blocked = hrs.length && hrs.every(function (h) {
    return S.todayBlocks.some(function (b) { return Date.parse(b.starts_at) <= todayAt(h.f) && Date.parse(b.ends_at) > todayAt(h.l); });
  });
  var cls = "closed", status, sub = "";
  if (!hrs.length) status = "No bookings today. You’re closed for bookings on " + DAYS[(new Date().getDay() + 6) % 7] + "s.";
  else if (blocked) { var b = S.todayBlocks[0]; status = "Bookings are blocked out today" + (b.reason ? " (" + esc(b.reason) + ")" : "") + "."; sub = "Booking hours would be " + list + "."; }
  else {
    var cur = hrs.filter(function (h) { return todayAt(h.f) <= now && now <= todayAt(h.l); })[0];
    var nxt = hrs.filter(function (h) { return todayAt(h.f) > now; })[0], last = hrs[hrs.length - 1];
    if (cur) { cls = "open"; status = "Taking bookings now · last booking at " + hmClock(cur.l); }
    else if (nxt && nxt === hrs[0]) status = "Bookings open at " + hmClock(nxt.f) + " · last booking at " + hmClock(nxt.l);
    else if (nxt) status = "Break · bookings open again at " + hmClock(nxt.f) + " · last booking at " + hmClock(nxt.l);
    else status = "Bookings closed for today · last booking was at " + hmClock(last.l);
    sub = "Booking hours today: " + list + ". Last table leaves around " + clock(todayAt(last.l) + hold) + ".";
  }
  return '<div class="todayline ' + cls + '"><i class="dot" aria-hidden="true"></i><div><b>' + status + "</b>" + (sub ? "<small>" + sub + "</small>" : "") + "</div></div>";
}
function afterResChange() { loadToday().then(function () { if (S.tab === "res") render(); }); }

/* status changes: go through the database so seats are re-checked */
function setResStatus(x, status, quiet, force) {
  var prev = x.status; x.status = status;
  render(); if (openResId === x.id) showRes(x.id);
  var done = function (r) {
    if (!r.error) { if (r.data && r.data[0]) upsertRes(r.data[0]); afterResChange(); if (openResId === x.id) showRes(x.id); return; }
    x.status = prev; render(); if (openResId === x.id) showRes(x.id);
    if (r.error.hint === "full") toast(r.error.message + ".", { label: "Do it anyway", run: function () { setResStatus(x, status, quiet, true); } });
    else fail(r);
  };
  var call = sb.rpc("staff_set_reservation_status", { p_id: x.id, p_status: status, p_force: !!force });
  call.then(function (r) {
    if (rpcMissing(r.error)) return sb.from("reservations").update({ status: status }).eq("id", x.id).select().then(done);
    done(r);
  });
  if (quiet) return;
  var msg = { confirmed: rid(x) + " confirmed. Let " + (x.name || "the guest") + " know.", declined: rid(x) + " declined", cancelled: rid(x) + " cancelled. The seats are free again.", pending: rid(x) + " moved back to waiting",
    completed: rid(x) + " closed. The table’s seats are free from now.", no_show: rid(x) + " marked as a no-show. The seats are free from now." }[status];
  toast(msg, { label: "Undo", run: function () { setResStatus(x, prev, true, true); toast(rid(x) + " is " + RSTATUS[prev].toLowerCase() + " again"); } });
}

/* ── main view ── */
function resV() {
  var today = dayKey(Date.now());
  var seg = '<div class="seg" role="tablist">' + [["upcoming", "Upcoming"], ["past", "Past &amp; closed"], ["settings", "Settings"]].map(function (v) {
    return '<button type="button" role="tab" data-rview="' + v[0] + '" aria-selected="' + (S.resView === v[0]) + '">' + v[1] + "</button>";
  }).join("") + "</div>";
  if (S.resMissing) return head("Reservations", "") + '<div class="banner warn"><div><b>Reservations aren’t set up yet.</b> Run the website’s <code>supabase/reservations.sql</code>, then <code>supabase/reservation-booking.sql</code> from this portal, in Supabase → SQL Editor. Then reload this page.</div></div>';
  var waiting = pendingRes().sort(function (a, b) { return a.at - b.at; });
  var toClose = S.res.filter(function (r) { return r.status === "confirmed" && started(r); }).sort(function (a, b) { return a.at - b.at; });
  var upcoming = S.res.filter(function (r) { return r.status === "confirmed" && r.at >= today && !started(r); }).sort(function (a, b) { return a.at - b.at; });
  var todayN = upcoming.concat(toClose).filter(function (r) { return dayKey(r.at) === today; });
  var sub = waiting.length + " waiting · " + (toClose.length ? toClose.length + " to close · " : "") +  + todayN.length + " booked today (" + guests(todayN.reduce(function (s, r) { return s + r.party; }, 0)) + ")";
  var html = head("Reservations", sub, seg + '<button class="btn primary" type="button" data-act="new-res">' + ICON.plus + "New booking</button>");
  if (R.accept_reservations === false) html += '<div class="banner warn"><div><b>Online booking is off.</b> Guests can’t book a table on the website.</div><button class="btn sm" type="button" data-rview="settings">Change</button></div>';
  if (S.resView === "settings") return html + resSettingsV();
  if (S.resView === "past") {
    var past = S.res.filter(function (r) { return !(r.status === "pending" && r.at >= today) && r.status !== "confirmed"; }).sort(function (a, b) { return b.at - a.at; });
    return html + (past.length ? '<div class="table"><div class="tr rtr th"><span>Booking</span><span>Guest</span><span>Date</span><span>Status</span><span class="r">Party</span></div>' +
      past.map(function (r) {
        return '<button type="button" class="tr rtr" data-ropen="' + r.id + '"><span class="oid">' + rid(r) + "</span><span>" + esc(r.name) + "</span><span>" + when(r) +
          '</span><span><i class="st r' + r.status + '">' + (r.status === "pending" ? "No answer" : RSTATUS[r.status]) + '</i></span><span class="r">' + r.party + "</span></button>";
      }).join("") + "</div>" : '<div class="empty big">Past, declined and cancelled bookings from the last 30 days show here.</div>');
  }
  html += todayLine();
  if (S.todaySlots && S.todaySlots.length) {
    var cap = R.res_seats || 40;
    html += '<section class="avail-strip" aria-label="Seats free today"><h2>Seats free today</h2><div class="slots">' + S.todaySlots.map(function (s) {
      var left = s.seats_left, cls = left <= 0 ? "full" : left < cap * 0.25 ? "low" : "";
      return '<span class="slotc ' + cls + '"><b>' + hmClock(s.slot) + "</b>" + (left <= 0 ? "Full" : left + " free") + "</span>";
    }).join("") + "</div></section>";
  } else if (S.todaySlots && !S.todaySlots.length && !S.todayHours) {
    html += '<p class="mute small avail-none">No booking times today (closed or blocked out).</p>';
  }
  if (toClose.length) html += '<section class="rsec"><h2>Seated &amp; to close <span class="n hot">' + toClose.length + '</span></h2><p class="mute small rhint">When the bill is closed or the guests have left, close the booking. Its seats become free for new bookings straight away.</p><div class="mlist">' +
    toClose.map(function (r) {
      var over = Date.now() > r.at + (R.res_minutes || 90) * 60000;
      return '<div class="crow"><button type="button" class="mhit" data-ropen="' + r.id + '" aria-label="Open booking ' + rid(r) + '"></button>' +
        '<b class="rtime">' + clock(r.at) + '</b><span class="nm"><b>' + esc(r.name) + "</b><small>" + rid(r) + " · " + guests(r.party) + (dayKey(r.at) !== today ? " · " + dayName(r.at) : "") + "</small></span>" +
        '<span class="chip' + (over ? " late" : " blue") + '">' + (over ? "Over time" : r.at > Date.now() ? "Arriving" : "Seated " + ago(r.at).replace(" ago", "")) + "</span>" +
        '<span class="cacts"><button class="btn sm" type="button" data-ract="completed" data-rid="' + r.id + '">Close</button><button class="btn sm quiet" type="button" data-ract="no_show" data-rid="' + r.id + '">No-show</button></span></div>';
    }).join("") + "</div></section>";
  if (waiting.length) html += '<section class="rsec"><h2>Waiting for an answer <span class="n hot">' + waiting.length + '</span></h2><div class="rgrid">' + waiting.map(resCard).join("") + "</div></section>";
  var groups = [], last = null;
  upcoming.forEach(function (r) { var k = dayKey(r.at); if (k !== last) { groups.push({ k: k, l: [] }); last = k; } groups[groups.length - 1].l.push(r); });
  html += '<section class="rsec"><h2>Upcoming bookings</h2>' + (groups.length ? groups.map(function (g) {
    var n = g.l.reduce(function (s, r) { return s + r.party; }, 0);
    return '<div class="rday"><header><b>' + dayName(g.k) + "</b><small>" + new Date(g.k).toLocaleDateString([], { day: "numeric", month: "long" }) + " · " + g.l.length + " table" + (g.l.length === 1 ? "" : "s") + ", " + guests(n) + '</small></header><div class="mlist">' +
      g.l.map(function (r) {
        return '<button type="button" class="rrow" data-ropen="' + r.id + '"><b class="rtime">' + clock(r.at) + '</b><span class="nm"><b>' + esc(r.name) + "</b><small>" + rid(r) + (r.note ? " · " + esc(r.note) : "") + '</small></span><span class="party">' + guests(r.party) + "</span></button>";
      }).join("") + "</div></div>";
  }).join("") : '<div class="empty">No bookings coming up. Website bookings and the ones you add with New booking show here.</div>') + "</section>";
  return html;
}
function resCard(r) {
  var soon = r.at - Date.now() < 3 * 3600000;
  return '<article class="card rcard">' +
    '<button type="button" class="cardhit" data-ropen="' + r.id + '" aria-label="Open booking ' + rid(r) + " from " + esc(r.name) + '"></button>' +
    '<div class="row"><div><span class="oid">' + rid(r) + '</span> <b class="cname">' + esc(r.name) + '</b></div><span class="chip' + (soon ? " late" : "") + '">' + (soon ? "Soon · " : "") + "asked " + ago(r.t) + "</span></div>" +
    '<div class="rwhen"><b>' + when(r) + "</b><span>" + guests(r.party) + "</span></div>" +
    (r.note ? '<p class="note">“' + esc(r.note) + "”</p>" : "") +
    '<div class="acts"><button class="btn primary" type="button" data-ract="confirmed" data-rid="' + r.id + '">Confirm</button>' +
    '<button class="btn quiet danger" type="button" data-ract="declined" data-rid="' + r.id + '">Decline</button>' +
    (r.phone ? '<a class="btn quiet" href="tel:' + esc(r.phone) + '" aria-label="Call ' + esc(r.name) + '">' + ICON.phone + "</a>" : "") + "</div></article>";
}

/* ── booking details ── */
function showRes(id) {
  var r = findRes(id); if (!r) return;
  openResId = r.id; openOrderId = null; form = null; rform = null;
  var mail = "mailto:" + encodeURIComponent(r.email) + "?subject=" + encodeURIComponent("Your table at Al-Hawr · " + rid(r)) + "&body=" +
    encodeURIComponent("Hi " + r.name + ",\n\n" + (r.status === "confirmed" ? "Your table is confirmed" : r.status === "declined" ? "Sorry, we can’t take your table request" : r.status === "cancelled" ? "Your booking has been cancelled" : "About your table request") +
      " for " + guests(r.party) + " on " + new Date(r.at).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }) + " at " + clock(r.at) + " (" + rid(r) + ").\n\nAl-Hawr");
  var acts = r.status === "pending" ?
    '<div class="acts"><button class="btn primary lg" type="button" data-ract="confirmed" data-rid="' + r.id + '">Confirm table</button><button class="btn quiet danger lg" type="button" data-ract="declined" data-rid="' + r.id + '">Decline</button></div>' :
    r.status === "confirmed" && started(r) ?
    '<div class="acts"><button class="btn dark lg" type="button" data-ract="completed" data-rid="' + r.id + '">Close booking</button><button class="btn quiet lg" type="button" data-ract="no_show" data-rid="' + r.id + '">No-show</button></div>' +
    '<button class="btn link danger" type="button" data-ract="cancelled" data-rid="' + r.id + '">Cancel booking</button>' :
    r.status === "confirmed" ?
    '<div class="acts"><button class="btn quiet danger lg" type="button" data-ract="cancelled" data-rid="' + r.id + '">Cancel booking</button></div>' :
    r.status === "completed" || r.status === "no_show" ?
    '<div class="acts"><button class="btn quiet lg" type="button" data-ract="confirmed" data-rid="' + r.id + '">Reopen booking</button></div>' :
    '<div class="acts"><button class="btn quiet lg" type="button" data-ract="confirmed" data-rid="' + r.id + '">Restore booking</button></div>';
  drawer(dhead("Booking " + rid(r), '<i class="st r' + r.status + '">' + RSTATUS[r.status] + "</i> · " + guests(r.party)) +
    '<div class="dbody">' +
    (r.status === "confirmed" && started(r) ? '<div class="banner ok"><div>' + (Date.now() > r.at + (R.res_minutes || 90) * 60000 ? "This table is past its usual time." : "This booking has started.") + " Close it when the bill is closed or the guests have left.</div></div>" : "") +
    (r.status === "pending" && r.at < Date.now() ? '<div class="banner warn">This booking time has passed without an answer.</div>' : "") +
    '<section class="dsec"><h3>Booking</h3><div class="kv"><span>Date</span><b>' + longDate(r.at) + "</b></div>" +
    '<div class="kv"><span>Time</span><b>' + clock(r.at) + '</b></div><div class="kv"><span>Party size</span><b>' + guests(r.party) + "</b></div>" +
    '<div class="kv"><span>Status</span><b>' + RSTATUS[r.status] + "</b></div>" +
    '<div class="kv"><span>Booked</span><b>' + stamp(r.t) + "</b></div>" +
    (r.closed && (r.status === "completed" || r.status === "no_show") ? '<div class="kv"><span>' + (r.status === "completed" ? "Closed" : "Marked no-show") + "</span><b>" + stamp(r.closed) + "</b></div>" : "") +
    (r.changed && r.changed - r.t > 60000 ? '<div class="kv"><span>Last changed</span><b>' + stamp(r.changed) + "</b></div>" : "") +
    (r.note ? '<p class="note">“' + esc(r.note) + "”</p>" : "") + "</section>" +
    '<section class="dsec"><h3>Guest</h3><div class="kv"><span>Name</span><b>' + esc(r.name) + "</b></div>" +
    (r.phone ? '<div class="kv"><span>Phone</span><a href="tel:' + esc(r.phone) + '">' + ICON.phone + esc(r.phone) + "</a></div>" : "") +
    (r.email ? '<div class="kv"><span>Email</span><a href="mailto:' + esc(r.email) + '">' + esc(r.email) + "</a></div>" : "") +
    '<div class="share">' + (r.phone ? '<a class="btn sm quiet" href="tel:' + esc(r.phone) + '">' + ICON.phone + "Call guest</a>" : "") +
    (r.email ? '<a class="btn sm quiet" href="' + esc(mail) + '">Email guest</a>' : "") + "</div>" +
    '<p class="mute small">Guests aren’t emailed automatically yet. After a change, call or email them to let them know.</p></section>' +
    "</div>" + '<div class="dfoot">' + acts + '<button class="btn link" type="button" data-act="edit-res" data-rid="' + r.id + '">' + ICON.edit + "Edit booking</button></div>");
}

/* ── new / edit booking ── */
function resForm(r) {
  var tmr = Date.now() + (new Date().getHours() >= 20 ? 86400000 : 0);
  rform = r ? { id: r.id, name: r.name, phone: r.phone, email: r.email, party: r.party, date: r.date, time: r.time, note: r.note, slots: null, force: false }
    : { id: null, name: "", phone: "", email: "", party: 2, date: ymd(tmr), time: "", note: "", slots: null, force: false };
  openResId = null; drawResForm(true); loadFormSlots();
}
function loadFormSlots() {
  var f = rform; if (!f) return;
  f.slots = null; var asked = f.date;
  sb.rpc("staff_reservation_times", { p_date: f.date, p_exclude: f.id }).then(function (r) {
    if (!rform || rform.date !== asked) return;
    rform.slots = r.error ? (rpcMissing(r.error) ? "missing" : "error") : r.data || [];
    readResForm(); drawResForm();
  });
}
function readResForm() {
  if (!$("rfn")) return;
  var f = rform;
  f.name = $("rfn").value.trim(); f.phone = $("rfp").value.trim(); f.email = $("rfe").value.trim(); f.note = $("rfnote").value.trim();
  var p = parseInt($("rfparty").value, 10); if (p > 0) f.party = p;
  if ($("rfother").value) f.time = $("rfother").value;
}
function drawResForm(first) {
  var f = rform, isNew = !f.id;
  var slots = f.slots === null ? '<p class="mute small">Checking free seats…</p>' :
    f.slots === "missing" ? '<p class="mute small">Live seat counts appear after you run <code>supabase/reservation-booking.sql</code>.</p>' :
    f.slots === "error" ? '<p class="err">Couldn’t check free seats. Check your connection.</p>' :
    !f.slots.length ? '<p class="mute small">No booking times on this day (closed or blocked out). You can still type a time below.</p>' :
    '<div class="slotpick">' + f.slots.map(function (s) {
      var t = hm(s.slot), fits = s.seats_left >= f.party;
      return '<button type="button" class="slotb' + (fits ? "" : " full") + '" data-rslot="' + t + '" aria-pressed="' + (f.time === t) + '"><b>' + hmClock(t) + "</b><small>" + (s.seats_left <= 0 ? "Full" : s.seats_left + " free") + "</small></button>";
    }).join("") + "</div>";
  var picked = f.slots && f.slots.length && f.slots.filter(function (s) { return hm(s.slot) === f.time; })[0];
  var html = dhead(isNew ? "New booking" : "Edit booking R-" + f.id, isNew ? "For phone and walk-in bookings. It’s confirmed straight away." : "Changes update the seats free straight away.") +
    '<form class="dbody" id="rform" novalidate>' +
    '<div class="grid2"><div><label class="lab" for="rfdate">Date</label><input class="inp" id="rfdate" type="date" value="' + esc(f.date) + '" min="' + ymd(Date.now() - (isNew ? 0 : 30 * 86400000)) + '"></div>' +
    '<div><label class="lab" for="rfparty">Party size</label><div class="step big"><button type="button" data-rparty="-1" aria-label="One guest fewer">' + ICON.minus + '</button><input id="rfparty" type="number" inputmode="numeric" min="1" max="200" value="' + f.party + '" aria-label="Party size"><button type="button" data-rparty="1" aria-label="One guest more">' + ICON.plus + "</button></div></div></div>" +
    '<label class="lab">Time</label>' + slots +
    '<div class="other"><label for="rfother">Other time</label><input class="inp sm" id="rfother" type="time" value="' + (picked ? "" : esc(f.time)) + '"></div>' +
    (picked && picked.seats_left < f.party ? '<p class="warnline">' + seatsFree(picked.seats_left) + " at " + hmClock(f.time) + ". You can still book it if you have room.</p>" : "") +
    '<div class="grid2"><div><label class="lab" for="rfn">Guest name</label><input class="inp" id="rfn" value="' + esc(f.name) + '" autocomplete="off"' + (first ? " autofocus" : "") + "></div>" +
    '<div><label class="lab" for="rfp">Phone</label><input class="inp" id="rfp" type="tel" value="' + esc(f.phone) + '" autocomplete="off"></div></div>' +
    '<label class="lab" for="rfe">Email <span class="opt">optional</span></label><input class="inp" id="rfe" type="email" value="' + esc(f.email) + '" autocomplete="off">' +
    '<label class="lab" for="rfnote">Note <span class="opt">optional</span></label><textarea class="inp" id="rfnote" rows="2" placeholder="High chair, birthday, allergies…">' + esc(f.note) + "</textarea>" +
    '<p class="err" id="rferr" role="alert"></p>' +
    (f.force ? '<div class="banner warn"><div>' + esc(f.forceMsg) + '</div><button class="btn sm" type="button" data-act="res-force">Book anyway</button></div>' : "") +
    "</form>" +
    '<div class="dfoot"><button class="btn quiet lg" type="button" data-act="close">Cancel</button><button class="btn primary lg" type="submit" form="rform">' + (isNew ? "Add booking" : "Save changes") + "</button></div>";
  var d = $("drawer"), body = d.querySelector(".dbody"), st = body ? body.scrollTop : 0, ae = document.activeElement, sel = ae && d.contains(ae) && ae.id ? "#" + ae.id : null;
  drawer(html, !first);
  if (!first) { d.querySelector(".dbody").scrollTop = st; var el = sel && d.querySelector(sel); if (el) el.focus({ preventScroll: true }); }
}
var resSaving = 0;
function saveResForm(force) {
  readResForm();
  var f = rform, err = $("rferr");
  if (!f.date) { err.textContent = "Choose a date."; return; }
  if (!f.time) { err.textContent = "Choose a time, or type one under Other time."; return; }
  if (!f.name) { err.textContent = "Enter the guest’s name."; $("rfn").focus(); return; }
  if (f.phone.replace(/\D/g, "").length < 7 && !f.email) { err.textContent = "Enter a phone number or email so you can reach the guest."; $("rfp").focus(); return; }
  if (!(f.party >= 1 && f.party <= 200)) { err.textContent = "Party size must be between 1 and 200."; return; }
  var btn = document.querySelector('[form="rform"]'); btn.disabled = true; btn.textContent = "Saving…"; resSaving++;
  sb.rpc("staff_save_reservation", { p_id: f.id, p_name: f.name, p_phone: f.phone, p_email: f.email, p_date: f.date, p_time: f.time, p_party: f.party, p_note: f.note, p_force: !!force }).then(function (r) {
    setTimeout(function () { resSaving--; }, 3000);
    if (r.error) {
      btn.disabled = false; btn.textContent = f.id ? "Save changes" : "Add booking";
      if (rpcMissing(r.error)) { err.innerHTML = "Saving bookings from the portal needs the database update. " + SETUP; return; }
      if (r.error.hint === "full" || r.error.hint === "closed") { f.force = true; f.forceMsg = r.error.message + "."; drawResForm(); return; }
      err.textContent = "Couldn’t save: " + r.error.message; return;
    }
    var x = upsertRes(r.data[0]).res; rung["r" + x.id] = 1;
    toast(f.id ? rid(x) + " updated" : rid(x) + " booked for " + guests(x.party) + " · " + when(x));
    showRes(x.id); render(); afterResChange();
  });
}

/* ── settings: capacity, hours, blocked-out times ── */
function loadResSettings() {
  S.rset = { loading: true };
  return Promise.all([
    sb.from("reservation_hours").select("*").eq("restaurant_id", R.id).order("weekday").order("first_seating"),
    sb.from("reservation_blocks").select("*").eq("restaurant_id", R.id).gte("ends_at", ymd(Date.now()) + "T00:00").order("starts_at")
  ]).then(function (q) {
    if (q[0].error || q[1].error) { S.rset = { missing: true }; render(); return; }
    var hours = [[], [], [], [], [], [], []];
    (q[0].data || []).forEach(function (h) { hours[h.weekday - 1].push({ f: hm(h.first_seating), l: hm(h.last_seating) }); });
    S.rset = { skipRead: true, hours: hours, blocks: q[1].data || [], block: { from: ymd(Date.now()), fromT: "", to: ymd(Date.now()), toT: "", all: true, full: true, seats: 10, reason: "" } };
    render();
  });
}
function resSettingsV() {
  var st = S.rset;
  if (!st) { loadResSettings(); return '<div class="loading">Loading settings…</div>'; }
  if (st.loading) return '<div class="loading">Loading settings…</div>';
  if (st.missing) return '<div class="banner warn"><div><b>Booking settings need the database update.</b> ' + SETUP + "</div></div>";
  var v = function (k, d) { return st.cap && st.cap[k] != null ? st.cap[k] : R[k] == null ? d : R[k]; };
  var opt = function (list, cur, unit) { return list.map(function (n) { return '<option value="' + n + '"' + (n === cur ? " selected" : "") + ">" + n + " " + unit + "</option>"; }).join(""); };
  var cap = '<section class="panel set"><h2>Online booking &amp; seats</h2>' +
    '<div class="kv toggle"><span><b>Take bookings on the website</b><small>Turn off to stop new online bookings. Existing bookings stay.</small></span><button type="button" class="sw" role="switch" id="rsacc" aria-checked="' + v("accept_reservations", true) + '" aria-label="Take bookings on the website"></button></div>' +
    '<div class="grid4"><div><label class="lab" for="rss">Seats for bookings</label><input class="inp" id="rss" type="number" inputmode="numeric" min="1" max="1000" value="' + v("res_seats", 40) + '"></div>' +
    '<div><label class="lab" for="rsm">A table is held for</label><select class="inp" id="rsm">' + opt([60, 75, 90, 105, 120, 150, 180], v("res_minutes", 90), "min") + "</select></div>" +
    '<div><label class="lab" for="rsl">Times offered every</label><select class="inp" id="rsl">' + opt([15, 30, 60], v("res_slot_minutes", 30), "min") + "</select></div>" +
    '<div><label class="lab" for="rsp">Largest party online</label><select class="inp" id="rsp">' + opt([2, 4, 6, 8, 10, 12, 15, 20], v("res_max_party", 10), "guests") + "</select></div></div>" +
    '<p class="mute small">With ' + v("res_seats", 40) + " seats and tables held for " + v("res_minutes", 90) + " minutes, a 7:00 pm booking for 4 uses 4 seats until " + clock(new Date(2000, 0, 1, 19, v("res_minutes", 90)).getTime()) + ". Bigger groups than the largest party are asked to call.</p>" +
    '<p class="err" id="rserr" role="alert"></p><div class="setfoot"><button class="btn primary" type="button" data-act="save-cap">Save</button></div></section>';
  var hold = +v("res_minutes", 90);
  var hours = '<section class="panel set"><h2>Booking hours</h2><p class="mute small">The first and last time a table can be booked each day. Add a second period for a break, such as lunch and dinner. Tables are held for ' + hold + " minutes, so the last table leaves that long after the last booking.</p>" + '<div class="hours">' +
    DAYS.map(function (d, i) {
      var ps = st.hours[i];
      return '<div class="hday"><b>' + d + '</b><div class="hps">' + (ps.length ? ps.map(function (p, j) {
        return '<span class="hpw"><span class="hp"><input class="inp sm" type="time" aria-label="' + d + ' first booking" data-hf="' + i + "," + j + '" value="' + p.f + '"><span>to</span><input class="inp sm" type="time" aria-label="' + d + ' last booking" data-hl="' + i + "," + j + '" value="' + p.l + '"><button type="button" class="icon ghost" data-hdel="' + i + "," + j + '" aria-label="Remove this period">' + ICON.x + "</button></span>" + (p.l ? '<small class="leave">Last table leaves around ' + leaveAt(p.l, hold) + "</small>" : "") + "</span>";
      }).join("") : '<span class="closed">Closed</span>') + '</div><button type="button" class="btn link sm" data-hadd="' + i + '">' + ICON.plus + (ps.length ? "Add period" : "Open") + "</button></div>";
    }).join("") + '</div><p class="err" id="rherr" role="alert"></p><div class="setfoot"><button class="btn primary" type="button" data-act="save-hours">Save hours</button></div></section>';
  var b = st.block;
  var blocks = '<section class="panel set"><h2>Blocked-out times</h2><p class="mute small">Close bookings for a holiday or private event, or hold back some seats.</p>' +
    (st.blocks.length ? '<ul class="blist">' + st.blocks.map(function (x) {
      var s = Date.parse(x.starts_at), e = Date.parse(x.ends_at), allDay = /T00:00/.test(x.starts_at) && /T00:00/.test(x.ends_at);
      var range = allDay ? (e - s <= 86400000 ? longDate(s) : longDate(s) + " – " + longDate(e - 86400000)) : stamp(s) + " – " + (dayKey(s) === dayKey(e) ? clock(e) : stamp(e));
      return '<li><div><b>' + range + "</b><small>" + (x.seats == null ? "No bookings" : x.seats + " seats held back") + (x.reason ? " · " + esc(x.reason) : "") + '</small></div><button type="button" class="btn link sm danger" data-bdel="' + x.id + '">Remove</button></li>';
    }).join("") + "</ul>" : '<p class="empty sm">No blocked-out times coming up.</p>') +
    '<div class="badd"><h3>Add a blocked-out time</h3><div class="grid4">' +
    '<div><label class="lab" for="bfrom">From</label><input class="inp" id="bfrom" type="date" value="' + b.from + '" min="' + ymd(Date.now()) + '"></div>' +
    '<div><label class="lab" for="bto">To</label><input class="inp" id="bto" type="date" value="' + b.to + '" min="' + ymd(Date.now()) + '"></div>' +
    (b.all ? "" : '<div><label class="lab" for="bft">Start time</label><input class="inp" id="bft" type="time" value="' + b.fromT + '"></div><div><label class="lab" for="btt">End time</label><input class="inp" id="btt" type="time" value="' + b.toT + '"></div>') +
    '</div><label class="check"><input type="checkbox" id="ball"' + (b.all ? " checked" : "") + "> All day</label>" +
    '<div class="seg full" role="radiogroup" aria-label="What to block"><button type="button" role="radio" data-bfull="1" aria-checked="' + b.full + '">No bookings</button><button type="button" role="radio" data-bfull="0" aria-checked="' + !b.full + '">Hold back some seats</button></div>' +
    (b.full ? "" : '<label class="lab" for="bseats">Seats to hold back</label><input class="inp" id="bseats" type="number" min="1" max="1000" value="' + b.seats + '">') +
    '<label class="lab" for="breason">Reason <span class="opt">for staff, optional</span></label><input class="inp" id="breason" value="' + esc(b.reason) + '" placeholder="e.g. Private party, Thanksgiving">' +
    '<p class="err" id="rberr" role="alert"></p><div class="setfoot"><button class="btn primary" type="button" data-act="add-block">Block out</button></div></div></section>';
  return '<div class="setgrid">' + cap + hours + blocks + "</div>";
}
// Keep what staff typed in Settings when the page re-renders (live updates, adding a period…).
function keepSettings() {
  var st = S.rset; if (!st || !st.hours) return;
  if (st.skipRead) { st.skipRead = false; return; }
  if (!$("rss")) return;
  readHours(); readBlock();
  st.cap = { accept_reservations: $("rsacc").getAttribute("aria-checked") === "true", res_seats: $("rss").value, res_minutes: +$("rsm").value, res_slot_minutes: +$("rsl").value, res_max_party: +$("rsp").value };
}
function leaveAt(t, mins) { var p = t.split(":"); return clock(new Date(2000, 0, 1, +p[0], +p[1] + mins).getTime()); }
function readHours() {
  document.querySelectorAll("[data-hf]").forEach(function (el) { var k = el.dataset.hf.split(","); S.rset.hours[k[0]][k[1]].f = el.value; });
  document.querySelectorAll("[data-hl]").forEach(function (el) { var k = el.dataset.hl.split(","); S.rset.hours[k[0]][k[1]].l = el.value; });
}
function readBlock() {
  var b = S.rset.block;
  if ($("bfrom")) { b.from = $("bfrom").value; b.to = $("bto").value; b.all = $("ball").checked; b.reason = $("breason").value; }
  if ($("bft")) { b.fromT = $("bft").value; b.toT = $("btt").value; }
  if ($("bseats")) b.seats = +$("bseats").value;
}
function saveCap() {
  var seats = parseInt($("rss").value, 10), err = $("rserr");
  if (!(seats >= 1 && seats <= 1000)) { err.textContent = "Enter between 1 and 1000 seats."; $("rss").focus(); return; }
  var row = { accept_reservations: $("rsacc").getAttribute("aria-checked") === "true", res_seats: seats,
    res_minutes: +$("rsm").value, res_max_party: +$("rsp").value, res_slot_minutes: +$("rsl").value };
  sb.from("restaurants").update(row).eq("id", R.id).then(function (r) {
    if (r.error) { err.innerHTML = missingColumn(r.error, "accept_reservations|res_") ? SETUP : "Couldn’t save: " + esc(r.error.message); return; }
    Object.assign(R, row); S.rset.cap = null; S.rset.skipRead = true; render(); toast("Saved. Free seats are updated."); afterResChange();
  });
}
function saveHours() {
  readHours();
  var rows = [], bad = null;
  S.rset.hours.forEach(function (ps, i) {
    ps.forEach(function (p) {
      if (!p.f || !p.l || p.l < p.f) bad = bad || DAYS[i];
      rows.push({ restaurant_id: R.id, weekday: i + 1, first_seating: p.f, last_seating: p.l });
    });
  });
  if (bad) { $("rherr").textContent = "Check " + bad + ": the last booking time must be the same as or after the first."; return; }
  // Replace the week in one go: remove the old rows, then add the new ones.
  sb.from("reservation_hours").delete().eq("restaurant_id", R.id).then(function (r) {
    if (r.error) return fail(r);
    return (rows.length ? sb.from("reservation_hours").insert(rows) : Promise.resolve({})).then(function (r2) {
      if (r2.error) { fail(r2); return loadResSettings(); }
      toast("Booking hours saved"); afterResChange();
    });
  });
}
function addBlock() {
  readBlock();
  var b = S.rset.block, err = $("rberr");
  if (!b.from || !b.to) { err.textContent = "Choose the dates."; return; }
  var s, e;
  if (b.all) { s = b.from + "T00:00"; var d = new Date(b.to + "T00:00"); d.setDate(d.getDate() + 1); e = ymd(d) + "T00:00"; }
  else { if (!b.fromT || !b.toT) { err.textContent = "Enter a start and end time, or tick All day."; return; } s = b.from + "T" + b.fromT; e = b.to + "T" + b.toT; }
  if (e <= s) { err.textContent = "The end must be after the start."; return; }
  if (!b.full && !(b.seats >= 1)) { err.textContent = "Enter how many seats to hold back."; return; }
  var clash = S.res.filter(function (r) { return (r.status === "confirmed" || r.status === "pending") && ymd(r.at) + "T" + r.time >= s && ymd(r.at) + "T" + r.time < e; });
  sb.from("reservation_blocks").insert({ restaurant_id: R.id, starts_at: s, ends_at: e, seats: b.full ? null : b.seats, reason: b.reason.trim() }).select().then(function (r) {
    if (r.error) { err.textContent = "Couldn’t save: " + r.error.message; return; }
    S.rset.blocks = S.rset.blocks.concat(r.data).sort(function (x, y) { return x.starts_at < y.starts_at ? -1 : 1; });
    keepSettings(); S.rset.block = { from: b.from, fromT: "", to: b.from, toT: "", all: true, full: true, seats: 10, reason: "" }; S.rset.skipRead = true;
    render(); afterResChange();
    toast(clash.length ? "Blocked out. " + clash.length + " existing booking" + (clash.length === 1 ? " is" : "s are") + " in that time — they stay booked, so check them." : "Blocked out");
  });
}
function delBlock(id) {
  var x = S.rset.blocks.filter(function (b) { return String(b.id) === String(id); })[0]; if (!x) return;
  sb.from("reservation_blocks").delete().eq("id", x.id).then(function (r) {
    if (r.error) return fail(r);
    S.rset.blocks = S.rset.blocks.filter(function (b) { return b !== x; }); render(); afterResChange(); toast("Blocked-out time removed");
  });
}

/* ── events for this section (called from the main handlers) ── */
function resClick(t, ds, a) {
  if (ds.ropen) { showRes(ds.ropen); return true; }
  if (ds.rview) { S.resView = ds.rview; if (ds.rview === "settings") S.rset = null; closeDrawer(); render(); return true; }
  if (ds.ract) { var rr = findRes(ds.rid); if (rr && rr.status !== ds.ract) setResStatus(rr, ds.ract); return true; }
  if (a === "new-res") { resForm(null); return true; }
  if (a === "edit-res") { resForm(findRes(ds.rid)); return true; }
  if (a === "res-force") { saveResForm(true); return true; }
  if (rform) {
    if (ds.rslot) { readResForm(); rform.time = ds.rslot; rform.force = false; $("rfother").value = ""; drawResForm(); return true; }
    if (ds.rparty) { readResForm(); rform.party = Math.max(1, Math.min(200, rform.party + (+ds.rparty))); rform.force = false; drawResForm(); return true; }
  }
  if (t.id === "rsacc") { t.setAttribute("aria-checked", t.getAttribute("aria-checked") !== "true"); return true; }
  if (a === "save-cap") { saveCap(); return true; }
  if (a === "save-hours") { saveHours(); return true; }
  if (a === "add-block") { addBlock(); return true; }
  if (ds.hadd) { keepSettings(); S.rset.skipRead = true; var ps = S.rset.hours[+ds.hadd], lastL = ps.length ? ps[ps.length - 1].l : "11:00"; ps.push(ps.length ? { f: lastL < "17:00" ? "17:00" : lastL, l: "21:30" } : { f: "11:00", l: "21:30" }); render(); return true; }
  if (ds.hdel) { keepSettings(); S.rset.skipRead = true; var k = ds.hdel.split(","); S.rset.hours[+k[0]].splice(+k[1], 1); render(); return true; }
  if (ds.bfull) { keepSettings(); S.rset.skipRead = true; S.rset.block.full = ds.bfull === "1"; render(); return true; }
  if (ds.bdel) { delBlock(ds.bdel); return true; }
  return false;
}
function resChange(e) {
  var id = e.target.id;
  if (id === "rfdate" && rform) { readResForm(); rform.date = e.target.value; rform.time = ""; rform.force = false; drawResForm(); loadFormSlots(); return true; }
  if (id === "rfparty" && rform) { readResForm(); rform.force = false; drawResForm(); return true; }
  if (id === "rfother" && rform && e.target.value) { readResForm(); rform.time = e.target.value; rform.force = false; drawResForm(); return true; }
  if (id === "ball" && S.rset) { render(); return true; }
  if (e.target.dataset.hl && e.target.value) { var lv = e.target.closest(".hpw").querySelector(".leave"); if (lv) lv.textContent = "Last table leaves around " + leaveAt(e.target.value, +($("rsm") ? $("rsm").value : R.res_minutes || 90)); return true; }
  return false;
}
// Ring once for a new booking or request, the first time this page sees it.
function notifyRes(r) {
  if (rung["r" + r.id] || (r.status !== "pending" && r.status !== "confirmed")) return false;
  rung["r" + r.id] = 1; chime(); return true;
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
  if (resClick(t, ds, a)) return;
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
  if (e.target.id === "rform") saveResForm(false);
});
document.addEventListener("input", function (e) {
  var id = e.target.id;
  if (id === "mq") { S.q = e.target.value; var pos = e.target.selectionStart; render(); var n = $("mq"); n.focus(); n.setSelectionRange(pos, pos); }
  if (id === "fq" && form) { readForm(); form.q = e.target.value; drawOrderForm(); }
  if (id === "fpick" && form && e.target.value.trim()) { document.querySelectorAll("[data-pick]").forEach(function (b) { b.setAttribute("aria-pressed", "false"); }); }
  if (/^(fn|fp|fnote|fpick)$/.test(id) && $("ferr")) $("ferr").textContent = "";
});
document.addEventListener("change", function (e) {
  if (resChange(e)) return;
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
  await loadRes();
  S.orders.forEach(function (o) { rung[o.id] = 1; }); // orders already waiting at login don't ring
  S.res.forEach(function (x) { rung["r" + x.id] = 1; });
  render();
  sb.channel("orders-" + R.id).on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: "restaurant_id=eq." + R.id }, function (p) {
    if (!p.new || !p.new.id) return;
    var res = upsertOrder(p.new);
    if (res.isNew && notifyNew(res.order)) { S.fresh[res.order.id] = 1; setTimeout(function () { delete S.fresh[res.order.id]; }, 4000); toast("New order from " + (res.order.name || "a customer"), { label: "View", run: function () { showOrder(res.order.id); } }); }
    render(); if (openOrderId === res.order.id) showOrder(res.order.id);
  }).subscribe();
  sb.channel("reservations-" + R.id).on("postgres_changes", { event: "*", schema: "public", table: "reservations", filter: "restaurant_id=eq." + R.id }, function (p) {
    if (!p.new || !p.new.id) return;
    S.resMissing = false;
    var x = upsertRes(p.new);
    if (x.isNew && !resSaving && notifyRes(x.res)) toast((x.res.status === "confirmed" ? "New booking: " : "New table request: ") + (x.res.name || "a guest") + " · " + guests(x.res.party) + " · " + when(x.res), { label: "View", run: function () { showRes(x.res.id); } });
    render(); if (openResId === x.res.id) showRes(x.res.id);
  }).subscribe();
  // Safety net if the live connection drops (sleeping tablet, flaky Wi-Fi).
  // Orders found this way also ring once, in case the live message was missed.
  function refresh() {
    Promise.all([loadOrders(), loadRes()]).then(function () { S.orders.forEach(notifyNew); S.res.forEach(notifyRes); render(); });
  }
  setInterval(function () { if (!typing()) refresh(); }, 60000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
}
boot();
