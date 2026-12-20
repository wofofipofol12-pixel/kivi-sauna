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
      c.forEach(function (x) { var p = C[x.h]; if (!p) return; var base = p.p; if (p.v) { var vv = p.v.filter(function (v) { return v[0] === x.s; })[0]; if (!vv) return; base = vv[1]; } var pr = priceFor(S, x.s, Math.round(base * 100), p.c), v = +(pr.pay / 100).toFixed(2); if (v !== x.p) { x.p = v; changed = true; } });
      if (changed) window.SK.put(c);
    });
    checkoutPage(S);
  }).catch(function () {});


  /* ---------- product page: live price / stock for the chosen variant ---------- */
  function productPrice(S) {
    var sku = buy.getAttribute('data-s'), crumbs = D.querySelectorAll('.crumbs a'), dept = crumbs[1] ? crumbs[1].textContent : '';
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

  /* ---------- cart page: pay on our own page (Stripe Payment Element), hosted Stripe page as fallback, plain order form otherwise ---------- */
  var CO_CSS = '.co-steps{display:flex;gap:8px;list-style:none;padding:0;margin:0 0 6px;counter-reset:s;font-size:13.5px;font-weight:600;color:var(--muted,#6a6f6c)}' +
    '.co-steps li{display:flex;align-items:center;gap:8px;flex:1;padding:10px 0;border-top:3px solid var(--line,#e6e4df)}' +
    '.co-steps li i{font-style:normal;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;background:var(--sand,#f4f1ec);font-size:12px}' +
    '.co-steps li.on{color:var(--ink,#17191a);border-color:var(--green,#2e4a3c)}.co-steps li.on i{background:var(--green,#2e4a3c);color:#fff}' +
    '.co-steps li.done{color:var(--green,#2e4a3c);border-color:var(--green,#2e4a3c)}.co-steps li.done i{background:#dfe8e2;color:var(--green,#2e4a3c)}' +
    '.co-pay{display:grid;gap:18px;margin-top:20px}.co-pay[hidden]{display:none}' +
    '.co-card{border:1.5px solid var(--line,#e6e4df);border-radius:14px;padding:18px 20px;background:#fff}' +
    '.co-card h3{margin:0 0 4px;font-size:15px;display:flex;justify-content:space-between;align-items:center}.co-card h3 button{border:0;background:none;color:var(--green,#2e4a3c);font:600 13.5px Manrope,sans-serif;text-decoration:underline;cursor:pointer;padding:0}' +
    '.co-card p{margin:0;color:var(--muted,#6a6f6c);font-size:14.5px;line-height:1.5}' +
    '.co-methods{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 0}.co-methods span{font-size:12px;font-weight:700;padding:5px 10px;border-radius:999px;background:var(--sand,#f4f1ec);color:var(--ink,#17191a)}' +
    '#co-element{min-height:120px}.co-load{display:flex;align-items:center;gap:10px;color:var(--muted,#6a6f6c);font-size:14px;padding:30px 0}' +
    '.co-load:before{content:"";width:18px;height:18px;border-radius:50%;border:2.5px solid var(--line,#e6e4df);border-top-color:var(--green,#2e4a3c);animation:cospin .8s linear infinite}@keyframes cospin{to{transform:rotate(1turn)}}' +
    '.co-err{background:#fdf0ea;color:#9a3f1c;border-radius:10px;padding:12px 14px;font-size:14px}.co-err[hidden]{display:none}' +
    '.co-paybtn{width:100%;min-height:56px;font-size:16.5px}.co-paybtn[disabled]{opacity:.55;cursor:default}' +
    '.co-trust{display:flex;flex-wrap:wrap;gap:8px 18px;justify-content:center;color:var(--muted,#6a6f6c);font-size:13px}.co-trust span{display:flex;align-items:center;gap:6px}' +
    '.co-trust svg{color:var(--green,#2e4a3c)}.sum.co-lock .ci .q button{display:none}';
  var LOCK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  var TICK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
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
      ms.innerHTML = S.methods.map(function (m) { return METHOD_NAMES[m] ? '<span>' + METHOD_NAMES[m] + '</span>' : ''; }).join('') + (S.methods.indexOf('card') >= 0 ? '<span>Apple Pay</span><span>Google Pay</span>' : '');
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
      var contact = {}; ['etunimi', 'sukunimi', 'puhelin', 'osoite', 'postinumero', 'kaupunki'].forEach(function (k) { contact[k] = String(fd.get(k) || '').trim(); });
      fetch('/api/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: S.embedded ? 'elements' : 'hosted', items: items, email: fd.get('sahkoposti'), contact: contact,
        vid: vid, source: source(), remind: !!fd.get('muistutus'), notes: fd.get('lisatiedot') || '' }) })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (j.url) { location.href = j.url; return; }
          if (!j.clientSecret) throw new Error(j.error || 'Maksun aloitus epäonnistui. Yritä uudelleen.');
          f.style.display = 'none'; pay.hidden = false; step(2); if (sum) sum.classList.add('co-lock'); showErr('');
          pay.querySelector('[data-addr]').innerHTML = esc(contact.etunimi + ' ' + contact.sukunimi) + '<br>' + esc(contact.osoite) + '<br>' + esc(contact.postinumero + ' ' + contact.kaupunki) + '<br>' + esc(fd.get('sahkoposti')) + ' · ' + esc(contact.puhelin);
          scrollTo({ top: 0, behavior: 'smooth' });
          j.email = String(fd.get('sahkoposti') || ''); j.name = contact.etunimi + ' ' + contact.sukunimi; j.line1 = contact.osoite; j.postal = contact.postinumero; j.city = contact.kaupunki;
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
        var opts = { clientSecret: j.clientSecret, elementsOptions: { fonts: [{ cssSrc: 'https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap' }], appearance: {
          theme: 'flat', labels: 'above',
          variables: { colorPrimary: '#2e4a3c', colorText: '#17191a', colorTextSecondary: '#6a6f6c', colorTextPlaceholder: '#9aa09c', colorDanger: '#b4471f', colorBackground: '#ffffff',
            fontFamily: 'Manrope, system-ui, sans-serif', fontSizeBase: '15px', fontWeightNormal: '500', borderRadius: '12px', spacingUnit: '4px', gridRowSpacing: '14px', focusBoxShadow: 'none', focusOutline: 'none' },
          rules: { '.Input': { border: '1.5px solid #e6e4df', boxShadow: 'none', padding: '14px 15px', backgroundColor: '#fff' }, '.Input:focus': { borderColor: '#2e4a3c' }, '.Input--invalid': { borderColor: '#b4471f' },
            '.Label': { fontWeight: '700', fontSize: '14px', color: '#17191a', marginBottom: '6px' },
            '.AccordionItem': { border: '1.5px solid #e6e4df', boxShadow: 'none', borderRadius: '14px', padding: '16px 18px', backgroundColor: '#fff' },
            '.AccordionItem--selected': { borderColor: '#2e4a3c', backgroundColor: '#f6f9f7' }, '.AccordionItemHeader': { fontWeight: '700' },
            '.RadioIconOuter--checked': { stroke: '#2e4a3c' }, '.RadioIconInner--checked': { fill: '#2e4a3c' } } } } };
        var init = stripe.initCheckoutElementsSdk || stripe.initCheckout;
        return Promise.resolve(init.call(stripe, opts)).then(function (checkout) {
          if (token !== cur) return;
          host.innerHTML = '';
          var pe = checkout.createPaymentElement({ layout: { type: 'accordion', defaultCollapsed: false, radios: 'always', spacedAccordionItems: true },
            // name, email, phone and address are already typed on our form: Stripe shows only the payment fields
            fields: { billingDetails: { name: 'never', email: 'never', phone: 'never', address: 'never' } }, wallets: { link: 'never' } });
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
            actionsP.then(function (a) { return a.confirm({ email: j.email, billingAddress: { name: j.name, address: { country: 'FI', line1: j.line1, postal_code: j.postal, city: j.city } } }); }).then(function (res) {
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
