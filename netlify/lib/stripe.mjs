// Stripe over plain REST (no SDK). Several Stripe accounts can be saved; one is active for new checkouts.
import crypto from 'node:crypto';
import { env, q, TZ, getSetting, setSetting, decrypt, encrypt, httpError, money } from './core.mjs';
import { telegram, tgEsc, adminLink } from './notify.mjs';

export const modeOf = key => !key ? null : key.startsWith('sk_live') || key.startsWith('rk_live') ? 'live' : 'test';
const MAX_ACCOUNTS = 3;

// All accounts: the env key (if set) plus the ones saved in the panel.
export async function accounts() {
  const list = [];
  const envSecret = env('STRIPE_SECRET_KEY');
  if (envSecret) list.push({ id: 'env', label: 'Netlify env', secret: envSecret, publishable: env('STRIPE_PUBLISHABLE_KEY') || '', source: 'env' });
  const saved = (await getSetting('stripe_accounts')) || [];
  const legacy = await getSetting('stripe');
  if (legacy && !saved.length) saved.push({ id: 'acc1', label: 'Stripe 1', secret: legacy.secret, publishable: legacy.publishable || '', saved_at: legacy.saved_at });
  for (const a of saved) { const s = decrypt(a.secret); if (s) list.push({ id: a.id, label: a.label, secret: s, publishable: a.publishable || '', source: 'panel', saved_at: a.saved_at }); }
  const activeId = (await getSetting('stripe_active'))?.id;
  const active = list.find(a => a.id === activeId) || list[0] || null;
  for (const a of list) a.active = a === active;
  return list;
}
export async function stripeKeys() {
  const a = (await accounts()).find(x => x.active);
  return a ? { secret: a.secret, publishable: a.publishable, source: a.source, id: a.id, label: a.label } : { secret: null, publishable: '', source: null };
}
export async function saveAccount({ id, label, secret, publishable }) {
  const saved = (await getSetting('stripe_accounts')) || [];
  const legacy = await getSetting('stripe');
  if (legacy && !saved.length) { saved.push({ id: 'acc1', label: 'Stripe 1', secret: legacy.secret, publishable: legacy.publishable || '', saved_at: legacy.saved_at }); await setSetting('stripe', null); }
  const i = id ? saved.findIndex(a => a.id === id) : -1;
  if (i < 0 && saved.length >= MAX_ACCOUNTS) throw httpError(400, `You can save up to ${MAX_ACCOUNTS} Stripe accounts.`);
  const rec = { id: i >= 0 ? saved[i].id : 'acc' + crypto.randomBytes(4).toString('hex'), label: String(label || '').trim().slice(0, 40) || `Stripe ${saved.length + 1}`,
    secret: encrypt(secret), publishable, saved_at: new Date().toISOString() };
  if (i >= 0) saved[i] = rec; else saved.push(rec);
  await setSetting('stripe_accounts', saved);
  if (saved.length === 1 && !env('STRIPE_SECRET_KEY')) await setSetting('stripe_active', { id: rec.id });
  return rec;
}
export async function removeAccount(id) {
  const saved = ((await getSetting('stripe_accounts')) || []).filter(a => a.id !== id);
  await setSetting('stripe_accounts', saved);
  if (id === 'acc1') await setSetting('stripe', null);
  const act = await getSetting('stripe_active');
  if (act && act.id === id) await setSetting('stripe_active', saved[0] ? { id: saved[0].id } : null);
}

