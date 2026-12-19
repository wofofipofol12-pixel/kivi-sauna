// Customer emails (Resend), owner alerts (Telegram), email templates and the send log.
import { STORE, SITE, q, getSetting, setSetting, decrypt, esc, money, orderNo } from './core.mjs';

export const KINDS = ['order', 'shipped', 'refunded', 'cancelled', 'contact', 'welcome', 'reminder'];
export const KIND_LABEL = { order: 'Order confirmation', shipped: 'Shipped', refunded: 'Refunded', cancelled: 'Cancelled', contact: 'Contact auto-reply', welcome: 'Newsletter welcome', reminder: 'Basket reminder' };
const DEFAULT_ON = { order: true, shipped: true, refunded: true, cancelled: false, contact: true, welcome: true, reminder: true };

export async function notifyConfig() {
  const n = (await getSetting('notify')) || {};
  return { ...n, templates: { ...DEFAULT_ON, ...(n.templates || {}) } };
}
export async function templateOn(kind) { return !!(await notifyConfig()).templates[kind]; }

// ---------- templates (Finnish, store colours) ----------
const C = STORE.colors || {};
function layout(title, inner, footer = '') {
  return `<!DOCTYPE html><html lang="fi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;background:${C.bg || '#f6f4ef'};font-family:Helvetica,Arial,sans-serif;color:${C.text || '#1d2620'}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg || '#f6f4ef'};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:${C.primary || '#2e4a3c'};padding:22px 28px;color:#fff;font-size:22px;letter-spacing:.3px"><span style="font-weight:300">Sauna</span><b>keskus</b></td></tr>
<tr><td style="padding:28px;font-size:15px;line-height:1.6">${inner}</td></tr>
<tr><td style="padding:18px 28px;background:#f3f1ec;font-size:12px;color:#6b726d;line-height:1.5">${esc(STORE.name)} · ${esc(STORE.address)} · <a href="mailto:${esc(STORE.email)}" style="color:#6b726d">${esc(STORE.email)}</a><br>${footer}</td></tr>
</table></td></tr></table></body></html>`;
}
const btn = (href, label) => `<p style="margin:26px 0"><a href="${esc(href)}" style="background:${C.accent || '#d9663a'};color:#fff;text-decoration:none;padding:13px 22px;border-radius:8px;font-weight:bold;display:inline-block">${esc(label)}</a></p>`;
function itemsTable(items, prices = true) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:14px 0">${(items || []).map(i =>
    `<tr><td style="padding:8px 0;border-bottom:1px solid #eee">${i.qty} × ${esc(i.name)}</td>${prices ? `<td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">${money(i.total_cents)}</td>` : ''}</tr>`).join('')}</table>`;
}
function address(s) {
  if (!s) return '';
  const a = s.address || {};
  return [s.name, a.line1, a.line2, [a.postal_code, a.city].filter(Boolean).join(' '), a.country].filter(Boolean).map(esc).join('<br>');
}

