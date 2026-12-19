// Stripe over plain REST (no SDK).
import { env, getSetting, decrypt, httpError } from './core.mjs';

export async function stripeKeys() {
  const envSecret = env('STRIPE_SECRET_KEY');
  if (envSecret) return { secret: envSecret, publishable: env('STRIPE_PUBLISHABLE_KEY') || '', source: 'env' };
  const s = await getSetting('stripe');
  const secret = s ? decrypt(s.secret) : null;
  return secret ? { secret, publishable: s.publishable || '', source: 'panel' } : { secret: null, publishable: '', source: null };
}
export const modeOf = key => !key ? null : key.startsWith('sk_live') || key.startsWith('rk_live') ? 'live' : 'test';

function form(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(v)}`);
  }
  return out.join('&');
}
export async function stripe(path, { method = 'GET', params, key } = {}) {
  const secret = key || (await stripeKeys()).secret;
  if (!secret) throw httpError(400, 'Stripe is not connected.');
  let url = `https://api.stripe.com/v1/${path}`;
  const opts = { method, headers: { authorization: `Bearer ${secret}`, 'stripe-version': '2024-06-20' } };
  if (params && method === 'GET') url += (url.includes('?') ? '&' : '?') + form(params);
  else if (params) { opts.body = form(params); opts.headers['content-type'] = 'application/x-www-form-urlencoded'; }
  const r = await fetch(url, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw httpError(r.status === 401 ? 400 : 502, 'Stripe: ' + (data.error?.message || r.status));
  return data;
}
export async function automaticTax() {
  if (String(env('STRIPE_AUTOMATIC_TAX')).toLowerCase() === 'true') return { on: true, source: 'env' };
  const s = await getSetting('stripe_tax');
  return { on: !!(s && s.on), source: 'panel' };
}
