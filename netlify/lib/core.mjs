// Shared server code: config, catalogue, database, settings, encryption, prices and sale.
import crypto from 'node:crypto';
import STORE from '../../store.config.json' with { type: 'json' };
import CATALOG_FILE from '../../data/catalog.json' with { type: 'json' };

export { STORE };
export const env = k => (globalThis.Netlify?.env?.get?.(k)) ?? process.env[k];
export const SITE = (env('SITE_URL') || STORE.site).replace(/\/$/, '');
export const TZ = STORE.tz;
export const CUR = STORE.currency;

// ---------- catalogue ----------
// A product with sizes / power options (field v) becomes one entry per variant: own SKU, price, stock and name.
export const PRODUCTS = CATALOG_FILE.products.filter(p => !p.hidden).flatMap(p => {
  const base = { handle: p.h, brand: p.b, dept: p.c, sub: p.s, available: !!p.a, img: p.img || [], desc: p.d, install: !!p.i, demo: !!p.demo };
  if (!Array.isArray(p.v) || !p.v.length) return [{ ...base, sku: p.sku, name: p.n, price_cents: Math.round(p.p * 100), from: !!p.f, ean: p.ean || '', gid: p.gid || '', cz: Array.isArray(p.cz) && p.cz.length ? p.cz : null }];
  return p.v.map((v, i) => ({ ...base, sku: v.sku, name: `${p.n} – ${v.o}`, variant: v.o, option: p.vo || '', group: p.sku, price_cents: Math.round(v.p * 100), from: false,
    ean: i === 0 ? p.ean || '' : '', gid: i === 0 ? p.gid || '' : '' }));
});
export const BY_SKU = new Map(PRODUCTS.map(p => [p.sku, p]));
// configurable products: cart key "SKU~g.i_g.iXq" (group id . option id, optional quantity). Returns the extra price and the
// chosen option names, or null when the choice is not valid (unknown option, hidden group, missing required choice).
export function configure(p, code) {
  if (!p?.cz) return code ? null : { extra_cents: 0, labels: [] };
  const sel = new Map();
  for (const part of String(code || '').split('_').filter(Boolean).slice(0, 80)) {
    const m = /^(\d+)\.(\d+)(?:x(\d{1,2}))?$/.exec(part); if (!m) return null;
    const g = +m[1], arr = sel.get(g) || []; arr.push({ i: +m[2], q: Math.max(1, Math.min(20, +(m[3] || 1))) }); sel.set(g, arr);
  }
  const chosen = new Map(); let extra = 0; const labels = [];
  for (const e of p.cz) {
    const visible = (e.if || []).every(([t, ids]) => (chosen.get(t) || []).some(i => ids.includes(i)));
    const picks = visible ? (sel.get(e.g) || []) : [];
    if (!visible && sel.has(e.g)) return null;
    if (e.t === 'c' && picks.length > 1) return null;
    if (e.r && visible && !picks.length) return null;
    const ids = [];
    for (const pk of picks) {
      const o = e.o.find(x => x.i === pk.i); if (!o) return null;
      const q = o.q ? pk.q : 1; extra += Math.round(o.d * 100) * q; ids.push(o.i);
      if (o.l) labels.push(q > 1 ? `${o.l} ×${q}` : o.l);
    }
    chosen.set(e.g, ids);
  }
  return { extra_cents: extra, labels };
}
export const BY_HANDLE = new Map([...PRODUCTS].reverse().map(p => [p.handle, p]));
export const DEPTS = [...new Set(PRODUCTS.map(p => p.dept))];
export const productUrl = p => `${SITE}/tuote/${p.handle}.html`;
export const imageUrl = p => p.img[0] ? `${SITE}/${p.img[0]}` : '';

