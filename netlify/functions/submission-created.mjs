// Netlify Forms event: every form submission on the site arrives here.
// "tilaus" (order form) -> orders, "yhteydenotto" (contact) -> messages.
import { ready, q, isEmail, SITE } from '../lib/core.mjs';
import { recordFormOrder } from '../lib/orders.mjs';
import { sendTemplate, telegram } from '../lib/notify.mjs';

export const handler = async event => {
  try {
    const { payload } = JSON.parse(event.body || '{}');
    if (!payload) return { statusCode: 200, body: 'ignored' };
    await ready();
    if (payload.form_name === 'tilaus') {
      await recordFormOrder(payload);
    } else if (payload.form_name === 'yhteydenotto') {
      const d = payload.data || {};
      const r = await q(`INSERT INTO messages (name, email, phone, order_ref, message, ext_id) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (ext_id) DO NOTHING RETURNING id`,
        [d.nimi || '', d.sahkoposti || '', d.puhelin || '', d.tilausnumero || '', d.viesti || '', String(payload.id)]);
      if (r.length) {
        if (isEmail(d.sahkoposti)) await sendTemplate('contact', d.sahkoposti, { name: d.nimi, message: d.viesti }, 'msg' + r[0].id).catch(() => {});
        await telegram(`✉ New message from ${d.nimi || '-'} <${d.sahkoposti || '-'}>${d.tilausnumero ? ` · order ${d.tilausnumero}` : ''}\n\n${String(d.viesti || '').slice(0, 1500)}\n\n${SITE}/admin#messages`, 'message', 'msg' + r[0].id).catch(() => {});
      }
    }
    return { statusCode: 200, body: 'ok' };
  } catch (e) {
    return { statusCode: 500, body: String(e.message || e) };
  }
};