function form(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(v)}`);
  }
  return out.join('&');
}
export const API_LATEST = '2026-12-16.endive';
export async function stripe(path, { method = 'GET', params, key, version } = {}) {
  const secret = key || (await stripeKeys()).secret;
  if (!secret) throw httpError(400, 'Stripe is not connected.');
  let url = `https://api.stripe.com/v1/${path}`;
  const opts = { method, headers: { authorization: `Bearer ${secret}`, 'stripe-version': version || '2024-06-20' } };
  if (params && method === 'GET') url += (url.includes('?') ? '&' : '?') + form(params);
  else if (params) { opts.body = form(params); opts.headers['content-type'] = 'application/x-www-form-urlencoded'; }
  const r = await fetch(url, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(httpError(r.status === 401 ? 400 : 502, 'Stripe: ' + (data.error?.message || r.status)), { stripeStatus: r.status, stripeError: data.error || {} });
  return data;
}
// A Checkout session belongs to one account: try the active one first, then the others.
export async function findSession(id, params) {
  const list = (await accounts()).sort((a, b) => b.active - a.active);
  let last;
  for (const a of list) {
    try { return { session: await stripe(`checkout/sessions/${encodeURIComponent(id)}`, { params, key: a.secret }), account: a }; }
    catch (e) { last = e; if (e.stripeStatus !== 404) throw e; }
  }
  throw last || httpError(400, 'Stripe is not connected.');
}
export async function automaticTax() {
  if (String(env('STRIPE_AUTOMATIC_TAX')).toLowerCase() === 'true') return { on: true, source: 'env' };
  const s = await getSetting('stripe_tax');
  return { on: !!(s && s.on), source: 'panel' };
}

// ---------- switch rule: after an account takes X € in a day/week/month, checkout moves to the next account ----------
export const PERIODS = { day: 'day', week: 'week', month: 'month' };
export async function rotation() {
  const r = (await getSetting('stripe_rotation')) || {};
  return { on: !!r.on, period: PERIODS[r.period] || 'month', limits: r.limits || {}, order: Array.isArray(r.order) ? r.order : [] };
}
// Amount taken per account id in the current period (store time zone), from recorded orders.
export async function takenThisPeriod(period) {
  const rows = await q(`SELECT stripe_account_id AS id, coalesce(sum(total_cents), 0)::float8 AS cents FROM orders
    WHERE stripe_account_id IS NOT NULL AND status NOT IN ('cancelled','refunded')
      AND created_at >= date_trunc($1, now() AT TIME ZONE $2) AT TIME ZONE $2 GROUP BY 1`, [PERIODS[period] || 'month', TZ]);
  return new Map(rows.map(r => [r.id, r.cents]));
}
// The account new checkouts use: the active one, unless the switch rule says it is full.
export async function checkoutAccount() {
  const list = await accounts();
  const active = list.find(a => a.active);
  if (!active) return null;
  const rot = await rotation();
  if (!rot.on || list.length < 2) return { ...active, rotated: false };
  const taken = await takenThisPeriod(rot.period);
  const ids = [...rot.order.filter(id => list.some(a => a.id === id)), ...list.map(a => a.id).filter(id => !rot.order.includes(id))];
  const start = Math.max(0, ids.indexOf(active.id));
  const ordered = [...ids.slice(start), ...ids.slice(0, start)].map(id => list.find(a => a.id === id));
  const room = a => !(rot.limits[a.id] > 0) || (taken.get(a.id) || 0) < rot.limits[a.id];
  const pick = ordered.find(room) || active;
  const last = await getSetting('stripe_taking');
  if (last?.id !== pick.id) {
    await setSetting('stripe_taking', { id: pick.id, at: new Date().toISOString() });
    if (last) {
      const prev = list.find(a => a.id === last.id);
      const per = { day: 'today', week: 'this week', month: 'this month' }[rot.period];
      const why = prev && rot.limits[prev.id] ? `\n${tgEsc(prev.label)} took ${money(taken.get(prev.id) || 0)} ${per} (max ${money(rot.limits[prev.id])}).` : '';
      await telegram(`💳 <b>Payments now go to “${tgEsc(pick.label)}”</b>${why}`, 'stripe', null, { link: adminLink('stripe', 'Open Stripe page') }).catch(() => {});
    }
  }
  return { ...pick, rotated: pick.id !== active.id };
}

// Payment methods offered on the site's own checkout (Finland). Card always on; it also shows Apple Pay / Google Pay.
export const PAY_METHODS = { card: 'Card (Visa, Mastercard) + Apple Pay / Google Pay', mobilepay: 'MobilePay', klarna: 'Klarna (invoice / instalments)', pay_by_bank: 'Pay by bank (Finnish online banks)', paypal: 'PayPal' };
export const PM_DEFAULT = ['card', 'mobilepay', 'klarna', 'pay_by_bank'];
export async function payMethodsSetting() {
  const v = await getSetting('pay_methods');
  return Array.isArray(v) ? ['card', ...v.filter(m => m !== 'card' && PAY_METHODS[m])] : PM_DEFAULT;
}
