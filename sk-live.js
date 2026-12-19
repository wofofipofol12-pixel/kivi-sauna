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
  send({ type: 'pv', path: location.pathname, handle: m ? decodeURIComponent(m[1]) : null, sku: buy ? buy.getAttribute('data-s') : null, ref: ext || null });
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
    var pre = from ? 'alkaen ' : '';
    if (!pr.pct) return null;
    return (S.sale.strike ? '<s style="opacity:.55;font-weight:400;margin-right:6px">' + fmt(pr.reg) + '</s>' : '') + pre + fmt(pr.pay) +
      ' <span style="display:inline-block;background:#d9663a;color:#fff;font-size:.6em;padding:2px 7px;border-radius:20px;vertical-align:middle">' + esc(S.sale.name) + ' −' + pr.pct + ' %</span>';
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var catalog = null;
  function loadCatalog() { return catalog || (catalog = fetch(R + 'products.json').then(function (r) { return r.json(); }).then(function (list) { var o = {}; list.forEach(function (p) { o[p.h] = p; }); return o; }).catch(function () { return {}; })); }

  fetch('/api/stock').then(function (r) { return r.ok ? r.json() : null; }).then(function (S) {
    if (!S) return; window.SK_LIVE = S; initAds(S);
    // product page
    if (buy) {
      var sku = buy.getAttribute('data-s'), crumbs = D.querySelectorAll('.crumbs a'), dept = crumbs[1] ? crumbs[1].textContent : '';
      var cat = Math.round(parseFloat(buy.getAttribute('data-p')) * 100), from = buy.getAttribute('data-f') === '1';
      var pr = priceFor(S, sku, cat, dept), pe = D.querySelector('.info .price');
      if (pe && (pr.pay !== cat || pr.pct)) { var h = priceHtml(S, pr, from); if (h) pe.innerHTML = h; else pe.innerHTML = (from ? '<span class="from">alkaen</span> ' : '') + fmt(pr.pay); }
      buy.setAttribute('data-p', (pr.pay / 100).toFixed(2));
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
      if (ld) try { var j = JSON.parse(ld.textContent); j.offers.price = (pr.pay / 100).toFixed(2); if (st !== undefined) j.offers.availability = st > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock'; ld.textContent = JSON.stringify(j); } catch (e) {}
    }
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
      c.forEach(function (x) { var p = C[x.h]; if (!p) return; var pr = priceFor(S, x.s, Math.round(p.p * 100), p.c), v = +(pr.pay / 100).toFixed(2); if (v !== x.p) { x.p = v; changed = true; } });
      if (changed) window.SK.put(c);
    });
    checkoutPage(S);
  }).catch(function () {});

  /* ---------- cart page: Stripe payment + reminder; plain order form otherwise ---------- */
  function checkoutPage(S) {
    var f = D.querySelector('form[name="tilaus"]'); if (!f) return;
    var hv = f.querySelector('input[name="vid"]'), hs = f.querySelector('input[name="source"]');
    if (hv) hv.value = vid; if (hs) hs.value = source();
    var btn = f.querySelector('button[type="submit"], button:not([type]), input[type="submit"]');
    if (S.pay) {
      var mp = f.querySelector('select[name="maksutapa"]'); if (mp) mp.closest('label').style.display = 'none';
      if (btn) btn.textContent = 'Siirry maksamaan';
      if (S.remind) {
        var l = D.createElement('label'); l.className = 'chk';
        l.innerHTML = '<input type="checkbox" name="muistutus"> <span>Lähetä minulle muistutus sähköpostiin, jos tilaus jää kesken</span>';
        if (btn) btn.parentNode.insertBefore(l, btn); else f.appendChild(l);
      }
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!f.reportValidity()) return;
        var fd = new FormData(f), items = cart().map(function (x) { return { sku: x.s, qty: x.q }; });
        if (!items.length) return;
        if (btn) { btn.disabled = true; btn.textContent = 'Siirrytään maksuun…'; }
        send(cartBody('co'));
        fetch('/api/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: items, email: fd.get('sahkoposti'), vid: vid, source: source(),
          remind: !!fd.get('muistutus'), notes: fd.get('lisatiedot') || '' }) })
          .then(function (r) { return r.json(); }).then(function (j) { if (j.url) location.href = j.url; else throw new Error(j.error || 'Virhe'); })
          .catch(function (err) { if (btn) { btn.disabled = false; btn.textContent = 'Siirry maksamaan'; } alert(err.message); });
      });
    } else {
      f.addEventListener('submit', function () { send(cartBody('co')); });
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
    b.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;z-index:9999;max-width:380px;margin:0;background:#fff;color:#1d2620;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.18);padding:16px 18px;font:13.5px/1.5 Manrope,Helvetica,Arial,sans-serif';
    b.innerHTML = '<b style="font-size:16px">Evästeet</b><p style="margin:6px 0 14px">Käytämme välttämättömien evästeiden lisäksi Google Ads -evästeitä mainonnan tehokkuuden mittaamiseen. Voit hyväksyä ne tai jatkaa vain välttämättömillä. <a href="/tietosuojaseloste.html" style="color:#2e4a3c">Lue lisää</a></p>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end"><button data-c="no" style="padding:10px 16px;border-radius:8px;border:1px solid #cfd5d0;background:#fff;color:#1d2620;font-weight:600;cursor:pointer">Vain välttämättömät</button>' +
      '<button data-c="yes" style="padding:10px 18px;border-radius:8px;border:0;background:#2e4a3c;color:#fff;font-weight:700;cursor:pointer">Hyväksy kaikki</button></div>';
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
    var fb = D.querySelector('footer.foot .fbot, footer.foot');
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
      '<form style="display:flex;gap:8px;flex-wrap:wrap"><input type="email" required placeholder="Sähköpostiosoite" aria-label="Sähköpostiosoite" style="padding:11px 14px;border-radius:8px;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.08);color:inherit;min-width:240px">' +
      '<button style="padding:11px 18px;border-radius:8px;border:0;background:#d9663a;color:#fff;font-weight:700;cursor:pointer">Tilaa</button></form>';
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
