// Public shop endpoints: live stock/prices/sale, first-party analytics, Stripe checkout, order confirmation,
// newsletter, basket reminders.
import { SHIP_COUNTRIES } from '../lib/countries.mjs';
import crypto from 'node:crypto';
import { q, ready, json, env, SITE, STORE, PRODUCTS, BY_SKU, configure, inventory, getSale, saleLive, priceOf, getSetting, business, orderNo, BOT, device, isEmail, imageUrl, esc, CUR, money } from '../lib/core.mjs';
import { stripeKeys, checkoutAccount, stripe, automaticTax, API_LATEST, payMethodsSetting } from '../lib/stripe.mjs';
import { recordStripeSession } from '../lib/orders.mjs';
import { sendTemplate, templateOn, telegram, tgEsc, adminLink } from '../lib/notify.mjs';
import { runJobs, maybeKick } from '../lib/jobs.mjs';

export const config = { path: ['/api/stock', '/api/track', '/api/checkout', '/api/order', '/api/subscribe', '/api/unsubscribe', '/api/stop-reminders', '/api/cart-restore', '/api/remind'] };

const page = (title, text) => new Response(`<!DOCTYPE html><html lang="fi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>
<body style="font-family:Helvetica,Arial,sans-serif;background:#f6f4ef;color:#1d2620;display:grid;place-items:center;min-height:90vh;margin:0"><div style="background:#fff;padding:36px;border-radius:14px;max-width:440px;text-align:center"><h1 style="font-size:22px">${esc(title)}</h1><p>${esc(text)}</p><p><a href="${SITE}/" style="color:#2e4a3c">${esc(STORE.name)}</a></p></div></body></html>`,
  { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
const unsubToken = e => crypto.createHmac('sha256', 'unsub:' + (env('ADMIN_PASSWORD') || STORE.admin_key_salt)).update(e.toLowerCase()).digest('base64url').slice(0, 24);
const tooBig = req => Number(req.headers.get('content-length') || 0) > 20000;

export default async (req, ctx) => {
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api\//, '');
  try {
    await ready();
    switch (route) {
      case 'stock': return stock();
      case 'track': return track(req, ctx);
      case 'checkout': return checkout(req, ctx);
      case 'order': return confirm(url);
      case 'subscribe': return subscribe(req);
      case 'unsubscribe': {
        const e = String(url.searchParams.get('e') || '').toLowerCase(), t = url.searchParams.get('t') || '';
        if (!isEmail(e) || t !== unsubToken(e)) return page('Linkki ei kelpaa', 'Peruutuslinkki on virheellinen.');
        await q(`UPDATE subscribers SET unsubscribed_at = now() WHERE lower(email) = $1 AND unsubscribed_at IS NULL`, [e]);
        return page('Uutiskirje peruttu', 'Et saa enää uutiskirjettämme.');
      }
      case 'stop-reminders': {
        const r = await q(`SELECT email FROM reminders WHERE token = $1`, [url.searchParams.get('t') || '']);
        if (r.length && r[0].email) await q(`INSERT INTO email_optouts (email) VALUES (lower($1)) ON CONFLICT DO NOTHING`, [r[0].email]);
        return page('Muistutukset pois päältä', 'Emme lähetä sinulle enää ostoskorimuistutuksia.');
      }
      case 'cart-restore': {
        const r = await q(`SELECT items FROM reminders WHERE token = $1`, [url.searchParams.get('r') || '']);
        return json({ items: r.length ? r[0].items : [] });
      }
      case 'remind': return json(await runJobs());
    }
    return json({ error: 'not found' }, 404);
  } catch (e) {
    return json({ error: e.message }, e.status || 500);
  }
};

async function stock() {
  const [inv, sale, low, restock, keys, remind, biz] = await Promise.all([inventory(), getSale(), getSetting('low_stock'), getSetting('auto_restock'), stripeKeys(), templateOn('reminder'), business()]);
  const stockMap = {}, prices = {};
  for (const p of PRODUCTS) {
    const i = inv.get(p.sku);
    stockMap[p.sku] = i ? i.stock : 0;
    if (i && i.price_cents != null) prices[p.sku] = i.price_cents;
  }
  const live = saleLive(sale);
  return json({ stock: stockMap, prices, low: low == null ? 5 : Number(low), auto_restock: !!(restock && restock.on),
    biz: biz.show && (biz.legal || biz.ytunnus || biz.phone) ? { legal: biz.legal, ytunnus: biz.ytunnus, phone: biz.phone, address: biz.address, email: biz.email } : null,
    sale: live ? { name: sale.name, pct: sale.pct, cats: sale.cats || {}, strike: !!sale.strike, theme: sale.theme || null, start: sale.start, end: sale.end } : null,
    pay: !!keys.secret, embedded: !!(keys.secret && keys.publishable), methods: keys.secret && keys.publishable ? await payMethods(keys.id) : [], remind, ads: STORE.google_ads_id ? STORE.google_ads_id + (STORE.google_ads_label ? '/' + STORE.google_ads_label : '') : '', ads_id: STORE.google_ads_id || '' }, 200,
    { 'cache-control': 'public, max-age=0, must-revalidate', 'netlify-cdn-cache-control': 'public, s-maxage=20, stale-while-revalidate=40' });
}

async function track(req, ctx) {
  const ua = req.headers.get('user-agent') || '';
  if (req.method !== 'POST' || tooBig(req) || BOT.test(ua) || req.headers.get('dnt') === '1' || req.headers.get('sec-gpc') === '1') return new Response(null, { status: 204 });
  const b = await req.json().catch(() => null);
  if (!b || !/^[a-z0-9]{8,40}$/i.test(b.vid || '')) return new Response(null, { status: 204 });
  const dev = device(ua), country = ctx?.geo?.country?.code || null;
  const cut = (s, n) => s == null ? null : String(s).slice(0, n);
  const type = ['pv', 'atc', 'co', 'cart'].includes(b.type) ? b.type : null;
  if (!type) return new Response(null, { status: 204 });
  if (type === 'cart' || type === 'co') {
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map(i => ({ sku: cut(i.sku, 80), name: cut(i.name, 200), qty: Math.max(1, Math.min(999, Number(i.qty) || 1)), price_cents: Math.max(0, Math.round(Number(i.price_cents) || 0)) }));
    const value = items.reduce((a, i) => a + i.qty * i.price_cents, 0);
    await q(`INSERT INTO carts (vid, items, value_cents, device, country, checkout_at) VALUES ($1, $2::jsonb, $3, $4, $5, CASE WHEN $6 THEN now() END)
      ON CONFLICT (vid) DO UPDATE SET items = EXCLUDED.items, value_cents = EXCLUDED.value_cents, updated_at = now(), device = EXCLUDED.device, country = EXCLUDED.country,
      checkout_at = CASE WHEN $6 THEN now() ELSE carts.checkout_at END,
      ordered_at = CASE WHEN carts.ordered_at IS NOT NULL AND EXCLUDED.value_cents > 0 AND carts.ordered_at < now() - interval '10 minutes' THEN NULL ELSE carts.ordered_at END,
      created_at = CASE WHEN carts.value_cents = 0 THEN now() ELSE carts.created_at END`,
      [b.vid, JSON.stringify(items), value, dev, country, type === 'co']);
    if (value === 0) await q(`DELETE FROM carts WHERE vid = $1 AND ordered_at IS NULL`, [b.vid]);
    if (type === 'co' && value > 0) await checkoutAlert(b.vid, items, value, dev, country, 'Order form (no online payment)');
  }
  if (type !== 'cart') {
    let ref = cut(b.ref, 300);
    try { if (ref && new URL(ref).hostname === new URL(SITE).hostname) ref = null; } catch { ref = null; }
    const src = /^[a-z0-9_.:-]{1,80}$/i.test(b.src || '') ? b.src : null;
    await q(`INSERT INTO events (vid, type, path, handle, sku, ref, device, country, src) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [b.vid, type, cut(b.path, 300), cut(b.handle, 160), cut(b.sku, 80), ref, dev, country, src]);
  }
  const kick = maybeKick().catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(kick);
  return new Response(null, { status: 204 });
}

async function checkout(req, ctx) {
  if (req.method !== 'POST' || tooBig(req)) return json({ error: 'bad request' }, 400);
  const b = await req.json().catch(() => ({}));
  const keys = await checkoutAccount();
  if (!keys?.secret) return json({ error: 'Verkkomaksu ei ole vielä käytössä.' }, 400);
  const [inv, sale, tax] = await Promise.all([inventory(), getSale(), automaticTax()]);
  const lines = [], meta = [];
  for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, 50)) {
    const [sku, code] = String(it.sku || '').split('~');
    const base = BY_SKU.get(sku), qty = Math.max(1, Math.min(99, Math.floor(Number(it.qty) || 1)));
    if (!base) continue;
    const cfg = configure(base, code);
    if (!cfg) return json({ error: `Tuotteen ${base.name} valinnat eivät kelpaa. Valitse ne uudelleen tuotesivulla.` }, 400);
    // configured product: its own name (with the choices) and price (base + options), campaign discount applied to the total
    const p = cfg.labels.length || cfg.extra_cents ? { ...base, sku: code ? `${sku}~${code}` : sku, name: `${base.name} – ${cfg.labels.join(', ')}`.slice(0, 480) } : base;
    const { pay } = priceOf({ ...base, price_cents: base.price_cents + cfg.extra_cents }, cfg.extra_cents ? { ...(inv.get(sku) || {}), price_cents: (inv.get(sku)?.price_cents ?? base.price_cents) + cfg.extra_cents } : inv.get(sku), sale);
    lines.push({ p, qty, pay });
    meta.push(`${p.sku}:${qty}`);
  }
  if (!lines.length) return json({ error: 'Ostoskori on tyhjä.' }, 400);
  const email = isEmail(b.email) ? String(b.email).trim() : undefined;
  // contact + address typed on our own cart page (embedded checkout)
  const c = b.contact && typeof b.contact === 'object' ? b.contact : null;
  const cut = (v, n) => String(v ?? '').trim().slice(0, n);
  const ship = c ? { name: cut(`${cut(c.etunimi, 60)} ${cut(c.sukunimi, 60)}`, 120), phone: cut(c.puhelin, 30), line1: cut(c.osoite, 120), postal: cut(c.postinumero, 10), city: cut(c.kaupunki, 60), country: SHIP_COUNTRIES.includes(String(c.maa || 'FI').toUpperCase()) ? String(c.maa || 'FI').toUpperCase() : null } : null;
  const embedded = b.mode === 'elements' && !!keys.publishable && !!ship?.name && !!ship.line1 && !!ship.country && (ship.country === 'FI' ? /^\d{5}$/.test(ship.postal) : ship.postal.length >= 2) && !!ship.city && !!email;
  const metadata = { vid: String(b.vid || '').slice(0, 40), source: String(b.source || '').slice(0, 80), skus: meta.join(',').slice(0, 490), notes: String(b.notes || '').slice(0, 450),
    gift_msg: String(b.gift?.msg || '').slice(0, 450) || undefined, gift_from: String(b.gift?.from || '').slice(0, 100) || undefined };
  if (ship) Object.assign(metadata, { ship_name: ship.name, ship_phone: ship.phone, ship_line1: ship.line1, ship_postal: ship.postal, ship_city: ship.city, ship_country: ship.country || 'FI' });
  const params = { mode: 'payment', locale: 'fi', customer_email: email, metadata, 'adaptive_pricing[enabled]': 'false' }; // always charge in EUR (no local-currency conversion for visitors abroad)
  lines.forEach((l, i) => {
    params[`line_items[${i}][quantity]`] = l.qty;
    params[`line_items[${i}][price_data][currency]`] = CUR.toLowerCase();
    params[`line_items[${i}][price_data][unit_amount]`] = l.pay;
    params[`line_items[${i}][price_data][product_data][name]`] = l.p.name.slice(0, 250);
    params[`line_items[${i}][price_data][product_data][metadata][sku]`] = l.p.sku;
    if (imageUrl(l.p)) params[`line_items[${i}][price_data][product_data][images][0]`] = imageUrl(l.p);
    if (tax.on) params[`line_items[${i}][price_data][tax_behavior]`] = 'inclusive';
  });
  if (STORE.shipping_cents > 0) {
    const i = lines.length;
    Object.assign(params, { [`line_items[${i}][quantity]`]: 1, [`line_items[${i}][price_data][currency]`]: CUR.toLowerCase(), [`line_items[${i}][price_data][unit_amount]`]: STORE.shipping_cents,
      [`line_items[${i}][price_data][product_data][name]`]: 'Toimitus', [`line_items[${i}][price_data][product_data][metadata][sku]`]: '__shipping' });
  }
  if (tax.on) params['automatic_tax[enabled]'] = 'true';
  // Stripe's own page (fallback): ONLY the Finnish payment methods, never Stripe's account-wide list
  // (that list adds Bancontact, EPS, MB WAY…). A method the account refuses is dropped; card always stays.
  const hosted = async () => {
    const hp = { ...params, success_url: `${SITE}/kiitos-tilaus.html?session_id={CHECKOUT_SESSION_ID}`, cancel_url: `${SITE}/ostoskori.html`,
      'phone_number_collection[enabled]': 'true', billing_address_collection: 'auto' };
    SHIP_COUNTRIES.forEach((cc, i) => { hp[`shipping_address_collection[allowed_countries][${i}]`] = cc; });
    let methods = await payMethods(keys.id), last = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const fi = { ...hp }; methods.forEach((m, i) => { fi[`allowed_payment_method_types[${i}]`] = m; });
      try { return await stripe('checkout/sessions', { method: 'POST', key: keys.secret, params: fi, version: API_LATEST }); }
      catch (e) {
        last = e; const msg = `${e.stripeError?.message || e.message} ${e.stripeError?.param || ''}`;
        console.error('hosted checkout failed', msg);
        const bad = methods.find(m => m !== 'card' && msg.includes(m));
        if (bad) { methods = methods.filter(m => m !== bad); unsupportedPM.add(`${keys.id}:${bad}`); continue; }
        if (methods.length > 1) { methods = ['card']; continue; }
        break;
      }
    }
    throw last;
  };
  let s = null, clientSecret = null, why = null;
  if (b.mode === 'elements' && !embedded) why = !keys.publishable ? `no publishable key on ${keys.label}` : 'address or email missing';
  if (embedded) {
    // Payment form on our own page: only payment methods used in Finland, address already known.
    const ep = { ...params, ui_mode: 'elements', return_url: `${SITE}/kiitos-tilaus.html?session_id={CHECKOUT_SESSION_ID}`,
      'payment_intent_data[shipping][name]': ship.name, 'payment_intent_data[shipping][phone]': ship.phone || undefined,
      'payment_intent_data[shipping][address][line1]': ship.line1, 'payment_intent_data[shipping][address][postal_code]': ship.postal,
      'payment_intent_data[shipping][address][city]': ship.city, 'payment_intent_data[shipping][address][country]': ship.country };
    let methods = await payMethods(keys.id);
    for (let attempt = 0; attempt < 6 && !s; attempt++) {
      const mp = { ...ep }; methods.forEach((m, i) => { mp[`allowed_payment_method_types[${i}]`] = m; });
      try { s = await stripe('checkout/sessions', { method: 'POST', params: mp, key: keys.secret, version: API_LATEST }); }
      catch (e) {
        const msg = `${e.stripeError?.message || e.message} ${e.stripeError?.param || ''}`;
        const bad = methods.find(m => m !== 'card' && msg.includes(m));
        if (bad) { methods = methods.filter(m => m !== bad); unsupportedPM.add(`${keys.id}:${bad}`); continue; }
        console.error('embedded checkout failed, using hosted', msg);
        why = msg.slice(0, 300);
        break;
      }
    }
    clientSecret = s?.client_secret || null;
  }
  if (!s) s = await hosted();
  const total = lines.reduce((a, l) => a + l.pay * l.qty, 0);
  if (b.remind && email && await templateOn('reminder')) {
    await q(`INSERT INTO reminders (session_id, token, email, vid, items, total_cents, due_at) VALUES ($1, $2, $3, $4, $5::jsonb, $6, now() + interval '60 minutes') ON CONFLICT DO NOTHING`,
      [s.id, crypto.randomBytes(18).toString('base64url'), email, String(b.vid || '').slice(0, 40),
       JSON.stringify(lines.map(l => ({ sku: l.p.sku, handle: l.p.handle, name: l.p.name, qty: l.qty, price_cents: l.pay, total_cents: l.pay * l.qty, from: l.p.from }))), total]);
  }
  if (b.vid) await q(`UPDATE carts SET checkout_at = now() WHERE vid = $1`, [String(b.vid)]);
  await checkoutAlert(String(b.vid || s.id), lines.map(l => ({ name: l.p.name, qty: l.qty })), total, device(req.headers.get('user-agent') || ''), ctx?.geo?.country?.code, `Stripe · ${keys.label}`, email);
  return json(clientSecret ? { clientSecret, pk: keys.publishable, session: s.id, total } : { url: s.url, ...(why ? { fallback: why } : {}) });
}

// one alert per visitor per day when they reach checkout
// payment methods shown at checkout (admin › Stripe), minus those the account has not switched on
const unsupportedPM = new Set();
async function payMethods(accId) {
  return (await payMethodsSetting()).filter(m => m === 'card' || !unsupportedPM.has(`${accId}:${m}`));
}

async function checkoutAlert(vid, items, value, dev, country, how, email) {
  const day = new Date().toISOString().slice(0, 10);
  const list = items.slice(0, 8).map(i => `• ${i.qty} × ${tgEsc(i.name)}`).join('\n') + (items.length > 8 ? `\n… +${items.length - 8} more` : '');
  await telegram(`🔥 <b>Customer at checkout · ${money(value)}</b>\n${tgEsc(how)} · ${tgEsc(dev || '')}${country ? ' · ' + tgEsc(country) : ''}${email ? '\n📧 ' + tgEsc(email) : ''}\n\n${list}`,
    'checkout', `co:${vid}:${day}`, { link: adminLink('live', 'Watch live') }).catch(() => {});
}

async function confirm(url) {
  const id = url.searchParams.get('session_id') || '';
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return json({ error: 'bad session' }, 400);
  const r = await recordStripeSession(id);
  if (r.pending) return json({ pending: true });
  const o = r.order;
  const email_sha256 = o.email ? crypto.createHash('sha256').update(o.email.trim().toLowerCase()).digest('hex') : null;
  return json({ number: orderNo(o.id), id: o.id, total: o.total_cents / 100, currency: o.currency, livemode: o.livemode, email_sha256,
    items: (o.items || []).map(i => ({ id: i.sku, quantity: i.qty, price: i.total_cents / i.qty / 100 })) });
}

async function subscribe(req) {
  if (req.method !== 'POST' || tooBig(req)) return json({ error: 'bad request' }, 400);
  const b = await req.json().catch(() => ({}));
  const email = String(b.email || '').trim().toLowerCase();
  if (!isEmail(email)) return json({ error: 'Tarkista sähköpostiosoite.' }, 400);
  const r = await q(`INSERT INTO subscribers (email, source) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET unsubscribed_at = NULL, source = COALESCE(subscribers.source, EXCLUDED.source)
    RETURNING (xmax = 0) AS inserted`, [email, String(b.source || 'footer').slice(0, 60)]);
  if (r[0]?.inserted) {
    await sendTemplate('welcome', email, { unsub: `${SITE}/api/unsubscribe?e=${encodeURIComponent(email)}&t=${unsubToken(email)}` }, email).catch(() => {});
    const [c] = await q(`SELECT count(*)::int AS n FROM subscribers WHERE unsubscribed_at IS NULL`);
    await telegram(`📬 <b>New newsletter signup</b>\n${tgEsc(email)}\n${c.n} subscribers in total`, 'subscriber', email, { link: adminLink('newsletter', 'Open newsletter') }).catch(() => {});
  }
  return json({ ok: true });
}