// ---------- database ----------
let _sql;
// Netlify Database sets NETLIFY_DB_URL (and gives each deploy preview its own branch); DATABASE_URL overrides it.
export const dbUrl = () => env('DATABASE_URL') || env('NETLIFY_DB_URL') || env('NETLIFY_DATABASE_URL');
export async function q(text, params = []) {
  if (!_sql) {
    const url = dbUrl();
    if (!url) throw httpError(503, 'Database is not connected (DATABASE_URL missing).');
    const { getDatabase } = await import('@netlify/database');
    const db = env('DATABASE_URL') || env('PG_LOCAL') ? getDatabase({ connectionString: url }) : getDatabase();
    _sql = async (t, p) => (await db.pool.query(t, p)).rows;
  }
  return _sql(text, params);
}
export function httpError(status, message) { return Object.assign(new Error(message), { status }); }

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS inventory (sku text PRIMARY KEY, stock int NOT NULL DEFAULT 0 CHECK (stock >= 0), price_cents int NULL, updated_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS orders (id bigserial PRIMARY KEY, session_id text UNIQUE, created_at timestamptz NOT NULL DEFAULT now(), status text NOT NULL DEFAULT 'paid',
    email text, name text, phone text, shipping jsonb, items jsonb NOT NULL DEFAULT '[]', subtotal_cents int NOT NULL DEFAULT 0, tax_cents int NOT NULL DEFAULT 0,
    total_cents int NOT NULL DEFAULT 0, currency text, payment_intent text, livemode bool NOT NULL DEFAULT true, tracking_carrier text, tracking_number text,
    shipped_at timestamptz, notes text)`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS source text`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_cents int NOT NULL DEFAULT 0`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift jsonb`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid bool NOT NULL DEFAULT true`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS stripe_account text`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS stripe_account_id text`,
  `CREATE INDEX IF NOT EXISTS orders_created ON orders (created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS messages (id bigserial PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), name text, email text, phone text, order_ref text, message text, handled bool NOT NULL DEFAULT false)`,
  `ALTER TABLE messages ADD COLUMN IF NOT EXISTS ext_id text`,
  `CREATE UNIQUE INDEX IF NOT EXISTS messages_ext ON messages (ext_id)`,
  `CREATE TABLE IF NOT EXISTS events (id bigserial PRIMARY KEY, ts timestamptz NOT NULL DEFAULT now(), vid text, type text, path text, handle text, sku text, ref text, device text, country text)`,
  `CREATE INDEX IF NOT EXISTS events_ts ON events (ts DESC)`,
  `ALTER TABLE events ADD COLUMN IF NOT EXISTS src text`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS refunded_cents int NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS events_vid ON events (vid, ts DESC)`,
  `CREATE TABLE IF NOT EXISTS carts (vid text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), items jsonb NOT NULL DEFAULT '[]',
    value_cents int NOT NULL DEFAULT 0, checkout_at timestamptz, ordered_at timestamptz, device text, country text)`,
  `CREATE TABLE IF NOT EXISTS subscribers (id bigserial PRIMARY KEY, email text UNIQUE NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), source text, unsubscribed_at timestamptz)`,
  `CREATE TABLE IF NOT EXISTS email_log (id bigserial PRIMARY KEY, ts timestamptz NOT NULL DEFAULT now(), channel text, kind text, ref text, recipient text, subject text, ok bool, error text, html text)`,
  `CREATE INDEX IF NOT EXISTS email_log_ref ON email_log (kind, ref)`,
  `CREATE TABLE IF NOT EXISTS reminders (session_id text PRIMARY KEY, token text UNIQUE NOT NULL, email text, vid text, items jsonb, total_cents int, created_at timestamptz NOT NULL DEFAULT now(),
    due_at timestamptz, status text NOT NULL DEFAULT 'pending', claimed_at timestamptz, sent_at timestamptz)`,
  `CREATE TABLE IF NOT EXISTS email_optouts (email text PRIMARY KEY, ts timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS settings (key text PRIMARY KEY, value jsonb, updated_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS admin_fails (ts timestamptz NOT NULL DEFAULT now())`,
];
let _ready;
export function ready() {
  if (!_ready) _ready = (async () => {
    for (const s of SCHEMA) await q(s);
    await syncInventory();
  })().catch(e => { _ready = null; throw e; });
  return _ready;
}
async function syncInventory() {
  const skus = PRODUCTS.map(p => p.sku);
  await q(`DELETE FROM inventory WHERE NOT (sku = ANY($1::text[]))`, [skus]);
  await q(`INSERT INTO inventory (sku, stock) SELECT s, st FROM unnest($1::text[], $2::int[]) AS t(s, st) ON CONFLICT (sku) DO NOTHING`,
    [skus, PRODUCTS.map(p => p.available ? 50 : 0)]);
}

