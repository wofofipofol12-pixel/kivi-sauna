// Recording orders (Stripe checkout or the order form) and everything that follows a new order.
import { q, BY_SKU, SITE, getSetting, getSale, saleLive, orderNo, money, taxIncluded, CUR } from './core.mjs';
import { findSession } from './stripe.mjs';
import { sendTemplate, telegram, tgEsc, adminLink } from './notify.mjs';

export async function recordOrder(o) {
  const rows = await q(`INSERT INTO orders (session_id, status, email, name, phone, shipping, items, subtotal_cents, tax_cents, total_cents, currency, payment_intent, livemode, source, shipping_cents, gift, paid, stripe_account, stripe_account_id)
    VALUES ($1, 'paid', $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17, $18) ON CONFLICT (session_id) DO NOTHING RETURNING *`,
    [o.session_id, o.email, o.name, o.phone, JSON.stringify(o.shipping || null), JSON.stringify(o.items), o.subtotal_cents, o.tax_cents, o.total_cents, o.currency || CUR,
     o.payment_intent || null, o.livemode !== false, o.source || null, o.shipping_cents || 0, JSON.stringify(o.gift || null), o.paid !== false, o.stripe_account || null, o.stripe_account_id || null]);
  if (!rows.length) return { created: false, order: (await q(`SELECT * FROM orders WHERE session_id = $1`, [o.session_id]))[0] };
  const order = rows[0];
  await afterOrder(order, o.vid);
  return { created: true, order };
}

async function afterOrder(order, vid) {
  // stock
  const restock = (await getSetting('auto_restock')) || {};
  const low = (await getSetting('low_stock')) ?? 5;
  const sale = await getSale();
  const lowAlerts = [];
  for (const it0 of order.items || []) {
    const it = { ...it0, sku: String(it0.sku || '').split('~')[0] }; // configured products keep stock on their base SKU
    if (!it.sku || !BY_SKU.has(it.sku)) continue;
    const r = await q(`UPDATE inventory SET stock = GREATEST(stock - $2, 0), updated_at = now() WHERE sku = $1 RETURNING stock`, [it.sku, it.qty]);
    if (r.length && r[0].stock === 0) {
      if (restock.on && saleLive(sale)) {
        const qty = Math.min(1000, Math.max(1, Number(restock.qty) || 2));
        await q(`UPDATE inventory SET stock = $2, updated_at = now() WHERE sku = $1`, [it.sku, qty]);
        if (restock.tg) lowAlerts.push(`♻️ <b>Restocked automatically</b>\n${tgEsc(it.name)} <code>${tgEsc(it.sku)}</code>\nBack to ${qty} after selling out in the sale.`);
      } else lowAlerts.push(`🚫 <b>Sold out</b>\n${tgEsc(it.name)} <code>${tgEsc(it.sku)}</code>`);
    } else if (r.length && r[0].stock <= low && r[0].stock + it.qty > low) lowAlerts.push(`📉 <b>Low stock: ${r[0].stock} left</b>\n${tgEsc(it.name)} <code>${tgEsc(it.sku)}</code>`);
  }
  // cart + reminder
  if (vid) await q(`UPDATE carts SET ordered_at = now() WHERE vid = $1`, [vid]);
  if (order.session_id) await q(`UPDATE reminders SET status = 'paid' WHERE session_id = $1`, [order.session_id]);
  // email + alert
  if (order.email) await sendTemplate('order', order.email, { order }, String(order.id)).catch(() => {});
  await telegram(orderAlert(order), 'order', String(order.id), { link: adminLink('orders', 'Open order in admin') }).catch(() => {});
  for (const t of lowAlerts) await telegram(t, 'stock', null, { link: adminLink('products', 'Open products') }).catch(() => {});
}