export function renderEmail(kind, d) {
  const no = d.order ? orderNo(d.order.id) : '';
  const o = d.order || {};
  switch (kind) {
    case 'order': return { subject: `Tilausvahvistus ${no}`, html: layout('Tilausvahvistus', `<h1 style="font-size:22px;margin:0 0 10px">Kiitos tilauksestasi!</h1>
<p>Hei ${esc((o.name || '').split(' ')[0])}, olemme vastaanottaneet tilauksesi <b>${no}</b>. Käsittelemme sen 1–2 arkipäivässä ja ilmoitamme, kun paketti lähtee.</p>
${itemsTable(o.items)}<table role="presentation" width="100%" style="font-size:14px"><tr><td>Toimitus</td><td align="right">${o.shipping_cents ? money(o.shipping_cents) : '0,00 €'}</td></tr>
<tr><td>Sis. ALV</td><td align="right">${money(o.tax_cents)}</td></tr><tr><td><b>Yhteensä</b></td><td align="right"><b>${money(o.total_cents)}</b></td></tr></table>
${o.shipping ? `<p style="margin-top:20px"><b>Toimitusosoite</b><br>${address(o.shipping)}</p>` : ''}
<p>Kysyttävää? Vastaa tähän viestiin tai kirjoita <a href="mailto:${esc(STORE.email)}">${esc(STORE.email)}</a>.</p>`) };
    case 'shipped': return { subject: `Tilauksesi ${no} on lähetetty`, html: layout('Lähetetty', `<h1 style="font-size:22px;margin:0 0 10px">Pakettisi on matkalla</h1>
<p>Tilauksesi <b>${no}</b> on lähetetty.</p><p>Kuljetusyhtiö: <b>${esc(o.tracking_carrier || '-')}</b><br>Seurantanumero: <b>${esc(o.tracking_number || '-')}</b></p>
${itemsTable(o.items, false)}<p>Toimitusaika on yleensä 2–5 arkipäivää.</p>`) };
    case 'refunded': return { subject: `Hyvitys tilaukselle ${no}`, html: layout('Hyvitys', `<h1 style="font-size:22px;margin:0 0 10px">Hyvitys on tehty</h1>
<p>Olemme hyvittäneet tilauksen <b>${no}</b> (${money(o.total_cents)}). Summa näkyy tililläsi yleensä 5–10 pankkipäivän kuluessa.</p>`) };
    case 'cancelled': return { subject: `Tilaus ${no} on peruttu`, html: layout('Peruttu', `<h1 style="font-size:22px;margin:0 0 10px">Tilaus on peruttu</h1>
<p>Tilauksesi <b>${no}</b> on peruttu. Jos maksu on jo veloitettu, se palautetaan sinulle.</p>`) };
    case 'contact': return { subject: 'Kiitos viestistäsi – Saunakeskus', html: layout('Viesti vastaanotettu', `<h1 style="font-size:22px;margin:0 0 10px">Kiitos viestistäsi!</h1>
<p>Hei ${esc((d.name || '').split(' ')[0])}, saimme viestisi ja vastaamme arkisin 24 tunnin kuluessa (ma–pe klo 9–17).</p>
<blockquote style="margin:16px 0;padding:12px 16px;background:#f6f4ef;border-radius:8px;color:#444">${esc(d.message || '').replace(/\n/g, '<br>')}</blockquote>`) };
    case 'welcome': return { subject: 'Tervetuloa Saunakeskuksen uutiskirjeeseen', html: layout('Tervetuloa', `<h1 style="font-size:22px;margin:0 0 10px">Tervetuloa mukaan!</h1>
<p>Kiitos, että tilasit uutiskirjeemme. Kerromme ensimmäisenä uutuuksista, kampanjoista ja saunavinkeistä.</p>${btn(SITE + '/tuotteet.html', 'Tutustu tuotteisiin')}`,
      `<a href="${esc(d.unsub || SITE)}" style="color:#6b726d">Peru uutiskirje</a>`) };
    case 'reminder': return { subject: 'Ostoskorisi odottaa sinua', html: layout('Ostoskori', `<h1 style="font-size:22px;margin:0 0 10px">Unohtuiko jotain?</h1>
<p>Ostoskorissasi on vielä tuotteita. Voit jatkaa tilausta siitä, mihin jäit.</p>${itemsTable(d.items)}${btn(d.link || SITE + '/ostoskori.html', 'Palaa ostoskoriin')}`,
      `Lähetämme tämän muistutuksen vain kerran. <a href="${esc(d.stop || SITE)}" style="color:#6b726d">Älä lähetä muistutuksia</a>`) };
  }
  throw new Error('unknown template');
}
export function sampleData(kind) {
  const order = { id: 1, name: 'Matti Meikäläinen', email: 'matti@example.com', items: [{ sku: 'DEMO-1', name: 'RENTO PISARA kiulu, Natural', qty: 1, total_cents: 5990 }, { sku: 'DEMO-2', name: 'LUIN kylpytakki, hiekka', qty: 2, total_cents: 15980 }],
    subtotal_cents: 21970, tax_cents: 4455, total_cents: 21970, shipping_cents: 0, tracking_carrier: 'Posti', tracking_number: 'JJFI12345678900000',
    shipping: { name: 'Matti Meikäläinen', address: { line1: 'Esimerkkikatu 1', postal_code: '00100', city: 'Helsinki', country: 'FI' } } };
  return { order, name: 'Matti Meikäläinen', message: 'Hei! Onko tämä kiuas saatavilla ensi viikolla?', items: order.items, link: SITE + '/ostoskori.html', stop: SITE, unsub: SITE };
}

