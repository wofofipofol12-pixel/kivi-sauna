// /api/admin — every admin page reads from here (GET ?view=) and every change goes through here (POST {action}).
import crypto from 'node:crypto';
import { q, ready, json, env, dbUrl, STORE, SITE, TZ, CUR, PRODUCTS, BY_SKU, BY_HANDLE, DEPTS, inventory, getSetting, setSetting, encrypt, decrypt, getSale, saleLive, salePct, applyPct, priceOf, orderNo, isEmail, money, business, ytunnusOk, taxIncluded } from '../lib/core.mjs';
import { stripe, stripeKeys, accounts, saveAccount, removeAccount, modeOf, automaticTax, rotation, takenThisPeriod, checkoutAccount, PERIODS, PAY_METHODS, payMethodsSetting } from '../lib/stripe.mjs';
import { notifyConfig, KINDS, KIND_LABEL, renderEmail, sampleData, sendEmail, sendTemplate, telegram, tgCall, tgEsc, tgOn, TG_ALERTS, adminLink } from '../lib/notify.mjs';
import { orderAlert } from '../lib/orders.mjs';

export const config = { path: '/api/admin' };

const H = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
const out = (data, status = 200) => json(data, status, H);
const err = (status, message) => out({ error: message }, status);
const REAL = `status NOT IN ('cancelled','refunded') AND livemode`; // test-mode orders never count as sales
const STATUSES = ['paid', 'shipped', 'delivered', 'refunded', 'cancelled'];
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const last4 = s => s ? String(s).slice(-4) : '';
const n = v => Number(v) || 0;

async function auth(req) {
  const pw = env('ADMIN_PASSWORD');
  if (!pw) return err(503, 'ADMIN_PASSWORD is not set in Netlify.');
  if (pw.length < 8) return err(503, 'ADMIN_PASSWORD in Netlify must be at least 8 characters.');
  if (!dbUrl()) return err(503, 'Database is not connected (DATABASE_URL missing).');
  await ready();
  const fails = await q(`SELECT count(*)::int AS n FROM admin_fails WHERE ts > now() - interval '15 minutes'`);
  if (fails[0].n >= 20) return err(429, 'Too many wrong passwords. Try again in 15 minutes.');
  const key = req.headers.get('x-admin-key') || '';
  if (!crypto.timingSafeEqual(sha(key), sha(pw))) {
    await q(`INSERT INTO admin_fails DEFAULT VALUES`);
    await q(`DELETE FROM admin_fails WHERE ts < now() - interval '1 day'`);
    return err(401, 'Wrong password.');
  }
  return null;
}

export default async req => {
  try {
    const denied = await auth(req);
    if (denied) return denied;
    const url = new URL(req.url);
    if (req.method === 'GET') {
      const view = url.searchParams.get('view') || 'dashboard';
      const range = [7, 30, 90].includes(n(url.searchParams.get('range'))) ? n(url.searchParams.get('range')) : 30;
      const fn = VIEWS[view];
      if (!fn) return err(404, 'Unknown page.');
      const [data, counts] = await Promise.all([fn(range, url), navCounts()]);
      return out({ ...data, counts, _store: { name: STORE.name, currency: CUR, tz: TZ } });
    }
    if (req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const fn = ACTIONS[body.action];
      if (!fn) return err(400, 'Unknown action.');
      return out(await fn(body));
    }
    return err(405, 'Method not allowed.');
  } catch (e) {
    return err(e.status || 500, e.message || String(e));
  }
};

// ---------------------------------------------------------------- helpers
async function navCounts() {
  const r = await q(`SELECT (SELECT count(*) FROM orders WHERE status = 'paid')::int AS to_ship,
    (SELECT count(*) FROM messages WHERE NOT handled)::int AS messages,
    (SELECT count(*) FROM carts WHERE ordered_at IS NULL AND value_cents > 0 AND updated_at < now() - interval '1 hour' AND updated_at > now() - interval '30 days')::int AS carts`);
  return r[0];
}
async function series(days, sqlPerDay, params = []) {
  // one row per store day, empty days = 0
  return q(`WITH d AS (SELECT generate_series((now() AT TIME ZONE '${TZ}')::date - ${days - 1}, (now() AT TIME ZONE '${TZ}')::date, interval '1 day')::date AS day)
    SELECT to_char(d.day, 'YYYY-MM-DD') AS day, COALESCE(x.v, 0)::float8 AS v FROM d LEFT JOIN (${sqlPerDay}) x ON x.day = d.day ORDER BY d.day`, params);
}
const revenueSeries = days => series(days, `SELECT (created_at AT TIME ZONE '${TZ}')::date AS day, sum(total_cents) AS v FROM orders WHERE ${REAL} AND created_at > now() - interval '${days + 1} days' GROUP BY 1`);
const visitorSeries = days => series(days, `SELECT (ts AT TIME ZONE '${TZ}')::date AS day, count(DISTINCT vid) AS v FROM events WHERE ts > now() - interval '${days + 1} days' GROUP BY 1`);
const todayStart = `((now() AT TIME ZONE '${TZ}')::date AT TIME ZONE '${TZ}')`;

function saleInfo(s) {
  return s ? { ...s, live: saleLive(s) } : { enabled: false, live: false };
}
async function topProducts(days, limit) {
  return q(`SELECT i->>'sku' AS sku, max(i->>'name') AS name, sum((i->>'qty')::int)::int AS qty, sum((i->>'total_cents')::int)::float8 AS revenue
    FROM orders, jsonb_array_elements(items) i WHERE ${REAL} AND created_at > now() - interval '${days} days' GROUP BY 1 ORDER BY revenue DESC LIMIT ${limit}`);
}
const ownHosts = () => { try { return [new URL(SITE).hostname.replace(/^www\./, '')]; } catch { return []; } };
function refDomain(ref) {
  try {
    const h = new URL(ref).hostname.replace(/^www\./, '');
    if (ownHosts().some(o => h.endsWith(o)) || /(^|\.)stripe\.com$|netlify\.app$|vercel\.app$/.test(h)) return null;
    return h;
  } catch { return null; }
}
function sourceLabel(s) {
  if (!s) return null;
  if (s === 'google_ads') return 'Google Ads';
  if (s === 'google_free') return 'Google free listing / search';
  if (s === 'google_search') return 'Google search';
  if (s === 'bing') return 'Bing';
  if (s === 'direct') return 'Direct';
  if (s.startsWith('site_')) return s.slice(5);
  if (s.startsWith('utm_')) return 'Campaign: ' + s.slice(4);
  return s;
}
async function estimateSources(orders) {
  // orders without a saved source: find the cart marked ordered within ±10 min, then that visitor's last outside referrer
  const need = orders.filter(o => !o.source);
  if (!need.length) return;
  const carts = await q(`SELECT vid, ordered_at FROM carts WHERE ordered_at IS NOT NULL AND ordered_at > now() - interval '120 days'`);
  for (const o of need) {
    const t = new Date(o.created_at).getTime();
    const c = carts.find(c => Math.abs(new Date(c.ordered_at).getTime() - t) <= 10 * 60000);
    if (!c) continue;
    const refs = await q(`SELECT ref FROM events WHERE vid = $1 AND ref IS NOT NULL AND ts <= $2 ORDER BY ts DESC LIMIT 20`, [c.vid, o.created_at]);
    for (const r of refs) {
      const d = refDomain(r.ref);
      if (d) { o.source_label = /^google\./.test(d) || d.includes('.google.') ? 'Google (ad or free)' : d; o.estimated = true; break; }
    }
  }
}
function bySource(orders) {
  const m = new Map();
  let total = 0;
  for (const o of orders) {
    const k = o.source_label || 'Direct / unknown';
    const e = m.get(k) || { source: k, orders: 0, revenue: 0, estimated: false };
    e.orders++; e.revenue += n(o.total_cents); e.estimated = e.estimated || !!o.estimated;
    m.set(k, e); total += n(o.total_cents);
  }
  return { rows: [...m.values()].sort((a, b) => b.revenue - a.revenue).map(r => ({ ...r, pct: total ? Math.round(r.revenue * 1000 / total) / 10 : 0 })), total, orders: orders.length };
}
async function deployHook() { const h = await getSetting('deploy_hook'); return h ? decrypt(h.url) : null; }