// ---------- settings ----------
export async function getSetting(key, def = null) {
  const r = await q(`SELECT value FROM settings WHERE key = $1`, [key]);
  return r.length ? r[0].value : def;
}
export async function setSetting(key, value) {
  if (value === null) return q(`DELETE FROM settings WHERE key = $1`, [key]);
  await q(`INSERT INTO settings (key, value, updated_at) VALUES ($1, $2::jsonb, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, JSON.stringify(value)]);
  if (key === 'sale') _sale = null;
}

// ---------- secrets (AES-256-GCM, key from ADMIN_PASSWORD) ----------
const encKey = () => crypto.scryptSync(env('ADMIN_PASSWORD') || '', STORE.admin_key_salt, 32);
export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
export function decrypt(box) {
  if (!box || box.v !== 1) return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(box.iv, 'base64'));
    d.setAuthTag(Buffer.from(box.tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(box.ct, 'base64')), d.final()]).toString('utf8');
  } catch { return null; }
}

// ---------- sale ----------
let _sale, _saleAt = 0;
export async function getSale() {
  if (_sale && Date.now() - _saleAt < 15000) return _sale;
  // the admin panel's sale wins; store.config.json can carry a default campaign (e.g. the Christmas sale)
  _sale = (await getSetting('sale')) || STORE.sale || { enabled: false };
  _saleAt = Date.now();
  return _sale;
}
export function saleLive(s, now = new Date()) {
  return !!(s && s.enabled && s.start && s.end && new Date(s.start) <= now && now <= new Date(s.end));
}
export function salePct(s, dept) {
  if (!saleLive(s)) return 0;
  const c = s.cats && s.cats[dept];
  if (c === 0) return 0;
  return (c !== undefined && c !== null && c !== '') ? Number(c) : Number(s.pct) || 0;
}
export const applyPct = (cents, pct) => pct ? Math.round(cents * (100 - pct) / 100) : cents;

// inventory map: sku -> {stock, price_cents|null}
export async function inventory() {
  const rows = await q(`SELECT sku, stock, price_cents FROM inventory`);
  return new Map(rows.map(r => [r.sku, { stock: r.stock, price_cents: r.price_cents }]));
}
// regular (pre-sale) price and what the customer pays now
export function priceOf(p, inv, sale) {
  const regular = inv?.price_cents ?? p.price_cents;
  const pct = salePct(sale, p.dept);
  return { regular, pay: applyPct(regular, pct), pct };
}

// ---------- helpers ----------
export const orderNo = id => `${STORE.order_prefix || 'ORD'}${1000 + Number(id)}`;
export const money = c => new Intl.NumberFormat('fi-FI', { style: 'currency', currency: CUR }).format((c || 0) / 100);
export const taxIncluded = cents => Math.round(cents - cents / (1 + (STORE.vat_rate || 0) / 100));
export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
}
export const BOT = /bot|crawl|spider|slurp|headless|lighthouse|curl|wget|python|java\/|go-http|axios|node-fetch|facebookexternalhit|whatsapp|telegram|preview|monitor|pingdom|ahrefs|semrush/i;
export function device(ua = '') {
  if (/ipad|tablet|kindle|silk/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return 'tablet';
  return /mobi|iphone|android/i.test(ua) ? 'mobile' : 'desktop';
}
// Finnish business ID (Y-tunnus): 7 digits, dash, check digit (weights 7,9,10,5,8,4,2; mod 11)
export function ytunnusOk(v) {
  const m = /^(\d{7})-(\d)$/.exec(String(v || '').trim()); if (!m) return false;
  const W = [7, 9, 10, 5, 8, 4, 2], r = m[1].split('').reduce((a, d, i) => a + Number(d) * W[i], 0) % 11;
  if (r === 1) return false; return (r === 0 ? 0 : 11 - r) === Number(m[2]);
}
// company details typed by the owner in the panel (Settings › Business details); shown on the site
export async function business() {
  const b = (await getSetting('business')) || {};
  return { legal: b.legal || '', ytunnus: b.ytunnus || '', phone: b.phone || '', address: b.address || STORE.address || '', email: STORE.email || '', show: b.show !== false };
}
export const isEmail = s => /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(String(s || ''));
