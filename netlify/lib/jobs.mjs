// Background jobs: basket reminders and email retries. Run by the scheduled function every 15 minutes
// and kicked by normal site traffic at most every 5 minutes.
import { q, SITE, getSetting, setSetting } from './core.mjs';
import { stripe } from './stripe.mjs';
import { sendTemplate, templateOn } from './notify.mjs';

export async function runJobs() {
  const out = { reminders: 0, retried: 0 };
  await setSetting('jobs_last', { at: new Date().toISOString() });
  // expire reminders older than 24 h
  await q(`UPDATE reminders SET status = 'expired' WHERE status = 'pending' AND created_at < now() - interval '24 hours'`);
  const due = await q(`UPDATE reminders SET status = 'claimed', claimed_at = now() WHERE session_id IN
    (SELECT session_id FROM reminders WHERE status = 'pending' AND due_at <= now() LIMIT 20) AND status = 'pending' RETURNING *`);
  const on = await templateOn('reminder');
  for (const r of due) {
    let status = 'skipped';
    try {
      const s = await stripe(`checkout/sessions/${encodeURIComponent(r.session_id)}`);
      const opt = await q(`SELECT 1 FROM email_optouts WHERE email = lower($1)`, [r.email]);
      const recent = await q(`SELECT 1 FROM reminders WHERE lower(email) = lower($1) AND sent_at > now() - interval '7 days' LIMIT 1`, [r.email]);
      if (s.status === 'complete' || s.payment_status === 'paid') status = 'paid';
      else if (!on || opt.length || recent.length) status = 'skipped';
      else {
        const res = await sendTemplate('reminder', r.email, { items: r.items, link: `${SITE}/cart?r=${r.token}`, stop: `${SITE}/api/stop-reminders?t=${r.token}` }, r.session_id);
        status = res.ok ? 'sent' : 'failed';
        if (res.ok) out.reminders++;
      }
    } catch { status = 'failed'; }
    await q(`UPDATE reminders SET status = $2, sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END WHERE session_id = $1`, [r.session_id, status]);
  }
  // retry order confirmations (72 h, back-off 15, 30, 60, 120 min)
  const missing = await q(`SELECT o.*, (SELECT count(*) FROM email_log l WHERE l.kind = 'order' AND l.ref = o.id::text AND NOT l.ok) AS fails,
      (SELECT max(ts) FROM email_log l WHERE l.kind = 'order' AND l.ref = o.id::text) AS last_try
    FROM orders o WHERE o.created_at > now() - interval '72 hours' AND o.email IS NOT NULL AND o.status NOT IN ('cancelled','refunded')
      AND NOT EXISTS (SELECT 1 FROM email_log l WHERE l.kind = 'order' AND l.ref = o.id::text AND l.ok) LIMIT 20`);
  if (await templateOn('order')) for (const o of missing) {
    const wait = Math.min(120, 15 * 2 ** Math.max(0, Number(o.fails) - 1));
    if (o.last_try && Date.now() - new Date(o.last_try).getTime() < wait * 60000) continue;
    await sendTemplate('order', o.email, { order: o }, String(o.id)).catch(() => {});
    out.retried++;
  }
  // retry failed shipping emails: up to 3 more tries within 48 h
  const ship = await q(`SELECT o.*, count(l.*) AS fails, max(l.ts) AS last_try FROM orders o JOIN email_log l ON l.kind = 'shipped' AND l.ref = o.id || ':' || o.tracking_number AND NOT l.ok
    WHERE o.shipped_at > now() - interval '48 hours' AND NOT EXISTS (SELECT 1 FROM email_log k WHERE k.kind = 'shipped' AND k.ref = o.id || ':' || o.tracking_number AND k.ok)
    GROUP BY o.id HAVING count(l.*) < 4 LIMIT 20`);
  for (const o of ship) {
    if (Date.now() - new Date(o.last_try).getTime() < 30 * 60000) continue;
    await sendTemplate('shipped', o.email, { order: o }, `${o.id}:${o.tracking_number}`).catch(() => {});
    out.retried++;
  }
  return out;
}

let lastKick = 0;
export async function maybeKick() {
  if (Date.now() - lastKick < 5 * 60000) return;
  lastKick = Date.now();
  const last = await getSetting('jobs_last');
  if (last && Date.now() - new Date(last.at).getTime() < 5 * 60000) return;
  await runJobs();
}
