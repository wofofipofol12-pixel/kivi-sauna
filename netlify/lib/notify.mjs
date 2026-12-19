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

// ---------- templates: see emails.mjs ----------
import { renderEmail, sampleData } from './emails.mjs';
export { renderEmail, sampleData };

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
