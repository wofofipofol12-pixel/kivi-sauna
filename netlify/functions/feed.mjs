// Google Merchant feed with live prices, sale prices and stock from the database.
// Falls back to catalogue values if the database is unreachable, so the feed never breaks.
import { ready, PRODUCTS, SITE, STORE, inventory, getSale, saleLive, priceOf, CUR } from '../lib/core.mjs';

export const config = { path: ['/api/feed', '/google-feed.xml'] };
const X = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const amt = c => `${(c / 100).toFixed(2)} ${CUR}`;
const helsinki = d => { // ISO 8601 with offset for sale_price_effective_date
  const f = new Intl.DateTimeFormat('sv-SE', { timeZone: STORE.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'longOffset' }).format(d);
  const m = f.match(/(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) GMT([+-]\d{2}:\d{2})?/);
  return m ? `${m[1]}T${m[2]}${m[3] || 'Z'}` : d.toISOString();
};

// Google product taxonomy ids (https://www.google.com/basepages/producttype/taxonomy-with-ids.en-US.txt)
const GPC_SUB = { 'Ulkosaunat': 3992, 'Sisäsaunat': 3992, 'DROP-ympärivuotiset porealtaat': 2982, 'VESI-kylpytynnyrit': 2982,
  'Porealtaan kemikaalit': 2832, 'Porealtaan lisävarusteet': 2832, 'Porealtaan tarvikkeet': 2832,
  'Maanpäälliset ja puoliupotettavat altaat': 2810, 'Maanpäälliset minialtaat': 2810, 'Allaskemikaalit ja huolto': 2832,
  'Saunatuoksut': 543687, 'Kylpypyyhkeet ja pyyhkeet': 576 };
const GPC_CAT = { 'Saunat': 543687, 'Kiukaat': 543687, 'Saunatarvikkeet': 543687, 'Porealtaat ja kylpytynnyrit': 2982 };
const gpc = p => GPC_SUB[p.sub] || GPC_CAT[p.dept] || 0;

export default async () => {
  let inv = new Map(), sale = null;
  try { await ready(); [inv, sale] = await Promise.all([inventory(), getSale()]); } catch { /* catalogue fallback */ }
  const live = saleLive(sale);
  const [h1, h2] = STORE.handling_days || [1, 2], [t1, t2] = STORE.transit_days || [2, 5];
  const items = PRODUCTS.map(p => {
    const i = inv.get(p.sku);
    const { regular, pay, pct } = priceOf(p, i, sale);
    const inStock = i ? i.stock > 0 : p.available;
    const g = [`<g:id>${X(p.gid || p.sku.slice(0, 50))}</g:id>`, `<title>${X(p.name.slice(0, 150))}</title>`, `<description>${X(p.desc)}</description>`,
      `<link>${SITE}/tuote/${p.handle}.html${p.group && p.sku !== p.group ? '?v=' + encodeURIComponent(p.sku) : ''}</link>`, p.group ? `<g:item_group_id>${X(p.group.slice(0, 50))}</g:item_group_id>` : '', p.img[0] ? `<g:image_link>${SITE}/${p.img[0]}</g:image_link>` : '',
      ...p.img.slice(1, 11).map(im => `<g:additional_image_link>${SITE}/${im}</g:additional_image_link>`),
      `<g:availability>${inStock ? 'in_stock' : 'out_of_stock'}</g:availability>`, `<g:price>${amt(regular)}</g:price>`];
    if (live && pct) g.push(`<g:sale_price>${amt(pay)}</g:sale_price>`, `<g:sale_price_effective_date>${helsinki(new Date(sale.start))}/${helsinki(new Date(sale.end))}</g:sale_price_effective_date>`);
    g.push('<g:condition>new</g:condition>', `<g:brand>${X(p.brand || STORE.name)}</g:brand>`, gpc(p) ? `<g:google_product_category>${gpc(p)}</g:google_product_category>` : '', `<g:product_type>${X(p.dept + (p.sub ? ' > ' + p.sub : ''))}</g:product_type>`,
      `<g:shipping><g:country>${STORE.shipping_country || 'FI'}</g:country><g:price>${amt(STORE.shipping_cents || 0)}</g:price><g:min_handling_time>${h1}</g:min_handling_time><g:max_handling_time>${h2}</g:max_handling_time><g:min_transit_time>${t1}</g:min_transit_time><g:max_transit_time>${t2}</g:max_transit_time></g:shipping>`,
      p.ean ? `<g:gtin>${X(p.ean)}</g:gtin>` : `<g:mpn>${X(p.sku)}</g:mpn>`);
    return '<item>' + g.join('') + '</item>';
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>${X(STORE.name)}</title><link>${SITE}</link><description>${X(STORE.name)} – tuotesyöte</description>\n${items.join('\n')}\n</channel></rss>\n`;
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate', 'netlify-cdn-cache-control': 'public, s-maxage=60, stale-while-revalidate=120' } });
};
