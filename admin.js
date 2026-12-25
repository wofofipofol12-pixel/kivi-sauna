/* Store admin — vanilla JS. Talks only to /api/admin with the password in the x-admin-key header. */
(function () {
  'use strict';
  var STORE = window.STORE || { name: 'Store', currency: 'EUR', tz: 'UTC' };
  var root = document.getElementById('admin');
  var KEY = 'sk_admin_key';
  var state = { page: null, range: 30, data: null, timer: null, ui: {} };

  /* ---------------- helpers ---------------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var moneyF = new Intl.NumberFormat('en-GB', { style: 'currency', currency: STORE.currency });
  function money(c, cur) { if (cur && cur.toUpperCase() !== STORE.currency) return new Intl.NumberFormat('en-GB', { style: 'currency', currency: cur.toUpperCase() }).format((c || 0) / 100); return moneyF.format((c || 0) / 100); }
  var dateF = new Intl.DateTimeFormat('en-GB', { timeZone: STORE.tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  var dayF = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
  function date(d) { return d ? dateF.format(new Date(d)).replace(' at ', ', ') : '—'; }
  function dayLabel(s) { return dayF.format(new Date(s + 'T00:00:00Z')); }
  function ago(d) {
    if (!d) return '—'; var s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
    if (s < 60) return Math.floor(s) + ' s ago'; if (s < 3600) return Math.floor(s / 60) + ' min ago'; if (s < 86400) return Math.floor(s / 3600) + ' h ago'; return Math.floor(s / 86400) + ' d ago';
  }
  function num(n) { return new Intl.NumberFormat('en-GB').format(n || 0); }
  function pct(a, b) { return b ? (Math.round(a / b * 1000) / 10) + ' %' : '—'; }
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function key() { return sessionStorage.getItem(KEY) || ''; }

  function api(view, params) {
    var qs = new URLSearchParams(Object.assign({ view: view }, params || {})).toString();
    return fetch('/api/admin?' + qs, { headers: { 'x-admin-key': key() }, cache: 'no-store' }).then(handle);
  }
  function post(action, body) {
    return fetch('/api/admin', { method: 'POST', headers: { 'x-admin-key': key(), 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ action: action }, body || {})) }).then(handle);
  }
  function handle(r) {
    return r.json().catch(function () { return {}; }).then(function (j) {
      if (r.status === 401 || r.status === 429) { sessionStorage.removeItem(KEY); login(j.error || 'Please sign in.'); throw { silent: true }; }
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      return j;
    });
  }
  function toast(msg, ok) {
    var t = document.createElement('div'); t.className = 'toast note ' + (ok ? 'note--ok' : 'note--bad'); t.textContent = msg; document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 6000);
  }
  function fail(e) { if (e && e.silent) return; toast('Error. ' + (e && e.message || e), false); }
  // any action: disable the button, POST, reload the page quietly
  function act(btn, action, body, okMsg) {
    if (btn) btn.disabled = true;
    return post(action, body).then(function (r) { if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg, true); return load(true).then(function () { return r; }); })
      .catch(function (e) { fail(e); if (btn) btn.disabled = false; });
  }

  /* ---------------- building blocks ---------------- */
  function kpi(l, v, s, cls) { return '<div class="kpi"><div class="l">' + esc(l) + '</div><div class="v">' + v + '</div><div class="s ' + (cls || '') + '">' + (s || '&nbsp;') + '</div></div>'; }
  function panel(title, sub, right, body, flush) {
    return '<section class="panel"><div class="ph"><div><h2>' + esc(title) + '</h2>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>' + (right || '') + '</div><div class="pb ' + (flush ? 'flush pbx' : '') + '">' + body + '</div></section>';
  }
  function badge(t, cls) { return '<span class="badge ' + (cls || '') + '">' + esc(t) + '</span>'; }
  function empty(t) { return '<div class="empty">' + esc(t || 'No data in this period yet.') + '</div>'; }
  function table(head, rows, opts) {
    opts = opts || {};
    if (!rows.length) return empty(opts.empty);
    return '<table><thead><tr>' + head.map(function (h) { var n = h.charAt(0) === '#'; return '<th' + (n ? ' class="num"' : '') + '>' + esc(n ? h.slice(1) : h) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  }
  function td(v, n) { return '<td' + (n ? ' class="num"' : '') + '>' + v + '</td>'; }
  var STATUS = { paid: ['Paid', 'warn'], shipped: ['Shipped', 'ok'], delivered: ['Delivered', 'ok'], refunded: ['Refunded', 'bad'], cancelled: ['Cancelled', 'bad'] };
  function statusBadge(s) { var x = STATUS[s] || [s, '']; return badge(x[0], x[1]); }

  var chartId = 0;
  function chart(series, isMoney, label) {
    var W = 720, H = 210, pl = 74, pr = 10, pt = 12, pb = 26, id = 'c' + (++chartId);
    var vals = series.map(function (r) { return Number(r.v) || 0; }), max = Math.max.apply(null, vals.concat([0]));
    var fmtv = function (v) { return isMoney ? money(v) : num(v); };
    var tableHtml = '<details class="tbl"><summary>Show as table</summary><table><thead><tr><th>Day</th><th class="num">' + esc(label) + '</th></tr></thead><tbody>' +
      series.map(function (r) { return '<tr><td>' + dayLabel(r.day) + '</td><td class="num">' + fmtv(r.v) + '</td></tr>'; }).join('') + '</tbody></table></details>';
    if (!max) return '<div class="empty">No data in this period yet.</div>' + tableHtml;
    var n = series.length, bw = (W - pl - pr) / n, g = '';
    [0, .5, 1].forEach(function (f) { var y = pt + (H - pt - pb) * (1 - f); g += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '" stroke="#e8ebe6"/><text x="' + (pl - 8) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11" fill="#8a918b">' + esc(fmtv(isMoney ? Math.round(max * f) : Math.round(max * f))) + '</text>'; });
    var bars = series.map(function (r, i) {
      var v = Number(r.v) || 0, h = (H - pt - pb) * v / max, x = pl + i * bw + bw * .15, w = Math.max(1, bw * .7), y = H - pb - h, rr = Math.min(4, w / 2, h);
      var d = h > 0 ? 'M' + x + ',' + (H - pb) + 'V' + (y + rr) + 'Q' + x + ',' + y + ' ' + (x + rr) + ',' + y + 'H' + (x + w - rr) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + rr) + 'V' + (H - pb) + 'Z' : '';
      return '<g data-i="' + i + '"><rect x="' + (pl + i * bw) + '" y="' + pt + '" width="' + bw + '" height="' + (H - pt - pb) + '" fill="transparent"/>' + (d ? '<path d="' + d + '" fill="#3d6150"/>' : '') + '</g>';
    }).join('');
    var xl = [0, Math.floor((n - 1) / 2), n - 1].map(function (i, k) { return '<text x="' + (pl + i * bw + bw / 2) + '" y="' + (H - 7) + '" text-anchor="' + (k === 0 ? 'start' : k === 2 ? 'end' : 'middle') + '" font-size="11" fill="#8a918b">' + dayLabel(series[i].day) + '</text>'; }).join('');
    setTimeout(function () {
      var el = document.getElementById(id); if (!el) return; var tip = $('.tip', el);
      $$('g[data-i]', el).forEach(function (gg) {
        gg.addEventListener('mouseenter', function () { var r = series[+gg.getAttribute('data-i')], b = gg.getBoundingClientRect(), c = el.getBoundingClientRect(); tip.textContent = dayLabel(r.day) + ' · ' + fmtv(r.v); tip.style.left = (b.left - c.left + b.width / 2) + 'px'; tip.style.top = (b.top - c.top + 20) + 'px'; tip.style.display = 'block'; });
        gg.addEventListener('mouseleave', function () { tip.style.display = 'none'; });
      });
    });
    return '<div class="chart" id="' + id + '"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(label) + '">' + g + bars + xl + '</svg><div class="tip"></div></div>' + tableHtml;
  }
  function hbars(list, fmtv) {
    if (!list.length) return empty();
    var max = Math.max.apply(null, list.map(function (x) { return x[1]; })) || 1;
    return '<div class="hb">' + list.map(function (x) { return '<div class="nm" title="' + esc(x[0]) + '">' + esc(x[0]) + '</div><div class="num">' + (fmtv ? fmtv(x[1]) : num(x[1])) + '</div><div class="bar"><i style="width:' + Math.max(2, x[1] / max * 100) + '%"></i></div>'; }).join('') + '</div>';
  }
  function csv(name, head, rows) {
    var e = function (v) { v = v == null ? '' : String(v); return /[",;\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var text = '\ufeff' + [head].concat(rows).map(function (r) { return r.map(e).join(','); }).join('\r\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }
  function addr(s) {
    if (!s) return ''; var a = s.address || {};
    return [s.name, a.line1, a.line2, [a.postal_code, a.city].filter(Boolean).join(' '), a.state, a.country].filter(Boolean).map(esc).join('<br>');
  }
  function modal(title, inner, extra) {
    var m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = '<div class="box"><div class="bh"><b>' + esc(title) + '</b><div class="tools">' + (extra || '') + '<button class="btn sm" data-x>Close</button></div></div>' + inner + '</div>';
    m.addEventListener('click', function (e) { if (e.target === m || e.target.hasAttribute('data-x')) m.remove(); });
    document.body.appendChild(m); return m;
  }
  function showHtml(title, html) {
    var m = modal(title, '<iframe sandbox="" title="' + esc(title) + '"></iframe>', '<div class="seg"><button class="on" data-w="100%">Desktop</button><button data-w="390px">Phone</button></div>');
    var f = $('iframe', m); f.srcdoc = html;
    $$('[data-w]', m).forEach(function (b) { b.addEventListener('click', function () { $$('[data-w]', m).forEach(function (x) { x.classList.toggle('on', x === b); }); f.style.width = b.getAttribute('data-w'); }); });
  }

  /* ---------------- icons ---------------- */
  function ic(d) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; }
  var I = {
    health: ic('<path d="M12 21s-7-4.4-9.3-9A5.4 5.4 0 0 1 12 6a5.4 5.4 0 0 1 9.3 6c-2.3 4.6-9.3 9-9.3 9z"/><path d="M7 12h3l1.5-3 2 6 1.5-3h2"/>'),
    search: ic('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
    dashboard: ic('<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>'),
    live: ic('<path d="M2 12h4l3-8 4 16 3-8h6"/>'),
    orders: ic('<path d="M6 2h12l2 5H4z"/><path d="M4 7v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7"/><path d="M9 11h6"/>'),
    carts: ic('<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.5L22 8H6"/>'),
    products: ic('<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>'),
    sale: ic('<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>'),
    customers: ic('<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M17 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3"/>'),
    messages: ic('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    newsletter: ic('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
    notify: ic('<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>'),
    analytics: ic('<path d="M3 3v18h18"/><path d="M7 15v-4M12 15V7M17 15v-7"/>'),
    google: ic('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
    stripe: ic('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>'),
    settings: ic('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    store: ic('<path d="M3 9 4.5 4h15L21 9"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/>'),
    out: ic('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>')
  };
  var NAV = [['dashboard', 'Dashboard'], ['health', 'Store health'], ['live', 'Live'], ['orders', 'Orders'], ['carts', 'Abandoned carts'], ['products', 'Products & stock'], ['sale', 'Sale & offers'], ['customers', 'Customers'],
    ['messages', 'Messages'], ['newsletter', 'Newsletter'], ['notify', 'Email & alerts'], ['analytics', 'Analytics'], ['google', 'Google Ads & Merchant'], ['stripe', 'Stripe & payouts'], ['settings', 'Settings']];

  /* ---------------- login + shell ---------------- */
  function login(error) {
    stopTimer();
    root.innerHTML = '<div class="login"><form><img src="/favicon.svg" alt=""><h1>Store admin</h1><p>' + esc(STORE.name) + '</p>' +
      '<label for="pw">Admin password</label><input id="pw" class="in" type="password" autocomplete="current-password" required autofocus>' +
      '<button class="btn pri wide">Sign in</button><div class="err">' + esc(error || '') + '</div></form></div>';
    var f = $('form', root);
    f.addEventListener('submit', function (e) {
      e.preventDefault(); var b = $('button', f); b.disabled = true; $('.err', f).textContent = '';
      sessionStorage.setItem(KEY, $('#pw').value);
      api('dashboard').then(function () { try { localStorage.setItem('cl_no_track', '1'); } catch (x) {} shell(); route(); })
        .catch(function (e2) { b.disabled = false; if (!e2.silent) $('.err', root).textContent = e2.message; });
    });
  }
  function shell() {
    root.innerHTML = '<div class="shell"><aside class="side"><div class="brand"><img src="/favicon.svg" alt=""><div><b>' + esc(STORE.name) + '</b><small>Store admin</small></div></div><nav class="nav">' +
      NAV.map(function (n) { return '<a href="#' + n[0] + '" data-p="' + n[0] + '">' + I[n[0]] + '<span>' + esc(n[1]) + '</span>' + (n[0] === 'live' ? '<i class="dot"></i>' : '<b class="cnt" data-c="' + n[0] + '" hidden></b>') + '</a>'; }).join('') +
      '</nav><div class="foot"><a href="/" target="_blank" rel="noopener">' + I.store.replace('<svg', '<svg width="17" height="17"') + 'View store</a><button type="button" id="signout">' + I.out.replace('<svg', '<svg width="17" height="17"') + 'Sign out</button></div></aside>' +
      '<main class="main"><div class="head"><div><h1 id="ttl"></h1><div class="sub" id="sub"></div></div><div class="tools" id="tools"></div></div><div id="page"></div></main></div>';
    $('#signout').addEventListener('click', function () { sessionStorage.removeItem(KEY); login(); });
    var nav = $('.side .nav'); nav.insertAdjacentHTML('beforebegin', '<button type="button" class="kbtn" id="kopen">' + I.search + '<span>Search</span><kbd>' + (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl') + ' K</kbd></button>');
    $('#kopen').addEventListener('click', palette);
  }
  /* ---------------- command palette: orders, products, messages and pages from one box ---------------- */
  function palette() {
    if ($('.kp')) return;
    var wrap = document.createElement('div'); wrap.className = 'kp';
    wrap.innerHTML = '<div class="kpbox" role="dialog" aria-label="Search"><div class="kpin">' + I.search + '<input id="kpq" placeholder="Search orders, customers, products, pages…" autocomplete="off"><kbd>Esc</kbd></div><div class="kpres" id="kpres"></div></div>';
    document.body.appendChild(wrap);
    var inp = $('#kpq'), res = $('#kpres'), items = [], sel = 0, t = 0, seq = 0;
    function close() { wrap.remove(); }
    function paint() {
      res.innerHTML = items.length ? items.map(function (r, i) { return '<a href="' + esc(r.go) + '" class="kpi' + (i === sel ? ' on' : '') + '" data-i="' + i + '"><span class="kk">' + esc(r.kind) + '</span><span class="kt"><b>' + esc(r.title) + '</b><small>' + esc(r.sub || '') + '</small></span></a>'; }).join('')
        : '<div class="kpe">' + (inp.value.trim().length < 2 ? 'Type a name, email, order number (SK1001), SKU or product.' : 'Nothing found.') + '</div>';
      $$('.kpi', res).forEach(function (a) { a.addEventListener('click', close); a.addEventListener('mousemove', function () { sel = +a.getAttribute('data-i'); $$('.kpi', res).forEach(function (x, j) { x.classList.toggle('on', j === sel); }); }); });
    }
    function pages(v) { return NAV.filter(function (n) { return n[1].toLowerCase().indexOf(v) >= 0; }).map(function (n) { return { kind: 'Page', title: n[1], sub: '', go: '#' + n[0] }; }); }
    function run() {
      var v = inp.value.trim(), my = ++seq; items = pages(v.toLowerCase()); sel = 0; paint();
      if (v.length < 2) return;
      api('search', { q: v }).then(function (d) { if (my !== seq) return; items = items.concat(d.results); paint(); }).catch(fail);
    }
    inp.addEventListener('input', function () { clearTimeout(t); t = setTimeout(run, 160); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, Math.min(items.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1))); paint(); }
      if (e.key === 'Enter' && items[sel]) { location.hash = items[sel].go; close(); }
      if (e.key === 'Escape') close();
    });
    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    inp.focus(); run();
  }
  document.addEventListener('keydown', function (e) { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && $('.shell')) { e.preventDefault(); palette(); } });
  function counts(c) {
    if (!c) return;
    [['orders', c.to_ship], ['messages', c.messages], ['carts', c.carts]].forEach(function (x) { var el = $('[data-c="' + x[0] + '"]'); if (el) { el.textContent = x[1]; el.hidden = !x[1]; } });
  }
  function stopTimer() { if (state.timer) { clearInterval(state.timer); state.timer = null; } }

  function route() {
    var p = (location.hash || '#dashboard').slice(1).split('?')[0];
    if (!PAGES[p]) p = 'dashboard';
    stopTimer();
    if (state.page !== p) { state.ui = {}; if (typeof LV !== 'undefined') LV.seen = null; }
    var qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    if (qs.get('open')) state.ui.open = qs.get('open');
    if (qs.get('q')) state.ui.q = qs.get('q');
    state.page = p;
    $$('.nav a').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-p') === p); });
    var P = PAGES[p];
    $('#ttl').textContent = P.title; $('#sub').textContent = typeof P.sub === 'string' ? P.sub : ''; $('#tools').innerHTML = '';
    $('#page').innerHTML = '<div class="loading">Loading…</div>';
    load(false);
    if (P.every) state.timer = setInterval(function () { load(true); }, P.every);
    window.scrollTo(0, 0);
  }
  function load(quiet) {
    var p = state.page, P = PAGES[p];
    return api(P.view || p, Object.assign(P.range ? { range: state.range } : {}, P.params ? P.params() : {})).then(function (d) {
      if (state.page !== p) return;
      state.data = d; counts(d.counts);
      if (typeof P.sub === 'function') $('#sub').textContent = P.sub(d);
      $('#tools').innerHTML = P.tools ? P.tools(d) : '';
      $('#page').innerHTML = P.render(d);
      if (P.bind) P.bind(d);
      bindTools(P);
    }).catch(function (e) { if (!quiet && !e.silent) $('#page').innerHTML = '<div class="note note--bad">Error. ' + esc(e.message) + '</div>'; else fail(e); });
  }
  function rangeSwitch() { return '<div class="seg" id="range">' + [7, 30, 90].map(function (r) { return '<button data-r="' + r + '" class="' + (state.range === r ? 'on' : '') + '">' + r + ' days</button>'; }).join('') + '</div>'; }
  function bindTools() { $$('#range [data-r]').forEach(function (b) { b.addEventListener('click', function () { state.range = +b.getAttribute('data-r'); load(false); }); }); }

  /* ---------------- pages ---------------- */
  var PAGES = {};

  PAGES.dashboard = {
    title: 'Dashboard', sub: 'Times are store time (' + STORE.tz + '). Revenue counts real (live) orders only, without refunded, cancelled or test orders.',
    render: function (d) {
      var k = d.kpi, ch = k.rev_prev7 ? Math.round((k.rev7 - k.rev_prev7) / k.rev_prev7 * 1000) / 10 : null, s = d.sale, h = '';
      h += focusPanel(d);
      if (s && s.live) h += '<div class="banner">' + esc(s.name) + ' is live — ' + s.pct + '% off everything, applied automatically on the site, in the cart and at checkout. Ends ' + esc(date(s.end)) + '.</div>';
      h += '<div class="kpis">' +
        kpi('Revenue today', money(k.rev_today), k.ord_today + ' order' + (k.ord_today === 1 ? '' : 's')) +
        kpi('Revenue, last 7 days', money(k.rev7), k.ord7 + ' order' + (k.ord7 === 1 ? '' : 's') + (ch === null ? '' : ' · <span class="' + (ch >= 0 ? 'up' : 'down') + '">' + (ch >= 0 ? '+' : '') + ch + '% vs previous 7 days</span>')) +
        kpi('Revenue, last 30 days', money(k.rev30), k.ord30 + ' order' + (k.ord30 === 1 ? '' : 's') + ' · average ' + (k.ord30 ? money(Math.round(k.rev30 / k.ord30)) : '—')) +
        kpi('Visitors now', num(k.visitors_now), num(k.visitors_today) + ' visitors today') +
        kpi('Conversion, 7 days', pct(k.ord7, k.visitors7), k.ord7 + ' orders / ' + num(k.visitors7) + ' visitors') +
        kpi('Abandoned carts', num(k.abandoned), money(k.abandoned_value) + ' left in carts') + '</div>';
      h += '<div class="grid2">' + panel('Revenue', 'Last 30 days', '', chart(d.revenue, true, 'Revenue')) + panel('Visitors', 'Last 30 days', '', chart(d.visitors, false, 'Visitors')) + '</div>';
      var t = d.todo;
      h += '<div class="grid3">' + panel('To do', '', '', '<div class="todo">' +
        '<a href="#orders">Orders to ship <b>' + d.counts.to_ship + '</b></a><a href="#messages">Unanswered messages <b>' + d.counts.messages + '</b></a>' +
        '<a href="#products" data-f="out">Out of stock <b>' + t.out + '</b></a><a href="#products" data-f="low">Low stock (' + t.low_n + ' or fewer) <b>' + t.low + '</b></a>' +
        '<a href="#newsletter">Newsletter subscribers <b>' + t.subscribers + '</b></a></div>') +
        panel('Recent orders', '', '<a class="btn sm" href="#orders">All orders</a>', table(['Order', 'Customer', '#Total', 'Status'], d.recent.map(function (o) {
          return '<tr>' + td('<b>' + esc(o.number) + '</b>' + (o.livemode ? '' : ' ' + badge('TEST', 'test')) + '<div class="hint">' + date(o.created_at) + '</div>') + td(esc(o.name || o.email || '—')) + td(money(o.total_cents), 1) + td(statusBadge(o.status)) + '</tr>';
        }), { empty: 'No orders yet.' }), true) +
        panel('Top products', 'By revenue, last 30 days', '', hbars(d.top.map(function (p) { return [p.name + ' (' + p.qty + ')', Number(p.revenue)]; }), money)) + '</div>';
      return h;
    },
    bind: function () { $$('[data-f]').forEach(function (a) { a.addEventListener('click', function () { sessionStorage.setItem('sk_pf', a.getAttribute('data-f')); }); }); }
  };


  /* ---------------- dashboard: today's focus + health score ---------------- */
  function ring(score, size) {
    var r = 26, c = 2 * Math.PI * r, col = score >= 85 ? 'var(--ok,#1f7a4d)' : score >= 60 ? '#c98a12' : '#b8332a';
    return '<svg class="ring" width="' + (size || 76) + '" height="' + (size || 76) + '" viewBox="0 0 64 64"><circle cx="32" cy="32" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="7"/>' +
      '<circle class="rv" cx="32" cy="32" r="' + r + '" fill="none" stroke="' + col + '" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + (c * (1 - score / 100)).toFixed(1) + '" transform="rotate(-90 32 32)" style="--c:' + c.toFixed(1) + '"/>' +
      '<text x="32" y="37" text-anchor="middle" font-size="16" font-weight="800" fill="currentColor">' + score + '</text></svg>';
  }
  function focusPanel(d) {
    var f = d.focus || {}, hl = d.health, rows = [];
    if (f.late_ship) rows.push(['bad', f.late_ship + ' order' + (f.late_ship === 1 ? '' : 's') + ' paid over 24 h ago and not shipped', '#orders', 'Ship now']);
    if (f.late_msg) rows.push(['bad', f.late_msg + ' customer message' + (f.late_msg === 1 ? '' : 's') + ' waiting over 24 h', '#messages', 'Answer']);
    if (d.counts.to_ship && !f.late_ship) rows.push(['warn', d.counts.to_ship + ' order' + (d.counts.to_ship === 1 ? '' : 's') + ' to ship', '#orders', 'Open']);
    if (d.counts.messages && !f.late_msg) rows.push(['warn', d.counts.messages + ' new message' + (d.counts.messages === 1 ? '' : 's'), '#messages', 'Open']);
    if (f.co_today) rows.push(['info', f.co_today + ' visitor' + (f.co_today === 1 ? '' : 's') + ' opened checkout today', '#live', 'Watch live']);
    if (f.cart_emails) rows.push(['info', f.cart_emails + ' basket reminder' + (f.cart_emails === 1 ? '' : 's') + ' going out (last 48 h)', '#carts', 'See carts']);
    rows.push(['info', (f.ads_today || 0) + ' visitor' + (f.ads_today === 1 ? '' : 's') + ' from Google Ads today', '#analytics', 'Sources']);
    if (hl && hl.bad && hl.bad.length) hl.bad.forEach(function (b) { rows.push(['bad', b, '#health', 'Fix']); });
    var left = '<div class="hscore">' + (hl ? ring(hl.score) : ring(0)) + '<div><b>Store health</b><small>' + (hl ? (hl.bad.length ? hl.bad.length + ' problem' + (hl.bad.length === 1 ? '' : 's') + (hl.warn ? ' · ' + hl.warn + ' to improve' : '') : hl.warn ? hl.warn + ' things to improve' : 'All checks pass') + ' · checked ' + ago(hl.at) : 'Not checked yet') + '</small><a class="btn sm" href="#health">' + (hl ? 'Open checklist' : 'Run the check') + '</a></div></div>';
    var list = '<div class="focus">' + rows.map(function (r) { return '<a href="' + r[2] + '" class="fi ' + r[0] + '"><i></i><span>' + esc(r[1]) + '</span><em>' + esc(r[3]) + ' →</em></a>'; }).join('') + '</div>';
    return '<section class="panel focuspanel"><div class="pb">' + left + '<div><h2 class="fh">Today’s focus</h2>' + list + '</div></div></section>';
  }

  PAGES.health = {
    title: 'Store health', sub: 'Live checks of everything a buyer meets: payments, trust details, emails, tracking. Re-checked each time you open this page.',
    tools: function () { return '<button class="btn" id="hre">Check again</button>'; },
    render: function (d) {
      var groups = {}, order = [];
      d.checks.forEach(function (c) { if (!groups[c.area]) { groups[c.area] = []; order.push(c.area); } groups[c.area].push(c); });
      var cnt = function (st) { return d.checks.filter(function (c) { return c.status === st; }).length; };
      var h = '<section class="panel"><div class="pb hhead">' + ring(d.score, 112) + '<div><h2>' + (d.score >= 85 ? 'Ready to sell' : d.score >= 60 ? 'Almost there' : 'Fix these before spending on ads') + '</h2>' +
        '<p class="hint">' + cnt('ok') + ' passed · ' + cnt('warn') + ' to improve · ' + cnt('bad') + ' problem' + (cnt('bad') === 1 ? '' : 's') + '. Problems in “Trust” and “Payments” cost the most sales.</p></div></div></section>';
      h += '<div class="hgrid">' + order.map(function (a) {
        return panel(a, '', '', '<div class="checks">' + groups[a].map(function (c) {
          var fix = c.fix === 'webhook' ? '<button class="btn sm pri" id="mkhook">Create webhook</button>' : c.fix && c.status !== 'ok' ? '<a class="btn sm" href="' + c.fix + '">Fix</a>' : '';
          return '<div class="ck ' + c.status + '"><i>' + (c.status === 'ok' ? '✓' : c.status === 'bad' ? '!' : c.status === 'warn' ? '•' : 'i') + '</i><div><b>' + esc(c.title) + '</b><small>' + esc(c.detail) + '</small></div>' + fix + '</div>';
        }).join('') + '</div>');
      }).join('') + '</div>';
      return h;
    },
    bind: function () {
      var b = $('#hre'); if (b) b.addEventListener('click', function () { b.disabled = true; load(false).then(function () { b.disabled = false; }); });
      var m = $('#mkhook'); if (m) m.addEventListener('click', function () { if (confirm('Create the webhook in your active Stripe account? It points to ' + location.origin + '/api/stripe-webhook and only sends “payment finished” events.')) act(m, 'stripe_webhook_create', {}, function (r) { return r.updated ? 'Webhook updated in Stripe.' : 'Webhook created in Stripe.'; }); });
    }
  };

  /* ---------- Live: who is on the store right now ---------- */
  var LV = { paused: false, sound: localStorage.getItem('sk_lv_sound') === '1', seen: null, every: 5000 };
  var ccName = (function () { try { var d = new Intl.DisplayNames(['en'], { type: 'region' }); return function (c) { try { return d.of(c); } catch (e) { return c; } }; } catch (e) { return function (c) { return c; }; } })();
  function flag(cc) { return cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint.apply(null, cc.split('').map(function (c) { return 127397 + c.charCodeAt(0); })) : '🌐'; }
  var DEV = { mobile: '<svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/></svg>', tablet: '<svg viewBox="0 0 24 24"><rect x="4.5" y="2.5" width="15" height="19" rx="2.2"/><path d="M11 18.5h2"/></svg>',
    desktop: '<svg viewBox="0 0 24 24"><rect x="2.5" y="4" width="19" height="12.5" rx="1.8"/><path d="M8.5 20h7M12 16.5V20"/></svg>' };
  function devIcon(d) { return '<span class="lv-dev" title="' + esc(d || 'device') + '">' + (DEV[d] || DEV.desktop) + '</span>'; }
  function dur(a, b) { var s = Math.max(0, (new Date(b) - new Date(a)) / 1000); return s < 60 ? Math.round(s) + ' s' : s < 3600 ? Math.floor(s / 60) + ' min' : Math.floor(s / 3600) + ' h ' + Math.floor(s % 3600 / 60) + ' min'; }
  var STAGES = [['browse', 'Browsing'], ['product', 'Product'], ['cart', 'Basket'], ['checkout', 'Checkout'], ['paid', 'Paid']];
  function stepper(st) {
    var i = STAGES.map(function (x) { return x[0]; }).indexOf(st);
    return '<ol class="lv-steps">' + STAGES.map(function (x, j) { return '<li class="' + (j < i ? 'done' : j === i ? 'cur' : '') + '">' + x[1] + '</li>'; }).join('') + '</ol>';
  }
  function spark(series) {
    var W = 600, H = 92, n = series.length || 1, bw = W / n, max = Math.max.apply(null, series.map(function (s) { return s.v; }).concat([1]));
    var bars = series.map(function (s, i) { var h = s.v ? Math.max(4, s.v / max * (H - 10)) : 2; return '<rect x="' + (i * bw + 1).toFixed(1) + '" y="' + (H - h).toFixed(1) + '" width="' + (bw - 2).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="2" class="' + (i === n - 1 ? 'now' : s.v ? '' : 'z') + '"><title>' + esc(new Date(s.t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: STORE.tz })) + ' · ' + s.v + ' visitor' + (s.v === 1 ? '' : 's') + '</title></rect>'; }).join('');
    return '<svg class="lv-spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Visitors per minute, last 60 minutes">' + bars + '</svg><div class="lv-axis"><span>60 min ago</span><span>30 min</span><span>now</span></div>';
  }
  function bars(rows, label, val) {
    if (!rows.length) return empty('Nobody yet.');
    var max = Math.max.apply(null, rows.map(val).concat([1]));
    return '<div class="lv-bars">' + rows.map(function (r) { return '<div class="lv-bar"><div class="lv-bl">' + label(r) + '</div><b>' + num(val(r)) + '</b><i style="width:' + Math.max(3, val(r) / max * 100) + '%"></i></div>'; }).join('') + '</div>';
  }
  function funnel(f) {
    var rows = [['Visitors', f.visit], ['Viewed a product', f.product], ['Added to basket', f.cart], ['Reached checkout', f.checkout], ['Paid', f.paid]], top = Math.max(f.visit, 1);
    return '<div class="lv-fun">' + rows.map(function (r, i) {
      var prev = i ? rows[i - 1][1] : 0, w = Math.max(2, r[1] / top * 100);
      return '<div class="lv-fr"><div class="lv-fl"><span>' + r[0] + '</span><b>' + num(r[1]) + '</b>' + (i ? '<em>' + pct(r[1], prev) + '</em>' : '') + '</div><div class="lv-ft"><i style="width:' + w + '%"></i></div></div>';
    }).join('') + '</div>';
  }
  var EVI = { pv: ['👁', 'view'], atc: ['🛒', 'cart'], co: ['💳', 'co'], order: ['💶', 'paid'] };
  function evLine(e, isNew) {
    var x = EVI[e.type] || ['•', ''], what;
    if (e.type === 'pv') what = 'Viewing <b>' + esc(e.page) + '</b>';
    else if (e.type === 'atc') what = 'Added <b>' + esc(e.title) + '</b> to the basket';
    else if (e.type === 'co') what = '<b>Started checkout</b>';
    else if (e.type === 'order') what = '<b>New order ' + esc(e.title) + '</b> · ' + money(e.value) + (e.test ? ' ' + badge('TEST', 'test') : '');
    else what = esc(e.type);
    return '<li class="lv-ev ' + x[1] + (isNew ? ' new' : '') + '"><span class="lv-ei">' + x[0] + '</span><div>' + what + '<small>' + (e.country ? flag(e.country) + ' ' : '') + (e.vid ? 'Visitor ' + esc(e.vid.slice(0, 4).toUpperCase()) + ' · ' : '') + ago(e.ts) + '</small></div></li>';
  }
  function visitorCard(v) {
    var idle = Date.now() - new Date(v.last).getTime() > 300000, cur = v.pages[0] || { t: '—', kind: 'page' }, prev = v.pages.slice(1, 4);
    return '<article class="lv-v ' + (idle ? 'idle ' : '') + 'st-' + v.stage + '" data-vid="' + esc(v.vid) + '">' +
      '<div class="lv-av"><span>' + flag(v.country) + '</span><i class="' + (idle ? '' : 'on') + '"></i></div>' +
      '<div class="lv-vm">' +
        '<div class="lv-vt">' + (cur.img ? '<img src="' + esc(cur.img) + '" alt="" loading="lazy">' : '') + '<div><a href="' + esc(cur.path || '/') + '" target="_blank" rel="noopener">' + esc(cur.t) + '</a>' +
        '<div class="lv-meta">' + devIcon(v.device) + '<span>' + esc(v.country ? ccName(v.country) : 'Unknown country') + '</span><span class="lv-src' + (v.ads ? ' ads' : '') + '">' + esc(v.src_label) + '</span><span>' + v.views + ' page' + (v.views === 1 ? '' : 's') + ' · ' + dur(v.first, v.last) + ' on site</span><span>' + (idle ? 'idle, last seen ' + ago(v.last) : 'active ' + ago(v.last)) + '</span></div></div></div>' +
        (prev.length ? '<div class="lv-trail">' + prev.map(function (p) { return '<span>' + esc(p.t.length > 46 ? p.t.slice(0, 44) + '…' : p.t) + '</span>'; }).join('') + '</div>' : '') +
        stepper(v.stage) +
      '</div>' +
      '<div class="lv-vc">' + (v.cart ? '<b>' + money(v.cart) + '</b><small>in basket</small>' + (v.items.length ? '<ul>' + v.items.map(function (i) { return '<li>' + i.qty + ' × ' + esc(i.name.length > 34 ? i.name.slice(0, 32) + '…' : i.name) + '</li>'; }).join('') + '</ul>' : '') : '<small>No basket</small>') + '</div>' +
    '</article>';
  }
  function chime(kind) {
    if (!LV.sound) return;
    try {
      var A = window.AudioContext || window.webkitAudioContext, ctx = LV.ctx || (LV.ctx = new A()), t = ctx.currentTime;
      (kind === 'order' ? [660, 880, 1320] : kind === 'co' ? [660, 990] : [880]).forEach(function (f, i) {
        var o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.0001, t + i * .12); g.gain.exponentialRampToValueAtTime(.18, t + i * .12 + .02); g.gain.exponentialRampToValueAtTime(.0001, t + i * .12 + .35); o.start(t + i * .12); o.stop(t + i * .12 + .4);
      });
    } catch (e) {}
  }
  PAGES.live = {
    title: 'Live', sub: 'Your store right now. Refreshes every 5 seconds; a visitor counts as active for 5 minutes after their last page.', every: 5000,
    tools: function () {
      return '<div class="lv-tools"><span class="lv-ring' + (LV.paused ? ' off' : '') + '" title="Next refresh"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/><circle class="p" cx="10" cy="10" r="8"/></svg></span>' +
        '<button class="btn" id="lvpause">' + (LV.paused ? '▶ Resume' : '❚❚ Pause') + '</button><button class="btn' + (LV.sound ? ' on' : '') + '" id="lvsound" title="Play a sound when someone adds to basket, starts checkout or pays">' + (LV.sound ? '🔔 Sound on' : '🔕 Sound off') + '</button></div>';
    },
    render: function (d) {
      var k = d.kpi, first = LV.seen === null, seen = LV.seen || {}, fresh = [];
      d.events.forEach(function (e) { var id = String(e.id); if (!seen[id] && !first) fresh.push(e); });
      LV.seen = {}; d.events.forEach(function (e) { LV.seen[String(e.id)] = 1; });
      var loud = fresh.filter(function (e) { return e.type !== 'pv'; });
      if (loud.length) chime(loud.some(function (e) { return e.type === 'order'; }) ? 'order' : loud.some(function (e) { return e.type === 'co'; }) ? 'co' : 'atc');
      var conv = k.today_visitors ? pct(k.today_orders, k.today_visitors) : '—';
      var h = '<div class="lv-top"><section class="lv-hero"><div class="lv-live"><i></i>LIVE</div><div class="lv-now"><b>' + num(k.now) + '</b><span>' + (k.now === 1 ? 'visitor' : 'visitors') + ' on the site now</span></div>' +
        '<div class="lv-sub">' + num(k.last30) + ' in the last 30 minutes</div>' + spark(d.series) + '</section>' +
        '<div class="lv-k">' +
          '<div class="lv-kc hot"><span>In checkout now</span><b>' + num(k.checkout) + '</b><small>' + (k.checkout ? money(k.checkout_value) + ' at the payment step' : 'nobody paying right now') + '</small></div>' +
          '<div class="lv-kc"><span>Open baskets</span><b>' + num(k.carts) + '</b><small>' + money(k.carts_value) + ' waiting, last 30 min</small></div>' +
          '<div class="lv-kc"><span>Visitors today</span><b>' + num(k.today_visitors) + '</b><small>' + num(k.today_views) + ' pages viewed</small></div>' +
          '<div class="lv-kc ok"><span>Sales today</span><b>' + money(k.today_sales) + '</b><small>' + num(k.today_orders) + ' order' + (k.today_orders === 1 ? '' : 's') + ' · conversion ' + conv + '</small></div>' +
        '</div></div>';
      var vs = d.visitors, act = vs.filter(function (v) { return Date.now() - new Date(v.last).getTime() <= 300000; }).length;
      h += '<div class="lv-grid"><div>' + panel('Who is on the site', act + ' active · ' + (vs.length - act) + ' idle in the last 30 minutes', '',
        vs.length ? '<div class="lv-vs">' + vs.map(visitorCard).join('') + '</div>' : '<div class="lv-emptyv"><div class="lv-radar"><i></i><i></i><i></i></div><p>Nobody on the site right now.</p><small>New visitors appear here within 5 seconds.</small></div>', true) +
        '</div>' +
        '<aside>' + panel('Activity stream', 'Baskets, checkouts and page views as they happen', '', d.events.length ? '<ul class="lv-feed">' + d.events.map(function (e) { return evLine(e, fresh.indexOf(e) >= 0); }).join('') + '</ul>' : empty('No activity yet.')) +
        panel('Today’s funnel', 'From first visit to payment', '', funnel(d.funnel)) +
        panel('Where they are', 'Last 30 minutes', '', bars(d.countries, function (r) { return flag(r.cc) + ' ' + esc(r.cc === '??' ? 'Unknown' : ccName(r.cc)); }, function (r) { return r.n; })) +
        panel('Pages being viewed', 'Last 30 minutes', '', bars(d.pages, function (r) { return '<a href="' + esc(r.path) + '" target="_blank" rel="noopener">' + esc(r.t) + '</a>'; }, function (r) { return r.n; })) +
        panel('Where visitors came from', 'Today', '', bars(d.sources, function (r) { return esc(r.label); }, function (r) { return r.n; })) + '</aside></div>';
      return h;
    },
    bind: function () {
      var ring = $('.lv-ring .p'); if (ring && !LV.paused) { ring.style.animation = 'none'; void ring.getBoundingClientRect(); ring.style.animation = ''; }
      var pb = $('#lvpause'); if (pb) pb.onclick = function () {
        LV.paused = !LV.paused; stopTimer(); if (!LV.paused) { state.timer = setInterval(function () { load(true); }, PAGES.live.every); load(true); } else { $('#tools').innerHTML = PAGES.live.tools(); PAGES.live.bind(); }
      };
      var sb = $('#lvsound'); if (sb) sb.onclick = function () { LV.sound = !LV.sound; localStorage.setItem('sk_lv_sound', LV.sound ? '1' : '0'); if (LV.sound) chime('atc'); $('#tools').innerHTML = PAGES.live.tools(); PAGES.live.bind(); };
    }
  };

  PAGES.orders = {
    title: 'Orders', sub: 'Click an order to see its details, ship it or print a packing slip.',
    tools: function () { return '<input class="in" id="oq" placeholder="Search number, name, email, tracking" value="' + esc(state.ui.q || '') + '"><button class="btn" id="ocsv">Export CSV</button>'; },
    render: function (d) {
      var f = state.ui.f || 'all', c = d.filters;
      var h = '<div class="filters">' + [['all', 'All', c.all], ['paid', 'To ship', c.paid], ['shipped', 'Shipped', c.shipped], ['delivered', 'Delivered', c.delivered], ['closed', 'Refunded / cancelled', c.closed]].map(function (x) {
        return '<button data-of="' + x[0] + '" class="' + (f === x[0] ? 'on' : '') + '">' + x[1] + '<span>' + x[2] + '</span></button>'; }).join('') + '</div>';
      function srcTable(s) {
        if (!s.rows.length) return empty();
        return '<table><thead><tr><th>Source</th><th class="num">Orders</th><th class="num">Revenue</th><th class="num">% of revenue</th></tr></thead><tbody>' + s.rows.map(function (r) {
          return '<tr><td>' + esc(r.source) + (r.estimated ? ' ' + badge('estimated', 'est') : '') + '</td><td class="num">' + r.orders + '</td><td class="num">' + money(r.revenue) + '</td><td class="num">' + r.pct + ' %</td></tr>';
        }).join('') + '<tr class="tot"><td>Total</td><td class="num">' + s.orders + '</td><td class="num">' + money(s.total) + '</td><td class="num">100 %</td></tr></tbody></table>';
      }
      h += panel('Sales by source', 'Live orders only, without cancelled or refunded orders', '', '<div class="grid2"><div><h3 style="margin:4px 0 8px;font-size:13px">Last 7 days</h3>' + srcTable(d.sources.d7) + '</div><div><h3 style="margin:4px 0 8px;font-size:13px">Last 30 days</h3>' + srcTable(d.sources.d30) + '</div></div>');
      h += '<section class="panel"><div class="pb flush pbx" id="otable"></div></section>';
      return h;
    },
    bind: function (d) {
      var draw = function () {
        var f = state.ui.f || 'all', qq = (state.ui.q || '').toLowerCase().trim();
        var list = d.orders.filter(function (o) {
          if (f === 'closed' ? ['refunded', 'cancelled'].indexOf(o.status) < 0 : f !== 'all' && o.status !== f) return false;
          return !qq || [o.number, o.name, o.email, o.tracking_number].join(' ').toLowerCase().indexOf(qq) >= 0;
        });
        $('#otable').innerHTML = table(['Order', 'Date', 'Customer', '#Items', 'Source', '#Total', 'Status'], list.map(function (o) {
          var items = (o.items || []).reduce(function (a, i) { return a + (i.qty || 0); }, 0);
          return '<tr class="click' + (state.ui.open == o.id ? ' open' : '') + '" data-o="' + o.id + '">' + td('<b>' + esc(o.number) + '</b>' + (o.livemode ? '' : ' ' + badge('TEST', 'test')) + (o.gift ? ' ' + badge('GIFT', 'gift') : '') + (o.paid ? '' : ' ' + badge('UNPAID', 'warn')) + (o.stripe_account ? '<div class="hint">' + esc(o.stripe_account) + '</div>' : '')) +
            td(date(o.created_at)) + td(esc(o.name || '—') + '<div class="hint">' + esc(o.email || '') + '</div>') + td(items, 1) + td(o.source_label ? esc(o.source_label) + (o.estimated ? ' ' + badge('estimated', 'est') : '') : '—') +
            td(money(o.total_cents, o.currency), 1) + td(statusBadge(o.status)) + '</tr>' + (state.ui.open == o.id ? '<tr><td colspan="7" style="padding:0">' + orderDetail(o) + '</td></tr>' : '');
        }), { empty: d.orders.length ? 'No orders match.' : 'No orders yet.' });
        $$('#otable tr[data-o]').forEach(function (tr) { tr.addEventListener('click', function () { state.ui.open = state.ui.open == tr.getAttribute('data-o') ? null : tr.getAttribute('data-o'); draw(); }); });
        bindDetail(d);
      };
      $$('[data-of]').forEach(function (b) { b.addEventListener('click', function () { state.ui.f = b.getAttribute('data-of'); $$('[data-of]').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); }); });
      var oq = $('#oq'); oq.addEventListener('input', function () { state.ui.q = oq.value; draw(); });
      $('#ocsv').addEventListener('click', function () {
        csv('orders.csv', ['Order', 'Date', 'Status', 'Name', 'Email', 'Phone', 'Items', 'Subtotal', 'Tax', 'Total', 'Carrier', 'Tracking', 'Source', 'Stripe account'], d.orders.map(function (o) {
          return [o.number, new Date(o.created_at).toISOString(), o.status, o.name, o.email, o.phone, (o.items || []).map(function (i) { return i.qty + 'x ' + i.name; }).join('; '),
            (o.subtotal_cents / 100).toFixed(2), (o.tax_cents / 100).toFixed(2), (o.total_cents / 100).toFixed(2), o.tracking_carrier, o.tracking_number, o.source_label || '', o.stripe_account || ''];
        }));
      });
      draw();
    }
  };
  function orderDetail(o) {
    var lines = (o.items || []).map(function (i) { return '<div><span>' + i.qty + ' × ' + esc(i.name) + ' <span class="hint mono">' + esc(i.sku || '') + '</span></span><span>' + money(i.total_cents, o.currency) + '</span></div>'; }).join('');
    lines += '<div><span>Subtotal</span><span>' + money(o.subtotal_cents, o.currency) + '</span></div>';
    lines += o.shipping_cents > 0 ? '<div class="express"><span>EXPRESS delivery</span><span>' + money(o.shipping_cents, o.currency) + '</span></div>' : '<div><span>Standard delivery</span><span>free</span></div>';
    lines += '<div><span>Tax</span><span>' + money(o.tax_cents, o.currency) + '</span></div><div class="t"><span>Total</span><span>' + money(o.total_cents, o.currency) + '</span></div>';
    var gift = o.gift ? '<div class="gift">🎁 <b>Gift order</b> · pack with no prices or receipt.' + (o.gift.msg ? '<br>Message: ' + esc(o.gift.msg) : '') + (o.gift.from ? '<br>From: ' + esc(o.gift.from) : '') + '</div>' : '';
    return '<div class="detail" data-d="' + o.id + '"><div><h3>Items</h3><div class="lines">' + lines + '</div>' + (o.paid ? '' : '<p class="note" style="margin-top:12px">Order form order: not paid online. Send the customer a payment link or invoice before shipping.</p>') +
      (o.stripe_account ? '<p class="hint" style="margin-top:12px">Paid with Stripe account: <b>' + esc(o.stripe_account) + '</b></p>' : '') + '</div>' + '<div><h3>Ship to' + (o.gift ? ' (gift recipient)' : '') + '</h3>' + gift + '<p style="margin:0 0 8px">' + (addr(o.shipping) || '—') + '</p>' + (o.email ? '<p style="margin:0"><a href="mailto:' + esc(o.email) + '">' + esc(o.email) + '</a></p>' : '') + (o.phone ? '<p style="margin:4px 0 0">' + esc(o.phone) + '</p>' : '') + '</div>' +
      '<div><h3>Fulfilment</h3><div class="row"><input class="in" data-k="carrier" placeholder="Carrier" value="' + esc(o.tracking_carrier || '') + '"><input class="in" data-k="tracking" placeholder="Tracking number" value="' + esc(o.tracking_number || '') + '"></div>' +
      '<div class="row"><button class="btn pri" data-a="ship">Mark shipped</button>' + (o.shipped_at ? '<span class="hint">Shipped ' + date(o.shipped_at) + '</span>' : '') + '</div>' +
      '<div class="row"><select class="in" data-k="status">' + ['paid', 'shipped', 'delivered', 'refunded', 'cancelled'].map(function (s) { return '<option value="' + s + '"' + (o.status === s ? ' selected' : '') + '>' + STATUS[s][0] + '</option>'; }).join('') + '</select><button class="btn" data-a="status">Save status</button></div>' +
      '<div class="hint" style="margin:-2px 0 10px">Changing the status here does not refund or charge in Stripe.</div>' +
      '<label class="hint" style="font-weight:600">Internal note</label><textarea class="in" data-k="note" rows="3">' + esc(o.notes || '') + '</textarea>' +
      '<div class="row" style="margin-top:8px"><button class="btn" data-a="note">Save note</button><button class="btn" data-a="slip">Print packing slip</button><button class="btn" data-a="receipt">Receipt (kuitti)</button></div>' + refundBox(o) + '</div></div>';
  }
  function bindDetail() {
    $$('.detail[data-d]').forEach(function (el) {
      var id = el.getAttribute('data-d'), v = function (k) { return $('[data-k="' + k + '"]', el).value; };
      el.addEventListener('click', function (e) { e.stopPropagation(); });
      $('[data-a="ship"]', el).addEventListener('click', function (e) { act(e.target, 'order_ship', { id: id, carrier: v('carrier'), tracking: v('tracking') }, function (r) { return 'Marked shipped.' + (r.email && r.email.ok ? ' Shipping email sent.' : r.email && r.email.skipped === 'duplicate' ? ' Shipping email was already sent for this tracking number.' : r.email && r.email.skipped === 'off' ? ' Shipping email is switched off.' : r.email && !r.email.ok ? ' Shipping email failed: ' + r.email.error : ''); }); });
      $('[data-a="status"]', el).addEventListener('click', function (e) { act(e.target, 'order_status', { id: id, status: v('status') }, function (r) { return 'Status saved.' + (r.email && r.email.ok ? ' Email sent to the customer.' : ''); }); });
      $('[data-a="note"]', el).addEventListener('click', function (e) { act(e.target, 'order_note', { id: id, note: v('note') }, 'Note saved.'); });
      $('[data-a="slip"]', el).addEventListener('click', function () { packingSlip(id); });
      $('[data-a="receipt"]', el).addEventListener('click', function () { receipt(id); });
      var rf = $('[data-a="refund"]', el);
      if (rf) rf.addEventListener('click', function (e) {
        var left = +rf.getAttribute('data-left'), raw = String(v('ramount') || '').replace(',', '.').trim(), amt = raw ? Math.round(parseFloat(raw) * 100) : left;
        if (!(amt > 0) || amt > left) { toast('Enter an amount up to ' + money(left) + '.', false); return; }
        if (!confirm('Refund ' + money(amt) + ' to the customer in Stripe? This cannot be undone.')) return;
        act(e.target, 'order_refund', { id: id, amount_cents: amt, restock: $('[data-k="rstock"]', el).checked }, function (r) { return 'Refunded ' + money(r.amount) + (r.full ? ' (full refund, order marked refunded).' : '.'); });
      });
    });
  }

  function refundBox(o) {
    if (!o.paid || !o.payment_intent) return '';
    var left = o.total_cents - (o.refunded_cents || 0);
    if (left <= 0) return '<div class="refund"><h3>Refund</h3><p class="hint">Fully refunded (' + money(o.refunded_cents, o.currency) + ').</p></div>';
    return '<div class="refund"><h3>Refund in Stripe</h3>' + (o.refunded_cents ? '<p class="hint">Already refunded ' + money(o.refunded_cents, o.currency) + '.</p>' : '') +
      '<div class="row"><input class="in" data-k="ramount" inputmode="decimal" placeholder="' + (left / 100).toFixed(2) + ' (all)" style="width:130px"><button class="btn danger" data-a="refund" data-left="' + left + '">Refund</button></div>' +
      '<label class="switch"><input type="checkbox" data-k="rstock" checked><i></i>Put the items back in stock (full refund)</label></div>';
  }
  function receipt(id) {
    var w = window.open('', '_blank');
    api('receipt', { id: id }).then(function (d) {
      var o = d.order, b = d.biz, fi = function (c) { return new Intl.NumberFormat('fi-FI', { style: 'currency', currency: (o.currency || 'EUR').toUpperCase() }).format((c || 0) / 100); };
      var dt = new Intl.DateTimeFormat('fi-FI', { timeZone: STORE.tz, day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(o.created_at));
      var net = o.total_cents - o.tax_cents;
      w.document.write('<!DOCTYPE html><html lang="fi"><head><meta charset="utf-8"><title>Kuitti ' + esc(o.number) + '</title><style>body{font-family:Helvetica,Arial,sans-serif;max-width:720px;margin:34px auto;color:#14100e;font-size:14px}' +
        'header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #14100e;padding-bottom:14px}h1{font-size:28px;margin:0;letter-spacing:.02em}.s{color:#555;line-height:1.5}' +
        'table{width:100%;border-collapse:collapse;margin:20px 0}td,th{padding:8px 6px;border-bottom:1px solid #ddd;text-align:left}th{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#555}.r{text-align:right}' +
        '.tot td{font-weight:700;font-size:16px;border-top:2px solid #14100e}.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:18px}.test{background:#ffe9a8;padding:6px 10px;display:inline-block;border-radius:4px;font-weight:700}' +
        '@media print{button{display:none}}</style></head><body>' + (o.livemode ? '' : '<p class="test">TESTITILAUS – ei oikea myynti</p>') +
        '<header><div><h1>KUITTI</h1><div class="s">Tilaus ' + esc(o.number) + '<br>' + esc(dt) + '</div></div><div class="s" style="text-align:right"><b>' + esc(b.legal || d.store.name) + '</b><br>' +
        (b.ytunnus ? 'Y-tunnus ' + esc(b.ytunnus) + '<br>' : '') + esc(b.address || '') + '<br>' + esc(b.email || '') + (b.phone ? '<br>' + esc(b.phone) : '') + '</div></header>' +
        '<div class="grid"><div class="s"><b>Asiakas</b><br>' + esc(o.name || '') + '<br>' + esc(o.email || '') + '</div><div class="s"><b>Toimitusosoite</b><br>' + (addr(o.shipping) || '—') + '</div></div>' +
        '<table><thead><tr><th>Tuote</th><th class="r">Määrä</th><th class="r">Hinta</th></tr></thead><tbody>' + o.items.map(function (i) { return '<tr><td>' + esc(i.name) + '</td><td class="r">' + i.qty + '</td><td class="r">' + fi(i.total_cents) + '</td></tr>'; }).join('') +
        '<tr><td>Toimitus</td><td></td><td class="r">' + fi(o.shipping_cents) + '</td></tr>' +
        '<tr><td>Veroton hinta</td><td></td><td class="r">' + fi(net) + '</td></tr><tr><td>ALV ' + String(d.store.vat).replace('.', ',') + ' %</td><td></td><td class="r">' + fi(o.tax_cents) + '</td></tr>' +
        '<tr class="tot"><td>Yhteensä</td><td></td><td class="r">' + fi(o.total_cents) + '</td></tr>' + (o.refunded_cents ? '<tr><td>Palautettu</td><td></td><td class="r">−' + fi(o.refunded_cents) + '</td></tr>' : '') + '</tbody></table>' +
        '<p class="s">' + (o.paid ? 'Maksettu verkossa (Stripe).' : 'Ei maksettu verkossa.') + ' Kiitos tilauksestasi! · ' + esc(d.store.site.replace(/^https?:\/\//, '')) + '</p><button onclick="print()">Tulosta / tallenna PDF</button></body></html>');
      w.document.close();
    }).catch(function (e) { w.close(); fail(e); });
  }
  function packingSlip(id) {
    var w = window.open('', '_blank');
    api('packing', { id: id }).then(function (d) {
      var o = d.order, gift = !!o.gift;
      w.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(o.number) + '</title><style>body{font-family:Helvetica,Arial,sans-serif;max-width:680px;margin:30px auto;color:#111}h1{font-size:24px;margin:0}table{width:100%;border-collapse:collapse;margin:18px 0}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left}.g{border:2px dashed #999;padding:14px;margin:16px 0;font-size:16px}.s{color:#555}</style></head><body>' +
        '<p class="s">' + esc(d.store.name) + '</p><h1>' + (gift ? 'A gift for you' : 'Packing slip') + '</h1><p>Order <b>' + esc(o.number) + '</b></p><p><b>Deliver to</b><br>' + addr(o.shipping) + '</p>' +
        (gift && (o.gift.msg || o.gift.from) ? '<div class="g">' + esc(o.gift.msg || '') + (o.gift.from ? '<br><br>— ' + esc(o.gift.from) : '') + '</div>' : '') +
        '<table><thead><tr><th>Qty</th><th>Item</th></tr></thead><tbody>' + o.items.map(function (i) { return '<tr><td>' + i.qty + '</td><td>' + esc(i.name) + '</td></tr>'; }).join('') + '</tbody></table>' +
        '<p class="s">Returns: ' + esc(d.store.returns) + '</p><script>print()<\/script></body></html>');
      w.document.close();
    }).catch(function (e) { w.close(); fail(e); });
  }

  PAGES.carts = {
    title: 'Abandoned carts', sub: 'Carts with no order, untouched for at least 1 hour.',
    render: function (d) {
      var h = '<div class="kpis">' + kpi('Carts left on the site', num(d.carts.length), money(d.value) + ' total value') + kpi('Reached checkout', num(d.reached), 'clicked Check out, did not pay') +
        kpi('Expired Stripe checkouts', d.stripe ? num(d.stripe.length) : '—', 'latest 50 from Stripe') + '</div>';
      h += panel('Carts left on the site — anonymous', '', '', table(['Last activity', 'Items', '#Value', 'Stage', 'Visitor', ''], d.carts.map(function (c) {
        return '<tr>' + td(date(c.updated_at) + '<div class="hint">' + ago(c.updated_at) + '</div>') + td((c.items || []).map(function (i) { return i.qty + ' × ' + esc(i.name); }).join('<br>')) + td(money(c.value_cents), 1) +
          td(c.checkout_at ? badge('Reached checkout', 'warn') : badge('Cart only')) + td('<span class="vid">' + esc(c.vid.slice(0, 6)) + '</span><div class="hint">' + esc(c.country || '??') + ' · ' + esc(c.device || '') + '</div>') +
          td('<button class="btn sm danger" data-rm="' + esc(c.vid) + '">Remove</button>', 1) + '</tr>';
      }), { empty: 'No abandoned carts.' }), true);
      var st = !d.stripe_connected ? '<p class="note">Stripe is not connected. <a href="#stripe">Connect it on Stripe &amp; payouts</a>.</p>' : d.stripe_error ? '<p class="note note--bad">' + esc(d.stripe_error) + '</p>' :
        table(['Started', 'Email', 'Name', 'SKUs', '#Amount'], d.stripe.map(function (s) {
          return '<tr>' + td(date(s.created) + (s.livemode ? '' : ' ' + badge('TEST', 'test'))) + td(s.email ? '<a href="mailto:' + esc(s.email) + '">' + esc(s.email) + '</a>' : '<span class="hint">No email entered</span>') + td(esc(s.name || '—')) + td('<span class="mono">' + esc(s.skus || '—') + '</span>') + td(money(s.amount, s.currency) + (s.account ? '<div class="hint">' + esc(s.account) + '</div>' : ''), 1) + '</tr>';
        }), { empty: 'No expired checkouts.' });
      h += panel('Stripe checkouts not completed', 'Latest 50 expired Stripe Checkout sessions', '', st, d.stripe_connected && !d.stripe_error);
      return h;
    },
    bind: function () { $$('[data-rm]').forEach(function (b) { b.addEventListener('click', function () { act(b, 'cart_remove', { vid: b.getAttribute('data-rm') }, 'Cart removed.'); }); }); }
  };

  PAGES.products = {
    title: 'Products & stock',
    sub: function (d) { return d.products.length + ' items for sale. Stock and prices saved here are used at checkout straight away. While a sale is live it is applied on top. Views, basket adds and sales are for the last 30 days.'; },
    tools: function () { return '<input class="in" id="pq" placeholder="Search title or SKU" value="' + esc(state.ui.q || '') + '">'; },
    render: function (d) {
      state.ui.edits = state.ui.edits || {};
      var f = state.ui.f || sessionStorage.getItem('sk_pf') || 'all'; sessionStorage.removeItem('sk_pf'); state.ui.f = f;
      var c = { all: d.products.length, out: 0, low: 0, changed: 0 };
      d.products.forEach(function (p) { if (p.stock <= 0) c.out++; else if (d.low > 0 && p.stock <= d.low) c.low++; if (p.price_cents != null) c.changed++; });
      return '<div class="filters">' + [['all', 'All'], ['out', 'Out of stock'], ['low', 'Low stock'], ['changed', 'Price changed here']].map(function (x) { return '<button data-pf="' + x[0] + '" class="' + (f === x[0] ? 'on' : '') + '">' + x[1] + '<span>' + c[x[0]] + '</span></button>'; }).join('') + '</div>' +
        '<section class="panel"><div class="ph"><div><h2 id="bulkttl">Change all products in this list at once</h2><small>Nothing is saved until you press Save changes.</small></div></div><div class="pb"><div class="bulk">' +
        '<div class="g">Set stock to <input class="in" id="bstock" type="number" min="0" max="100000" step="1" placeholder="50"><button class="btn sm" id="bstockb">Apply</button></div>' +
        '<div class="g">Change price by <input class="in" id="bpct" type="number" step="1" placeholder="-10"> %<button class="btn sm" id="bpctb">Apply</button></div>' +
        '<button class="btn sm" id="bcat">Prices back to catalog</button></div></div></section>' +
        '<section class="panel"><div class="pb flush pbx" id="ptable"></div></section><div id="savebar"></div>';
    },
    bind: function (d) {
      var E = state.ui.edits, sym = (0).toLocaleString('en-GB', { style: 'currency', currency: STORE.currency, minimumFractionDigits: 0 }).replace(/[\d\s.,]/g, '');
      var bySku = {}; d.products.forEach(function (p) { bySku[p.sku] = p; });
      function list() {
        var f = state.ui.f, qq = (state.ui.q || '').toLowerCase().trim();
        return d.products.filter(function (p) {
          var st = E[p.sku] && E[p.sku].stock !== undefined ? +E[p.sku].stock : p.stock;
          if (f === 'out' && st > 0) return false; if (f === 'low' && !(st > 0 && d.low > 0 && st <= d.low)) return false; if (f === 'changed' && p.price_cents == null) return false;
          return !qq || (p.name + ' ' + p.sku).toLowerCase().indexOf(qq) >= 0;
        });
      }
      function curPrice(p) { var e = E[p.sku]; return e && e.price !== undefined ? e.price : (p.price_cents != null ? (p.price_cents / 100).toFixed(2) : ''); }
      function hint(p) {
        var raw = String(curPrice(p)).replace(',', '.'), reg = raw === '' ? p.catalog_cents : Math.round(parseFloat(raw) * 100);
        if (isNaN(reg)) return '<div class="hint" style="color:var(--bad)">Not a price</div>';
        if (d.sale) return p.sale_pct ? '<div class="hint sale">customers pay ' + money(Math.round(reg * (100 - p.sale_pct) / 100)) + ' (' + esc(d.sale.name) + ' −' + p.sale_pct + '%)</div>' : '<div class="hint">not in the sale</div>';
        return raw === '' && p.price_cents != null ? '<div class="hint">back to the catalog price</div>' : '';
      }
      function draw() {
        var L = list();
        $('#bulkttl').textContent = 'Change all ' + L.length + ' products in this list at once';
        var rows = L.slice(0, state.ui.more ? 5000 : 300).map(function (p) {
          var e = E[p.sku], st = e && e.stock !== undefined ? e.stock : p.stock, sn = +st;
          var b = sn <= 0 ? badge('Sold out', 'bad') : d.low > 0 && sn <= d.low ? badge('Low', 'warn') : badge('In stock', 'ok');
          return '<tr class="' + (e ? 'edited' : '') + '" data-s="' + esc(p.sku) + '">' + td(p.img ? '<img class="thumb" loading="lazy" src="/' + esc(p.img) + '" alt="">' : '') +
            td('<a href="/tuote/' + esc(p.handle) + '.html" target="_blank" rel="noopener">' + esc(p.name) + '</a><div class="hint mono">' + esc(p.sku) + '</div>') +
            td('<div class="pin">' + esc(sym) + '<input class="in" data-k="price" inputmode="decimal" placeholder="' + (p.catalog_cents / 100).toFixed(2) + '" value="' + esc(curPrice(p)) + '"></div><div data-h>' + hint(p) + '</div>') +
            td(num(p.views), 1) + td(num(p.adds), 1) + td(num(p.sold), 1) + td('<div class="stk"><input class="in" data-k="stock" type="number" min="0" max="100000" step="1" value="' + esc(st) + '"></div>', 1) + td(b) + '</tr>';
        });
        $('#ptable').innerHTML = table(['', 'Product', 'Regular price', '#Views', '#Cart adds', '#Sold (30 days)', '#Stock', ''], rows, { empty: 'No products match.' }) +
          (L.length > 300 && !state.ui.more ? '<div class="empty"><button class="btn" id="pmore">Show all ' + L.length + '</button></div>' : '');
        if ($('#pmore')) $('#pmore').addEventListener('click', function () { state.ui.more = 1; draw(); });
        $$('#ptable tr[data-s]').forEach(function (tr) {
          var sku = tr.getAttribute('data-s'), p = bySku[sku];
          $$('input', tr).forEach(function (inp) {
            inp.addEventListener('input', function () {
              var k = inp.getAttribute('data-k'); E[sku] = E[sku] || {};
              E[sku][k] = inp.value;
              var orig = k === 'stock' ? String(p.stock) : (p.price_cents != null ? (p.price_cents / 100).toFixed(2) : '');
              if (String(inp.value) === orig) delete E[sku][k];
              if (!Object.keys(E[sku]).length) delete E[sku];
              tr.classList.toggle('edited', !!E[sku]);
              if (k === 'price') $('[data-h]', tr).innerHTML = hint(p);
              bar();
            });
          });
        });
        bar();
      }
      function bar() {
        var n = Object.keys(E).length, el = $('#savebar');
        if (!n) { el.innerHTML = ''; return; }
        el.innerHTML = '<div class="savebar"><b>' + n + ' product' + (n === 1 ? '' : 's') + ' changed, not saved yet</b><div class="tools"><button class="btn" id="pdisc">Discard</button><button class="btn pri" id="psave">Save changes</button></div></div>';
        $('#pdisc').addEventListener('click', function () { state.ui.edits = E = {}; draw(); });
        $('#psave').addEventListener('click', function () {
          var items = Object.keys(E).map(function (s) { var x = { sku: s }; if (E[s].stock !== undefined) x.stock = Number(E[s].stock); if (E[s].price !== undefined) x.price = String(E[s].price).trim(); return x; });
          var b = $('#psave'); b.disabled = true;
          post('products_save', { items: items }).then(function (r) {
            state.ui.edits = {};
            var msg = 'Saved: ' + r.stocks + ' stock and ' + r.prices + ' prices.';
            if (r.prices) msg += r.hook ? (r.rebuild === 'started' ? ' The site is being rebuilt with the new prices (about 2 minutes).' : ' The rebuild could not be started.') : ' The new prices show on the store and are used at checkout now.';
            toast(msg, true); return load(true);
          }).catch(function (e) { b.disabled = false; fail(e); });
        });
      }
      $$('[data-pf]').forEach(function (b) { b.addEventListener('click', function () { state.ui.f = b.getAttribute('data-pf'); $$('[data-pf]').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); }); });
      var pq = $('#pq'); pq.addEventListener('input', function () { state.ui.q = pq.value; draw(); });
      $('#bstockb').addEventListener('click', function () {
        var v = $('#bstock').value; if (!/^\d+$/.test(v) || +v > 100000) return toast('Error. Stock must be a whole number 0–100,000.', false);
        list().forEach(function (p) { E[p.sku] = E[p.sku] || {}; if (String(p.stock) === v) delete E[p.sku].stock; else E[p.sku].stock = v; if (!Object.keys(E[p.sku]).length) delete E[p.sku]; }); draw();
      });
      $('#bpctb').addEventListener('click', function () {
        var v = parseFloat($('#bpct').value); if (isNaN(v) || v <= -100 || v > 1000) return toast('Error. Enter a percentage like -10 or 5.', false);
        list().forEach(function (p) {
          var raw = String(curPrice(p)).replace(',', '.'), base = raw === '' ? p.catalog_cents : Math.round(parseFloat(raw) * 100);
          var nv = (Math.round(base * (100 + v) / 100) / 100).toFixed(2); E[p.sku] = E[p.sku] || {}; E[p.sku].price = nv;
        }); draw();
      });
      $('#bcat').addEventListener('click', function () {
        list().forEach(function (p) { E[p.sku] = E[p.sku] || {}; if (p.price_cents == null) delete E[p.sku].price; else E[p.sku].price = ''; if (!Object.keys(E[p.sku]).length) delete E[p.sku]; }); draw();
      });
      draw();
    }
  };

  function localInput(iso, endOfMinute) {
    if (!iso) return '';
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: STORE.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso));
    var g = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value; };
    return g('year') + '-' + g('month') + '-' + g('day') + 'T' + (g('hour') === '24' ? '00' : g('hour')) + ':' + g('minute');
  }
  function fromLocal(v, endOfMinute) {
    // store-time "YYYY-MM-DDTHH:MM" -> ISO, using the store time zone offset at that moment
    if (!v) return null;
    var guess = new Date(v + ':00Z'), back = localInput(guess.toISOString()), diff = (new Date(back + ':00Z') - guess);
    var t = new Date(guess.getTime() - diff);
    if (endOfMinute) t = new Date(t.getTime() + 59999);
    return t.toISOString();
  }
  PAGES.sale = {
    title: 'Sale & offers', sub: 'Your store-wide sale (Christmas, Black Friday …). The name you enter here is shown everywhere in the shop. Changes reach the website, checkout and Google within about a minute.',
    render: function (d) {
      var s = d.sale || {}, h = '';
      h += s.live ? '<div class="note note--ok">' + esc(s.name) + ' is live: ' + s.pct + '% off, until ' + esc(date(s.end)) + '.</div>' :
        s.enabled ? '<div class="note">Sale switched on: ' + esc(s.name) + ', ' + esc(date(s.start)) + ' – ' + esc(date(s.end)) + (new Date(s.end) < new Date() ? ' (ended).' : ' (starts later).') + '</div>' : '<div class="note">No sale is running.</div>';
      h += panel('Store-wide sale', 'Times are store time (' + esc(d.tz) + ')', '', '<form class="form" id="sf">' +
        '<label class="switch"><input type="checkbox" name="enabled"' + (s.enabled ? ' checked' : '') + '><i></i>Sale is on</label>' +
        '<div class="two"><div><label>Name</label><input class="in" name="name" maxlength="40" required value="' + esc(s.name || '') + '" placeholder="Joulualennus"></div><div><label>Main discount %</label><input class="in" name="pct" type="number" min="1" max="90" step="1" required value="' + esc(s.pct || '') + '"></div></div>' +
        '<div class="two"><div><label>Start</label><input class="in" name="start" type="datetime-local" required value="' + localInput(s.start) + '"></div><div><label>End</label><input class="in" name="end" type="datetime-local" required value="' + localInput(s.end) + '"></div></div>' +
        '<div><label>Discount per department</label><div class="hint" style="margin-bottom:8px">Own % for a department, 0 = not in the sale, empty = Main discount.</div><table><tbody>' +
        d.depts.map(function (dp) { var v = s.cats && s.cats[dp] !== undefined ? s.cats[dp] : ''; return '<tr><td>' + esc(dp) + '</td><td class="num"><input class="in" style="width:150px;text-align:right" data-dept="' + esc(dp) + '" type="number" min="0" max="90" step="1" placeholder="main" value="' + esc(v) + '"></td></tr>'; }).join('') +
        '</tbody></table></div>' +
        '<label class="switch"><input type="checkbox" name="strike"' + (s.strike ? ' checked' : '') + '><i></i>Show the regular price crossed out</label>' +
        '<label class="switch"><input type="checkbox" name="theme"' + (s.theme === 'christmas' ? ' checked' : '') + '><i></i>Christmas look on the site (banner, countdown, snow)</label>' +
        '<div class="tools"><button class="btn pri" id="ssave">Save</button>' + (s.enabled ? '<button class="btn danger" type="button" id="sstop">Stop sale</button>' : '') + '</div></form>');
      return h;
    },
    bind: function () {
      var f = $('#sf');
      f.addEventListener('submit', function (e) {
        e.preventDefault(); var fd = new FormData(f), cats = {};
        $$('[data-dept]', f).forEach(function (i) { if (i.value !== '') cats[i.getAttribute('data-dept')] = +i.value; });
        var start = fromLocal(fd.get('start')), end = fromLocal(fd.get('end'), true);
        if (end && start && new Date(end) <= new Date(start)) return toast('Error. End must be after start.', false);
        act($('#ssave'), 'sale_save', { sale: { enabled: !!fd.get('enabled'), name: fd.get('name'), pct: +fd.get('pct'), start: start, end: end, cats: cats, strike: !!fd.get('strike'), theme: fd.get('theme') ? 'christmas' : null } }, 'Sale saved.');
      });
      var st = $('#sstop'); if (st) st.addEventListener('click', function () { act(st, 'sale_stop', {}, 'Sale stopped.'); });
    }
  };

  PAGES.customers = {
    title: 'Customers', sub: 'From orders, without cancelled or refunded ones. Top 500 by spend.',
    tools: function () { return '<input class="in" id="cq" placeholder="Search name, email, phone" value="' + esc(state.ui.q || '') + '"><button class="btn" id="ccsv">Export CSV</button>'; },
    render: function () { return '<section class="panel"><div class="pb flush pbx" id="ctable"></div></section>'; },
    bind: function (d) {
      var draw = function () {
        var qq = (state.ui.q || '').toLowerCase();
        $('#ctable').innerHTML = table(['Customer', 'Phone', '#Orders', '#Total spent', 'First order', 'Last order', 'Last shipping address'], d.customers.filter(function (c) { return !qq || [c.name, c.email, c.phone].join(' ').toLowerCase().indexOf(qq) >= 0; }).map(function (c) {
          return '<tr>' + td(esc(c.name || '—') + '<div class="hint"><a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a></div>') + td(esc(c.phone || '—')) + td(c.orders, 1) + td(money(c.spent), 1) + td(date(c.first)) + td(date(c.last)) + td('<span class="hint">' + addr(c.shipping) + '</span>') + '</tr>';
        }), { empty: 'No customers yet.' });
      };
      var cq = $('#cq'); cq.addEventListener('input', function () { state.ui.q = cq.value; draw(); });
      $('#ccsv').addEventListener('click', function () {
        csv('customers.csv', ['Name', 'Email', 'Phone', 'Orders', 'Total spent', 'First order', 'Last order', 'Address'], d.customers.map(function (c) {
          var a = (c.shipping && c.shipping.address) || {};
          return [c.name, c.email, c.phone, c.orders, (c.spent / 100).toFixed(2), new Date(c.first).toISOString(), new Date(c.last).toISOString(), [a.line1, a.line2, a.postal_code, a.city, a.country].filter(Boolean).join(', ')];
        }));
      });
      draw();
    }
  };

  PAGES.messages = {
    title: 'Messages', sub: 'Messages from the contact form. Latest 300.',
    render: function (d) {
      var f = state.ui.f || 'open', c = { open: 0, handled: 0, all: d.messages.length };
      d.messages.forEach(function (m) { c[m.handled ? 'handled' : 'open']++; });
      var list = d.messages.filter(function (m) { return f === 'all' || (f === 'open' ? !m.handled : m.handled); });
      return '<div class="filters">' + [['open', 'Open'], ['handled', 'Handled'], ['all', 'All']].map(function (x) { return '<button data-mf="' + x[0] + '" class="' + (f === x[0] ? 'on' : '') + '">' + x[1] + '<span>' + c[x[0]] + '</span></button>'; }).join('') + '</div>' +
        (list.length ? list.map(function (m) {
          return '<section class="panel"><div class="ph"><div><h2>' + esc(m.name || '—') + ' ' + (m.handled ? badge('Handled', 'ok') : badge('Open', 'warn')) + '</h2><small>' +
            (m.email ? '<a href="mailto:' + esc(m.email) + '?subject=' + encodeURIComponent('Re: your message') + '">' + esc(m.email) + '</a>' : '') + (m.phone ? ' · ' + esc(m.phone) : '') + (m.order_ref ? ' · Order ' + esc(m.order_ref) : '') + ' · ' + date(m.created_at) + '</small></div>' +
            '<button class="btn sm" data-mh="' + m.id + '" data-v="' + (m.handled ? '0' : '1') + '">' + (m.handled ? 'Reopen' : 'Mark handled') + '</button></div><div class="pb" style="white-space:pre-wrap">' + esc(m.message) + '</div></section>';
        }).join('') : '<section class="panel">' + empty('No messages here.') + '</section>');
    },
    bind: function () {
      $$('[data-mf]').forEach(function (b) { b.addEventListener('click', function () { state.ui.f = b.getAttribute('data-mf'); $('#page').innerHTML = PAGES.messages.render(state.data); PAGES.messages.bind(); }); });
      $$('[data-mh]').forEach(function (b) { b.addEventListener('click', function () { act(b, 'message_handled', { id: b.getAttribute('data-mh'), handled: b.getAttribute('data-v') === '1' }); }); });
    }
  };

  PAGES.newsletter = {
    title: 'Newsletter', sub: 'Emails collected by the sign-up box in the store footer.',
    tools: function () { return '<button class="btn" id="ncsv">Export CSV</button>'; },
    render: function (d) {
      return '<div class="kpis">' + kpi('Subscribers', num(d.total), 'active') + kpi('New, last 7 days', num(d.new7), '') + '</div>' +
        panel('Subscribers', '', '', table(['Email', 'Date', 'Source', ''], d.subscribers.map(function (s) {
          return '<tr>' + td(esc(s.email) + (s.unsubscribed_at ? ' ' + badge('Unsubscribed') : '')) + td(date(s.created_at)) + td(esc(s.source || '—')) + td(s.unsubscribed_at ? '' : '<button class="btn sm" data-un="' + s.id + '">Unsubscribe</button>', 1) + '</tr>';
        }), { empty: 'No subscribers yet.' }), true);
    },
    bind: function (d) {
      $$('[data-un]').forEach(function (b) { b.addEventListener('click', function () { act(b, 'unsubscribe', { id: b.getAttribute('data-un') }, 'Unsubscribed.'); }); });
      $('#ncsv').addEventListener('click', function () { csv('subscribers.csv', ['Email', 'Date', 'Source', 'Unsubscribed'], d.subscribers.map(function (s) { return [s.email, new Date(s.created_at).toISOString(), s.source, s.unsubscribed_at || '']; })); });
    }
  };

  /* Telegram: connect with auto-detected group, choose alerts */
  function tgPanel(d) {
    var t = d.telegram, edit = !t || state.ui.tgEdit;
    var steps = '<ol class="steps">' +
      '<li><b>Create the bot.</b> In Telegram open <a href="https://t.me/BotFather" target="_blank" rel="noopener">@BotFather</a>, send <span class="mono">/newbot</span>, give it a name (for example "Saunakeskus alerts") and copy the token it sends you.</li>' +
      '<li><b>Paste the token below</b> and click <b>Find my group</b>.</li>' +
      '<li><b>Add the bot to your group:</b> group › Add members › search the bot\'s name. Then send <span class="mono">/start</span> in the group.</li>' +
      '<li>Click <b>Find my group</b> again, pick the group and click <b>Connect</b>. A welcome message arrives in the group.</li></ol>';
    var form = '<form class="form" id="tf"><div><label>Bot token</label><div class="copy"><input class="in" name="token" type="password" autocomplete="off" placeholder="' + (t ? 'Saved — leave empty to keep it' : '123456789:AA…') + '"><button class="btn" type="button" id="tfind">Find my group</button></div></div>' +
      '<div id="tchats">' + (state.ui.tgChats ? tgChats(state.ui.tgChats) : '') + '</div>' +
      '<details class="more"><summary>Enter the chat id by hand / group with topics</summary><div class="two" style="margin-top:10px"><div><label>Chat id</label><input class="in" name="chat_id" value="' + esc(t ? t.chat_id : '') + '" placeholder="-1001234567890"></div>' +
      '<div><label>Topic id (optional)</label><input class="in" name="thread_id" value="' + esc(t ? t.thread_id : '') + '" placeholder="only for groups with topics"></div></div></details>' +
      '<div class="tools"><button class="btn pri" id="tsave">Connect</button>' + (t ? '<button class="btn" type="button" id="tcancel">Cancel</button>' : '') + '</div></form>';
    var right = t ? badge('Connected', 'ok') : badge('Not connected');
    if (edit) return panel('Telegram · alerts for you', 'Get every new order, message and more in your Telegram group, in real time.', right, steps + form);
    var head = '<div class="tghead"><div class="tgav">✈</div><div><b>' + esc(t.chat_title || t.chat_id) + '</b><div class="hint">Bot ' + (t.bot ? '@' + esc(t.bot) : '····' + esc(t.token_last4)) + ' · chat ' + esc(t.chat_id) + (t.thread_id ? ' · topic ' + esc(t.thread_id) : '') + '</div></div>' +
      '<div class="tools"><button class="btn" id="ttest">Send test</button><button class="btn" id="tsample">Sample order alert</button><button class="btn" id="tedit">Change group</button><button class="btn danger" id="trm">Remove</button></div></div>';
    var al = '<div class="tgal">' + d.tg_alerts.map(function (a) { return '<label class="switch"><input type="checkbox" data-ta="' + a.kind + '"' + (a.on ? ' checked' : '') + '><i></i>' + esc(a.label) + '</label>'; }).join('') + '</div>' +
      '<label class="switch" style="margin-top:14px"><input type="checkbox" id="tquiet"' + (t.quiet ? ' checked' : '') + '><i></i>Silent at night (22:00–08:00): alerts still arrive, without sound</label>';
    return panel('Telegram · alerts for you', 'Alerts go to this chat in real time. Switch each kind on or off.', right, head + '<h3 style="margin:18px 0 10px">Alerts</h3>' + al);
  }
  function tgChats(r) {
    if (!r.chats.length) return '<p class="note">The bot <b>@' + esc(r.bot) + '</b> works, but it is not in a group yet. Add <b>@' + esc(r.bot) + '</b> to your group, send <span class="mono">/start</span> there, then click <b>Find my group</b> again.</p>';
    return '<div class="tgpick"><label>Choose where alerts go (bot @' + esc(r.bot) + ')</label>' + r.chats.map(function (c, i) {
      return '<label class="tgchat"><input type="radio" name="pick" value="' + esc(c.id) + '"' + (i === 0 ? ' checked' : '') + '><span><b>' + esc(c.title) + '</b><small>' + esc(c.type === 'private' ? 'private chat with you' : c.type) + ' · ' + esc(c.id) + '</small></span></label>';
    }).join('') + '</div>';
  }
  function tgBind(d) {
    var tf = $('#tf');
    if (tf) {
      $('#tfind').addEventListener('click', function () {
        var b = $('#tfind'); b.disabled = true;
        post('telegram_detect', { token: tf.token.value }).then(function (r) { state.ui.tgChats = r; $('#tchats').innerHTML = tgChats(r); b.disabled = false; }).catch(function (e) { fail(e); b.disabled = false; });
      });
      tf.addEventListener('submit', function (e) {
        e.preventDefault(); var fd = new FormData(tf), pick = fd.get('pick');
        act($('#tsave'), 'telegram_save', { token: fd.get('token'), chat_id: pick || fd.get('chat_id'), thread_id: fd.get('thread_id') }, function (r) { state.ui.tgEdit = false; state.ui.tgChats = null; return 'Connected to ' + r.title + '. Check the group for the welcome message.'; });
      });
      var tc = $('#tcancel'); if (tc) tc.addEventListener('click', function () { state.ui.tgEdit = false; load(true); });
    }
    var tt = $('#ttest'); if (tt) tt.addEventListener('click', function () { act(tt, 'telegram_test', {}, 'Test alert sent.'); });
    var ts = $('#tsample'); if (ts) ts.addEventListener('click', function () { act(ts, 'telegram_test', { kind: 'order' }, 'Sample order alert sent.'); });
    var te = $('#tedit'); if (te) te.addEventListener('click', function () { state.ui.tgEdit = true; load(true); });
    var tr = $('#trm'); if (tr) tr.addEventListener('click', function () { if (confirm('Stop Telegram alerts and remove the bot token?')) act(tr, 'telegram_remove', {}, 'Telegram removed.'); });
    $$('[data-ta]').forEach(function (i) { i.addEventListener('change', function () { act(i, 'telegram_alerts', { kind: i.getAttribute('data-ta'), on: i.checked }, 'Saved.'); }); });
    var tq = $('#tquiet'); if (tq) tq.addEventListener('change', function () { act(tq, 'telegram_alerts', { quiet: tq.checked }, 'Saved.'); });
  }

  PAGES.notify = {
    title: 'Email & alerts', sub: 'Customer emails are sent with Resend. Alerts for you (orders, messages, checkouts, stock…) go to your Telegram group.',
    render: function (d) {
      var r = d.resend, t = d.telegram;
      var rs = r ? (r.domain_status === 'verified' ? badge('Connected', 'ok') : badge('Domain ' + (r.domain_status || 'not verified'), 'warn')) : badge('Not connected');
      var h = '<div class="cards">' + panel('Resend · customer emails', r ? 'Key ····' + esc(r.key_last4) + ' · sending as ' + esc(r.from_email) : 'Create an API key at resend.com and add your domain there.', rs,
        '<form class="form" id="rf"><div><label>API key</label><input class="in" name="key" type="password" autocomplete="off" placeholder="' + (r ? 'Saved — leave empty to keep it' : 're_…') + '"></div>' +
        '<div class="two"><div><label>From name</label><input class="in" name="from_name" value="' + esc(r ? r.from_name : STORE.name) + '"></div><div><label>From email</label><input class="in" name="from_email" type="email" required value="' + esc(r ? r.from_email : '') + '" placeholder="tilaukset@saunakeskus.com"></div></div>' +
        (r && r.domain_status !== 'verified' ? '<p class="note" style="margin:0">The domain ' + esc(r.domain || '') + ' is not verified in Resend yet. This page checks again every time it opens.</p>' : '') +
        '<div class="tools"><button class="btn pri" id="rsave">Save</button>' + (r ? '<button class="btn danger" type="button" id="rrm">Remove</button>' : '') + '</div></form>') +
        '</div>';
      h += tgPanel(d);
      h += panel('Email templates — designed in your store\'s colors', 'Customer emails are in Finnish. "Send test" works even when a template is OFF.', '', d.templates.map(function (x) {
        return '<div class="tpl"><label class="switch"><input type="checkbox" data-tg="' + x.kind + '"' + (x.on ? ' checked' : '') + '><i></i>' + esc(x.label) + '</label><div class="tools"><button class="btn sm" data-pv="' + x.kind + '">Preview</button><button class="btn sm" data-ts="' + x.kind + '">Send test</button></div></div>';
      }).join(''));
      h += panel('Recent emails and alerts', 'Latest 60', '', table(['Time', 'Channel', 'Kind', 'Recipient', 'Subject', 'Result', ''], d.log.map(function (l) {
        return '<tr>' + td(date(l.ts)) + td(esc(l.channel)) + td(esc(l.kind)) + td(esc(l.recipient || '')) + td(esc(l.subject || '')) + td(l.ok ? badge('OK', 'ok') : badge('Failed', 'bad') + '<div class="hint">' + esc(l.error || '') + '</div>') +
          td('<button class="btn sm" data-ev="' + l.id + '">View</button>' + (l.ok ? '' : ' <button class="btn sm" data-er="' + l.id + '">Send again</button>'), 1) + '</tr>';
      }), { empty: 'Nothing sent yet.' }), true);
      return h;
    },
    bind: function (d) {
      var rf = $('#rf'); rf.addEventListener('submit', function (e) { e.preventDefault(); var fd = new FormData(rf); act($('#rsave'), 'resend_save', { key: fd.get('key'), from_name: fd.get('from_name'), from_email: fd.get('from_email') }, function (r) { return 'Saved. Domain status: ' + r.domain_status + '.'; }); });
      var rr = $('#rrm'); if (rr) rr.addEventListener('click', function () { act(rr, 'resend_remove', {}, 'Resend removed.'); });
      tgBind(d);
      $$('[data-tg]').forEach(function (i) { i.addEventListener('change', function () { act(i, 'template_toggle', { kind: i.getAttribute('data-tg'), on: i.checked }); }); });
      $$('[data-pv]').forEach(function (b) { b.addEventListener('click', function () { api('template_preview', { kind: b.getAttribute('data-pv') }).then(function (r) { showHtml(r.subject, r.html); }).catch(fail); }); });
      $$('[data-ts]').forEach(function (b) {
        b.addEventListener('click', function () {
          var m = modal('Send test email', '<form class="form" style="padding:16px"><label>Send to</label><input class="in" type="email" required placeholder="you@example.com"><div class="tools"><button class="btn pri">Send test</button></div></form>');
          var f = $('form', m); f.addEventListener('submit', function (e) { e.preventDefault(); act($('button', f), 'template_test', { kind: b.getAttribute('data-ts'), to: $('input', f).value }, 'Test email sent.').then(function () { m.remove(); }); });
        });
      });
      $$('[data-ev]').forEach(function (b) {
        b.addEventListener('click', function () {
          api('email_view', { id: b.getAttribute('data-ev') }).then(function (r) {
            var e = r.email;
            if (e.channel === 'telegram') return modal('Telegram alert', '<pre style="padding:16px;white-space:pre-wrap;margin:0">' + esc(e.html) + '</pre>');
            showHtml(e.ok ? 'Email the customer received' : 'Email that failed (not received)', e.html || '');
          }).catch(fail);
        });
      });
      $$('[data-er]').forEach(function (b) { b.addEventListener('click', function () { act(b, 'email_resend', { id: b.getAttribute('data-er') }, function (r) { return r.note || 'Sent again.'; }); }); });
    }
  };

  PAGES.analytics = {
    title: 'Analytics', sub: 'First-party numbers from the store itself. Visitors using Do Not Track or Global Privacy Control are not counted.', range: true,
    tools: rangeSwitch,
    render: function (d) {
      var k = d.kpi, h = '<div class="kpis">' + kpi('Visitors', num(k.visitors), 'last ' + d.range + ' days') + kpi('Page views', num(k.views), '') + kpi('Orders', num(k.orders), money(k.revenue)) + kpi('Conversion', pct(k.orders, k.visitors), 'orders / visitors') + '</div>';
      h += '<div class="grid2">' + panel('Revenue per day', '', '', chart(d.revenue, true, 'Revenue')) + panel('Visitors per day', '', '', chart(d.visitors, false, 'Visitors')) + '</div>';
      var top = d.funnel[0][1] || 0;
      h += panel('Funnel', 'Share of all visitors', '', top ? '<div class="hb">' + d.funnel.map(function (f) { return '<div class="nm">' + esc(f[0]) + '</div><div class="num">' + num(f[1]) + ' · ' + pct(f[1], top) + '</div><div class="bar"><i style="width:' + Math.max(1, f[1] / top * 100) + '%"></i></div>'; }).join('') + '</div>' : empty());
      h += '<div class="grid2">' + panel('Top pages', 'Views · visitors', '', table(['Page', '#Views', '#Visitors'], d.pages.map(function (p) { return '<tr>' + td('<a href="' + esc(p.path) + '" target="_blank" rel="noopener">' + esc(p.path) + '</a>') + td(num(p.views), 1) + td(num(p.visitors), 1) + '</tr>'; })), true) +
        panel('Top products', 'Product page views · cart adds', '', table(['Product', '#Views', '#Cart adds'], d.products.map(function (p) { return '<tr>' + td('<a href="/tuote/' + esc(p.handle) + '.html" target="_blank" rel="noopener">' + esc(p.name) + '</a>') + td(num(p.views), 1) + td(num(p.adds), 1) + '</tr>'; })), true) + '</div>';
      if (d.sources && d.sources.length) h += panel('Sales funnel by source', 'Where each visitor first came from, and how far they got. Google Ads = visits with an ad click id.', '', table(['Source', '#Visitors', '#Viewed product', '#Added to basket', '#Checkout', '#Orders', '#Revenue', '#Visit → order'], d.sources.map(function (r) {
        return '<tr>' + td('<b>' + esc(r.label) + '</b>') + td(num(r.visitors), 1) + td(num(r.viewers) + ' <span class="hint">' + pct(r.viewers, r.visitors) + '</span>', 1) + td(num(r.adders) + ' <span class="hint">' + pct(r.adders, r.visitors) + '</span>', 1) +
          td(num(r.checkouts), 1) + td(num(r.orders), 1) + td(money(r.revenue), 1) + td(pct(r.orders, r.visitors), 1) + '</tr>';
      }), { empty: 'No visits yet.' }), true);
      h += '<div class="grid3">' + panel('Where visitors come from', 'First referring site of each visitor', '', hbars(d.referrers.map(function (r) { return [r.site, r.visitors]; }))) +
        panel('Devices', '', '', hbars(d.devices.map(function (r) { return [r.name, r.n]; }))) + panel('Countries', 'Top 10', '', hbars(d.countries.map(function (r) { return [r.name, r.n]; }))) + '</div>';
      return h;
    }
  };

  PAGES.google = {
    title: 'Google Ads & Merchant', sub: 'What your product feed sends to Google. Approval status lives in Merchant Center.',
    render: function (d) {
      var h = panel('Product feed', 'Live prices, sale prices and stock from this panel', '', '<div class="copy"><input class="in" readonly value="' + esc(d.feed_url) + '"><button class="btn" data-copy="' + esc(d.feed_url) + '">Copy</button><a class="btn" href="' + esc(d.feed_url) + '" target="_blank" rel="noopener">Open</a></div>' +
        '<p class="hint" style="margin-top:10px">Merchant Center reads ' + esc(d.static_feed_url) + ' today. That file is rebuilt with every deploy; the live feed above also follows sales and stock changes within a minute.</p>');
      h += '<div class="kpis">' + kpi('Items in the feed', num(d.items), '') + kpi('In stock', num(d.in_stock), '') + kpi('Out of stock', num(d.out_of_stock), '') + kpi('With MPN', num(d.with_mpn), 'no EAN / GTIN') + '</div>';
      h += panel('Feed check', d.warnings.length ? d.warnings.length + ' warnings' : 'No problems found', d.warnings.length ? badge(d.warnings.length + ' to fix', 'warn') : badge('All good', 'ok'),
        table(['Product', 'Problem'], d.warnings.map(function (w) { return '<tr>' + td('<a href="/tuote/' + esc(w.handle) + '.html" target="_blank" rel="noopener">' + esc(w.name.slice(0, 90)) + '</a><div class="hint mono">' + esc(w.sku) + '</div>') + td(esc(w.issue)) + '</tr>'; }), { empty: 'Every item has an image, a description and a title of 150 characters or less.' }), d.warnings.length > 0);
      h += panel('Google Ads purchase conversion', '', d.ads_id ? badge('On', 'ok') : badge('Off'), d.ads_id ? '<p>Conversions go to <span class="mono">' + esc(d.ads_id) + '</span> for real paid orders, once per order, with enhanced conversions (hashed email). A cookie banner with Consent Mode v2 is shown on the store.</p>' :
        '<p class="note" style="margin:0">No Google Ads ID is set in the store config, so no conversion tag and no cookie banner are added. Add <span class="mono">google_ads_id</span> (AW-…/label) in store.config.json to turn it on.</p>');
      return h;
    },
    bind: function () { $$('[data-copy]').forEach(function (b) { b.addEventListener('click', function () { navigator.clipboard.writeText(b.getAttribute('data-copy')).then(function () { toast('Copied.', true); }); }); }); }
  };

  PAGES.stripe = {
    title: 'Stripe & payouts', sub: 'Up to 3 Stripe accounts. The active account takes new payments on Stripe Checkout; orders paid on any saved account are recorded.',
    params: function () { return state.ui.acc ? { acc: state.ui.acc } : {}; },
    render: function (d) {
      var mb = function (m) { return badge(m === 'live' ? 'Live' : 'Test', m === 'live' ? 'ok' : 'test'); };
      var hop = function (a, i) {
        var nx = d.accounts[(i + 1) % d.accounts.length];
        if (!d.rotation.on || !a.limit || d.accounts.length < 2 || nx.id === a.id) return '';
        return '<tr class="hop"><td colspan="5"><span class="hopi">↓</span>after <b>' + money(a.limit) + '</b> ' + { day: 'a day', week: 'a week', month: 'a month' }[d.rotation.period] + ' payments go to <b>“' + esc(nx.label) + '”</b>' + (a.taken >= a.limit ? ' ' + badge('Switched now', 'warn') : ' <span class="hint">· ' + money(a.taken) + ' taken so far</span>') + '</td></tr>';
      };
      var rows = d.accounts.map(function (a, i) {
        return '<tr class="click' + (a.id === d.selected ? ' open' : '') + '" data-acc="' + esc(a.id) + '">' + td('<b>' + esc(a.label) + '</b>' + (a.active ? ' ' + badge('Active at checkout', 'ok') : '') + '<div class="hint">Key ····' + esc(a.last4) + (a.source === 'env' ? ' · set in Netlify' : '') + (a.publishable ? '' : ' · no publishable key') + '</div>') +
          td(mb(a.mode)) + td(num(a.orders30), 1) + td(money(a.revenue30), 1) +
          td('<div class="tools">' + (a.active ? '' : '<button class="btn pri" data-sa="activate" data-id="' + esc(a.id) + '">Use at checkout</button>') + '<button class="btn" data-sa="test" data-id="' + esc(a.id) + '">Test</button>' +
            (a.source === 'panel' && !a.publishable ? '<button class="btn" data-sa="pk" data-id="' + esc(a.id) + '">Add publishable key</button>' : '') + (a.source === 'panel' ? '<button class="btn" data-sa="rename" data-id="' + esc(a.id) + '" data-l="' + esc(a.label) + '">Rename</button><button class="btn danger" data-sa="remove" data-id="' + esc(a.id) + '" data-l="' + esc(a.label) + '">Remove</button>' : '') + '</div>') + '</tr>' + hop(a, i);
      });
      var form = d.can_add ? '<form class="form" id="kf" ' + (d.accounts.length && !state.ui.add ? 'hidden' : '') + '><div><label>Account name</label><input class="in" name="label" maxlength="40" autocomplete="off" placeholder="e.g. Stripe 2 · Company Oy"></div>' +
        '<div><label>Secret key</label><input class="in" name="secret" type="password" autocomplete="off" placeholder="sk_live_… or sk_test_…"></div><div><label>Publishable key</label><input class="in" name="publishable" autocomplete="off" placeholder="pk_live_… or pk_test_…"></div>' +
        '<div class="tools"><button class="btn pri" id="ksave">Save account</button></div><p class="hint">Keys come from Stripe › Developers › API keys. The secret key is encrypted and never shown again.</p></form>' : '<p class="note">3 Stripe accounts are saved. Remove one to add another.</p>';
      var addBtn = d.can_add && d.accounts.length ? '<button class="btn pri" id="kadd">+ Add Stripe account</button>' : '';
      var h = panel('Stripe accounts', d.accounts.length ? num(d.accounts.length) + ' of ' + (d.max + (d.env_key ? 1 : 0)) + ' · click an account to see its balance and payouts · orders and revenue: last 30 days' : 'No Stripe account yet. Add the first one below.', addBtn,
        (d.accounts.length ? table(['Account', 'Mode', '#Orders', '#Revenue', ''], rows) : '') + '<div style="padding:' + (d.accounts.length ? '16px' : '0') + '">' + form + '</div>', !!d.accounts.length);
      if (d.accounts.length > 1 || d.rotation.on) {
        var R = d.rotation, per = { day: 'today', week: 'this week', month: 'this month' }[R.period];
        h += panel('Switch account after an amount', 'When an account has taken its amount ' + per + ', new checkouts go to the next account in the list. It starts again from the active account each ' + R.period + '.',
          R.on ? badge('On', 'ok') : badge('Off'),
          (d.taking ? '<p class="note' + (d.taking.rotated ? '' : ' note--ok') + '" style="margin-top:0">Taking payments now: <b>' + esc(d.taking.label) + '</b>' + (d.taking.rotated ? ' (switched by this rule)' : '') + '</p>' : '') +
          '<form class="form" id="rf"><label class="switch"><input type="checkbox" name="on"' + (R.on ? ' checked' : '') + '><i></i>Switch automatically</label>' +
          '<div><label>Count the amount per</label><select class="in" name="period">' + ['day', 'week', 'month'].map(function (p) { return '<option value="' + p + '"' + (R.period === p ? ' selected' : '') + '>' + { day: 'Day', week: 'Week (Mon–Sun)', month: 'Month' }[p] + '</option>'; }).join('') + '</select></div>' +
          table(['Account (in order)', '#Taken ' + per, '#Max ' + per + ' (€)'], d.accounts.map(function (a) {
            return '<tr>' + td(esc(a.label) + (a.active ? ' ' + badge('Active', 'ok') : '')) + td(money(a.taken) + (a.limit && a.taken >= a.limit ? ' ' + badge('Full', 'warn') : ''), 1) +
              td('<input class="in num" style="max-width:130px;text-align:right" name="lim_' + esc(a.id) + '" inputmode="decimal" placeholder="no limit" value="' + (a.limit ? (a.limit / 100) : '') + '">', 1) + '</tr>';
          })) + '<div class="tools"><button class="btn pri" id="rsave">Save rule</button></div>' +
          '<p class="hint">Empty = no limit. Counts paid orders that are not refunded or cancelled. If every account is full, the active account keeps taking payments.</p></form>');
      }
      var sel = d.accounts.filter(function (a) { return a.id === d.selected; })[0];
      if (sel && d.account) {
        var a = d.account;
        h += '<h2 class="sect">' + esc(sel.label) + (a.name ? ' <span class="hint">· ' + esc(a.name) + '</span>' : '') + '</h2>';
        h += panel('Account state', a.error ? '' : esc(a.id) + ' · ' + esc((a.country || '') + ' ' + (a.currency || '').toUpperCase()), mb(d.mode), a.error ? '<p class="note note--bad">' + esc(a.error) + '</p>' :
          '<div class="kv"><div>Payments</div><div>' + (a.charges_enabled ? badge('Enabled', 'ok') : badge('Disabled', 'bad')) + '</div><div>Payouts</div><div>' + (a.payouts_enabled ? badge('Enabled', 'ok') : badge('Disabled', 'bad')) + '</div></div>' +
          (a.due.length ? '<p class="note" style="margin-top:12px"><b>Action needed in Stripe:</b> ' + a.due.map(esc).join(', ') + (a.disabled_reason ? ' (' + esc(a.disabled_reason) + ')' : '') + '</p>' : ''));
        if (d.balance && !d.balance.error) {
          var sum = function (arr) { return arr.map(function (b) { return money(b.amount, b.currency); }).join(' · ') || money(0); };
          h += '<div class="kpis">' + kpi('Available balance', sum(d.balance.available), 'ready to pay out') + kpi('Pending balance', sum(d.balance.pending), 'on its way') + '</div>';
        }
        h += '<div class="grid2">' + panel('Payouts', 'Latest 10', '', d.payouts.error ? '<p class="note note--bad">' + esc(d.payouts.error) + '</p>' : table(['Arrival', 'Status', '#Amount'], d.payouts.map(function (p) { return '<tr>' + td(date(p.arrival)) + td(badge(p.status, p.status === 'paid' ? 'ok' : p.status === 'failed' ? 'bad' : 'warn')) + td(money(p.amount, p.currency), 1) + '</tr>'; }), { empty: 'No payouts yet.' }), !d.payouts.error) +
          panel('Payments', 'Latest 12', '', d.payments.error ? '<p class="note note--bad">' + esc(d.payments.error) + '</p>' : table(['Date', 'Customer', 'Card', '#Amount', '#Refunded', 'Status'], d.payments.map(function (p) {
            return '<tr>' + td(date(p.created) + (p.livemode ? '' : ' ' + badge('TEST', 'test'))) + td(esc(p.email || '—')) + td(p.brand ? esc(p.brand) + ' ···· ' + esc(p.last4) : '—') + td(money(p.amount, p.currency), 1) + td(p.refunded ? money(p.refunded, p.currency) : '—', 1) + td(badge(p.status, p.status === 'succeeded' ? 'ok' : p.status === 'failed' ? 'bad' : 'warn')) + '</tr>';
          }), { empty: 'No payments yet.' }), !d.payments.error) + '</div>';
        var w = d.wallet || {};
        h += panel('Apple Pay / Google Pay', 'Domain ' + esc(d.domain) + ' on ' + esc(sel.label), w.registered ? badge('Registered', 'ok') : badge('Not registered'),
          (w.error ? '<p class="note note--bad">' + esc(w.error) + '</p>' : w.registered ? '<div class="kv"><div>Apple Pay</div><div>' + esc(w.apple_pay || '—') + '</div><div>Google Pay</div><div>' + esc(w.google_pay || '—') + '</div></div>' : '<button class="btn" id="wreg">Register ' + esc(d.domain) + '</button>') +
          '<p class="hint" style="margin-top:10px">Each Stripe account registers the domain once.</p>');
      }
      var act0 = d.accounts.filter(function (a) { return a.active; })[0], PM = d.pay_methods_all || {}, on = d.pay_methods || [];
      h += panel('Checkout on saunakeskus.com', 'Customers pay on your own cart page (Stripe Payment Element, styled like the store). Only methods used in Finland.',
        act0 && act0.publishable ? badge('On your site', 'ok') : badge('Stripe page', 'warn'),
        (act0 && !act0.publishable ? '<p class="note" style="margin-top:0">The active account has no publishable key, so customers are sent to the Stripe payment page. Click <b>Add publishable key</b> on the account to pay on your own page.</p>' : '') +
        '<form class="form" id="pmf">' + Object.keys(PM).map(function (m) {
          return '<label class="switch"><input type="checkbox" name="pm" value="' + esc(m) + '"' + (on.indexOf(m) >= 0 ? ' checked' : '') + (m === 'card' ? ' disabled' : '') + '><i></i>' + esc(PM[m]) + '</label>';
        }).join('') + '<div class="tools"><button class="btn pri" id="pmsave">Save payment methods</button></div>' +
        '<p class="hint">Turn the same methods on in each Stripe account › Settings › Payment methods. A method the account has not turned on is skipped automatically, card always works.</p></form>');
      h += panel('Webhook (recommended)', 'In each Stripe account › Developers › Webhooks, add this endpoint', '', '<div class="copy"><input class="in" readonly value="' + esc(d.webhook_url) + '"><button class="btn" data-copy="' + esc(d.webhook_url) + '">Copy</button></div>' +
        '<p class="hint" style="margin-top:10px">Events: <span class="mono">checkout.session.completed</span> and <span class="mono">checkout.session.async_payment_succeeded</span>. The webhook (and the order confirmation page as a backup) records each order once, lowers stock, marks the cart ordered and sends the confirmation email and Telegram alert.</p>');
      h += panel('Calculate VAT with Stripe Tax', d.tax.source === 'env' ? 'Set by STRIPE_AUTOMATIC_TAX=true in Netlify' : 'Prices already include 25.5 % ALV. Turn this on only if Stripe Tax is set up in the active Stripe account.', d.tax.on ? badge('On', 'ok') : badge('Off'),
        d.tax.source === 'env' ? '' : '<label class="switch"><input type="checkbox" id="taxon"' + (d.tax.on ? ' checked' : '') + '><i></i>Calculate VAT with Stripe Tax</label>');
      return h;
    },
    bind: function (d) {
      var kf = $('#kf'); if (kf) kf.addEventListener('submit', function (e) { e.preventDefault(); var fd = new FormData(kf); act($('#ksave'), 'stripe_save', { label: fd.get('label'), secret: fd.get('secret'), publishable: fd.get('publishable') }, function (r) { state.ui.add = false; state.ui.acc = r.id; return 'Stripe account saved (' + r.mode + ' mode).'; }); });
      var ka = $('#kadd'); if (ka) ka.addEventListener('click', function () { state.ui.add = true; kf.hidden = false; kf.querySelector('input').focus(); });
      $$('tr[data-acc]').forEach(function (tr) { tr.addEventListener('click', function (e) { if (e.target.closest('button')) return; state.ui.acc = tr.getAttribute('data-acc'); load(false); }); });
      $$('[data-sa]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-id'), t = b.getAttribute('data-sa');
          if (t === 'activate') act(b, 'stripe_activate', { id: id }, 'New checkouts now use this account.');
          if (t === 'test') act(b, 'stripe_test', { id: id }, function (r) { return 'Stripe works (' + r.mode + ' mode).'; });
          if (t === 'pk') { var k = prompt('Publishable key (pk_live_… or pk_test_…) from Stripe › Developers › API keys'); if (k) act(b, 'stripe_publishable', { id: id, publishable: k }, 'Publishable key saved. Payments now happen on your own checkout page.'); }
          if (t === 'rename') { var l = prompt('Account name', b.getAttribute('data-l')); if (l) act(b, 'stripe_rename', { id: id, label: l }, 'Renamed.'); }
          if (t === 'remove' && confirm('Remove ' + b.getAttribute('data-l') + ' from the panel? Its orders stay. You can add it again later.')) { if (state.ui.acc === id) state.ui.acc = null; act(b, 'stripe_remove', { id: id }, 'Stripe account removed.'); }
        });
      });
      var rf = $('#rf'); if (rf) rf.addEventListener('submit', function (e) {
        e.preventDefault(); var fd = new FormData(rf), lim = {};
        d.accounts.forEach(function (a) { lim[a.id] = fd.get('lim_' + a.id); });
        act($('#rsave'), 'stripe_rotation_save', { on: !!fd.get('on'), period: fd.get('period'), limits: lim }, 'Rule saved.');
      });
      var pf = $('#pmf'); if (pf) pf.addEventListener('submit', function (e) { e.preventDefault(); act($('#pmsave'), 'stripe_pay_methods', { methods: $$('#pmf input[name=pm]:checked').map(function (x) { return x.value; }) }, 'Payment methods saved.'); });
      var wr = $('#wreg'); if (wr) wr.addEventListener('click', function () { act(wr, 'stripe_domain_register', { id: d.selected }, 'Domain registered.'); });
      var tx = $('#taxon'); if (tx) tx.addEventListener('change', function () { act(tx, 'stripe_tax', { on: tx.checked }, 'Saved.'); });
      $$('[data-copy]').forEach(function (b) { b.addEventListener('click', function () { navigator.clipboard.writeText(b.getAttribute('data-copy')).then(function () { toast('Copied.', true); }); }); });
    }
  };

  PAGES.settings = {
    title: 'Settings', sub: 'Store details come from the store config file. Secrets are encrypted and never shown again.',
    render: function (d) {
      var s = d.store, c = d.connections, r = d.restock, yes = function (b, t) { return b ? badge(t || 'Connected', 'ok') : badge('Not set'); };
      var b = d.business || {}, h = panel('Business details', 'Shown in the footer of every page, on the contact page, at checkout and on receipts. Finnish buyers check these before paying.', b.legal && b.ytunnus ? badge('On the site', 'ok') : badge('Missing', 'warn'),
        '<form class="form bizf" id="bf"><div class="g2"><label>Company name<input class="in" name="legal" placeholder="Saunakeskus Oy" value="' + esc(b.legal) + '"></label><label>Y-tunnus<input class="in" name="ytunnus" placeholder="1234567-8" value="' + esc(b.ytunnus) + '"><small id="yt"></small></label>' +
        '<label>Phone<input class="in" name="phone" placeholder="+358 40 123 4567" value="' + esc(b.phone) + '"></label><label>Address<input class="in" name="address" value="' + esc(b.address) + '"></label></div>' +
        '<label class="switch"><input type="checkbox" name="show"' + (b.show !== false ? ' checked' : '') + '><i></i>Show on the site</label><div class="tools"><button class="btn pri">Save</button></div></form>');
      h += '<div class="cards">' + panel('Store', 'Read-only', '', '<div class="kv"><div>Name</div><div>' + esc(s.name) + '</div><div>Email</div><div>' + esc(s.email) + '</div><div>Phone</div><div>' + esc(s.phone || '—') + '</div><div>Address</div><div>' + esc(s.address) + '</div>' +
        '<div>Site</div><div>' + esc(s.site) + '</div><div>Currency</div><div>' + esc(s.currency) + '</div><div>Locale</div><div>' + esc(s.locale) + '</div><div>Time zone</div><div>' + esc(s.tz) + '</div></div>') +
        panel('Connections', '', '', '<div class="kv"><div>Database</div><div>' + yes(c.database) + '</div><div>Stripe key</div><div>' + (c.stripe ? badge(c.stripe_mode === 'live' ? 'Live' : 'Test', c.stripe_mode === 'live' ? 'ok' : 'test') : badge('Not set')) + '</div>' +
          '<div>Automatic tax</div><div>' + (c.tax ? badge('On', 'ok') : badge('Off')) + '</div><div>SITE_URL</div><div>' + (c.site_url ? badge('Set', 'ok') : badge('Default')) + ' <span class="hint">' + esc(c.site) + '</span></div>' +
          '<div>Resend</div><div>' + yes(c.resend) + '</div><div>Telegram</div><div>' + yes(c.telegram) + '</div></div>') + '</div>';
      h += '<div class="cards">' + panel('Low stock warning', 'The panel warns at or below this number and the shop shows "Vain N jäljellä" with the real number. 0 = never.', '',
        '<form class="tools" id="lf"><input class="in" style="width:110px" name="v" type="number" min="0" max="1000" step="1" value="' + esc(d.low) + '"><button class="btn pri">Save</button></form>') +
        panel('Restock automatically', 'When a SALE takes a product to 0, set it back to this quantity. A product you set to 0 yourself stays sold out. While on, the shop shows "In stock" and never "Only N left".', r.on ? badge('On', 'ok') : badge('Off'),
          '<form class="form" id="af"><label class="switch"><input type="checkbox" name="on"' + (r.on ? ' checked' : '') + '><i></i>Restock automatically</label><div class="tools">Quantity <input class="in" style="width:100px" name="qty" type="number" min="1" max="1000" step="1" value="' + esc(r.qty || 2) + '"></div>' +
          '<label class="switch"><input type="checkbox" name="tg"' + (r.tg ? ' checked' : '') + '><i></i>Send me a Telegram message</label><div class="tools"><button class="btn pri">Save</button></div></form>') + '</div>';
      h += '<div class="cards">' + panel('Netlify build hook', 'Optional. After a price change the site is rebuilt so the static pages carry the new price too. Create one in Netlify › Site configuration › Build hooks.', d.deploy_hook ? badge('Saved', 'ok') : badge('Not set'),
        '<form class="tools" id="hf"><input class="in" style="flex:1;min-width:220px" name="url" type="password" autocomplete="off" placeholder="' + (d.deploy_hook ? 'Saved — paste a new one to replace it' : 'https://api.netlify.com/build_hooks/…') + '"><button class="btn pri">Save</button>' + (d.deploy_hook ? '<button class="btn danger" type="button" id="hrm">Remove</button>' : '') + '</form>') +
        panel('Data', '', '', '<div class="kv"><div>Events</div><div>' + num(d.counts.events) + '</div><div>Orders</div><div>' + num(d.counts.orders) + '</div><div>SKUs</div><div>' + num(d.counts.skus) + '</div><div>Tracking since</div><div>' + (d.counts.since ? date(d.counts.since) : '—') + '</div></div>') + '</div>';
      var mine = false; try { mine = localStorage.getItem('cl_no_track') === '1'; } catch (e) {}
      h += panel('This browser', '', '', '<label class="switch"><input type="checkbox" id="notrack"' + (mine ? ' checked' : '') + '><i></i>Do not count my own visits to the store from this browser</label>');
      return h;
    },
    bind: function () {
      var bf = $('#bf'), yt = $('#yt');
      function ycheck() { var v = bf.ytunnus.value.trim(), m = /^(\d{7})-(\d)$/.exec(v); if (!v) { yt.textContent = ''; return; }
        var ok = false; if (m) { var W = [7, 9, 10, 5, 8, 4, 2], r = m[1].split('').reduce(function (a, x, i) { return a + (+x) * W[i]; }, 0) % 11; ok = r !== 1 && (r === 0 ? 0 : 11 - r) === +m[2]; }
        yt.textContent = ok ? '✓ Valid Y-tunnus' : 'Format 1234567-8 with a valid check digit'; yt.className = ok ? 'okc' : 'badc'; }
      bf.ytunnus.addEventListener('input', ycheck); ycheck();
      bf.addEventListener('submit', function (e) { e.preventDefault(); act($('button', bf), 'business_save', { legal: bf.legal.value, ytunnus: bf.ytunnus.value, phone: bf.phone.value, address: bf.address.value, show: bf.show.checked }, 'Saved. The site shows it within a minute.'); });
      var lf = $('#lf'); lf.addEventListener('submit', function (e) { e.preventDefault(); act($('button', lf), 'settings_low', { value: +lf.v.value }, 'Saved.'); });
      var af = $('#af'); af.addEventListener('submit', function (e) { e.preventDefault(); act($('button', af), 'settings_restock', { on: af.on.checked, qty: +af.qty.value, tg: af.tg.checked }, 'Saved.'); });
      var hf = $('#hf'); hf.addEventListener('submit', function (e) { e.preventDefault(); act($('button', hf), 'deploy_hook_save', { url: hf.url.value }, 'Build hook saved.'); });
      var hr = $('#hrm'); if (hr) hr.addEventListener('click', function () { act(hr, 'deploy_hook_remove', {}, 'Build hook removed.'); });
      $('#notrack').addEventListener('change', function (e) { try { e.target.checked ? localStorage.setItem('cl_no_track', '1') : localStorage.removeItem('cl_no_track'); } catch (x) {} toast('Saved for this browser.', true); });
    }
  };

  /* ---------------- start ---------------- */
  window.addEventListener('hashchange', function () { if ($('.shell')) route(); });
  if (key()) { shell(); route(); } else login();
})();
