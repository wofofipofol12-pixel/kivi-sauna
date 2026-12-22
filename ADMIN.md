# Store admin (/admin)

Netlify site + Netlify Functions + Neon Postgres. Stripe, Resend and Telegram are connected from inside the panel.

## Setup (once, in Netlify)
1. **Database**: Netlify › Manage › Database › Create a database (Netlify Database). It provides `NETLIFY_DB_URL` through `@netlify/database`, with its own branch per deploy preview. `DATABASE_URL` overrides it. Tables create themselves.
2. **Password**: Site configuration › Environment variables › `ADMIN_PASSWORD` (at least 8 characters). It also encrypts the keys saved in the panel, so changing it means re-entering those keys.
3. Optional env vars: `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` (win over keys saved in the panel), `STRIPE_AUTOMATIC_TAX=true`, `SITE_URL`.
4. In Stripe › Webhooks add `https://saunakeskus.com/api/stripe-webhook` with `checkout.session.completed` and `checkout.session.async_payment_succeeded`.

## Pieces
- `admin.html`, `admin.js`, `admin.css` — the panel (hash routing, vanilla JS).
- `netlify/functions/admin.mjs` — `GET /api/admin?view=…`, `POST /api/admin {action}`; header `x-admin-key`.
- `netlify/functions/shop.mjs` — `/api/stock`, `/api/track`, `/api/checkout`, `/api/order`, `/api/subscribe`, reminders.
- `netlify/functions/feed.mjs` — `/google-feed.xml` with live prices, sale and stock.
- `netlify/functions/stripe-webhook.mjs`, `submission-created.mjs` (Netlify Forms → orders/messages), `jobs-cron.mjs` (every 15 min).
- `sk-live.js` — added to every page at build: analytics (no cookies), live prices/stock/sale, Stripe payment on the cart page, newsletter box.
- `data/catalog.json` + `scripts/build-catalog.mjs` — product data and the build that writes product pages, products.json, feed.xml, sitemap.xml.
- `store.config.json` — store name, currency, time zone, order prefix, colours.

## Netlify usage limits
The site runs on Netlify's credit-based plan. Every production deploy and all traffic (including Google Merchant Center / Ads crawling the 735 products and images) use credits. When the team runs out, Netlify pauses the site ("Site not available") and skips deploys: top up or upgrade under Team settings › Billing, then run Deploys › Trigger deploy if a merge was skipped.
