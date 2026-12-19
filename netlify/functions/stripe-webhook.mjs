// Stripe webhook: records paid Checkout sessions. The event body is never trusted:
// the session is fetched again from Stripe with our own key before an order is recorded.
import { ready, json } from '../lib/core.mjs';
import { recordStripeSession } from '../lib/orders.mjs';

export const config = { path: '/api/stripe-webhook' };

export default async req => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const ev = await req.json().catch(() => null);
  if (!ev || !['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(ev.type)) return json({ received: true });
  const id = ev.data?.object?.id;
  if (!/^cs_[A-Za-z0-9_]+$/.test(id || '')) return json({ received: true });
  try {
    await ready();
    const r = await recordStripeSession(id);
    return json({ received: true, recorded: !!r.created });
  } catch (e) {
    return json({ error: e.message }, 500); // Stripe retries
  }
};