// ---------------------------------------------------------------- store health
// Every check: { id, area, title, status: ok | warn | bad | info, detail, fix: '#page' }
const WEBHOOK_EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded'];
async function healthChecks() {
  const C = [], add = (id, area, title, status, detail, fix) => C.push({ id, area, title, status, detail: detail || '', fix: fix || '' });
  const accs = await accounts(), act = accs.find(a => a.active);
  const safe = async p => { try { return await p; } catch (e) { return { error: e.message }; } };
  const hook = `${SITE}/api/stripe-webhook`;
  if (!act) add('stripe', 'Payments', 'Stripe is connected', 'bad', 'No Stripe account yet: customers can only send the order form, nobody can pay online.', '#stripe');
  else {
    const live = /^(sk|rk)_live_/.test(act.secret);
    add('stripe_live', 'Payments', 'Stripe takes real payments (live key)', live ? 'ok' : 'bad', live ? `${act.label} uses a live key.` : `${act.label} uses a TEST key: real customers cannot pay.`, '#stripe');
    add('stripe_pk', 'Payments', 'Payment form on our own page', act.publishable ? 'ok' : 'warn', act.publishable ? 'Publishable key saved: customers pay on your own site.' : 'No publishable key: customers are sent to Stripe’s own page.', '#stripe');
    const [account, hooks, dom] = await Promise.all([safe(stripe('account', { key: act.secret })), safe(stripe('webhook_endpoints', { params: { limit: 100 }, key: act.secret })),
      safe(stripe('payment_method_domains', { params: { domain_name: new URL(SITE).hostname, limit: 5 }, key: act.secret }))]);
    if (account.error) add('stripe_account', 'Payments', 'Stripe account can be read', 'bad', account.error, '#stripe');
    else {
      const name = account.settings?.dashboard?.display_name || account.business_profile?.name || '';
      const desc = account.settings?.payments?.statement_descriptor || '';
      const ours = s => (s || '').toLowerCase().includes(STORE.name.toLowerCase());
      add('stripe_name', 'Trust', 'Customers see your store name at payment', ours(name) && (!desc || ours(desc)) ? 'ok' : 'bad',
        `Stripe shows the business as “${name || '—'}”${desc ? ` and card statements say “${desc}”` : ''}. ${ours(name) ? '' : 'A different name at payment looks like a scam. Change it in Stripe › Settings › Business › Public details.'}`, '#stripe');
      const due = [...(account.requirements?.currently_due || []), ...(account.requirements?.past_due || [])];
      add('stripe_enabled', 'Payments', 'Stripe can charge and pay out', account.charges_enabled && account.payouts_enabled && !due.length ? 'ok' : 'bad',
        `Charges ${account.charges_enabled ? 'on' : 'OFF'}, payouts ${account.payouts_enabled ? 'on' : 'OFF'}${due.length ? `. Stripe still needs: ${due.slice(0, 4).join(', ')}` : ''}.`, '#stripe');
    }
    if (hooks.error) add('stripe_webhook', 'Payments', 'Stripe tells the store about payments (webhook)', 'warn', hooks.error, '#health');
    else {
      const h = (hooks.data || []).find(w => w.url === hook && w.status === 'enabled' && (w.enabled_events.includes('*') || WEBHOOK_EVENTS.every(e => w.enabled_events.includes(e))));
      add('stripe_webhook', 'Payments', 'Stripe tells the store about payments (webhook)', h ? 'ok' : 'bad',
        h ? 'Webhook is set: bank payments that finish later still become orders.' : 'No webhook: a bank (Verkkopankki) payment that finishes after the customer closes the page never becomes an order here. Press “Create webhook”.', h ? '' : 'webhook');
    }
    add('stripe_wallet', 'Payments', 'Apple Pay / Google Pay domain', !dom.error && (dom.data || [])[0]?.enabled ? 'ok' : 'warn', !dom.error && (dom.data || [])[0] ? 'Domain registered in Stripe.' : 'Domain not registered: Apple Pay can’t show.', '#stripe');
  }
  const [o] = await q(`SELECT count(*) FILTER (WHERE livemode AND paid)::int AS live, max(created_at) FILTER (WHERE livemode AND paid) AS last FROM orders`);
  add('first_order', 'Payments', 'A real paid order has gone through', o.live ? 'ok' : 'warn', o.live ? `${o.live} real paid order${o.live === 1 ? '' : 's'}, last ${new Date(o.last).toISOString().slice(0, 10)}.` : 'No real paid order yet. Buy something cheap yourself (e.g. a frying pan), check the email and this panel, then refund it here.', '#orders');
  const b = await business();
  add('biz_name', 'Trust', 'Company name on the site', b.legal ? 'ok' : 'bad', b.legal ? b.legal : 'Finnish buyers look for the company name (Oy / Tmi). Without it the shop looks fake.', '#settings');
  add('biz_ytunnus', 'Trust', 'Y-tunnus on the site', b.ytunnus && ytunnusOk(b.ytunnus) ? 'ok' : 'bad', b.ytunnus ? (ytunnusOk(b.ytunnus) ? b.ytunnus : `${b.ytunnus} is not a valid Y-tunnus.`) : 'Missing. Finnish consumer advice tells buyers to check the Y-tunnus before paying.', '#settings');
  add('biz_phone', 'Trust', 'Phone number on the site', b.phone ? 'ok' : 'warn', b.phone || 'Missing. Big purchases (ovens, fridges) are rarely made without a number to call.', '#settings');
  add('biz_show', 'Trust', 'Company details shown in the footer', b.show && (b.legal || b.ytunnus) ? 'ok' : 'warn', b.show ? (b.legal || b.ytunnus ? 'Shown on every page, on the contact page and at checkout.' : 'Nothing to show yet.') : 'Hidden by you.', '#settings');
  const cfg = await notifyConfig();
  add('email', 'Customers', 'Order emails are sent', cfg.resend ? (cfg.resend.domain_status === 'verified' ? 'ok' : 'warn') : 'bad', cfg.resend ? `From ${cfg.resend.from_email}, domain ${cfg.resend.domain_status || 'not checked'}.` : 'Resend is not connected: customers get no order confirmation.', '#notify');
  add('telegram', 'Customers', 'You get order alerts on Telegram', cfg.telegram ? 'ok' : 'warn', cfg.telegram ? `To ${cfg.telegram.chat_title || cfg.telegram.chat_id}.` : 'Not connected.', '#notify');
  const [ads] = await q(`SELECT count(DISTINCT vid)::int AS v FROM events WHERE src = 'google_ads' AND ts > now() - interval '7 days'`);
  add('ads_tag', 'Marketing', 'Google Ads purchase tracking', STORE.google_ads_id && STORE.google_ads_label ? 'ok' : 'warn', STORE.google_ads_id ? `Conversion ${STORE.google_ads_id} fires on every paid order.` : 'No conversion tag.', '#google');
  add('ads_traffic', 'Marketing', 'Visitors from Google Ads (7 days)', ads.v >= 50 ? 'ok' : ads.v ? 'warn' : 'info', `${ads.v} visitor${ads.v === 1 ? '' : 's'} came from an ad.${ads.v < 50 ? ' Expensive products need a few hundred visits per sale.' : ''}`, '#analytics');
  let noImg = 0, noDesc = 0; for (const p of PRODUCTS) { if (!p.img.length) noImg++; if (!p.desc) noDesc++; }
  add('catalog', 'Catalogue', 'Every product has a photo and description', noImg + noDesc ? 'warn' : 'ok', noImg + noDesc ? `${noImg} without photo, ${noDesc} without description.` : `${PRODUCTS.length} products, all with photos and texts.`, '#google');
  const pw = env('ADMIN_PASSWORD') || '';
  add('pw', 'Security', 'Strong admin password', pw.length >= 12 ? 'ok' : 'warn', pw.length >= 12 ? 'At least 12 characters.' : 'Shorter than 12 characters. Change ADMIN_PASSWORD in Netlify.', '');
  const W = { ok: 1, info: 1, warn: 0.5, bad: 0 }, scored = C.filter(c => c.status !== 'info');
  const score = Math.round(scored.reduce((a, c) => a + W[c.status], 0) / scored.length * 100);
  const res = { score, checks: C, at: new Date().toISOString() };
  await setSetting('health_cache', { score, bad: C.filter(c => c.status === 'bad').map(c => c.title).slice(0, 4), warn: C.filter(c => c.status === 'warn').length, at: res.at });
  return res;
}