// ---------- sending ----------
export async function sendEmail({ kind, ref = null, to, subject, html, test = false }) {
  const cfg = await notifyConfig();
  if (!test && !cfg.templates[kind]) return { skipped: 'off' };
  if (!test && ref) {
    const done = await q(`SELECT 1 FROM email_log WHERE channel = 'email' AND kind = $1 AND ref = $2 AND ok LIMIT 1`, [kind, ref]);
    if (done.length) return { skipped: 'duplicate' };
  }
  if (test) subject = '[Test] ' + subject;
  const key = cfg.resend ? decrypt(cfg.resend.key) : null;
  if (!key && !test) return { skipped: 'not connected' };
  let ok = false, error = null;
  if (!key) error = 'Resend is not connected';
  else {
    try {
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: `${cfg.resend.from_name || STORE.name} <${cfg.resend.from_email}>`, to: [to], subject, html, reply_to: STORE.email }) });
      ok = r.ok;
      if (!ok) error = `Resend ${r.status}: ${(await r.text()).slice(0, 300)}`;
    } catch (e) { error = String(e.message || e); }
  }
  await q(`INSERT INTO email_log (channel, kind, ref, recipient, subject, ok, error, html) VALUES ('email', $1, $2, $3, $4, $5, $6, $7)`,
    [kind, test ? 'test' : ref, to, subject, ok, error, html]);
  if (!ok && !test) await telegram(`⚠️ <b>Email failed</b> · ${tgEsc(KIND_LABEL[kind] || kind)}\nTo: ${tgEsc(to)}\n<i>${tgEsc(error)}</i>`, 'email_failed', null, { link: adminLink('notify', 'Send again in admin') }).catch(() => {});
  return { ok, error };
}
export async function sendTemplate(kind, to, data, ref) {
  const { subject, html } = renderEmail(kind, data);
  return sendEmail({ kind, ref, to, subject, html });
}

// ---------- Telegram alerts for the owner ----------
export const TG_ALERTS = [
  ['order', '🛒 New order', true], ['message', '✉️ New message', true], ['checkout', '🔥 Customer goes to checkout', true],
  ['abandoned', '⏳ Checkout not finished after 1 hour', true], ['subscriber', '📬 Newsletter signup', true], ['stock', '📦 Sold out and low stock', true],
  ['stripe', '💳 Stripe account switched', true], ['email_failed', '⚠️ Customer email failed', true], ['status', '🚚 Order shipped / refunded / cancelled', false],
  ['daily', '📊 Daily summary at 21:00', true]];
export const tgOn = (cfg, kind) => { const t = cfg.telegram?.alerts || {}; const d = TG_ALERTS.find(a => a[0] === kind); return kind in t ? !!t[kind] : d ? d[2] : true; };
export const tgEsc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const hourIn = tz => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: tz }).format(new Date()));

export async function tgCall(token, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok && j.ok, status: r.status, result: j.result, error: j.description, params: j.parameters };
}
// text is Telegram HTML (escape user text with tgEsc). opts: { link: [label, url], force }
export async function telegram(text, kind = 'alert', ref = null, opts = {}) {
  const cfg = await notifyConfig();
  const token = cfg.telegram ? decrypt(cfg.telegram.token) : null;
  if (!token || !cfg.telegram.chat_id) return { skipped: 'off' };
  if (!opts.force && kind !== 'test' && !tgOn(cfg, kind)) return { skipped: 'off' };
  if (ref && !opts.force && kind !== 'test') {
    const done = await q(`SELECT 1 FROM email_log WHERE channel = 'telegram' AND kind = $1 AND ref = $2 AND ok LIMIT 1`, [kind, ref]);
    if (done.length) return { skipped: 'duplicate' };
  }
  const h = hourIn(STORE.tz);
  const body = { chat_id: cfg.telegram.chat_id, text: text.slice(0, 4000), parse_mode: 'HTML', link_preview_options: { is_disabled: true },
    disable_notification: !!cfg.telegram.quiet && (h >= 22 || h < 8) };
  if (cfg.telegram.thread_id) body.message_thread_id = Number(cfg.telegram.thread_id);
  if (opts.link) body.reply_markup = { inline_keyboard: [[{ text: opts.link[0], url: opts.link[1] }]] };
  let ok = false, error = null;
  try {
    let r = await tgCall(token, 'sendMessage', body);
    if (!r.ok && r.params?.migrate_to_chat_id) { // group was upgraded to a supergroup: new id
      body.chat_id = String(r.params.migrate_to_chat_id);
      await setSetting('notify', { ...cfg, telegram: { ...cfg.telegram, chat_id: body.chat_id } });
      r = await tgCall(token, 'sendMessage', body);
    }
    if (!r.ok && body.reply_markup && /button|url/i.test(r.error || '')) { delete body.reply_markup; r = await tgCall(token, 'sendMessage', body); }
    ok = r.ok;
    if (!ok) error = `Telegram ${r.status}: ${r.error || ''}`.slice(0, 300);
  } catch (e) { error = String(e.message || e); }
  await q(`INSERT INTO email_log (channel, kind, ref, recipient, subject, ok, error, html) VALUES ('telegram', $1, $2, $3, $4, $5, $6, $7)`,
    [kind, ref, String(body.chat_id), text.split('\n')[0].replace(/<[^>]+>/g, '').slice(0, 200), ok, error, text]);
  return { ok, error };
}
export const adminLink = (page, label = 'Open in admin') => [label, `${SITE}/admin#${page}`];
