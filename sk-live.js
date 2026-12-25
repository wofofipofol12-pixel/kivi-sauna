/* Saunakeskus live layer: first-party analytics (no cookies), live stock / prices / sale from /api/stock,
   Stripe payment on the cart page, basket reminders, newsletter box. Loaded on every page (added at build). */
(function () {
  var LS = window.localStorage, D = document;
  var R = (D.body && D.body.getAttribute('data-root')) || '';
  function get(k) { try { return LS.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { LS.setItem(k, v); } catch (e) {} }
  function rid() { var a = new Uint8Array(12); (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.random() * 256; }); return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(36)).slice(-2); }).join('').slice(0, 20); }
  var vid = get('sk_vid'); if (!vid || !/^[a-z0-9]{8,40}$/i.test(vid)) { vid = rid().replace(/[^a-z0-9]/gi, 'x'); set('sk_vid', vid); }
  var noTrack = get('cl_no_track') === '1' || navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true;
  var ownHost = location.hostname.replace(/^www\./, '');

  /* ---------- traffic source (last non-direct, kept 30 days) ---------- */
  (function () {
    var u = new URLSearchParams(location.search), src = null, ref = D.referrer, rh = '';
    try { rh = ref ? new URL(ref).hostname.replace(/^www\./, '') : ''; } catch (e) {}
    var us = (u.get('utm_source') || '').toLowerCase(), um = (u.get('utm_medium') || '').toLowerCase();
    if (u.get('gclid') || u.get('gbraid') || u.get('wbraid') || (us === 'google' && /^(cpc|ppc|paid)/.test(um))) src = 'google_ads';
    else if (u.get('srsltid')) src = 'google_free';
    else if (us) src = 'utm_' + us.replace(/[^a-z0-9_.-]/g, '').slice(0, 40);
    else if (rh && rh !== ownHost && !/stripe\.com$|netlify\.app$/.test(rh)) {
      if (/(^|\.)google\./.test(rh)) src = 'google_search'; else if (/(^|\.)bing\.com$/.test(rh)) src = 'bing'; else src = 'site_' + rh.slice(0, 60);
    }
    if (src) set('sk_src', JSON.stringify({ v: src, t: Date.now() }));
  })();
  function source() { try { var s = JSON.parse(get('sk_src')); return s && Date.now() - s.t < 30 * 864e5 ? s.v : 'direct'; } catch (e) { return 'direct'; } }

  /* ---------- analytics ---------- */
  function send(body) {
    if (noTrack) return;
    body.vid = vid;
    try { fetch('/api/track', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(function () {}); } catch (e) {}
  }
  var buy = D.getElementById('buy');
  var m = location.pathname.match(/\/tuote\/([^\/]+)\.html$/);
  var ext = ''; try { if (D.referrer && new URL(D.referrer).hostname.replace(/^www\./, '') !== ownHost) ext = D.referrer; } catch (e) {}
  send({ type: 'pv', path: location.pathname, handle: m ? decodeURIComponent(m[1]) : null, sku: buy ? buy.getAttribute('data-s') : null, ref: ext || null, src: source() });
  if (buy) buy.addEventListener('click', function () { send({ type: 'atc', path: location.pathname, handle: buy.getAttribute('data-h'), sku: buy.getAttribute('data-s') }); });
  function cart() { try { return JSON.parse(get('sk_cart')) || []; } catch (e) { return []; } }
  function cartBody(type) {
    return { type: type, path: location.pathname, items: cart().map(function (x) { return { sku: x.s, name: x.n, qty: x.q, price_cents: Math.round(x.p * 100) }; }) };
  }
  var lastCart = get('sk_cart_sent');
  function syncCart() { var c = get('sk_cart') || '[]'; if (c !== lastCart) { lastCart = c; set('sk_cart_sent', c); send(cartBody('cart')); } }
  setInterval(syncCart, 3000); addEventListener('pagehide', syncCart); setTimeout(syncCart, 800);

  /* ---------- live prices / stock / sale ---------- */
  function fmt(c) { var s = (c / 100).toFixed(2).replace('.', ','); return s.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + '\u00a0€'; }
  function pctFor(S, dept) { if (!S.sale) return 0; var c = S.sale.cats && S.sale.cats[dept]; return (c === 0) ? 0 : (c !== undefined && c !== null && c !== '') ? +c : +S.sale.pct || 0; }
  function priceFor(S, sku, catalogCents, dept) {
    var reg = (S.prices && S.prices[sku] != null) ? S.prices[sku] : catalogCents, pct = pctFor(S, dept);
    return { reg: reg, pay: pct ? Math.round(reg * (100 - pct) / 100) : reg, pct: pct };
  }
  function priceHtml(S, pr, from) {
    if (!pr.pct) return null;
    return (from ? '<small>alkaen </small>' : '') + '<span class="now">' + fmt(pr.pay) + '</span> ' + (S.sale.strike ? '<s class="was">' + fmt(pr.reg) + '</s>' : '') +
      '<span class="sbadge">' + esc(S.sale.name) + ' −' + pr.pct + ' %</span>';
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var catalog = null;
  function loadCatalog() { return catalog || (catalog = fetch(R + 'products.json').then(function (r) { return r.json(); }).then(function (list) { var o = {}; list.forEach(function (p) { o[p.h] = p; }); return o; }).catch(function () { return {}; })); }

  fetch('/api/stock').then(function (r) { return r.ok ? r.json() : null; }).then(function (S) {
    if (!S) return; window.SK_LIVE = S; initAds(S);
    window.SK_PRICE = function (p) { return priceFor(S, p.k, Math.round(p.p * 100), p.c).pay / 100; };
    if (S.sale) D.documentElement.style.setProperty('--sale', S.sale.theme === 'christmas' ? '#a51d2b' : '#c43f18');
    if (S.sale && S.sale.theme === 'christmas') D.documentElement.classList.add('xmas');
    D.dispatchEvent(new Event('sk-live'));
    // product page
    if (buy) productPrice(S);
    // product cards (static and the catalogue grid)
    var dirty = Object.keys(S.prices || {}).length || S.sale || true;
    if (dirty && D.querySelector('.pcard, #grid')) loadCatalog().then(function (C) {
      function fix(a) {
        if (a._sk) return; a._sk = 1;
        var mm = (a.getAttribute('href') || '').match(/tuote\/([^\/]+)\.html/); if (!mm) return;
        var p = C[decodeURIComponent(mm[1])]; if (!p || !p.k) return;
        var pr = priceFor(S, p.k, Math.round(p.p * 100), p.c), pp = a.querySelector('.pp');
        if (pp && (pr.pct || pr.pay !== Math.round(p.p * 100))) pp.innerHTML = priceHtml(S, pr, p.f) || ((p.f ? '<small>alkaen </small>' : '') + fmt(pr.pay));
        var st = S.stock[p.k], ph = a.querySelector('.ph'), tag = ph && ph.querySelector('.tag.no');
        if (ph && st !== undefined) { if (st <= 0 && !tag) { var t = D.createElement('span'); t.className = 'tag no'; t.textContent = 'Tilapäisesti loppu'; ph.appendChild(t); } else if (st > 0 && tag) tag.remove(); }
      }
      D.querySelectorAll('a.pcard').forEach(fix);
      new MutationObserver(function () { D.querySelectorAll('a.pcard').forEach(fix); }).observe(D.body, { childList: true, subtree: true });
    });
    // basket: refresh prices to what checkout will charge
    var c = cart();
    if (c.length && window.SK) loadCatalog().then(function (C) {
      var changed = false;
      c.forEach(function (x) { var p = C[x.h]; if (!p) return; var base = p.p; if (String(x.s).indexOf('~') > 0) { if (!x.c) return; base = x.c; } else if (p.v) { var vv = p.v.filter(function (v) { return v[0] === x.s; })[0]; if (!vv) return; base = vv[1]; } var pr = priceFor(S, String(x.s).split('~')[0], Math.round(base * 100), p.c), v = +(pr.pay / 100).toFixed(2); if (v !== x.p) { x.p = v; changed = true; } });
      if (changed) window.SK.put(c);
    });
    checkoutPage(S);
    trustUI(S);
    bizUI(S.biz);
    xmasTheme(S);
  }).catch(function () {});


  /* ---------- seasonal campaign look (sale.theme = 'christmas'): banner + countdown, hero seal, snow, card ribbons ---------- */
  /* Christmas logo: Santa hat dropping onto the wordmark, twinkling lights along the roof, soft snowfall */
  function xmasLogo() {
    var st = D.createElement('style');
    st.textContent =
      '.logo1 .xhat{transform-box:view-box;transform-origin:136px 52px;animation:xhatin .9s cubic-bezier(.3,1.5,.5,1) 1.5s both,xhatw 3.6s ease-in-out 2.6s infinite}' +
      '@keyframes xhatin{from{transform:translateY(-46px) rotate(-18deg);opacity:0}to{transform:none;opacity:1}}@keyframes xhatw{0%,100%{transform:rotate(0)}50%{transform:rotate(-5deg)}}' +
      '.logo1 .xpom{transform-box:fill-box;transform-origin:center;animation:xpom 1.8s ease-in-out 2.6s infinite}@keyframes xpom{0%,100%{transform:translate(0,0)}50%{transform:translate(1.5px,2.5px)}}' +
      '.logo1 .xl circle{opacity:0;animation:xlon .3s ease forwards,xtw 1.6s ease-in-out infinite}.logo1 .xwire{stroke-dasharray:140;stroke-dashoffset:140;animation:ldraw 1s ease .9s forwards}' +
      '@keyframes xlon{to{opacity:1}}@keyframes xtw{0%,100%{filter:none;opacity:1}50%{opacity:.35}}' +
      '.logo1 .xf circle{animation:xfall linear infinite;opacity:0}@keyframes xfall{0%{transform:translate(0,-8px);opacity:0}15%{opacity:.9}85%{opacity:.9}100%{transform:translate(6px,104px);opacity:0}}' +
      '.foot .logo1 .xbrim{fill:#fff;stroke:none}' +
      '@media(prefers-reduced-motion:reduce){.logo1 .xhat,.logo1 .xpom,.logo1 .xl circle,.logo1 .xf circle,.logo1 .xwire{animation:none!important;opacity:1!important;stroke-dashoffset:0!important}.logo1 .xf{display:none}}';
    D.head.appendChild(st);
    var cols = ['#e0393e', '#f2c14e', '#2f9e63'], lights = '', k = 0, t, x, y;
    // bulbs hang just under both roof slopes (roof: 14,96 → 58,56 → 102,96)
    for (t = 0.14; t < 0.95; t += 0.135, k++) { x = 14 + 44 * t; y = 96 - 40 * t + 10; lights += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.4" fill="' + cols[k % 3] + '" style="animation-delay:' + (1 + k * .07).toFixed(2) + 's,' + (k % 3 * .5).toFixed(1) + 's"/>'; }
    for (t = 0.95; t > 0.1; t -= 0.135, k++) { x = 102 - 44 * t; y = 96 - 40 * t + 10; lights += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.4" fill="' + cols[k % 3] + '" style="animation-delay:' + (1 + k * .07).toFixed(2) + 's,' + (k % 3 * .5).toFixed(1) + 's"/>'; }
    var flakes = '', fx = [8, 30, 92, 112, 196, 262, 318];
    fx.forEach(function (fxi, n) { flakes += '<circle cx="' + fxi + '" cy="2" r="' + (n % 2 ? 1.8 : 2.4) + '" fill="#a9cbe0" style="animation-duration:' + (4.2 + n * .55).toFixed(2) + 's;animation-delay:' + (n * .7).toFixed(1) + 's"/>'; });
    var html = '<g class="xf">' + flakes + '</g>' +
      '<path class="xwire" d="M17 102 L58 66 L99 102" fill="none" stroke="#7a6a58" stroke-width="1" opacity=".55"/><g class="xl">' + lights + '</g>' +
      '<g transform="translate(-3 -2)"><g class="xhat"><path d="M119 48 C121 31 133 20 148 21 C157 22 164 28 169 37 C163 34 157 34 153 37 C152 41 153 45 154 48 Z" fill="#c8102e"/>' +
      '<path d="M127 30 C133 24 141 22 148 23" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2.5" stroke-linecap="round"/>' +
      '<rect class="xbrim" x="115" y="45" width="42" height="10" rx="5" fill="#fbfaf7" stroke="#d9d4cc" stroke-width="1"/>' +
      '<circle class="xpom" cx="169" cy="38" r="5.5" fill="#fbfaf7" stroke="#d9d4cc" stroke-width="1"/></g></g>';
    D.querySelectorAll('svg.logo1').forEach(function (sv) { if (sv._x) return; sv._x = 1; sv.insertAdjacentHTML('beforeend', html); });
  }
  function xmasTheme(S) {
    var sale = S.sale; if (!sale || sale.theme !== 'christmas') return;
    var end = new Date(sale.end), pct = +sale.pct || 0;
    var dd = end.getDate() + '.' + (end.getMonth() + 1) + '.';
    var STAR = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="#e8c46a" d="m12 2 2.6 6.4 6.9.5-5.3 4.4 1.7 6.7L12 16.3 6.1 20l1.7-6.7L2.5 8.9l6.9-.5z"/></svg>';
    var css = D.createElement('style');
    css.textContent =
      '.xbar{background:linear-gradient(90deg,#7d1420,#a51d2b 50%,#7d1420);color:#fff;font:600 15px/1.3 Sofia Sans,system-ui,sans-serif;position:relative;overflow:hidden}' +
      '.xbar:before{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 30%,rgba(255,255,255,.18) 50%,transparent 70%);transform:translateX(-100%);animation:xshine 4.5s ease-in-out infinite}' +
      '@keyframes xshine{60%,100%{transform:translateX(100%)}}' +
      '.xbar .in{display:flex;align-items:center;justify-content:center;gap:10px 18px;flex-wrap:wrap;padding-top:9px;padding-bottom:9px;position:relative}' +
      '.xbar b{color:#ffe6a3;font-weight:800}.xbar .xcd{display:inline-flex;gap:4px;font-variant-numeric:tabular-nums}.xbar .xcd span{background:rgba(0,0,0,.25);border-radius:6px;padding:2px 6px;min-width:22px;text-align:center}' +
      '.xbar a{color:#fff;text-decoration:underline;text-underline-offset:3px;font-weight:700}' +
      '.xseal{position:absolute;right:max(4vw,28px);top:calc(var(--hh) + 34px);z-index:3;width:min(168px,20vw);aspect-ratio:1;border-radius:50%;display:grid;place-items:center;text-align:center;color:#fff;' +
      'background:radial-gradient(circle at 30% 25%,#c8323f,#8e1622 70%);box-shadow:0 20px 60px rgba(0,0,0,.45),inset 0 0 0 6px rgba(232,196,106,.85),inset 0 0 0 9px rgba(0,0,0,.12);transform:rotate(-8deg);animation:xfloat 6s ease-in-out infinite}' +
      '@keyframes xfloat{0%,100%{transform:rotate(-8deg)}50%{transform:translateY(-8px) rotate(-5deg)}}' +
      '.xseal .k{font:700 clamp(13px,1.1vw,16px)/1 Sofia Sans,sans-serif;color:#ffe6a3}' +
      '.xseal .p{font:800 clamp(46px,4.9vw,68px)/.85 "Sofia Cond",sans-serif;margin:4px 0 6px}' +
      '.xseal .s{font:600 clamp(11.5px,.95vw,13.5px)/1.25 Sofia Sans,sans-serif;opacity:.95;max-width:15ch;margin:0 auto}' +
      '.xseal svg{display:block;margin:0 auto 6px}' +
      '.pcard .ph{position:relative}.xrib{position:absolute;left:10px;top:10px;z-index:2;background:#a51d2b;color:#fff;font:700 14px/1 Sofia Sans,sans-serif;padding:6px 8px;border-radius:4px}' +
      '.xnote{display:flex;align-items:center;gap:8px;margin:4px 0 0;color:#8e1622;font-weight:700;font-size:14px}' +
      '#xsnow{position:absolute;left:0;top:0;pointer-events:none;z-index:2}' +
      '@media(max-width:760px){.xseal{width:112px;right:12px;top:calc(var(--hh) + 12px);transform:rotate(-8deg);animation:none}.xseal .p{font-size:40px}.xseal .s,.xseal svg{display:none}.xseal .k{font-size:12px}.xbar{font-size:12px}.xbar .in{gap:4px 10px;padding-top:7px;padding-bottom:7px}.xbar .in>svg,.xbar a{display:none}.xbar .xcd span{padding:1px 5px;min-width:0}}' +
      '@media(prefers-reduced-motion:reduce){.xbar:before,.xseal{animation:none}}';
    D.head.appendChild(css);
    xmasLogo();
    // top banner with live countdown (replaces the USP bar while the campaign runs)
    var top = D.querySelector('.topbar');
    var bar = D.createElement('div'); bar.className = 'xbar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Joulukampanja');
    bar.innerHTML = '<div class="in">' + STAR + '<span><b>' + esc(sale.name) + ' −' + pct + ' %</b> kaikista tuotteista · voimassa ' + dd + ' asti</span>' +
      '<span class="xcd" aria-live="off"></span><a href="/tuotteet.html">Katso tarjoukset</a>' + STAR + '</div>';
    if (top) top.parentNode.replaceChild(bar, top); else D.body.insertBefore(bar, D.body.firstChild);
    var cd = bar.querySelector('.xcd');
    function tick() {
      var t = Math.max(0, end - new Date()), d = Math.floor(t / 864e5), h = Math.floor(t / 36e5) % 24, m = Math.floor(t / 6e4) % 60, s2 = Math.floor(t / 1e3) % 60;
      var z = function (n) { return (n < 10 ? '0' : '') + n; };
      cd.innerHTML = d > 0 ? 'Päättyy <span>' + d + ' pv</span><span>' + h + ' h</span>' : 'Päättyy <span>' + z(h) + ' h</span><span>' + z(m) + ' min</span><span>' + z(s2) + ' s</span>';
      if (t <= 0) location.reload();
    }
    tick(); setInterval(tick, 1000);
    // home hero: a red seal with the offer
    var hero = D.querySelector('section.hero');
    if (hero && !hero.querySelector('.xseal')) {
      var seal = D.createElement('div'); seal.className = 'xseal';
      seal.innerHTML = '<div><div class="k">' + esc(sale.name) + '</div><div class="p">−' + pct + '%</div><div class="s">kaikista tuotteista ' + dd + ' asti</div></div>';
      hero.appendChild(seal);
      
    }
    // product cards: corner ribbon
    function rib(a) { var ph = a.querySelector('.ph'); if (ph && !ph.querySelector('.xrib')) { var r = D.createElement('span'); r.className = 'xrib'; r.textContent = '−' + pct + ' %'; ph.appendChild(r); } }
    D.querySelectorAll('a.pcard').forEach(rib);
    new MutationObserver(function () { D.querySelectorAll('a.pcard').forEach(rib); }).observe(D.body, { childList: true, subtree: true });
    // size / power pills: show the price after the campaign discount
    D.querySelectorAll('.vopts button[data-p]').forEach(function (b) {
      var sm = b.querySelector('small'), reg = +b.getAttribute('data-p'); if (!sm || !reg) return;
      sm.innerHTML = '<s style="opacity:.6">' + fmt(Math.round(reg * 100)) + '</s> ' + fmt(Math.round(reg * (100 - pct))) ;
    });
    // product page: when the offer ends
    var vat = D.querySelector('.info .vat');
    if (vat && !D.querySelector('.xnote')) { var n = D.createElement('p'); n.className = 'xnote'; n.innerHTML = STAR + 'Joulutarjous voimassa ' + dd + ' asti'; vat.parentNode.insertBefore(n, vat.nextSibling); }
    // it snows outside the sauna window of the hero photo (the phone crop has no window)
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!hero || innerWidth <= 760) return;
    var c = D.createElement('canvas'); c.id = 'xsnow'; c.setAttribute('aria-hidden', 'true'); hero.appendChild(c);
    var x = c.getContext('2d'), W, H, flakes = [], N = 60;
    var pane;
    // window corners in the 2400 × 1602 photo, mapped like object-fit: cover at 50% 60%
    function size() {
      var sc = hero.querySelector('.scene') || hero, w = sc.clientWidth, h = sc.clientHeight, k = Math.max(w / 2400, h / 1602), ox = (w - 2400 * k) / 2, oy = (h - 1602 * k) * .6;
      pane = [[0, 365], [380, 480], [380, 648], [0, 615]].map(function (q) { return [q[0] * k + ox, q[1] * k + oy]; });
      W = c.width = Math.max(1, Math.ceil(pane[1][0])); H = c.height = Math.max(1, Math.ceil(pane[2][1]));
    }
    size(); addEventListener('resize', size);
    for (var i = 0; i < N; i++) flakes.push({ x: Math.random() * W, y: Math.random() * H, r: .8 + Math.random() * 1.7, v: .25 + Math.random() * .6, w: Math.random() * 6.28 });
    function frame() {
      if (!D.hidden) {
        x.clearRect(0, 0, W, H); x.save(); x.beginPath(); pane.forEach(function (q, i) { x[i ? 'lineTo' : 'moveTo'](q[0], q[1]); }); x.clip(); x.fillStyle = 'rgba(255,255,255,.9)';
        flakes.forEach(function (f) { f.y += f.v; f.w += .01; f.x += Math.sin(f.w) * .4; if (f.y > H + 5) { f.y = pane[0][1] - 5; f.x = Math.random() * W; } x.beginPath(); x.arc(f.x, f.y, f.r, 0, 6.28); x.fill(); }); x.restore();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* ---------- trust: payment marks, guarantees and contact on product, cart and footer ---------- */
  function pmImg(f, alt, w) { return '<img class="pm" src="/img/pay/' + f + '.svg" alt="' + alt + '" width="' + (w || 41) + '" height="26" loading="lazy">'; }
  var PAYMARK = {
    card: pmImg('visa', 'Visa') + pmImg('mastercard', 'Mastercard'),
    klarna: pmImg('klarna', 'Klarna'),
    pay_by_bank: pmImg('verkkopankki', 'Verkkopankki', 83),
    mobilepay: pmImg('mobilepay', 'MobilePay'),
    paypal: pmImg('paypal', 'PayPal'),
    wallets: pmImg('applepay', 'Apple Pay') + pmImg('googlepay', 'Google Pay')
  };
  function payMarks(S) {
    var m = (S && S.methods && S.methods.length) ? S.methods : ['card', 'klarna', 'pay_by_bank'];
    return m.map(function (k) { return PAYMARK[k] || ''; }).join('') + (m.indexOf('card') >= 0 ? PAYMARK.wallets : '');
  }
  var SHIELD = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.3 7.5 9.5 4.3-1.2 7.5-4.9 7.5-9.5V6z"/><path d="m8.8 12.2 2.3 2.3 4.3-4.6"/></svg>';
  var TRUCK = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h11v10H3zM14 9h4l3 3.5V16h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/></svg>';
  var RETURN = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h11a5 5 0 0 1 0 10H8"/><path d="m8 5-4 4 4 4"/></svg>';
  var CHAT = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></svg>';
  var LOCK2 = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  var TRUST_CSS =
    'img.pm{display:block;height:26px;width:auto}i.pm{display:inline-flex;align-items:center;height:26px;padding:0 8px;border-radius:6px;border:1px solid #c4cec8;background:#fff;font:800 11.5px/1 Sofia Sans,system-ui,sans-serif;font-style:normal;color:#003087}' +
    '.pmrow{display:flex;flex-wrap:wrap;gap:6px;align-items:center}' +
    '.tbox{margin:18px 0 0;border:1.5px solid #c4cec8;border-radius:6px;padding:16px 18px;display:grid;gap:12px;background:#fff}' +
    '.tbox .tbh{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px;color:#17201c}.tbox .tbh svg{color:#1f3d31}' +
    '.tgrid{display:grid;grid-template-columns:1fr 1fr;gap:12px 16px;margin-top:2px}.tgrid div{display:flex;gap:10px;align-items:flex-start;font-size:13.5px;line-height:1.4;color:#55615b}.tgrid b{display:block;color:#17201c;font-size:14px}.tgrid svg{flex:none;color:#1f3d31;margin-top:1px}' +
    '.tcontact{font-size:13.5px;color:#55615b;border-top:1px solid #d7deda;padding-top:12px}.tcontact a{color:#1f3d31;font-weight:700}' +
    'aside.sum .tbox{background:#fff;margin-top:18px}aside.sum .tgrid{grid-template-columns:1fr}' +
    '.fpay{display:flex;flex-wrap:wrap;gap:14px 24px;align-items:center;justify-content:space-between;padding-top:22px;padding-bottom:22px;border-top:1px solid rgba(255,255,255,.12)}' +
    '.fpay .ft{display:flex;align-items:center;gap:8px;color:rgba(255,255,255,.78);font-size:13.5px}' +
    '.fbot #sk-cookie-link{margin:0!important}.fpay+.fbot{border-top:1px solid rgba(255,255,255,.12)}' +
    '@media(max-width:600px){.tgrid{grid-template-columns:1fr}}';
  function trustGrid(installed) {
    return '<div class="tgrid">' +
      '<div>' + TRUCK + '<span><b>Ilmainen toimitus</b>' + (installed ? 'Toimitus ja asennus Manner-Suomeen' : 'Manner-Suomeen, 2–5 arkipäivää') + '</span></div>' +
      '<div>' + RETURN + '<span><b>14 vrk palautusoikeus</b>Rahat takaisin 14 päivässä</span></div>' +
      '<div>' + SHIELD + '<span><b>' + (installed ? '10 vuoden takuu' : 'Turvallinen ostos') + '</b>' + (installed ? 'Saunakeskuksen oma takuu' : 'Kuluttajansuojalain mukaiset oikeudet') + '</span></div>' +
      '<div>' + CHAT + '<span><b>Suomalainen asiakaspalvelu</b>Ma–pe 9–17, vastaus 24 h</span></div></div>';
  }
  /* company details from the admin panel (Settings › Business details): footer, contact page, checkout */
  function bizUI(b) {
    if (!b) return;
    var parts = [b.legal, b.ytunnus ? 'Y-tunnus ' + b.ytunnus : '', b.phone ? 'puh. ' + b.phone : ''].filter(Boolean);
    var fb = D.querySelector('footer.foot .fbot');
    if (fb && parts.length && !D.querySelector('.fbiz')) {
      var sp = D.createElement('span'); sp.className = 'fbiz'; sp.textContent = parts.join(' · ');
      fb.insertBefore(sp, fb.firstChild.nextSibling);
    }
    var cp = D.querySelector('main.cpage ul');
    if (cp && !cp.querySelector('.cbiz')) {
      var rows = [];
      if (b.phone) rows.push(['Puhelin', '<a href="tel:' + esc(b.phone.replace(/[^0-9+]/g, '')) + '">' + esc(b.phone) + '</a>']);
      if (b.legal) rows.push(['Yritys', esc(b.legal)]);
      if (b.ytunnus) rows.push(['Y-tunnus', esc(b.ytunnus)]);
      rows.reverse().forEach(function (r) { var li = D.createElement('li'); li.className = 'cbiz'; li.innerHTML = r[0] + ': ' + r[1]; cp.insertBefore(li, cp.firstChild); });
    }
    if (b.legal || b.ytunnus) D.querySelectorAll('.tbox').forEach(function (tb) {
      if (tb.querySelector('.tbiz')) return;
      var p = D.createElement('p'); p.className = 'tbiz'; p.style.cssText = 'margin:10px 0 0;font-size:12.5px;color:#6a6f6c';
      p.textContent = 'Myyjä: ' + [b.legal, b.ytunnus ? 'Y-tunnus ' + b.ytunnus : '', b.address].filter(Boolean).join(', ');
      tb.appendChild(p);
    });
  }
  function trustUI(S) {
    var st = D.createElement('style'); st.textContent = TRUST_CSS; D.head.appendChild(st);
    var marks = payMarks(S);
    // product page: payment + guarantees under the buy button
    var ask = buy && D.querySelector('.info .ask');
    if (ask && !D.querySelector('.tbox')) {
      var installed = !!D.querySelector('.svp');
      var b = D.createElement('div'); b.className = 'tbox';
      b.innerHTML = '<div class="tbh">' + LOCK2 + 'Turvallinen maksu</div><div class="pmrow">' + marks + '</div>' + (installed ? '' : trustGrid(false)) +
        '<div class="tcontact">Kysyttävää ennen ostoa? <a href="mailto:support@saunakeskus.com">support@saunakeskus.com</a> · Mittatie 23, Vantaa</div>';
      ask.parentNode.insertBefore(b, ask.nextSibling);
    }
    // basket / checkout: why buy here, next to the order summary
    var sum = D.querySelector('aside.sum');
    if (sum && !sum.querySelector('.tbox')) {
      var big = cart().some(function (x) { return x.p >= 1000; });
      var t = D.createElement('div'); t.className = 'tbox';
      t.innerHTML = '<div class="tbh">' + LOCK2 + 'Turvallinen maksu</div><div class="pmrow">' + marks + '</div>' + trustGrid(big) +
        '<div class="tcontact">Saunakeskus · Mittatie 23, 01260 Vantaa<br><a href="mailto:support@saunakeskus.com">support@saunakeskus.com</a> · Ma–pe 9–17</div>';
      sum.appendChild(t);
    }
    // footer: accepted payment methods
    var foot = D.querySelector('footer.foot'), fbot = foot && foot.querySelector('.fbot');
    if (fbot && !D.querySelector('.fpay')) {
      var fp = D.createElement('div'); fp.className = 'in fpay';
      fp.innerHTML = '<span class="ft">' + LOCK2 + 'Turvallinen maksaminen SSL-suojatulla yhteydellä</span><div class="pmrow">' + marks + '</div>';
      foot.insertBefore(fp, fbot);
    }
    var ck = D.getElementById('sk-cookie-link'); if (ck && fbot && ck.parentNode !== fbot) fbot.appendChild(ck);
  }

  /* ---------- product page: live price / stock for the chosen variant ---------- */
  function productPrice(S) {
    var sku = (buy.getAttribute('data-s') || '').split('~')[0], crumbs = D.querySelectorAll('.crumbs a'), dept = crumbs[1] ? crumbs[1].textContent : '';
    if (!buy.getAttribute('data-c')) buy.setAttribute('data-c', buy.getAttribute('data-p'));
    var cat = Math.round(parseFloat(buy.getAttribute('data-c')) * 100), from = buy.getAttribute('data-f') === '1';
    var pr = S ? priceFor(S, sku, cat, dept) : { reg: cat, pay: cat, pct: 0 }, pe = D.querySelector('.info .price');
    if (pe) pe.innerHTML = (S && priceHtml(S, pr, from)) || ((from ? '<span class="from">alkaen</span> ' : '') + fmt(pr.pay));
    buy.setAttribute('data-p', (pr.pay / 100).toFixed(2));
    if (!S) return;
    var st = S.stock[sku], av = D.querySelector('.info .av');
    if (av && st !== undefined && av.getAttribute('data-ins')) {
      av.className = st > 0 ? 'av ok' : 'av no';
      av.textContent = st > 0 ? '● Saatavilla – toimitus- ja asennusaika sovitaan kanssasi' : '● Tilaustuote – toimitus- ja asennusaika sovitaan kanssasi';
    } else if (av && st !== undefined) {
      if (st <= 0) { av.className = 'av no'; av.textContent = '● Tilapäisesti loppu – voit silti tilata, ilmoitamme toimitusajan'; }
      else if (!S.auto_restock && S.low > 0 && st <= S.low) { av.className = 'av ok'; av.textContent = '● Vain ' + st + ' jäljellä varastossa'; }
      else { av.className = 'av ok'; av.textContent = '● Varastossa – lähetetään 1–2 arkipäivässä'; }
    }
    var ld = D.querySelector('script[type="application/ld+json"]');
    if (ld) try { var j = JSON.parse(ld.textContent); j.sku = sku; j.offers.price = (pr.pay / 100).toFixed(2); if (st !== undefined) j.offers.availability = st > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock'; ld.textContent = JSON.stringify(j); } catch (e) {}
    if (window.SK_CZSUM) window.SK_CZSUM();
  }
  /* size / power picker */
  (function () {
    var box = D.querySelector('.vsel'); if (!box || !buy) return;
    var btns = box.querySelectorAll('.vopts button'), lab = box.querySelector('.vl b'), base = buy.getAttribute('data-base') || buy.getAttribute('data-n');
    function pick(b, push) {
      Array.prototype.forEach.call(btns, function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on ? 'true' : 'false'); });
      if (lab) lab.textContent = b.getAttribute('data-o');
      buy.setAttribute('data-s', b.getAttribute('data-s')); buy.setAttribute('data-c', b.getAttribute('data-p')); buy.setAttribute('data-p', b.getAttribute('data-p'));
      buy.setAttribute('data-n', base + ' – ' + b.getAttribute('data-o'));
      var sk = D.querySelector('.spec td.sku, [data-sku-cell]'); if (sk) sk.textContent = b.getAttribute('data-s');
      productPrice(window.SK_LIVE || null);
      if (push) try { var u = new URL(location.href); if (b === btns[0]) u.searchParams.delete('v'); else u.searchParams.set('v', b.getAttribute('data-s')); history.replaceState(null, '', u); } catch (e) {}
    }
    Array.prototype.forEach.call(btns, function (b) { b.addEventListener('click', function () { pick(b, true); }); });
    var want = new URLSearchParams(location.search).get('v');
    if (want) Array.prototype.forEach.call(btns, function (b) { if (b.getAttribute('data-s') === want) pick(b, false); });
  })();

  /* configurator: models and extras (supplier customizations); the cart key carries the choices, the server re-prices them */
  (function () {
    var box = D.querySelector('.cfg'); if (!box || !buy) return;
    var sku = buy.getAttribute('data-s'), base = buy.getAttribute('data-base') || buy.getAttribute('data-n'), baseP = parseFloat(buy.getAttribute('data-p'));
    var groups = box.querySelectorAll('.cg');
    function update() {
      var chosen = {}, code = [], labels = [], extra = 0, typed = null;
      box._missing = null;
      Array.prototype.forEach.call(groups, function (g) {
        var id = +g.getAttribute('data-g'), cond = g.getAttribute('data-if'), vis = true;
        if (cond) try { vis = JSON.parse(cond).every(function (c) { return (chosen[c[0]] || []).some(function (i) { return c[1].indexOf(i) >= 0; }); }); } catch (e) {}
        g.hidden = !vis; chosen[id] = [];
        if (!vis) return;
        // a heater type only opens the model list below it: until a model is chosen no heater is included
        if (g.hasAttribute('data-model')) { if (!g.querySelector('input:checked')) box._missing = box._missing || g; else if (typed) labels = labels.filter(function (x) { return x !== typed; }); }
        g.querySelectorAll('input[type=radio]:checked, input[type=checkbox]:checked').forEach(function (inp) {
          if (!inp.value) return;
          var oid = +inp.value, qi = g.querySelector('input[data-q="' + oid + '"]'), qn = qi ? Math.max(1, Math.min(20, parseInt(qi.value, 10) || 1)) : 1;
          chosen[id].push(oid); extra += (+inp.getAttribute('data-d') || 0) * qn;
          code.push(id + '.' + oid + (qn > 1 ? 'x' + qn : ''));
          var l = inp.parentNode.querySelector('.cl'); if (l && (!/^Ilman /.test(l.textContent) || g.hasAttribute('data-type'))) { labels.push(l.textContent + (qn > 1 ? ' ×' + qn : '')); if (g.hasAttribute('data-type')) typed = l.textContent; }
        });
      });
      buy.setAttribute('data-s', code.length ? sku + '~' + code.join('_') : sku);
      buy.setAttribute('data-c', (baseP + extra).toFixed(2)); buy.setAttribute('data-p', (baseP + extra).toFixed(2));
      buy.setAttribute('data-n', labels.length ? base + ' – ' + labels.join(', ') : base);
      productPrice(window.SK_LIVE || null);
      return labels;
    }
    // "your configuration" summary: base, each extra, animated total and the sale saving
    var sb = box.querySelector('.csumbox'), shown = null, raf = 0;
    function sum() {
      if (!sb) return;
      var ul = sb.querySelector('ul'), tb = sb.querySelector('.st b'), sv = sb.querySelector('.csave'), rows = ['<li><span>' + esc(base) + '</span><span>' + fmt(Math.round(baseP * 100)) + '</span></li>'];
      Array.prototype.forEach.call(groups, function (g) {
        if (g.hidden) return;
        if (g === box._missing) { rows.push('<li class="miss"><span>Kiuasmalli</span><span>valitse</span></li>'); return; }
        g.querySelectorAll('input:checked').forEach(function (inp) {
          if (!inp.value) return;
          if (g.hasAttribute('data-type') && !/^Ilman /.test(inp.parentNode.querySelector('.cl').textContent)) return;
          var lab = inp.parentNode, qi = lab.querySelector('.cq'), q = qi ? Math.max(1, parseInt(qi.value, 10) || 1) : 1, cd = lab.querySelector('.cd');
          rows.push('<li><span>' + esc(lab.querySelector('.cl').textContent) + (q > 1 ? ' ×' + q : '') + '</span><span>' + (cd && cd.textContent ? esc(cd.textContent) : '') + '</span></li>');
        });
      });
      var html = rows.join(''); if (ul.innerHTML !== html) ul.innerHTML = html;
      var pay = Math.round(parseFloat(buy.getAttribute('data-p')) * 100), reg = Math.round(parseFloat(buy.getAttribute('data-c')) * 100), S = window.SK_LIVE;
      sv.textContent = reg > pay && S && S.sale ? '★ ' + S.sale.name + ': säästät ' + fmt(reg - pay) : '';
      var from = shown === null ? pay : shown, t0 = 0, reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      cancelAnimationFrame(raf);
      if (reduce || from === pay) { shown = pay; tb.textContent = fmt(pay); return; }
      (function step(t) { t0 = t0 || t; var k = Math.min(1, (t - t0) / 600), e = 1 - Math.pow(1 - k, 3); shown = Math.round(from + (pay - from) * e); tb.textContent = fmt(shown); if (k < 1) raf = requestAnimationFrame(step); })(performance.now());
    }
    window.SK_CZSUM = sum;
    var cb = sb && sb.querySelector('.cbuy'); if (cb) cb.addEventListener('click', function () { buy.click(); });
    // the basket never gets a sauna whose heater type is chosen but the model is not
    D.addEventListener('click', function (e) {
      var g = box._missing; if (!g || !e.target.closest || !e.target.closest('#buy, .cbuy')) return;
      e.preventDefault(); e.stopPropagation();
      if (!g.querySelector('.cneed')) { var m = D.createElement('p'); m.className = 'cneed'; m.setAttribute('role', 'alert'); m.textContent = 'Valitse kiuasmalli tai vaihda kohtaan ”Ilman kiuasta”.'; g.querySelector('legend').after(m); }
      g.scrollIntoView({ block: 'center', behavior: 'smooth' }); g.querySelector('input').focus({ preventScroll: true });
    }, true);
    function changed() { box.querySelectorAll('.cneed').forEach(function (x) { x.remove(); }); update(); var pe = D.querySelector('.info .price'); if (pe) { pe.classList.remove('bump'); void pe.offsetWidth; pe.classList.add('bump'); } }
    box.addEventListener('change', changed); box.addEventListener('input', function (e) { if (e.target.classList.contains('cq')) changed(); });
    // a hidden group's radios go back to their default so a later re-show starts clean
    update();
  })();

  /* ---------- cart page: pay on our own page (Stripe Payment Element), hosted Stripe page as fallback, plain order form otherwise ---------- */
  var CO_CSS = '.co-steps{display:flex;gap:8px;list-style:none;padding:0;margin:0 0 6px;counter-reset:s;font-size:13.5px;font-weight:600;color:var(--muted,#55615b)}' +
    '.co-steps li{display:flex;align-items:center;gap:8px;flex:1;padding:10px 0;border-top:3px solid var(--line,#c4cec8)}' +
    '.co-steps li i{font-style:normal;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;background:var(--sand,#f4f1ec);font-size:12px}' +
    '.co-steps li.on{color:var(--ink,#17201c);border-color:var(--green,#1f3d31)}.co-steps li.on i{background:var(--green,#1f3d31);color:#fff}' +
    '.co-steps li.done{color:var(--green,#1f3d31);border-color:var(--green,#1f3d31)}.co-steps li.done i{background:#dfe8e2;color:var(--green,#1f3d31)}' +
    '.co-pay{display:grid;gap:18px;margin-top:20px}.co-pay[hidden]{display:none}' +
    '.co-card{border:1.5px solid var(--line,#c4cec8);border-radius:6px;padding:18px 20px;background:#fff}' +
    '.co-card h3{margin:0 0 4px;font-size:15px;display:flex;justify-content:space-between;align-items:center}.co-card h3 button{border:0;background:none;color:var(--green,#1f3d31);font:600 13.5px Sofia Sans,sans-serif;text-decoration:underline;cursor:pointer;padding:0}' +
    '.co-card p{margin:0;color:var(--muted,#55615b);font-size:14.5px;line-height:1.5}' +
    '.co-methods{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 0}.co-methods span{font-size:12px;font-weight:700;padding:5px 10px;border-radius:999px;background:var(--sand,#f4f1ec);color:var(--ink,#17201c)}' +
    '#co-element{min-height:120px}.co-load{display:flex;align-items:center;gap:10px;color:var(--muted,#55615b);font-size:14px;padding:30px 0}' +
    '.co-load:before{content:"";width:18px;height:18px;border-radius:50%;border:2.5px solid var(--line,#c4cec8);border-top-color:var(--green,#1f3d31);animation:cospin .8s linear infinite}@keyframes cospin{to{transform:rotate(1turn)}}' +
    '.co-err{background:#fdf0ea;color:#9a3f1c;border-radius:6px;padding:12px 14px;font-size:14px}.co-err[hidden]{display:none}' +
    '.co-paybtn{width:100%;min-height:56px;font-size:16.5px;display:flex;align-items:center;justify-content:center;gap:9px}.co-pay [data-pay]:before{content:"";width:16px;height:16px;flex:none;background:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27white%27 stroke-width=%272.4%27 stroke-linecap=%27round%27%3E%3Crect x=%274%27 y=%2711%27 width=%2716%27 height=%2710%27 rx=%272%27/%3E%3Cpath d=%27M8 11V7a4 4 0 0 1 8 0v4%27/%3E%3C/svg%3E") center/contain no-repeat}.co-paybtn[disabled]{opacity:.55;cursor:default}' +
    '.co-trust{display:flex;flex-wrap:wrap;gap:8px 18px;justify-content:center;color:var(--muted,#55615b);font-size:13px}.co-trust span{display:flex;align-items:center;gap:6px}' +
    '.co-trust svg{color:var(--green,#1f3d31)}.sum.co-lock .ci .q button{display:none}';
  var LOCK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  var TICK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  var COUNTRIES = {FI:'Suomi',SE:'Ruotsi',NO:'Norja',DK:'Tanska',EE:'Viro',LV:'Latvia',LT:'Liettua',DE:'Saksa',PL:'Puola',NL:'Alankomaat',BE:'Belgia',LU:'Luxemburg',FR:'Ranska',AT:'Itävalta',CH:'Sveitsi',LI:'Liechtenstein',CZ:'Tšekki',SK:'Slovakia',HU:'Unkari',SI:'Slovenia',HR:'Kroatia',IT:'Italia',ES:'Espanja',PT:'Portugali',IE:'Irlanti',GB:'Iso-Britannia',IS:'Islanti',GR:'Kreikka',CY:'Kypros',MT:'Malta',RO:'Romania',BG:'Bulgaria'};
  var METHOD_NAMES = { card: 'Kortti', mobilepay: 'MobilePay', klarna: 'Klarna', pay_by_bank: 'Verkkopankki', paypal: 'PayPal', apple_pay: 'Apple Pay', google_pay: 'Google Pay' };
  function loadScript(src) {
    return new Promise(function (ok, no) {
      var e = D.querySelector('script[src="' + src + '"]'); if (e && window.Stripe) return ok();
      var s = D.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('Maksupalvelu ei latautunut. Tarkista verkkoyhteys.')); }; D.head.appendChild(s);
    });
  }
  function checkoutPage(S) {
    var f = D.querySelector('form[name="tilaus"]'); if (!f) return;
    var hv = f.querySelector('input[name="vid"]'), hs = f.querySelector('input[name="source"]');
    if (hv) hv.value = vid; if (hs) hs.value = source();
    var btn = f.querySelector('button[type="submit"], button:not([type]), input[type="submit"]');
    var intro = D.querySelector('.ptitle p');
    // delivery country (Finland first; same delivery price everywhere in Europe)
    var pc = f.querySelector('input[name="postinumero"]');
    var cs = f.querySelector('select[name="maa"]');
    if (pc && cs) {
      cs.addEventListener('change', function () { var fi = cs.value === 'FI'; if (fi) { pc.setAttribute('pattern', '[0-9]{5}'); pc.setAttribute('inputmode', 'numeric'); } else { pc.removeAttribute('pattern'); pc.removeAttribute('inputmode'); } });
    }
    if (!S.pay) {
      if (intro) intro.textContent = 'Tarkista tuotteet ja täytä toimitustiedot. Vahvistamme tilauksen ja maksutavan sähköpostitse arkisin 24 tunnin kuluessa – mitään ei veloiteta ennen vahvistusta.';
      f.addEventListener('submit', function () { send(cartBody('co')); });
      return;
    }
    if (intro) intro.textContent = 'Tarkista tuotteet, anna toimitustiedot ja maksa turvallisesti. Toimitus Manner-Suomeen 0,00 € – tilausvahvistus tulee heti sähköpostiisi.';
    var st = D.createElement('style'); st.textContent = CO_CSS; D.head.appendChild(st);
    var mp = f.querySelector('select[name="maksutapa"]'); if (mp) { mp.closest('label').style.display = 'none'; mp.disabled = true; }
    var notes = f.querySelector('textarea[name="lisatiedot"]'); if (notes) notes.placeholder = 'Esim. toimitusohjeet tai toivottu asennusaika';
    var label = S.embedded ? 'Jatka maksamaan' : 'Siirry maksamaan';
    if (btn) { btn.textContent = label; btn.classList.add('co-paybtn'); }
    if (S.methods && S.methods.length && btn) {
      var ms = D.createElement('div'); ms.className = 'co-methods';
      ms.className = 'pmrow'; ms.innerHTML = payMarks(S);
      btn.parentNode.insertBefore(ms, btn);
    }
    if (S.remind) {
      var l = D.createElement('label'); l.className = 'chk';
      l.innerHTML = '<input type="checkbox" name="muistutus"> <span>Lähetä minulle muistutus sähköpostiin, jos tilaus jää kesken</span>';
      if (btn) btn.parentNode.insertBefore(l, btn); else f.appendChild(l);
    }
    // steps bar
    var steps = D.createElement('ol'); steps.className = 'co-steps';
    steps.innerHTML = '<li class="on"><i>1</i>Toimitustiedot</li><li><i>2</i>Maksu</li><li><i>3</i>Vahvistus</li>';
    f.parentNode.insertBefore(steps, f);
    function step(n) { Array.prototype.forEach.call(steps.children, function (li, i) { li.className = i + 1 < n ? 'done' : i + 1 === n ? 'on' : ''; if (i + 1 < n) li.querySelector('i').innerHTML = TICK; else li.querySelector('i').textContent = i + 1; }); }
    // payment step (filled when the shopper continues)
    var pay = D.createElement('div'); pay.className = 'co-pay'; pay.hidden = true;
    pay.innerHTML = '<div class="co-card"><h3>Toimitusosoite <button type="button" data-edit>Muokkaa</button></h3><p data-addr></p></div>' +
      '<div class="co-card"><h3 style="margin-bottom:12px">Maksutapa</h3><div id="co-element"><div class="co-load">Ladataan maksutapoja…</div></div></div>' +
      '<div class="co-err" role="alert" hidden></div>' +
      '<button type="button" class="btn pri co-paybtn" data-pay disabled>Maksa</button>' +
      '<div class="co-trust"><span>' + LOCK + 'Suojattu SSL-yhteys</span><span>' + TICK + 'Maksut käsittelee Stripe</span><span>' + TICK + '14 päivän palautusoikeus</span></div>' +
      '<p class="small-note" style="text-align:center;margin:0">Painamalla Maksa hyväksyt tilauksen ja <a href="toimitus-ja-palautusehdot.html">toimitusehdot</a>. Korttitietosi eivät tallennu Saunakeskukselle.</p>';
    f.parentNode.insertBefore(pay, f.nextSibling);
    var errBox = pay.querySelector('.co-err'), payBtn = pay.querySelector('[data-pay]'), sum = D.querySelector('aside.sum');
    function showErr(m) { errBox.textContent = m; errBox.hidden = !m; }
    function back() { pay.hidden = true; f.style.display = ''; step(1); if (sum) sum.classList.remove('co-lock'); if (btn) { btn.disabled = false; btn.textContent = label; } scrollTo({ top: 0, behavior: 'smooth' }); }
    pay.querySelector('[data-edit]').addEventListener('click', back);
    var busy = false;
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy || !f.reportValidity()) return;
      var fd = new FormData(f), items = cart().map(function (x) { return { sku: x.s, qty: x.q }; });
      if (!items.length) return;
      busy = true; if (btn) { btn.disabled = true; btn.textContent = 'Hetki…'; }
      send(cartBody('co'));
      var contact = {}; ['etunimi', 'sukunimi', 'puhelin', 'osoite', 'postinumero', 'kaupunki', 'maa'].forEach(function (k) { contact[k] = String(fd.get(k) || '').trim(); });
      fetch('/api/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: S.embedded ? 'elements' : 'hosted', items: items, email: fd.get('sahkoposti'), contact: contact,
        vid: vid, source: source(), remind: !!fd.get('muistutus'), notes: fd.get('lisatiedot') || '' }) })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (j.url) { location.href = j.url; return; }
          if (!j.clientSecret) throw new Error(j.error || 'Maksun aloitus epäonnistui. Yritä uudelleen.');
          f.style.display = 'none'; pay.hidden = false; step(2); if (sum) sum.classList.add('co-lock'); showErr('');
          pay.querySelector('[data-addr]').innerHTML = esc(contact.etunimi + ' ' + contact.sukunimi) + '<br>' + esc(contact.osoite) + '<br>' + esc(contact.postinumero + ' ' + contact.kaupunki) + (contact.maa && contact.maa !== 'FI' ? '<br>' + esc(COUNTRIES[contact.maa] || contact.maa) : '') + '<br>' + esc(fd.get('sahkoposti')) + ' · ' + esc(contact.puhelin);
          scrollTo({ top: 0, behavior: 'smooth' });
          j.email = String(fd.get('sahkoposti') || ''); j.name = contact.etunimi + ' ' + contact.sukunimi; j.line1 = contact.osoite; j.postal = contact.postinumero; j.city = contact.kaupunki; j.country = COUNTRIES[contact.maa] ? contact.maa : 'FI';
          return mountPayment(j);
        })
        .catch(function (err) { back(); alert(err.message); })
        .then(function () { busy = false; });
    });
    var cur = null;
    function mountPayment(j) {
      var host = pay.querySelector('#co-element'); host.innerHTML = '<div class="co-load">Ladataan maksutapoja…</div>';
      payBtn.disabled = true; payBtn.textContent = 'Maksa ' + fmt(j.total);
      var token = cur = {};
      return loadScript('https://js.stripe.com/endive/stripe.js').then(function () {
        if (token !== cur) return;
        var stripe = Stripe(j.pk, { locale: 'fi' });
        var opts = { clientSecret: j.clientSecret, elementsOptions: { fonts: [{ cssSrc: 'https://fonts.googleapis.com/css2?family=Sofia+Sans:wght@400..800&display=swap' }], appearance: {
          theme: 'flat', labels: 'above',
          variables: { colorPrimary: '#1f3d31', colorText: '#17201c', colorTextSecondary: '#55615b', colorTextPlaceholder: '#9aa09c', colorDanger: '#b4471f', colorBackground: '#ffffff',
            fontFamily: '"Sofia Sans", system-ui, sans-serif', fontSizeBase: '16px', fontWeightNormal: '500', borderRadius: '6px', spacingUnit: '4px', gridRowSpacing: '14px', focusBoxShadow: 'none', focusOutline: 'none' },
          rules: { '.Input': { border: '1.5px solid #c4cec8', boxShadow: 'none', padding: '14px 15px', backgroundColor: '#fff' }, '.Input:focus': { borderColor: '#1f3d31' }, '.Input--invalid': { borderColor: '#b4471f' },
            '.Label': { fontWeight: '700', fontSize: '14px', color: '#17201c', marginBottom: '6px' },
            '.AccordionItem': { border: '1.5px solid #c4cec8', boxShadow: 'none', borderRadius: '6px', padding: '16px 18px', backgroundColor: '#fff' },
            '.AccordionItem--selected': { borderColor: '#1f3d31', backgroundColor: '#f6f9f7' }, '.AccordionItemHeader': { fontWeight: '700' },
            '.RadioIconOuter--checked': { stroke: '#1f3d31' }, '.RadioIconInner--checked': { fill: '#1f3d31' } } } } };
        var init = stripe.initCheckoutElementsSdk || stripe.initCheckout;
        return Promise.resolve(init.call(stripe, opts)).then(function (checkout) {
          if (token !== cur) return;
          host.innerHTML = '';
          var pe = checkout.createPaymentElement({ layout: { type: 'accordion', defaultCollapsed: false, radios: 'always', spacedAccordionItems: true },
            // name, email and address are already typed on our form (we pass them on before confirm); phone stays 'auto' so Stripe asks
            // for it only if a method needs it. Since API endive, all four on 'never' is refused at confirm.
            fields: { billingDetails: { name: 'never', email: 'never', phone: 'auto', address: 'never' } }, wallets: { link: 'never' } });
          pe.mount(host);
          var actionsP = checkout.loadActions ? checkout.loadActions().then(function (r) { if (r.type !== 'success') throw new Error((r.error && r.error.message) || 'Maksu ei ole käytettävissä.'); return r.actions; }) : Promise.resolve(checkout);
          // Stripe requires the page to show the session's own total (total.total.amount) before confirm
          var payLabel = 'Maksa ' + fmt(j.total);
          function showTotal(s) { var t = s && s.total && s.total.total; if (t && t.amount) { payLabel = 'Maksa ' + t.amount; if (!busyPay) payBtn.textContent = payLabel; } }
          var busyPay = false;
          actionsP.then(function (a) { if (a.getSession) showTotal(a.getSession()); }).catch(function (e) { showErr(e.message); });
          if (checkout.on) checkout.on('change', function (s) { showTotal(s); if (s && s.canConfirm !== undefined && !busyPay) payBtn.disabled = !s.canConfirm; });
          pe.on && pe.on('ready', function () { payBtn.disabled = false; });
          payBtn.onclick = function () {
            busyPay = true; payBtn.disabled = true; showErr(''); payBtn.textContent = 'Käsitellään maksua…';
            var bill = { name: j.name, address: { country: j.country || 'FI', line1: j.line1, postal_code: j.postal, city: j.city } };
            // set the billing address first (also right when Stripe Tax is on), then confirm; email comes from the session itself
            actionsP.then(function (a) {
              if (!a.updateBillingAddress) return a.confirm({ billingAddress: bill });
              return Promise.resolve(a.updateBillingAddress(bill)).then(function (r) {
                if (r && r.type === 'error') throw new Error(r.error && r.error.message || 'Osoitetta ei voitu tallentaa.');
                return a.confirm();
              });
            }).then(function (res) {
              if (res && res.type === 'error') throw new Error(res.error && res.error.message || 'Maksu epäonnistui.');
              step(3);
            }).catch(function (e) { busyPay = false; showErr(e.message || 'Maksu epäonnistui. Kokeile toista maksutapaa.'); payBtn.disabled = false; payBtn.textContent = payLabel; });
          };
        });
      }).catch(function (e) {
        showErr((e && e.message ? e.message + ' ' : '') + 'Voit maksaa myös Stripen maksusivulla.');
        payBtn.disabled = false; payBtn.textContent = 'Siirry Stripen maksusivulle';
        payBtn.onclick = function () { S.embedded = false; back(); f.requestSubmit ? f.requestSubmit() : f.submit(); };
      });
    }
  }

  /* ---------- basket link from a reminder email (/cart?r=token) ---------- */
  (function () {
    var t = new URLSearchParams(location.search).get('r'); if (!t || !D.querySelector('form[name="tilaus"]')) return;
    fetch('/api/cart-restore?r=' + encodeURIComponent(t)).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.items || !j.items.length || !window.SK) return;
      window.SK.put(j.items.map(function (i) { return { h: i.handle, n: i.name, p: i.price_cents / 100, f: !!i.from, s: i.sku, q: i.qty }; }));
      history.replaceState(null, '', location.pathname);
    }).catch(function () {});
  })();

  /* ---------- order confirmation page after Stripe ---------- */
  (function () {
    var sid = new URLSearchParams(location.search).get('session_id'); if (!sid) return;
    var tries = 0;
    (function poll() {
      fetch('/api/order?session_id=' + encodeURIComponent(sid)).then(function (r) { return r.json(); }).then(function (j) {
        if (j.pending && tries++ < 10) return setTimeout(poll, 2000);
        if (!j.number) return;
        if (window.SK) window.SK.put([]); set('sk_cart', '[]');
        var h = D.querySelector('main h1, h1');
        if (h) { var p = D.createElement('p'); p.style.cssText = 'font-size:18px;margin:12px 0'; p.innerHTML = 'Tilausnumero: <b>' + esc(j.number) + '</b>'; h.parentNode.insertBefore(p, h.nextSibling); }
        adsConversion(j);
      }).catch(function () {});
    })();
  })();
  /* ---------- Google Ads: Consent Mode v2, cookie banner, purchase conversion (only when an Ads id is set) ---------- */
  var pendingConv = null;
  function adsConversion(j) {
    if (!j.livemode || get('sk_conv_' + j.number)) return;
    var S = window.SK_LIVE;
    if (!S || !window.gtag) { pendingConv = j; return; }
    if (!S.ads) return;
    set('sk_conv_' + j.number, '1');
    if (get('sk_consent') === 'yes' && j.email_sha256) gtag('set', 'user_data', { sha256_email_address: j.email_sha256 });
    gtag('event', 'conversion', { send_to: S.ads, value: j.total, currency: j.currency, transaction_id: j.number });
  }
  function consent(yes) {
    set('sk_consent', yes ? 'yes' : 'no');
    var v = yes ? 'granted' : 'denied';
    window.gtag && gtag('consent', 'update', { ad_storage: v, ad_user_data: v, ad_personalization: v, analytics_storage: v });
    var b = D.getElementById('sk-cookie'); if (b) b.remove();
  }
  function cookieBanner() {
    if (D.getElementById('sk-cookie')) return;
    var b = D.createElement('div'); b.id = 'sk-cookie'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', 'Evästeet');
    b.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;z-index:9999;max-width:380px;margin:0;background:#fff;color:#1d2620;border-radius:6px;box-shadow:0 10px 40px rgba(0,0,0,.18);padding:16px 18px;font:13.5px/1.5 Sofia Sans,sans-serif';
    b.innerHTML = '<b style="font-size:16px">Evästeet</b><p style="margin:6px 0 14px">Käytämme välttämättömien evästeiden lisäksi Google Ads -evästeitä mainonnan tehokkuuden mittaamiseen. Voit hyväksyä ne tai jatkaa vain välttämättömillä. <a href="/tietosuojaseloste.html" style="color:#1f3d31">Lue lisää</a></p>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end"><button data-c="no" style="padding:10px 16px;border-radius:6px;border:1px solid #cfd5d0;background:#fff;color:#1d2620;font-weight:600;cursor:pointer">Vain välttämättömät</button>' +
      '<button data-c="yes" style="padding:10px 18px;border-radius:6px;border:0;background:#1f3d31;color:#fff;font-weight:700;cursor:pointer">Hyväksy kaikki</button></div>';
    D.body.appendChild(b);
    b.addEventListener('click', function (e) { var c = e.target.getAttribute && e.target.getAttribute('data-c'); if (c) consent(c === 'yes'); });
  }
  function initAds(S) {
    if (!S.ads || window.gtag) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    var c = get('sk_consent'), g = c === 'yes' ? 'granted' : 'denied';
    gtag('consent', 'default', { ad_storage: g, ad_user_data: g, ad_personalization: g, analytics_storage: g, wait_for_update: 500 });
    gtag('set', 'ads_data_redaction', true);
    gtag('set', 'url_passthrough', true);
    gtag('js', new Date());
    gtag('config', S.ads_id || S.ads.split('/')[0], { allow_enhanced_conversions: true });
    var sc = D.createElement('script'); sc.async = true; sc.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(S.ads_id || S.ads.split('/')[0]); D.head.appendChild(sc);
    if (!c) cookieBanner();
    // footer link to change the choice later
    var fb = D.querySelector('footer.foot .fbot') || D.querySelector('footer.foot');
    if (fb && !D.getElementById('sk-cookie-link')) { var a = D.createElement('a'); a.id = 'sk-cookie-link'; a.href = '#'; a.textContent = 'Evästeasetukset'; a.style.cssText = 'display:inline-block;margin:10px 0;color:inherit;opacity:.75;font-size:13px';
      a.addEventListener('click', function (e) { e.preventDefault(); cookieBanner(); }); fb.appendChild(a); }
    if (pendingConv) { var j = pendingConv; pendingConv = null; adsConversion(j); }
  }

  /* ---------- newsletter box in the footer ---------- */
  (function () {
    var foot = D.querySelector('footer.foot .fcols'); if (!foot || D.getElementById('sk-news')) return;
    var w = D.createElement('div'); w.id = 'sk-news';
    w.style.cssText = 'grid-column:1/-1;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;border-top:1px solid rgba(255,255,255,.15);padding-top:22px;margin-top:8px';
    w.innerHTML = '<div><b style="font-size:17px">Tilaa uutiskirje</b><div style="opacity:.75;font-size:14px">Uutuudet, kampanjat ja saunavinkit ensimmäisenä.</div></div>' +
      '<form style="display:flex;gap:8px;flex-wrap:wrap"><input type="email" required placeholder="Sähköpostiosoite" aria-label="Sähköpostiosoite" style="padding:11px 14px;border-radius:6px;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.08);color:inherit;min-width:240px">' +
      '<button style="padding:11px 18px;border-radius:6px;border:0;background:#c43f18;color:#fff;font-weight:700;cursor:pointer">Tilaa</button></form>';
    foot.appendChild(w);
    var fm = w.querySelector('form');
    fm.addEventListener('submit', function (e) {
      e.preventDefault(); var b = fm.querySelector('button'), i = fm.querySelector('input'); b.disabled = true;
      fetch('/api/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: i.value, source: 'footer' }) })
        .then(function (r) { return r.json(); }).then(function (j) { fm.innerHTML = '<b>' + (j.ok ? 'Kiitos! Olet nyt tilaajamme.' : esc(j.error || 'Virhe')) + '</b>'; })
        .catch(function () { b.disabled = false; });
    });
  })();
})();