// ---------------------------------------------------------------- views
const VIEWS = {

  async health() { return healthChecks(); },

  async search(range, url) {
    const t = String(url.searchParams.get('q') || '').trim().slice(0, 80), lc = t.toLowerCase();
    if (t.length < 2) return { results: [] };
    const num = /^(sk)?\s*(\d{4,})$/i.exec(t.replace(/\s/g, ''));
    const like = '%' + lc.replace(/[%_\\]/g, '') + '%';
    const orders = await q(`SELECT id, created_at, name, email, total_cents, status FROM orders WHERE lower(coalesce(name,'')||' '||coalesce(email,'')||' '||coalesce(phone,'')||' '||coalesce(tracking_number,'')) LIKE $1 ${num ? 'OR id = $2' : ''} ORDER BY created_at DESC LIMIT 8`,
      num ? [like, Number(num[2]) - 1000] : [like]);
    const msgs = await q(`SELECT id, created_at, name, email, left(message, 90) AS message FROM messages WHERE lower(coalesce(name,'')||' '||coalesce(email,'')||' '||coalesce(message,'')) LIKE $1 ORDER BY created_at DESC LIMIT 5`, [like]);
    const words = lc.split(/\s+/).filter(Boolean);
    const prods = PRODUCTS.filter(p => { const h = (p.name + ' ' + p.sku + ' ' + (p.brand || '')).toLowerCase(); return words.every(w => h.includes(w)); }).slice(0, 8);
    return { results: [
      ...orders.map(o => ({ kind: 'Order', title: `${orderNo(o.id)} · ${o.name || o.email || ''}`, sub: `${money(o.total_cents)} · ${o.status}`, go: `#orders?open=${o.id}` })),
      ...prods.map(p => ({ kind: 'Product', title: p.name, sub: `${p.sku} · ${money(p.price_cents)}`, go: `#products?q=${encodeURIComponent(p.sku)}`, url: `/tuote/${p.handle}.html` })),
      ...msgs.map(m => ({ kind: 'Message', title: `${m.name || m.email || ''}`, sub: m.message, go: '#messages' })) ] };
  },

  async receipt(range, url) {
    const o = (await q(`SELECT * FROM orders WHERE id = $1`, [n(url.searchParams.get('id'))]))[0];
    if (!o) throw Object.assign(new Error('Not found.'), { status: 404 });
    const tax = o.tax_cents || taxIncluded(o.total_cents);
    return { order: { number: orderNo(o.id), created_at: o.created_at, name: o.name, email: o.email, shipping: o.shipping, items: o.items || [], subtotal_cents: o.subtotal_cents, shipping_cents: o.shipping_cents,
      total_cents: o.total_cents, tax_cents: tax, refunded_cents: o.refunded_cents, currency: o.currency, paid: o.paid, livemode: o.livemode, status: o.status },
      biz: await business(), store: { name: STORE.name, site: SITE, vat: STORE.vat_rate } };
  },

  async business() { const b = await business(); return { business: b, valid: !b.ytunnus || ytunnusOk(b.ytunnus) }; },
  async dashboard() {
    const [k] = await q(`SELECT
      COALESCE(sum(total_cents) FILTER (WHERE created_at >= ${todayStart}), 0)::float8 AS rev_today, count(*) FILTER (WHERE created_at >= ${todayStart})::int AS ord_today,
      COALESCE(sum(total_cents) FILTER (WHERE created_at > now() - interval '7 days'), 0)::float8 AS rev7, count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS ord7,
      COALESCE(sum(total_cents) FILTER (WHERE created_at <= now() - interval '7 days' AND created_at > now() - interval '14 days'), 0)::float8 AS rev_prev7,
      COALESCE(sum(total_cents) FILTER (WHERE created_at > now() - interval '30 days'), 0)::float8 AS rev30, count(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS ord30
      FROM orders WHERE ${REAL} AND created_at > now() - interval '31 days'`);
    const [v] = await q(`SELECT count(DISTINCT vid) FILTER (WHERE ts > now() - interval '5 minutes')::int AS now,
      count(DISTINCT vid) FILTER (WHERE ts >= ${todayStart})::int AS today, count(DISTINCT vid) FILTER (WHERE ts > now() - interval '7 days')::int AS v7
      FROM events WHERE ts > now() - interval '8 days'`);
    const [ab] = await q(`SELECT count(*)::int AS n, COALESCE(sum(value_cents), 0)::float8 AS value FROM carts WHERE ordered_at IS NULL AND value_cents > 0 AND updated_at < now() - interval '1 hour' AND updated_at > now() - interval '30 days'`);
    const low = await getSetting('low_stock') ?? 5;
    const [st] = await q(`SELECT count(*) FILTER (WHERE stock = 0)::int AS out, count(*) FILTER (WHERE stock > 0 AND stock <= $1)::int AS low FROM inventory`, [low]);
    const [subs] = await q(`SELECT count(*)::int AS n FROM subscribers WHERE unsubscribed_at IS NULL`);
    const recent = await q(`SELECT id, created_at, name, email, total_cents, status, livemode, paid FROM orders ORDER BY created_at DESC LIMIT 6`);
    const [f] = await q(`SELECT (SELECT count(*) FROM orders WHERE status = 'paid' AND created_at < now() - interval '24 hours')::int AS late_ship,
      (SELECT count(*) FROM messages WHERE NOT handled AND created_at < now() - interval '24 hours')::int AS late_msg,
      (SELECT count(*) FROM reminders WHERE email IS NOT NULL AND created_at > now() - interval '48 hours')::int AS cart_emails,
      (SELECT count(DISTINCT vid) FROM events WHERE src = 'google_ads' AND ts >= ${todayStart})::int AS ads_today,
      (SELECT count(DISTINCT vid) FROM events WHERE type = 'co' AND ts >= ${todayStart})::int AS co_today`);
    const health = await getSetting('health_cache');
    return { focus: f, health, kpi: { ...k, visitors_now: v.now, visitors_today: v.today, visitors7: v.v7, abandoned: ab.n, abandoned_value: ab.value },
      revenue: await revenueSeries(30), visitors: await visitorSeries(30), todo: { out: st.out, low: st.low, low_n: low, subscribers: subs.n },
      recent: recent.map(o => ({ ...o, number: orderNo(o.id) })), top: await topProducts(30, 8), sale: saleInfo(await getSale()) };
  },

  async live() {
    const day0 = `((now() AT TIME ZONE '${TZ}')::date::timestamp AT TIME ZONE '${TZ}')`;
    const [[k], [c], [ck], [td], [sold], series, visitors, events, countries, pages, sources, [fn], paid] = await Promise.all([
      q(`SELECT count(DISTINCT vid) FILTER (WHERE ts > now() - interval '5 minutes')::int AS now, count(DISTINCT vid)::int AS last30 FROM events WHERE ts > now() - interval '30 minutes'`),
      q(`SELECT count(*)::int AS n, COALESCE(sum(value_cents), 0)::float8 AS value FROM carts WHERE ordered_at IS NULL AND value_cents > 0 AND updated_at > now() - interval '30 minutes'`),
      q(`SELECT count(*)::int AS n, COALESCE(sum(value_cents), 0)::float8 AS value FROM carts WHERE ordered_at IS NULL AND value_cents > 0 AND checkout_at > now() - interval '30 minutes'`),
      q(`SELECT count(DISTINCT vid)::int AS visitors, count(*) FILTER (WHERE type = 'pv')::int AS views FROM events WHERE ts >= ${day0}`),
      q(`SELECT count(*)::int AS n, COALESCE(sum(total_cents), 0)::float8 AS value FROM orders WHERE ${REAL} AND paid AND created_at >= ${day0}`),
      q(`WITH m AS (SELECT generate_series(date_trunc('minute', now()) - interval '59 minutes', date_trunc('minute', now()), interval '1 minute') AS t)
         SELECT m.t, COALESCE(count(DISTINCT e.vid), 0)::int AS v FROM m LEFT JOIN events e ON date_trunc('minute', e.ts) = m.t AND e.ts > now() - interval '61 minutes' GROUP BY m.t ORDER BY m.t`),
      q(`SELECT e.vid, max(e.ts) AS last, min(e.ts) AS first, count(*) FILTER (WHERE e.type = 'pv')::int AS views,
          (array_agg(e.path ORDER BY e.ts DESC) FILTER (WHERE e.type = 'pv'))[1:6] AS trail,
          (array_agg(e.ref ORDER BY e.ts) FILTER (WHERE e.ref IS NOT NULL))[1] AS ref, (array_agg(e.src ORDER BY e.ts) FILTER (WHERE e.src IS NOT NULL))[1] AS src,
          max(e.device) AS device, max(e.country) AS country, bool_or(e.type = 'atc') AS added,
          max(ca.value_cents) AS cart, max(ca.checkout_at) AS checkout_at, (array_agg(ca.items))[1] AS items,
          (SELECT max(x.ordered_at) FROM carts x WHERE x.vid = e.vid AND x.ordered_at > now() - interval '2 hours') AS ordered
        FROM events e LEFT JOIN carts ca ON ca.vid = e.vid AND ca.ordered_at IS NULL WHERE e.ts > now() - interval '30 minutes' GROUP BY e.vid ORDER BY last DESC LIMIT 100`),
      q(`SELECT id, ts, vid, type, path, handle, sku, country, device, src FROM events WHERE type <> 'pv' OR ts > now() - interval '2 hours' ORDER BY ts DESC LIMIT 50`),
      q(`SELECT COALESCE(country, '??') AS cc, count(DISTINCT vid)::int AS n FROM events WHERE ts > now() - interval '30 minutes' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`),
      q(`SELECT path, count(DISTINCT vid)::int AS n FROM events WHERE type = 'pv' AND ts > now() - interval '30 minutes' AND path IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 6`),
      q(`SELECT COALESCE(src, 'direct') AS src, count(DISTINCT vid)::int AS n FROM events WHERE ts >= ${day0} AND type = 'pv' GROUP BY 1 ORDER BY 2 DESC LIMIT 6`),
      q(`SELECT count(DISTINCT vid)::int AS visit, count(DISTINCT vid) FILTER (WHERE handle IS NOT NULL OR path LIKE '/tuote/%')::int AS product,
          count(DISTINCT vid) FILTER (WHERE type = 'atc')::int AS cart, count(DISTINCT vid) FILTER (WHERE type = 'co')::int AS checkout FROM events WHERE ts >= ${day0}`),
      q(`SELECT id, created_at, name, total_cents, livemode FROM orders WHERE paid AND created_at > now() - interval '24 hours' ORDER BY created_at DESC LIMIT 10`)
    ]);
    const page = path => {
      if (!path || path === '/' || path === '/index.html') return { t: 'Home page', kind: 'home' };
      const m = path.match(/^\/tuote\/(.+?)(\.html)?$/);
      if (m) { const p = BY_HANDLE.get(decodeURIComponent(m[1])); return { t: p ? (p.variant ? p.name.slice(0, -(p.variant.length + 3)) : p.name) : m[1], kind: 'product', img: p?.img?.[0] ? '/' + p.img[0] : null, price: p?.price_cents ?? null }; }
      if (/^\/(ostoskori|kassa)/.test(path)) return { t: 'Basket / checkout', kind: 'cart' };
      if (/^\/tuotteet/.test(path)) return { t: 'Catalogue', kind: 'list' };
      if (/^\/kiitos/.test(path)) return { t: 'Thank-you page', kind: 'done' };
      return { t: path.replace(/^\/|\.html$/g, '').replace(/[-_]/g, ' ') || path, kind: 'page' };
    };
    for (const v of visitors) {
      v.pages = (v.trail || []).filter(Boolean).map(x => ({ path: x, ...page(x) }));
      delete v.trail;
      v.stage = v.ordered ? 'paid' : v.checkout_at && Date.now() - new Date(v.checkout_at) < 1800000 ? 'checkout' : v.cart ? 'cart' : v.pages.some(x => x.kind === 'product') ? 'product' : 'browse';
      v.items = (v.items || []).slice(0, 4).map(i => ({ name: i.name, qty: i.qty }));
      let rh = null; try { rh = v.ref ? new URL(v.ref).hostname.replace(/^www\./, '') : null; } catch {}
      v.src_label = (v.src && v.src !== 'direct' ? sourceLabel(v.src) : null) || rh || 'Direct';
      v.ads = v.src === 'google_ads';
    }
    for (const e of events) { const p = e.sku ? BY_SKU.get(e.sku) : null; e.title = p ? p.name : (e.sku || e.handle || ''); e.page = page(e.path).t; }
    for (const o of paid) { events.push({ id: 'o' + o.id, ts: o.created_at, type: 'order', title: orderNo(o.id), value: o.total_cents, test: !o.livemode }); }
    events.sort((a, b) => new Date(b.ts) - new Date(a.ts));
    for (const x of pages) Object.assign(x, page(x.path));
    for (const x of sources) x.label = sourceLabel(x.src) || x.src;
    return { kpi: { now: k.now, last30: k.last30, carts: c.n, carts_value: c.value, checkout: ck.n, checkout_value: ck.value, today_visitors: td.visitors, today_views: td.views, today_orders: sold.n, today_sales: sold.value },
      series, visitors, events: events.slice(0, 50), countries, pages, sources, funnel: { ...fn, paid: sold.n } };
  },

  async orders() {
    const orders = await q(`SELECT * FROM orders ORDER BY created_at DESC LIMIT 300`);
    const [cnt] = await q(`SELECT count(*)::int AS all, count(*) FILTER (WHERE status = 'paid')::int AS paid, count(*) FILTER (WHERE status = 'shipped')::int AS shipped,
      count(*) FILTER (WHERE status = 'delivered')::int AS delivered, count(*) FILTER (WHERE status IN ('refunded','cancelled'))::int AS closed FROM orders`);
    for (const o of orders) { o.number = orderNo(o.id); o.source_label = sourceLabel(o.source); }
    const real = await q(`SELECT id, created_at, source, total_cents FROM orders WHERE ${REAL} AND livemode AND created_at > now() - interval '30 days'`);
    for (const o of real) o.source_label = sourceLabel(o.source);
    await estimateSources(real);
    await estimateSources(orders.filter(o => !o.source));
    const d7 = Date.now() - 7 * 864e5;
    return { orders, filters: cnt, sources: { d7: bySource(real.filter(o => new Date(o.created_at).getTime() > d7)), d30: bySource(real) } };
  },

  async carts() {
    const carts = await q(`SELECT * FROM carts WHERE ordered_at IS NULL AND value_cents > 0 AND updated_at < now() - interval '1 hour' AND updated_at > now() - interval '30 days' ORDER BY updated_at DESC LIMIT 300`);
    let stripeRows = null, stripeError = null;
    const accs = await accounts();
    for (const a of accs) {
      try {
        const s = await stripe('checkout/sessions', { params: { status: 'expired', limit: 50 }, key: a.secret });
        stripeRows = (stripeRows || []).concat(s.data.map(x => ({ id: x.id, created: x.created * 1000, email: x.customer_details?.email || x.customer_email || null, name: x.customer_details?.name || null,
          skus: x.metadata?.skus || '', amount: x.amount_total, currency: x.currency, livemode: x.livemode, account: a.label })));
      } catch (e) { stripeError = (stripeError ? stripeError + ' · ' : '') + a.label + ': ' + e.message; }
    }
    if (stripeRows) stripeRows.sort((a, b) => b.created - a.created);
    const keys = { secret: accs.length ? 1 : null };
    return { carts, reached: carts.filter(c => c.checkout_at).length, value: carts.reduce((a, c) => a + n(c.value_cents), 0), stripe: stripeRows, stripe_error: stripeError, stripe_connected: !!keys.secret };
  },

  async products() {
    const [inv, sale, low] = await Promise.all([inventory(), getSale(), getSetting('low_stock')]);
    const views = await q(`SELECT handle, count(*)::int AS n FROM events WHERE type = 'pv' AND handle IS NOT NULL AND ts > now() - interval '30 days' GROUP BY 1`);
    const adds = await q(`SELECT sku, count(*)::int AS n FROM events WHERE type = 'atc' AND sku IS NOT NULL AND ts > now() - interval '30 days' GROUP BY 1`);
    const sold = await q(`SELECT i->>'sku' AS sku, sum((i->>'qty')::int)::int AS n FROM orders, jsonb_array_elements(items) i WHERE ${REAL} AND created_at > now() - interval '30 days' GROUP BY 1`);
    const V = new Map(views.map(r => [r.handle, r.n])), A = new Map(adds.map(r => [r.sku, r.n])), S = new Map(sold.map(r => [r.sku, r.n]));
    const live = saleLive(sale);
    return { low: low ?? 5, sale: live ? { name: sale.name, pct: sale.pct } : null, deploy_hook: !!(await getSetting('deploy_hook')),
      products: PRODUCTS.map(p => {
        const i = inv.get(p.sku) || { stock: 0, price_cents: null };
        const pct = live ? salePct(sale, p.dept) : 0;
        return { sku: p.sku, handle: p.handle, name: p.name, dept: p.dept, img: p.img[0] || '', catalog_cents: p.price_cents, price_cents: i.price_cents, stock: i.stock,
          sale_pct: pct, pay_cents: applyPct(i.price_cents ?? p.price_cents, pct), views: V.get(p.handle) || 0, adds: A.get(p.sku) || 0, sold: S.get(p.sku) || 0 };
      }) };
  },

  async sale() {
    return { sale: saleInfo(await getSale()), depts: DEPTS, tz: TZ };
  },

  async customers() {
    const rows = await q(`SELECT lower(email) AS email, (array_agg(name ORDER BY created_at DESC))[1] AS name, (array_agg(phone ORDER BY created_at DESC) FILTER (WHERE phone IS NOT NULL))[1] AS phone,
      count(*)::int AS orders, sum(total_cents)::float8 AS spent, min(created_at) AS first, max(created_at) AS last, (array_agg(shipping ORDER BY created_at DESC))[1] AS shipping
      FROM orders WHERE ${REAL} AND email IS NOT NULL GROUP BY 1 ORDER BY spent DESC LIMIT 500`);
    return { customers: rows };
  },

  async messages() {
    return { messages: await q(`SELECT * FROM messages ORDER BY created_at DESC LIMIT 300`) };
  },

  async newsletter() {
    const subs = await q(`SELECT id, email, created_at, source, unsubscribed_at FROM subscribers ORDER BY created_at DESC LIMIT 5000`);
    const active = subs.filter(s => !s.unsubscribed_at);
    return { subscribers: subs, total: active.length, new7: active.filter(s => Date.now() - new Date(s.created_at).getTime() < 7 * 864e5).length };
  },

  async notify() {
    const cfg = await notifyConfig();
    let resend = null;
    if (cfg.resend) {
      resend = { connected: true, from_name: cfg.resend.from_name, from_email: cfg.resend.from_email, key_last4: cfg.resend.key_last4, domain: cfg.resend.domain, domain_status: cfg.resend.domain_status };
      if (cfg.resend.domain_status !== 'verified') {
        const st = await resendDomain(decrypt(cfg.resend.key), cfg.resend.from_email).catch(e => ({ status: 'error: ' + e.message }));
        resend.domain_status = st.status;
        await setSetting('notify', { ...cfg, resend: { ...cfg.resend, domain: st.domain || cfg.resend.domain, domain_status: st.status } });
      }
    }
    const log = await q(`SELECT id, ts, channel, kind, ref, recipient, subject, ok, error FROM email_log ORDER BY ts DESC LIMIT 60`);
    const T = cfg.telegram;
    return { resend, telegram: T ? { connected: true, chat_id: T.chat_id, chat_title: T.chat_title || null, bot: T.bot || null, token_last4: T.token_last4, quiet: !!T.quiet, thread_id: T.thread_id || '' } : null,
      tg_alerts: TG_ALERTS.map(([kind, label]) => ({ kind, label, on: tgOn(cfg, kind) })),
      templates: KINDS.map(k => ({ kind: k, label: KIND_LABEL[k], on: !!cfg.templates[k] })), log };
  },
  async email_view(range, url) {
    const r = await q(`SELECT id, ts, channel, kind, recipient, subject, ok, error, html FROM email_log WHERE id = $1`, [n(url.searchParams.get('id'))]);
    if (!r.length) throw Object.assign(new Error('Not found.'), { status: 404 });
    return { email: r[0] };
  },
  async template_preview(range, url) {
    const kind = url.searchParams.get('kind');
    if (!KINDS.includes(kind)) throw Object.assign(new Error('Unknown template.'), { status: 400 });
    return renderEmail(kind, sampleData(kind));
  },

  async analytics(range) {
    const R = `ts > now() - interval '${range} days'`;
    const [k] = await q(`SELECT count(DISTINCT vid)::int AS visitors, count(*) FILTER (WHERE type = 'pv')::int AS views,
      count(DISTINCT vid) FILTER (WHERE type = 'pv' AND handle IS NOT NULL)::int AS product_viewers, count(DISTINCT vid) FILTER (WHERE type = 'atc')::int AS adders,
      count(DISTINCT vid) FILTER (WHERE type = 'co')::int AS checkouts FROM events WHERE ${R}`);
    const [o] = await q(`SELECT count(*)::int AS n, COALESCE(sum(total_cents), 0)::float8 AS revenue FROM orders WHERE ${REAL} AND created_at > now() - interval '${range} days'`);
    const pages = await q(`SELECT path, count(*)::int AS views, count(DISTINCT vid)::int AS visitors FROM events WHERE type = 'pv' AND ${R} GROUP BY 1 ORDER BY views DESC LIMIT 12`);
    const pv = await q(`SELECT handle, count(*)::int AS n FROM events WHERE type = 'pv' AND handle IS NOT NULL AND ${R} GROUP BY 1`);
    const atc = await q(`SELECT sku, count(*)::int AS n FROM events WHERE type = 'atc' AND sku IS NOT NULL AND ${R} GROUP BY 1`);
    const A = new Map(atc.map(r => [r.sku, r.n]));
    const prodMap = new Map();
    for (const r of pv) { const p = PRODUCTS.find(x => x.handle === r.handle); if (p) prodMap.set(p.sku, { name: p.name, handle: p.handle, views: r.n, adds: A.get(p.sku) || 0 }); }
    for (const r of atc) if (!prodMap.has(r.sku)) { const p = BY_SKU.get(r.sku); if (p) prodMap.set(p.sku, { name: p.name, handle: p.handle, views: 0, adds: r.n }); }
    const products = [...prodMap.values()].sort((a, b) => (b.views + b.adds * 5) - (a.views + a.adds * 5)).slice(0, 12);
    const firsts = await q(`SELECT DISTINCT ON (vid) vid, ref FROM events WHERE ${R} AND ref IS NOT NULL ORDER BY vid, ts`);
    const refs = new Map();
    for (const f of firsts) { const d = refDomain(f.ref); if (d) refs.set(d, (refs.get(d) || 0) + 1); }
    const referrers = [...refs].map(([site, visitors]) => ({ site, visitors })).sort((a, b) => b.visitors - a.visitors).slice(0, 10);
    const direct = k.visitors - referrers.reduce((a, r) => a + r.visitors, 0);
    const devices = await q(`SELECT COALESCE(device, 'unknown') AS name, count(DISTINCT vid)::int AS n FROM events WHERE ${R} GROUP BY 1 ORDER BY n DESC`);
    const countries = await q(`SELECT COALESCE(country, '??') AS name, count(DISTINCT vid)::int AS n FROM events WHERE ${R} GROUP BY 1 ORDER BY n DESC LIMIT 10`);
    const srcs = await q(`WITH f AS (SELECT DISTINCT ON (vid) vid, COALESCE(src, 'direct') AS src FROM events WHERE ${R} ORDER BY vid, ts)
      SELECT f.src, count(DISTINCT f.vid)::int AS visitors, count(DISTINCT e.vid) FILTER (WHERE e.type = 'pv' AND e.handle IS NOT NULL)::int AS viewers,
        count(DISTINCT e.vid) FILTER (WHERE e.type = 'atc')::int AS adders, count(DISTINCT e.vid) FILTER (WHERE e.type = 'co')::int AS checkouts
      FROM f JOIN events e ON e.vid = f.vid AND e.${R} GROUP BY 1 ORDER BY visitors DESC LIMIT 12`);
    const so = await q(`SELECT COALESCE(source, 'direct') AS src, count(*)::int AS n, COALESCE(sum(total_cents), 0)::float8 AS revenue FROM orders WHERE ${REAL} AND livemode AND created_at > now() - interval '${range} days' GROUP BY 1`);
    const SO = new Map(so.map(r => [r.src, r]));
    const sources = srcs.map(r => ({ ...r, label: sourceLabel(r.src) || 'Direct', orders: SO.get(r.src)?.n || 0, revenue: SO.get(r.src)?.revenue || 0 }));
    for (const r of so) if (!sources.find(x => x.src === r.src)) sources.push({ src: r.src, label: sourceLabel(r.src) || 'Direct', visitors: 0, viewers: 0, adders: 0, checkouts: 0, orders: r.n, revenue: r.revenue });
    return { range, sources, kpi: { visitors: k.visitors, views: k.views, orders: o.n, revenue: o.revenue },
      revenue: await revenueSeries(range), visitors: await visitorSeries(range),
      funnel: [['Visitors', k.visitors], ['Viewed a product', k.product_viewers], ['Added to basket', k.adders], ['Started checkout', k.checkouts], ['Orders', o.n]],
      pages, products, referrers: direct > 0 ? [...referrers, { site: 'Direct / unknown', visitors: direct }] : referrers, devices, countries };
  },

  async google() {
    const inv = await inventory();
    let inStock = 0, mpn = 0;
    const warn = [];
    for (const p of PRODUCTS) {
      const i = inv.get(p.sku);
      if (i ? i.stock > 0 : p.available) inStock++;
      if (!p.ean) mpn++;
      if (!p.img.length) warn.push({ sku: p.sku, name: p.name, handle: p.handle, issue: 'No image' });
      if (p.name.length > 150) warn.push({ sku: p.sku, name: p.name, handle: p.handle, issue: `Title is ${p.name.length} characters (over 150)` });
      if (!p.desc) warn.push({ sku: p.sku, name: p.name, handle: p.handle, issue: 'No description' });
    }
    return { feed_url: `${SITE}/google-feed.xml`, static_feed_url: `${SITE}/feed.xml`, items: PRODUCTS.length, in_stock: inStock, out_of_stock: PRODUCTS.length - inStock, with_mpn: mpn, warnings: warn,
      ads_id: STORE.google_ads_id || '', sale: saleInfo(await getSale()) };
  },

  async stripe(range, url) {
    const accs = await accounts();
    const tax = await automaticTax();
    const used = await q(`SELECT stripe_account_id AS id, count(*)::int AS n, coalesce(sum(total_cents), 0)::float8 AS cents FROM orders WHERE stripe_account_id IS NOT NULL AND ${REAL} AND created_at > now() - interval '30 days' GROUP BY 1`);
    const U = new Map(used.map(r => [r.id, r]));
    const rot = await rotation(), taken = await takenThisPeriod(rot.period), now = await checkoutAccount();
    const list = accs.map(a => ({ id: a.id, label: a.label, source: a.source, active: a.active, mode: modeOf(a.secret), last4: last4(a.secret), publishable: !!a.publishable,
      publishable_mode: a.publishable ? (a.publishable.startsWith('pk_live') ? 'live' : 'test') : null, orders30: U.get(a.id)?.n || 0, revenue30: U.get(a.id)?.cents || 0, limit: rot.limits[a.id] || 0, taken: taken.get(a.id) || 0 }));
    const sel = accs.find(a => a.id === url?.searchParams.get('acc')) || accs.find(a => a.active);
    const base = { accounts: list, rotation: { on: rot.on, period: rot.period }, taking: now ? { id: now.id, label: now.label, rotated: now.rotated } : null, max: 3, can_add: accs.filter(a => a.source === 'panel').length < 3, selected: sel?.id || null, connected: !!sel,
      mode: sel ? modeOf(sel.secret) : null, last4: sel ? last4(sel.secret) : null, source: sel?.source || null, env_key: !!env('STRIPE_SECRET_KEY'),
      webhook_url: `${SITE}/api/stripe-webhook`, tax, pay_methods: await payMethodsSetting(), pay_methods_all: PAY_METHODS, domain: new URL(SITE).hostname };
    if (!sel) return base;
    const key = sel.secret;
    const safe = async p => { try { return await p; } catch (e) { return { error: e.message }; } };
    const [account, balance, payouts, charges, domains] = await Promise.all([
      safe(stripe('account', { key })), safe(stripe('balance', { key })), safe(stripe('payouts', { params: { limit: 10 }, key })),
      safe(stripe('charges', { params: { limit: 12 }, key })), safe(stripe('payment_method_domains', { params: { domain_name: base.domain, limit: 5 }, key }))]);
    const req = account.requirements || {};
    return { ...base,
      account: account.error ? { error: account.error } : { id: account.id, name: account.settings?.dashboard?.display_name || account.business_profile?.name || null, charges_enabled: account.charges_enabled, payouts_enabled: account.payouts_enabled, country: account.country,
        currency: account.default_currency, due: [...(req.currently_due || []), ...(req.past_due || [])], disabled_reason: req.disabled_reason || null },
      balance: balance.error ? { error: balance.error } : { available: balance.available || [], pending: balance.pending || [] },
      payouts: payouts.error ? { error: payouts.error } : payouts.data.map(p => ({ id: p.id, amount: p.amount, currency: p.currency, status: p.status, arrival: p.arrival_date * 1000 })),
      payments: charges.error ? { error: charges.error } : charges.data.map(c => ({ id: c.id, created: c.created * 1000, email: c.billing_details?.email || c.receipt_email, brand: c.payment_method_details?.card?.brand,
        last4: c.payment_method_details?.card?.last4, amount: c.amount, refunded: c.amount_refunded, currency: c.currency, status: c.refunded ? 'refunded' : c.status, livemode: c.livemode })),
      wallet: domains.error ? { error: domains.error } : (domains.data || [])[0] ? { registered: true, apple_pay: domains.data[0].apple_pay?.status, google_pay: domains.data[0].google_pay?.status, enabled: domains.data[0].enabled } : { registered: false } };
  },

  async settings() {
    const keys = await stripeKeys();
    const tax = await automaticTax();
    const cfg = await notifyConfig();
    const [c] = await q(`SELECT (SELECT count(*) FROM events)::int AS events, (SELECT count(*) FROM orders)::int AS orders, (SELECT count(*) FROM inventory)::int AS skus, (SELECT min(ts) FROM events) AS since`);
    const { admin_key_salt, colors, ...store } = STORE;
    return { store: { ...store, site: SITE }, connections: { database: true, stripe: !!keys.secret, stripe_mode: modeOf(keys.secret), tax: tax.on, site_url: !!env('SITE_URL'), site: SITE, telegram: !!cfg.telegram, resend: !!cfg.resend },
      business: await business(), low: (await getSetting('low_stock')) ?? 5, restock: (await getSetting('auto_restock')) || { on: false, qty: 2, tg: false }, deploy_hook: !!(await getSetting('deploy_hook')), counts: c };
  },

  async packing(range, url) {
    const r = await q(`SELECT * FROM orders WHERE id = $1`, [n(url.searchParams.get('id'))]);
    if (!r.length) throw Object.assign(new Error('Not found.'), { status: 404 });
    const o = r[0];
    return { order: { number: orderNo(o.id), name: o.name, shipping: o.shipping, gift: o.gift, created_at: o.created_at, items: (o.items || []).map(i => ({ qty: i.qty, name: i.name, sku: i.sku })) },
      store: { name: STORE.name, returns: SITE + (STORE.returns_path || '/') } };
  },
};

