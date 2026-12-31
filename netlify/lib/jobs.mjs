// Background jobs: basket reminders and email retries. Run by the scheduled function every 15 minutes
// and kicked by normal site traffic at most every 5 minutes.
import { q, STORE, SITE, TZ, getSetting, setSetting, money } from './core.mjs';
import { findSession } from './stripe.mjs';
import { sendTemplate, templateOn, telegram, tgEsc, adminLink, notifyConfig, tgOn } from './notify.mjs';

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
      const { session: s } = await findSession(r.session_id);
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
  await ownerAlerts().catch(() => {});
  return out;
}

// Telegram: unfinished checkouts and the daily summary
async function ownerAlerts() {
  const cfg = await notifyConfig();
  if (!cfg.telegram) return;
  if (tgOn(cfg, 'abandoned')) {
    const carts = await q(`SELECT * FROM carts WHERE checkout_at IS NOT NULL AND ordered_at IS NULL AND value_cents > 0
      AND checkout_at < now() - interval '1 hour' AND checkout_at > now() - interval '6 hours' ORDER BY checkout_at LIMIT 10`);
    for (const c of carts) {
      const em = (await q(`SELECT email FROM reminders WHERE vid = $1 ORDER BY created_at DESC LIMIT 1`, [c.vid]))[0]?.email;
      const items = (c.items || []).slice(0, 8).map(i => `• ${i.qty} × ${tgEsc(i.name)}`).join('\n');
      await telegram(`⏳ <b>Checkout not finished · ${money(c.value_cents)}</b>\nReached checkout ${Math.round((Date.now() - new Date(c.checkout_at)) / 60000)} min ago · ${tgEsc(c.device || '')}${c.country ? ' · ' + tgEsc(c.country) : ''}${em ? '\n📧 ' + tgEsc(em) : ''}\n\n${items}`,
        'abandoned', `ab:${c.vid}:${new Date(c.checkout_at).toISOString().slice(0, 13)}`, { link: adminLink('carts', 'Open abandoned carts') });
    }
  }
  if (tgOn(cfg, 'daily')) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(p => [p.type, p.value]));
    const today = `${parts.year}-${parts.month}-${parts.day}`;
    if (Number(parts.hour) >= 21 && (await getSetting('tg_daily'))?.day !== today) {
      await setSetting('tg_daily', { day: today });
      const day = `(now() AT TIME ZONE '${TZ}')::date`;
      const [k] = await q(`SELECT
        (SELECT count(*) FROM orders WHERE (created_at AT TIME ZONE $1)::date = ${day} AND status NOT IN ('cancelled','refunded') AND livemode)::int AS orders,
        (SELECT coalesce(sum(total_cents), 0) FROM orders WHERE (created_at AT TIME ZONE $1)::date = ${day} AND status NOT IN ('cancelled','refunded') AND livemode)::float8 AS revenue,
        (SELECT count(*) FROM orders WHERE status = 'paid')::int AS to_ship,
        (SELECT count(DISTINCT vid) FROM events WHERE type = 'pv' AND (ts AT TIME ZONE $1)::date = ${day})::int AS visitors,
        (SELECT count(*) FROM messages WHERE (created_at AT TIME ZONE $1)::date = ${day})::int AS messages,
        (SELECT count(*) FROM subscribers WHERE (created_at AT TIME ZONE $1)::date = ${day})::int AS signups,
        (SELECT count(*) FROM carts WHERE checkout_at IS NOT NULL AND ordered_at IS NULL AND (checkout_at AT TIME ZONE $1)::date = ${day})::int AS unfinished`, [TZ]);
      const top = await q(`SELECT i->>'name' AS name, sum((i->>'qty')::int)::int AS n FROM orders, jsonb_array_elements(items) i
        WHERE (created_at AT TIME ZONE $1)::date = ${day} AND status NOT IN ('cancelled','refunded') AND livemode GROUP BY 1 ORDER BY 2 DESC LIMIT 3`, [TZ]);
      const conv = k.visitors ? (Math.round(k.orders / k.visitors * 1000) / 10) + ' %' : '—';
      await telegram([`📊 <b>Today at ${STORE.name}</b> · ${today.split('-').reverse().join('.')}`, '',
        `💶 Revenue: <b>${money(k.revenue)}</b>`, `🛒 Orders: <b>${k.orders}</b>`, `👀 Visitors: <b>${k.visitors}</b> · conversion ${conv}`,
        `⏳ Unfinished checkouts: ${k.unfinished}`, `✉️ Messages: ${k.messages}`, `📬 Newsletter signups: ${k.signups}`, `🚚 Orders waiting to ship: <b>${k.to_ship}</b>`,
        ...(top.length ? ['', '<b>Best sellers today</b>', ...top.map(t => `• ${t.n} × ${tgEsc(t.name)}`)] : [])].join('\n'),
        'daily', today, { link: adminLink('dashboard', 'Open dashboard') });
    }
  }
}

let lastKick = 0;
export async function maybeKick() {
  if (Date.now() - lastKick < 5 * 60000) return;
  lastKick = Date.now();
  const last = await getSetting('jobs_last');
  if (last && Date.now() - new Date(last.at).getTime() < 5 * 60000) return;
  await runJobs();
}