export function orderAlert(o) {
  const a = o.shipping?.address || {};
  const nItems = (o.items || []).reduce((n, i) => n + (i.qty || 0), 0);
  const lines = [`🛒 <b>New order ${orderNo(o.id)} · ${money(o.total_cents)}</b>${o.livemode ? '' : ' 🧪 TEST'}`,
    o.paid ? `✅ Paid online${o.stripe_account ? ` · ${tgEsc(o.stripe_account)}` : ''}` : '🧾 Order form · NOT PAID yet: send a payment link or invoice'];
  if (o.shipping_cents > 0) lines.push(`⚡ <b>EXPRESS delivery</b> ${money(o.shipping_cents)}`);
  if (o.gift) lines.push(`🎁 <b>GIFT</b>: no prices in the parcel${o.gift.msg ? `\nMessage: ${tgEsc(o.gift.msg)}` : ''}${o.gift.from ? `\nFrom: ${tgEsc(o.gift.from)}` : ''}`);
  lines.push('', `<b>${nItems} item${nItems === 1 ? '' : 's'}</b>`, ...(o.items || []).map(i => `• ${i.qty} × ${tgEsc(i.name)} — ${money(i.total_cents)}`), '');
  lines.push(`👤 ${tgEsc(o.shipping?.name || o.name || '-')}`);
  const addr = [a.line1, a.line2, [a.postal_code, a.city].filter(Boolean).join(' '), a.country].filter(Boolean).join(', ');
  if (addr) lines.push(`📍 ${tgEsc(addr)}`);
  if (o.email) lines.push(`📧 ${tgEsc(o.email)}`);
  if (o.phone) lines.push(`📞 ${tgEsc(o.phone)}`);
  if (o.source) lines.push(`🔎 Source: ${tgEsc(o.source)}`);
  return lines.join('\n');
}

// ---------- Stripe Checkout session -> order ----------
export async function recordStripeSession(id) {
  const { session: s, account } = await findSession(id, { 'expand[0]': 'line_items.data.price.product' });
  if (s.payment_status !== 'paid' && s.payment_status !== 'no_payment_required') return { created: false, pending: true, session: s };
  const cd = s.customer_details || {};
  const md0 = s.metadata || {};
  const ship = s.shipping_details || s.collected_information?.shipping_details
    || (md0.ship_line1 ? { name: md0.ship_name, address: { line1: md0.ship_line1, postal_code: md0.ship_postal, city: md0.ship_city, country: md0.ship_country || 'FI' } } : null)
    || (cd.address ? { name: cd.name, address: cd.address } : null);
  const items = (s.line_items?.data || []).map(li => ({ sku: li.price?.product?.metadata?.sku || '', name: li.description || li.price?.product?.name || '', qty: li.quantity, total_cents: li.amount_total }))
    .filter(i => i.sku !== '__shipping');
  const shipLine = (s.line_items?.data || []).find(li => li.price?.product?.metadata?.sku === '__shipping');
  const tax = s.total_details?.amount_tax || taxIncluded(s.amount_total);
  const md = s.metadata || {};
  return recordOrder({ session_id: s.id, email: cd.email || s.customer_email, name: md0.ship_name || cd.name || ship?.name, phone: cd.phone || md0.ship_phone || null, shipping: ship, items,
    subtotal_cents: s.amount_subtotal - (shipLine?.amount_total || 0), tax_cents: tax, total_cents: s.amount_total, currency: (s.currency || CUR).toUpperCase(),
    payment_intent: typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id, livemode: !!s.livemode, source: md.source || null,
    shipping_cents: shipLine?.amount_total || s.shipping_cost?.amount_total || 0, gift: md.gift_msg || md.gift_from ? { msg: md.gift_msg || '', from: md.gift_from || '' } : null, vid: md.vid, stripe_account: account.label, stripe_account_id: account.id });
}

// ---------- Netlify order form ("tilaus") -> order ----------
const num = s => Math.round(parseFloat(String(s || '').replace(/[^\d,.-]/g, '').replace(/\s/g, '').replace(',', '.')) * 100) || 0;
export async function recordFormOrder(sub) {
  const d = sub.data || {};
  const items = String(d.tuotteet || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^(\d+)\s*×\s*(.*?)\s*\(([^()]*)\)\s*(alkaen\s*)?([\d\s.,\u00a0]+)\s*€?$/);
    if (!m) return { sku: '', name: l, qty: 1, total_cents: 0 };
    const qty = Number(m[1]);
    return { sku: m[3], name: m[2], qty, total_cents: num(m[5]) * qty };
  });
  const total = num(d.yhteensa) || items.reduce((a, i) => a + i.total_cents, 0);
  const name = [d.etunimi, d.sukunimi].filter(Boolean).join(' ');
  return recordOrder({ session_id: 'form_' + sub.id, email: d.sahkoposti, name, phone: d.puhelin,
    shipping: { name, address: { line1: d.osoite, postal_code: d.postinumero, city: d.kaupunki, country: d.maa || 'FI' } },
    items, subtotal_cents: total, tax_cents: taxIncluded(total), total_cents: total, livemode: true, source: d.source || null, paid: false,
    vid: d.vid || null });
}