async function resendDomain(key, fromEmail) {
  const domain = String(fromEmail || '').split('@')[1] || '';
  const r = await fetch('https://api.resend.com/domains', { headers: { authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const d = await r.json();
  const hit = (d.data || []).find(x => x.name === domain);
  return { domain, status: hit ? hit.status : 'not added in Resend' };
}

// ---------------------------------------------------------------- actions
async function getOrder(id) {
  const r = await q(`SELECT * FROM orders WHERE id = $1`, [n(id)]);
  if (!r.length) throw Object.assign(new Error('Order not found.'), { status: 404 });
  return r[0];
}
const ACTIONS = {

  async business_save({ legal, ytunnus, phone, address, show }) {
    const b = { legal: String(legal || '').trim().slice(0, 120), ytunnus: String(ytunnus || '').trim().slice(0, 12), phone: String(phone || '').trim().slice(0, 30), address: String(address || '').trim().slice(0, 160), show: show !== false };
    if (b.ytunnus && !ytunnusOk(b.ytunnus)) throw Object.assign(new Error(`${b.ytunnus} is not a valid Y-tunnus (format 1234567-8, the last digit is a check digit).`), { status: 400 });
    if (b.phone && !/^\+?[0-9 ()-]{6,20}$/.test(b.phone)) throw Object.assign(new Error('Phone: use digits, spaces and an optional + (e.g. +358 40 123 4567).'), { status: 400 });
    await setSetting('business', b);
    return { ok: true };
  },
  async stripe_webhook_create() {
    const act = (await accounts()).find(a => a.active);
    if (!act) throw Object.assign(new Error('Connect Stripe first.'), { status: 400 });
    const url = `${SITE}/api/stripe-webhook`;
    const list = await stripe('webhook_endpoints', { params: { limit: 100 }, key: act.secret });
    const old = (list.data || []).find(w => w.url === url);
    const params = { url, description: `${STORE.name} orders` }; WEBHOOK_EVENTS.forEach((e, i) => { params[`enabled_events[${i}]`] = e; });
    const w = old ? await stripe(`webhook_endpoints/${old.id}`, { method: 'POST', key: act.secret, params: { ...params, disabled: 'false' } }) : await stripe('webhook_endpoints', { method: 'POST', key: act.secret, params });
    return { ok: true, id: w.id, updated: !!old };
  },
  async order_refund({ id, amount_cents, restock, reason }) {
    const o = await getOrder(id);
    if (!o.paid || !o.payment_intent) throw Object.assign(new Error('This order was not paid online, so there is nothing to refund in Stripe.'), { status: 400 });
    const left = o.total_cents - n(o.refunded_cents), amt = Math.round(n(amount_cents) || left);
    if (amt <= 0 || amt > left) throw Object.assign(new Error(`You can refund at most ${money(left)}.`), { status: 400 });
    const accs = await accounts();
    const order = accs.find(a => a.id === o.stripe_account_id) ? [accs.find(a => a.id === o.stripe_account_id), ...accs.filter(a => a.id !== o.stripe_account_id)] : accs;
    let r = null, last = null;
    for (const a of order) {
      try { r = await stripe('refunds', { method: 'POST', key: a.secret, params: { payment_intent: o.payment_intent, amount: amt, reason: reason === 'fraud' ? 'fraudulent' : 'requested_by_customer', 'metadata[order]': orderNo(o.id) } }); break; }
      catch (e) { last = e; if (e.stripeStatus !== 404 && !/No such payment_intent/i.test(e.message)) throw e; }
    }
    if (!r) throw last || new Error('Refund failed.');
    const total = n(o.refunded_cents) + amt, full = total >= o.total_cents;
    const note = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC: refunded ${money(amt)} (${r.id}, ${r.status})`;
    await q(`UPDATE orders SET refunded_cents = $2, status = CASE WHEN $3 THEN 'refunded' ELSE status END, notes = trim(both E'\n' from coalesce(notes, '') || E'\n' || $4) WHERE id = $1`, [o.id, total, full, note]);
    if (full && restock) for (const it of o.items || []) { const sku = String(it.sku || '').split('~')[0]; if (sku && BY_SKU.has(sku)) await q(`UPDATE inventory SET stock = stock + $2, updated_at = now() WHERE sku = $1`, [sku, Math.max(1, n(it.qty))]); }
    return { ok: true, refund: r.id, status: r.status, amount: amt, full };
  },
  async products_save({ items }) {
    if (!Array.isArray(items) || !items.length) throw Object.assign(new Error('Nothing to save.'), { status: 400 });
    if (items.length > 2000) throw Object.assign(new Error('Too many products in one save (max 2000).'), { status: 400 });
    let stocks = 0, prices = 0, priceChanged = false;
    for (const it of items) {
      const p = BY_SKU.get(String(it.sku));
      if (!p) throw Object.assign(new Error(`Unknown SKU ${it.sku}.`), { status: 400 });
      if (it.stock !== undefined) {
        const s = Number(it.stock);
        if (!Number.isInteger(s) || s < 0 || s > 100000) throw Object.assign(new Error(`Stock for ${p.sku} must be a whole number 0–100,000.`), { status: 400 });
        await q(`UPDATE inventory SET stock = $2, updated_at = now() WHERE sku = $1`, [p.sku, s]); stocks++;
      }
      if (it.price !== undefined) {
        let cents = null;
        const raw = String(it.price ?? '').trim().replace(',', '.');
        if (raw !== '') {
          if (!/^\d+(\.\d{1,2})?$/.test(raw)) throw Object.assign(new Error(`Price for ${p.sku} must look like 299.00.`), { status: 400 });
          cents = Math.round(Number(raw) * 100);
          if (cents < 100 || cents > 10000000) throw Object.assign(new Error(`Price for ${p.sku} must be between 1.00 and 100,000.00.`), { status: 400 });
          if (cents === p.price_cents) cents = null;
        }
        await q(`UPDATE inventory SET price_cents = $2, updated_at = now() WHERE sku = $1`, [p.sku, cents]); prices++; priceChanged = true;
      }
    }
    let rebuild = null;
    const hook = priceChanged ? await deployHook() : null;
    if (hook) {
      try { const r = await fetch(hook, { method: 'POST', signal: AbortSignal.timeout(6000) }); rebuild = r.ok ? 'started' : 'failed'; } catch { rebuild = 'failed'; }
    }
    return { ok: true, stocks, prices, rebuild, hook: !!hook };
  },

  async sale_save({ sale }) {
    const s = sale || {};
    const name = String(s.name || '').trim();
    if (name.length < 1 || name.length > 40) throw Object.assign(new Error('Name must be 1–40 characters.'), { status: 400 });
    const pct = Number(s.pct);
    if (!Number.isInteger(pct) || pct < 1 || pct > 90) throw Object.assign(new Error('Main discount must be a whole number 1–90.'), { status: 400 });
    const start = new Date(s.start), end = new Date(s.end);
    if (isNaN(start) || isNaN(end)) throw Object.assign(new Error('Start and end are required.'), { status: 400 });
    if (end <= start) throw Object.assign(new Error('End must be after start.'), { status: 400 });
    const cats = {};
    for (const [d, v] of Object.entries(s.cats || {})) {
      if (!DEPTS.includes(d) || v === '' || v === null || v === undefined) continue;
      const x = Number(v);
      if (!Number.isInteger(x) || x < 0 || x > 90) throw Object.assign(new Error(`Discount for ${d} must be 0–90.`), { status: 400 });
      cats[d] = x;
    }
    const value = { enabled: !!s.enabled, name, pct, cats, strike: !!s.strike, theme: s.theme === 'christmas' ? 'christmas' : null, start: start.toISOString(), end: end.toISOString() };
    await setSetting('sale', value);
    return { ok: true, sale: saleInfo(value) };
  },
  async sale_stop() {
    const s = (await getSetting('sale')) || {};
    await setSetting('sale', { ...s, enabled: false });
    return { ok: true };
  },

  async order_ship({ id, carrier, tracking }) {
    const o = await getOrder(id);
    carrier = String(carrier || '').trim().slice(0, 60); tracking = String(tracking || '').trim().slice(0, 80);
    if (!tracking) throw Object.assign(new Error('Enter a tracking number.'), { status: 400 });
    const r = (await q(`UPDATE orders SET status = 'shipped', tracking_carrier = $2, tracking_number = $3, shipped_at = now() WHERE id = $1 RETURNING *`, [o.id, carrier, tracking]))[0];
    let email = null;
    if (r.email) email = await sendTemplate('shipped', r.email, { order: r }, `${r.id}:${tracking}`);
    await telegram(`🚚 <b>${orderNo(r.id)} shipped</b> · ${tgEsc(r.name || r.email || '')}\n${tgEsc(carrier)} <code>${tgEsc(tracking)}</code>`, 'status', `ship:${r.id}:${tracking}`).catch(() => {});
    return { ok: true, email };
  },
  async order_status({ id, status }) {
    if (!STATUSES.includes(status)) throw Object.assign(new Error('Unknown status.'), { status: 400 });
    const o = await getOrder(id);
    const r = (await q(`UPDATE orders SET status = $2 WHERE id = $1 RETURNING *`, [o.id, status]))[0];
    let email = null;
    if (status !== o.status && ['refunded', 'cancelled'].includes(status) && r.email) email = await sendTemplate(status, r.email, { order: r }, String(r.id));
    if (status !== o.status) await telegram(`${{ refunded: '↩️', cancelled: '❌', delivered: '📦', shipped: '🚚', paid: '💶' }[status] || '•'} <b>${orderNo(r.id)} is now ${status}</b> · ${tgEsc(r.name || r.email || '')} · ${money(r.total_cents)}`, 'status', null).catch(() => {});
    return { ok: true, email };
  },
  async order_note({ id, note }) {
    const o = await getOrder(id);
    await q(`UPDATE orders SET notes = $2 WHERE id = $1`, [o.id, String(note || '').slice(0, 5000)]);
    return { ok: true };
  },
  async cart_remove({ vid }) {
    await q(`DELETE FROM carts WHERE vid = $1`, [String(vid || '')]);
    return { ok: true };
  },
  async message_handled({ id, handled }) {
    await q(`UPDATE messages SET handled = $2 WHERE id = $1`, [n(id), !!handled]);
    return { ok: true };
  },
  async unsubscribe({ id }) {
    await q(`UPDATE subscribers SET unsubscribed_at = now() WHERE id = $1 AND unsubscribed_at IS NULL`, [n(id)]);
    return { ok: true };
  },

  async resend_save({ key, from_name, from_email }) {
    const cfg = await notifyConfig();
    const old = cfg.resend || {};
    const k = String(key || '').trim() || (old.key ? decrypt(old.key) : '');
    if (!k) throw Object.assign(new Error('Enter the Resend API key.'), { status: 400 });
    if (!isEmail(from_email)) throw Object.assign(new Error('Enter a valid From email.'), { status: 400 });
    const st = await resendDomain(k, from_email);
    await setSetting('notify', { ...cfg, resend: { key: encrypt(k), key_last4: last4(k), from_name: String(from_name || STORE.name).slice(0, 60), from_email: String(from_email).trim(), domain: st.domain, domain_status: st.status } });
    return { ok: true, domain_status: st.status };
  },
  async resend_remove() { const cfg = await notifyConfig(); delete cfg.resend; await setSetting('notify', cfg); return { ok: true }; },
  async telegram_detect({ token }) {
    const cfg = await notifyConfig();
    const t = String(token || '').trim() || (cfg.telegram ? decrypt(cfg.telegram.token) : '');
    if (!/^\d+:[\w-]{20,}$/.test(t)) throw Object.assign(new Error('Paste the bot token from @BotFather first (it looks like 123456789:AA…).'), { status: 400 });
    const me = await tgCall(t, 'getMe');
    if (!me.ok) throw Object.assign(new Error('Telegram does not accept this token. Copy it again from @BotFather.'), { status: 400 });
    const up = await tgCall(t, 'getUpdates', { limit: 100, allowed_updates: ['message', 'my_chat_member', 'channel_post'] });
    if (!up.ok) throw Object.assign(new Error('Telegram: ' + (up.error || 'could not read updates')), { status: 400 });
    const chats = new Map();
    for (const u of up.result || []) {
      const c = (u.message || u.my_chat_member || u.channel_post || {}).chat;
      if (c) chats.set(String(c.id), { id: String(c.id), title: c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || String(c.id), type: c.type,
        left: u.my_chat_member ? ['left', 'kicked'].includes(u.my_chat_member.new_chat_member?.status) : chats.get(String(c.id))?.left || false });
    }
    const list = [...chats.values()].filter(c => !c.left).sort((a, b) => (a.type === 'private') - (b.type === 'private'));
    return { ok: true, bot: me.result.username, chats: list };
  },
  async telegram_save({ token, chat_id, chat_title, quiet, thread_id }) {
    const cfg = await notifyConfig();
    const t = String(token || '').trim() || (cfg.telegram ? decrypt(cfg.telegram.token) : '');
    if (!/^\d+:[\w-]{20,}$/.test(t)) throw Object.assign(new Error('That does not look like a Telegram bot token.'), { status: 400 });
    chat_id = String(chat_id || cfg.telegram?.chat_id || '').trim();
    if (!/^-?\d{3,20}$|^@\w{4,}$/.test(chat_id)) throw Object.assign(new Error('Choose your group (click "Find my group") or enter the chat id, a number like -1001234567890.'), { status: 400 });
    thread_id = String(thread_id ?? cfg.telegram?.thread_id ?? '').trim();
    if (thread_id && !/^\d{1,12}$/.test(thread_id)) throw Object.assign(new Error('Topic id is a number. Leave it empty if the group has no topics.'), { status: 400 });
    const me = await tgCall(t, 'getMe');
    if (!me.ok) throw Object.assign(new Error('Telegram does not accept this token.'), { status: 400 });
    const ch = await tgCall(t, 'getChat', { chat_id });
    if (!ch.ok) throw Object.assign(new Error('The bot cannot see this chat. Add the bot to the group first, then try again.'), { status: 400 });
    await setSetting('notify', { ...cfg, telegram: { ...(cfg.telegram || {}), token: encrypt(t), token_last4: last4(t), bot: me.result.username, chat_id,
      chat_title: ch.result.title || chat_title || null, quiet: quiet === undefined ? !!cfg.telegram?.quiet : !!quiet, thread_id } });
    await telegram(`✅ <b>${tgEsc(STORE.name)} alerts are connected</b>\nThis chat will get new orders, messages and more. Choose which alerts in the admin panel.`, 'test', 'connected', { link: adminLink('notify', 'Choose alerts') });
    return { ok: true, title: ch.result.title || chat_id };
  },
  async telegram_alerts({ kind, on, quiet }) {
    const cfg = await notifyConfig();
    if (!cfg.telegram) throw Object.assign(new Error('Connect Telegram first.'), { status: 400 });
    const T = { ...cfg.telegram, alerts: { ...(cfg.telegram.alerts || {}) } };
    if (kind) { if (!TG_ALERTS.some(a => a[0] === kind)) throw Object.assign(new Error('Unknown alert.'), { status: 400 }); T.alerts[kind] = !!on; }
    if (quiet !== undefined) T.quiet = !!quiet;
    await setSetting('notify', { ...cfg, telegram: T });
    return { ok: true };
  },
  async telegram_test({ kind }) {
    const samples = {
      order: () => orderAlert({ id: 0, total_cents: 128990, livemode: false, paid: true, stripe_account: 'Stripe 1', shipping_cents: 0, source: 'google_ads',
        items: [{ qty: 1, name: 'Espressokone kahvimyllyllä', total_cents: 119000 }, { qty: 2, name: 'Paistinpannu 28 cm', total_cents: 9990 }],
        name: 'Matti Meikäläinen', email: 'matti@example.fi', phone: '+358 40 123 4567', shipping: { name: 'Matti Meikäläinen', address: { line1: 'Mannerheimintie 1', postal_code: '00100', city: 'Helsinki', country: 'FI' } } }),
    };
    const text = (samples[kind] ? '🧪 <i>Sample alert</i>\n\n' + samples[kind]() : `🔔 <b>Test alert</b> from the ${tgEsc(STORE.name)} admin panel.\nIf you see this, alerts work.`);
    const r = await telegram(text, 'test', 'test', { link: adminLink(kind === 'order' ? 'orders' : 'notify') });
    if (!r.ok) throw Object.assign(new Error(r.error || 'Telegram is not connected.'), { status: 400 });
    return { ok: true };
  },
  async telegram_remove() { const cfg = await notifyConfig(); delete cfg.telegram; await setSetting('notify', cfg); return { ok: true }; },
  async template_toggle({ kind, on }) {
    if (!KINDS.includes(kind)) throw Object.assign(new Error('Unknown template.'), { status: 400 });
    const cfg = await notifyConfig();
    cfg.templates = { ...cfg.templates, [kind]: !!on };
    await setSetting('notify', cfg);
    return { ok: true };
  },
  async template_test({ kind, to }) {
    if (!KINDS.includes(kind)) throw Object.assign(new Error('Unknown template.'), { status: 400 });
    if (!isEmail(to)) throw Object.assign(new Error('Enter an email address.'), { status: 400 });
    const { subject, html } = renderEmail(kind, sampleData(kind));
    const r = await sendEmail({ kind, to, subject, html, test: true });
    if (!r.ok) throw Object.assign(new Error(r.error || 'Not sent.'), { status: 400 });
    return { ok: true };
  },
  async email_resend({ id }) {
    const r = await q(`SELECT * FROM email_log WHERE id = $1`, [n(id)]);
    if (!r.length) throw Object.assign(new Error('Not found.'), { status: 404 });
    const e = r[0];
    if (e.channel === 'telegram') { const t = await telegram(e.html, e.kind, e.ref, { force: true }); if (!t.ok) throw Object.assign(new Error(t.error), { status: 400 }); return { ok: true }; }
    const s = await sendEmail({ kind: e.kind, ref: e.ref === 'test' ? null : e.ref, to: e.recipient, subject: e.subject.replace(/^\[Test\] /, ''), html: e.html, test: e.ref === 'test' });
    if (s.skipped === 'duplicate') return { ok: true, note: 'Already delivered once.' };
    if (!s.ok) throw Object.assign(new Error(s.error || 'Not sent.'), { status: 400 });
    return { ok: true };
  },

  async stripe_save({ id, label, secret, publishable }) {
    secret = String(secret || '').trim(); publishable = String(publishable || '').trim();
    if (!/^(sk|rk)_(test|live)_\w+$/.test(secret)) throw Object.assign(new Error('The secret key starts with sk_live_ or sk_test_.'), { status: 400 });
    if (publishable && !/^pk_(test|live)_\w+$/.test(publishable)) throw Object.assign(new Error('The publishable key starts with pk_live_ or pk_test_.'), { status: 400 });
    if (publishable && modeOf(secret) !== (publishable.startsWith('pk_live') ? 'live' : 'test')) throw Object.assign(new Error('Both keys must be from the same mode (live or test).'), { status: 400 });
    if ((await accounts()).some(a => a.secret === secret && a.id !== id)) throw Object.assign(new Error('This key is already saved.'), { status: 400 });
    await stripe('checkout/sessions', { params: { limit: 1 }, key: secret });
    const rec = await saveAccount({ id: id || null, label, secret, publishable });
    return { ok: true, id: rec.id, mode: modeOf(secret) };
  },
  async stripe_publishable({ id, publishable }) {
    publishable = String(publishable || '').trim();
    if (!/^pk_(test|live)_\w+$/.test(publishable)) throw Object.assign(new Error('The publishable key starts with pk_live_ or pk_test_.'), { status: 400 });
    const saved = (await getSetting('stripe_accounts')) || [];
    const a = saved.find(x => x.id === id), full = (await accounts()).find(x => x.id === id);
    if (!a || !full) throw Object.assign(new Error('Account not found.'), { status: 404 });
    if (modeOf(full.secret) !== (publishable.startsWith('pk_live') ? 'live' : 'test')) throw Object.assign(new Error('Both keys must be from the same mode (live or test).'), { status: 400 });
    a.publishable = publishable; await setSetting('stripe_accounts', saved);
    return { ok: true };
  },
  async stripe_pay_methods({ methods }) {
    const list = ['card', ...(Array.isArray(methods) ? methods : []).filter(m => m !== 'card' && PAY_METHODS[m])];
    await setSetting('pay_methods', [...new Set(list)]);
    return { ok: true };
  },
  async stripe_rename({ id, label }) {
    const saved = (await getSetting('stripe_accounts')) || [];
    const a = saved.find(x => x.id === id);
    label = String(label || '').trim().slice(0, 40);
    if (!a || !label) throw Object.assign(new Error('Enter a name.'), { status: 400 });
    a.label = label; await setSetting('stripe_accounts', saved);
    return { ok: true };
  },
  async stripe_activate({ id }) {
    if (!(await accounts()).some(a => a.id === id)) throw Object.assign(new Error('Account not found.'), { status: 404 });
    await setSetting('stripe_active', { id });
    return { ok: true };
  },
  async stripe_test({ id }) {
    const k = (await accounts()).find(a => id ? a.id === id : a.active);
    if (!k) throw Object.assign(new Error('Stripe is not connected.'), { status: 400 });
    await stripe('checkout/sessions', { params: { limit: 1 }, key: k.secret });
    return { ok: true, mode: modeOf(k.secret) };
  },
  async stripe_remove({ id }) {
    if (!id || id === 'env') throw Object.assign(new Error('This key is set in Netlify. Remove STRIPE_SECRET_KEY there.'), { status: 400 });
    await removeAccount(id); return { ok: true };
  },
  async stripe_rotation_save({ on, period, limits }) {
    if (!PERIODS[period]) throw Object.assign(new Error('Choose day, week or month.'), { status: 400 });
    const ids = new Set((await accounts()).map(a => a.id)), clean = {};
    for (const [id, eur] of Object.entries(limits || {})) {
      if (!ids.has(id) || eur === '' || eur === null) continue;
      const c = Math.round(Number(String(eur).replace(',', '.')) * 100);
      if (!Number.isFinite(c) || c < 0 || c > 1e10) throw Object.assign(new Error('Enter amounts in euros, for example 2000.'), { status: 400 });
      if (c > 0) clean[id] = c;
    }
    if (on && !Object.keys(clean).length) throw Object.assign(new Error('Enter an amount for at least one account.'), { status: 400 });
    await setSetting('stripe_rotation', { on: !!on, period, limits: clean });
    return { ok: true };
  },
  async stripe_tax({ on }) { await setSetting('stripe_tax', { on: !!on }); return { ok: true }; },
  async stripe_domain_register({ id }) {
    const k = (await accounts()).find(a => id ? a.id === id : a.active);
    const r = await stripe('payment_method_domains', { method: 'POST', params: { domain_name: new URL(SITE).hostname }, key: k?.secret });
    return { ok: true, id: r.id };
  },

  async settings_low({ value }) {
    const v = Number(value);
    if (!Number.isInteger(v) || v < 0 || v > 1000) throw Object.assign(new Error('Enter a whole number 0–1000.'), { status: 400 });
    await setSetting('low_stock', v);
    return { ok: true };
  },
  async settings_restock({ on, qty, tg }) {
    const v = Number(qty);
    if (!Number.isInteger(v) || v < 1 || v > 1000) throw Object.assign(new Error('Quantity must be 1–1000.'), { status: 400 });
    await setSetting('auto_restock', { on: !!on, qty: v, tg: !!tg });
    return { ok: true };
  },
  async deploy_hook_save({ url }) {
    url = String(url || '').trim();
    if (!/^https:\/\/api\.netlify\.com\/build_hooks\/[a-f0-9]{16,40}$/.test(url)) throw Object.assign(new Error('The build hook looks like https://api.netlify.com/build_hooks/<id>.'), { status: 400 });
    await setSetting('deploy_hook', { url: encrypt(url) });
    return { ok: true };
  },
  async deploy_hook_remove() { await setSetting('deploy_hook', null); return { ok: true }; },
};
