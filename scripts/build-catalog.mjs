// Regenerates every product-driven file from data/catalog.json.
// Runs on Netlify before each deploy (see netlify.toml), so edits made in /admin go live automatically.
// Outputs: tuote/<handle>.html, products.json, feed.xml, sitemap.xml, product cards + category counts in static pages,
// and redirects for hidden products. Header/footer come from tuotteet.html so the storefront design stays in one place.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SITE = JSON.parse(fs.readFileSync(path.join(ROOT, 'store.config.json'), 'utf8')).site;
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const wr = (f, s) => fs.writeFileSync(path.join(ROOT, f), s);

const E = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const X = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const slug = s => s.toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/å/g, 'a').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const fmt = p => Number(p).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ' ').replace('.', ',').replace(/ /g, '\u00a0') + '\u00a0€';
const catlink = (c, s) => `tuotteet.html?k=${slug(c)}` + (s ? `&amp;s=${slug(s)}` : '');

const catalog = JSON.parse(rd('data/catalog.json'));
const all = catalog.products;
// which pictures are real photos (1 = near square, 2 = tall/wide) and which are cut-outs on white; photos fill their frame.
// Pictures added later in /admin are simply treated as cut-outs until they are listed here.
const FIT = JSON.parse(rd('data/image-fit.json'));
const fitClass = im => ({ 1: 'photo', 2: 'fit' })[FIT[im]] || '';
// Bake prices and stock saved in /admin into the static pages (the site also updates them live via /api/stock).
const DB = process.env.DATABASE_URL || process.env.NETLIFY_DB_URL || process.env.NETLIFY_DATABASE_URL;
if (DB) {
  try {
    const { getDatabase } = await import('@netlify/database');
    const db = getDatabase({ connectionString: DB });
    const rows = (await db.pool.query('SELECT sku, stock, price_cents FROM inventory')).rows;
    await db.pool.end();
    const inv = new Map(rows.map(r => [r.sku, r]));
    let n = 0;
    for (const p of all) {
      if (Array.isArray(p.v)) for (const v of p.v) { const rv = inv.get(v.sku); if (rv && rv.price_cents != null) v.p = rv.price_cents / 100; }
      const r = inv.get(p.sku);
      if (!r) continue;
      if (r.price_cents != null) { p.p = r.price_cents / 100; n++; }
      p.a = r.stock > 0;
    }
    console.log(`catalog: applied ${inv.size} stock rows and ${n} admin prices from the database`);
  } catch (e) { console.log('catalog: database not used (' + e.message + ')'); }
}
const prods = all.filter(p => !p.hidden);
const hidden = all.filter(p => p.hidden);

const DEPTS = JSON.parse(rd('data/departments.json')); // n name, d description, s subcategories, tone card colour
const ORDER = DEPTS.map(d => d.n);
const SUBS = Object.fromEntries(DEPTS.map(d => [d.n, d.s]));
const DEMO = all.some(p => p.demo);
// sample products must never reach customers: the production deploy stops until real products are in the catalogue
if (DEMO && process.env.CONTEXT === 'production') throw new Error('data/catalog.json still has demo products (demo: true). Add the real products before going live.');

// ---------- template pieces from tuotteet.html ----------
const between = (s, k, v) => { const i = s.indexOf(`<!--${k}-->`), j = s.indexOf(`<!--/${k}-->`); if (i < 0 || j < 0) return s; return s.slice(0, i + k.length + 7) + v + s.slice(j); };
const inDept = (c, s) => prods.filter(p => p.c === c && (!s || p.s === s));
// menu, filters and footer list come from data/departments.json; while the shop shows samples every subcategory is listed
const liveSubs = d => d.s.filter(s => DEMO || inDept(d.n, s).length);
const CHEV = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const navHtml = DEPTS.map(d => {
  const im = (inDept(d.n)[0] || { img: [] }).img[0];
  return `<div class="it"><a href="${catlink(d.n)}">${E(d.n)}</a><button class="tg" type="button" aria-label="${E(d.n)}: näytä alakategoriat" aria-expanded="false">${CHEV}</button>
<div class="mega"><div class="in"><div class="ml"><p class="mt">${E(d.n)}</p><p class="md">${E(d.d)}</p><a class="btn line" href="${catlink(d.n)}">Katso kaikki</a></div><ul>${liveSubs(d).map(s => `<li><a href="${catlink(d.n, s)}">${E(s)}</a></li>`).join('')}</ul>${im ? `<a class="mimg" href="${catlink(d.n)}" tabindex="-1" aria-hidden="true"><img src="${im}" alt="" loading="lazy" width="400" height="400"></a>` : ''}</div></div></div>`;
}).join('\n');
const sideHtml = `<li><a href="tuotteet.html" data-c="">Kaikki tuotteet <small>${prods.length}</small></a></li>` + DEPTS.map(d => `<li><a href="${catlink(d.n)}" data-c="${E(d.n)}">${E(d.n)} <small>${inDept(d.n).length}</small></a><ul data-sub="${E(d.n)}" hidden>${liveSubs(d).map(s => `<li><a href="${catlink(d.n, s)}" data-s="${E(s)}">${E(s)} <small>${inDept(d.n, s).length}</small></a></li>`).join('')}</ul></li>`).join('');
let base = rd('tuotteet.html');
base = between(base, 'nav', navHtml);
base = between(base, 'side', sideHtml);
base = between(base, 'flist', DEPTS.map(d => `<li><a href="${catlink(d.n)}">${E(d.n)}</a></li>`).join(''));
base = between(base, 'cats', `<script>window.CATS=${JSON.stringify(Object.fromEntries(DEPTS.map(d => [d.n, { d: d.d, n: inDept(d.n).length, im: inDept(d.n).slice(0, 3).map(p => p.img[0]) }])))};window.SUBS=${JSON.stringify(Object.fromEntries(DEPTS.map(d => [d.n, liveSubs(d)])))};window.ORDER=${JSON.stringify(DEPTS.map(d => d.n))};</script>`);
wr('tuotteet.html', base);
const HEAD = base.slice(0, base.indexOf('</head>'));
const HEADER = base.slice(base.indexOf('<div class="topbar">'), base.indexOf('</aside></div>') + '</aside></div>'.length) + '\n';
const FOOT = base.slice(base.indexOf('<footer class="foot">'), base.indexOf('</footer>') + '</footer>'.length) + '\n<script src="site.js"></script>\n';
// card texts: brand has its own line, so the name drops it; one line of facts people compare by
const cardName = p => {
  let n = p.n;
  if (p.b && n.toLowerCase().startsWith(p.b.toLowerCase() + ' ')) { n = n.slice(p.b.length + 1); n = n[0].toUpperCase() + n.slice(1); }
  return n;
};
const depth1 = s => s.replace(/(href|src|action|data-src)="(?!https?:|mailto:|#|\/|data:|\.\.\/)([^"]*)"/g, '$1="../$2"');

function card(p, cls = 'pcard', pre = '') {
  const from = p.f ? '<small>alkaen </small>' : '';
  const im = p.img[0] || 'favicon.svg';
  const alt = p.img[1] ? ` data-alt="${FIT[p.img[1]] ? 2 : 1}"` : '';
  return `<a class="${cls}" href="${pre}tuote/${p.h}.html"${alt}><div class="ph${FIT[im] ? ' photo' : ''}"><img loading="lazy" src="${pre}${im}" alt="${E(p.n)}" width="400" height="400"></div><p class="pb">${E(p.b)}</p><h3>${E(cardName(p))}</h3>${p.t ? `<p class="pf">${E(p.t)}</p>` : ''}<p class="pp">${from}${fmt(p.p)}</p><p class="ps${p.a ? '' : ' no'}">${p.a ? 'Varastossa' : 'Tilapäisesti loppu'}</p></a>`;
}

// size / power picker: each option has its own SKU and price (sk-live.js switches price, stock and the cart line)
// configurator (supplier customizations): component = pick one, addon = optional extras; groups can depend on earlier choices
const czfmt = d => d ? `${d > 0 ? '+' : '−'}${String(Math.abs(d)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}\u00a0€` : '';
function czDefault(e) { return e.o.find(o => o.d === 0) || e.o[0]; }
const isNone = o => /^Ilman /.test(o.l) && !o.d;
function cfgGroups(p) {
  // e.m marks a group that asks for the exact model: nothing is preselected
  return p.cz.map(e => {
    const none = e.o.find(isNone), model = e.t === 'c' && !!e.m;
    const radio = e.t === 'c', req = !!e.r || (radio && (!!none || model)), def = !radio && !e.r ? null : none || (model ? null : e.r ? czDefault(e) : null);
    const opts = (radio && !req ? [`<label class="co"><input type="radio" name="g${e.g}" value="" data-d="0" checked><span class="mk"></span><span class="cl">Ei valintaa</span></label>`] : []).concat(e.o.map(o =>
      `<label class="co"><input type="${radio ? 'radio' : 'checkbox'}" name="g${e.g}" value="${o.i}" data-d="${o.d}"${def === o ? ' checked' : ''}><span class="mk"></span><span class="cl">${E(o.l)}</span>` +
      (o.q ? `<input class="cq" type="number" min="1" max="20" value="1" aria-label="Määrä" data-q="${o.i}">` : '') + `<span class="cd">${czfmt(o.d)}</span></label>`));
    return `<fieldset class="cg" data-g="${e.g}"${model ? ' data-model' : ''}${e.if ? ` data-if='${JSON.stringify(e.if)}' hidden` : ''}><legend>${E(e.l)}${model ? ' <em>(valitse malli)</em>' : e.r ? '' : ' <em>(valinnainen)</em>'}</legend>${e.n ? `<p class="cn">${E(e.n)}</p>` : ''}<div class="copts">${opts.join('')}</div></fieldset>`;
  }).join('');
}
function cfgBox(p) {
  return `<section class="cfg" aria-label="Valitse mallit ja varusteet"><p class="ch">Valitse malli ja varusteet</p>${cfgGroups(p)}<div class="csumbox" aria-live="polite"><p class="sh">Sinun kokoonpanosi</p><ul></ul><div class="st"><span>Yhteensä</span><b></b></div><p class="csave"></p><button type="button" class="btn cbuy">Lisää ostoskoriin</button></div><p class="csum">Hinta päivittyy valintojesi mukaan. Lisävarusteiden hinnat sisältävät ALV:n.</p></section>`;
}
function vsel(p, V) {
  return `<div class="vsel" data-o="${E(p.vo || 'Malli')}"><p class="vl">${E(p.vo || 'Malli')}: <b>${E(V[0].o)}</b></p><div class="vopts" role="radiogroup" aria-label="${E(p.vo || 'Malli')}">` +
    V.map((v, k) => `<button type="button" role="radio" aria-checked="${k === 0}" class="${k === 0 ? 'on' : ''}" data-s="${E(v.sku)}" data-p="${Number(v.p).toFixed(2)}" data-o="${E(v.o)}">${E(v.o)}<small>${fmt(v.p)}</small></button>`).join('') + '</div></div>';
}

const ACC = p => [
  ['Toimitus', 'Käsittelemme tilauksen 1–2 arkipäivässä, ja kuljetus kestää 2–5 arkipäivää. Toimitus Manner-Suomeen 0,00 €.'],
  ['Palautus', 'Sinulla on 14 vuorokauden palautusoikeus kuluttajansuojalain mukaan. <a class="lnk" href="toimitus-ja-palautusehdot.html">Lue ehdot</a>'],
  ['Takuu ja virhevastuu', 'Tuotteella on valmistajan takuu tuotetietojen mukaan. Lisäksi sinulla on kuluttajansuojalain mukaiset oikeudet. <a class="lnk" href="takuu.html">Lue lisää</a>'],
  ['Kysyttävää?', `Vastaamme arkisin 24 tunnin kuluessa. <a class="lnk" href="ota-yhteytta.html?tuote=${E(p.sku)}">Kysy tästä tuotteesta</a>`],
].map(([q, a], k) => `<details${k ? '' : ' open'}><summary>${q}</summary><p>${a}</p></details>`).join('');

// closest alternatives first: same subcategory, similar price, in stock
function related(p) {
  const sc = x => Math.abs(Math.log(x.p / p.p)) + (x.a ? 0 : .5) + (x.s === p.s ? 0 : 5) + (x.c === p.c ? 0 : 20);
  return prods.filter(x => x.h !== p.h).map(x => [sc(x), x]).sort((a, b) => a[0] - b[0]).slice(0, 4).map(x => x[1]);
}

function page(title, descr, body, active, extraHead) {
  let head = HEAD.replace(/<title>.*?<\/title>/, `<title>${E(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${E(descr)}">`)
    .replace(/<link rel="canonical"[^>]*>\n?/, '').replace(/<script type="application\/ld\+json">.*?<\/script>\n?/s, '');
  let header = HEADER.replace(/ class="on"/g, '');
  if (active) header = header.replace(`<a href="${catlink(active)}">`, `<a href="${catlink(active)}" class="on">`);
  const out = `${head}${extraHead}</head>\n<body data-root="">\n${header}${body}${FOOT}</body></html>\n`;
  return depth1(out).replace('<body data-root="">', '<body data-root="../">');
}

// ---------- product pages ----------
const tdir = path.join(ROOT, 'tuote');
fs.mkdirSync(tdir, { recursive: true });
for (const f of fs.readdirSync(tdir)) fs.unlinkSync(path.join(tdir, f));

for (const p of prods) {
  const url = `${SITE}/tuote/${p.h}.html`;
  const imgs = p.img.length ? p.img : ['favicon.svg'];
  const thumbs = imgs.length > 1 ? imgs.map((im, k) => `<button type="button" class="th${k === 0 ? ' on' : ''}" data-fit="${fitClass(im)}" data-src="${im}" aria-label="Kuva ${k + 1}"><img src="${im}" alt="" loading="lazy" width="84" height="84"></button>`).join('') : '';
  const spec = (p.b ? `<tr><th>Merkki</th><td>${E(p.b)}</td></tr>` : '') + p.spec.map(([k, v]) => `<tr><th>${E(k)}</th><td>${E(v)}</td></tr>`).join('') +
    `<tr><th>Tuotekoodi</th><td class="sku">${E(p.v && p.v.length ? p.v[0].sku : p.sku)}</td></tr>` + (p.ean ? `<tr><th>EAN</th><td>${E(p.ean)}</td></tr>` : '');
  const avail = p.a ? '<span class="av ok">Varastossa · lähetetään 1–2 arkipäivässä</span>' : '<span class="av no">Tilapäisesti loppu – voit silti tilata, ilmoitamme toimitusajan</span>';
  const V = Array.isArray(p.v) && p.v.length ? p.v : null;
  const CZ = Array.isArray(p.cz) && p.cz.length ? p.cz : null;
  const pre = p.f && !V && !CZ ? '<span class="from">alkaen</span> ' : '';
  const note = p.f && !V && !CZ ? '<p class="pnote">Hinta on edullisimman mallin hinta. Lopullinen hinta riippuu valitusta koosta, tehosta tai varustelusta – vahvistamme sen ennen maksua.</p>' : '';
  const ld = { '@context': 'https://schema.org/', '@type': 'Product', name: p.n, description: p.d, image: imgs.map(im => `${SITE}/${im}`), sku: p.sku,
    brand: { '@type': 'Brand', name: p.b || 'Kokkiva' },
    offers: { '@type': 'Offer', url, priceCurrency: 'EUR', price: Number(p.p).toFixed(2), availability: p.a ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      shippingDetails: { '@type': 'OfferShippingDetails', shippingRate: { '@type': 'MonetaryAmount', value: '0', currency: 'EUR' }, shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'FI' } },
      hasMerchantReturnPolicy: { '@type': 'MerchantReturnPolicy', applicableCountry: 'FI', returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow', merchantReturnDays: 14 } } };
  if (p.ean) ld.gtin13 = p.ean;
  const sub = p.s ? ` / <a href="${catlink(p.c, p.s)}">${E(p.s)}</a>` : '';
  const crumbs = `<nav class="crumbs"><a href="index.html">Etusivu</a> / <a href="${catlink(p.c)}">${E(p.c)}</a>${sub}</nav>`;
  const rel = `<div class="rel"><div class="shead"><h2>Samankaltaisia tuotteita</h2><a class="lnk" href="${catlink(p.c, p.s)}">Näytä kaikki</a></div><div class="prow">${related(p).map(x => card(x)).join('')}</div></div>`;
  const buy = `<div class="buyrow"><div class="qty"><button type="button" data-d="-1" aria-label="Vähemmän">−</button><input id="qty" value="1" inputmode="numeric" aria-label="Määrä"><button type="button" data-d="1" aria-label="Enemmän">+</button></div>
   <button class="btn pri" id="buy" data-h="${E(p.h)}" data-n="${E(V ? `${p.n} – ${V[0].o}` : p.n)}" data-p="${Number(V ? V[0].p : p.p).toFixed(2)}" data-f="${p.f && !V && !CZ ? 1 : 0}" data-s="${E(V ? V[0].sku : p.sku)}"${V || CZ ? ` data-base="${E(p.n)}"` : ''}>Lisää ostoskoriin</button></div>`;
  const keys = p.spec.slice(0, 4).map(([k, v]) => `<div><dt>${E(k)}</dt><dd>${E(v)}</dd></div>`).join('');
  const body = `<main class="in pd">
 ${crumbs}
 <div class="pd2">
  <div class="gal"><button type="button" class="main ${fitClass(imgs[0])}" style="view-transition-name:pimg" aria-label="Suurenna kuva"><img id="pimg" src="${imgs[0]}" alt="${E(p.n)}" width="1000" height="1000" fetchpriority="high"><span class="zm" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg></span></button><div class="thumbs">${thumbs}</div></div>
  <div class="info">
   <p class="bn">${E(p.b)}</p><h1>${E(p.n)}</h1>
   <div class="pbox"><p class="price">${pre}${fmt(p.p)}</p><p class="vat">sis. ALV 25,5 % · Toimitus Manner-Suomeen 0,00 €</p></div>${note}${V ? vsel(p, V) : ''}${CZ ? cfgBox(p) : ''}
   ${avail}${buy}
   <a class="ask" href="ota-yhteytta.html?tuote=${E(p.sku)}">Kysy tuotteesta →</a>
   ${keys ? `<dl class="keys">${keys}</dl>` : ''}
  </div>
 </div>
 <div class="pdsec"><section class="pcardbox"><h2>Kuvaus</h2><p class="lead">${E(p.d)}</p><h2>Tekniset tiedot</h2><table class="spec">${spec}</table></section><section class="pcardbox acc"><h2>Toimitus ja palautus</h2>${ACC(p)}</section></div>
 ${rel}
</main>
`;
  const extra = `<link rel="canonical" href="${url}">\n<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>\n`;
  wr(`tuote/${p.h}.html`, page(`${p.n} · Kokkiva`, p.d, body, p.c, extra));
}

// ---------- products.json (storefront catalogue) ----------
// Default order of the shop: main products of each category first, real photos and available ones ahead, brands taking turns.
const shopOrder = [];
for (const c of ORDER) for (const s of [...(SUBS[c] || []), null]) {
  const pool = prods.filter(p => p.c === c && (s ? p.s === s : !(SUBS[c] || []).includes(p.s)));
  for (const late of [false, true]) {
    const by = new Map();
    for (const p of pool.filter(x => !x.a === late).sort((a, b) => !!FIT[b.img[0]] - !!FIT[a.img[0]])) by.set(p.b, [...(by.get(p.b) || []), p]);
    for (let q = [...by.values()]; q.length; q = q.filter(l => l.length)) for (const l of q) shopOrder.push(l.shift());
  }
}
for (const p of prods) if (!shopOrder.includes(p)) shopOrder.push(p);
wr('products.json', JSON.stringify(shopOrder.map(p => ({ h: p.h, k: p.sku, n: p.n, b: p.b, c: p.c, s: p.s, p: Number(p.p), f: !!p.f, ...(FIT[p.img[0]] ? { x: 1 } : {}), ...(p.img[1] ? { g: FIT[p.img[1]] ? 2 : 1 } : {}), ...(p.t ? { t: p.t } : {}), ...(p.v ? { v: p.v.map(v => [v.sku, Number(v.p)]) } : {}), a: !!p.a, i: p.i ? 1 : 0 }))));

// ---------- Google Merchant feed ----------
// default campaign from store.config.json (admin-panel sales reach Google through /google-feed.xml)
const STORE_CFG = JSON.parse(rd('store.config.json'));
const SALE = STORE_CFG.sale && STORE_CFG.sale.enabled && new Date(STORE_CFG.sale.end) > new Date() ? STORE_CFG.sale : null;
const salePrice = v => (Math.round(Number(v) * (100 - SALE.pct)) / 100).toFixed(2);
const items = prods.filter(p => !p.demo).flatMap(p => (Array.isArray(p.v) && p.v.length ? p.v.map((v, k) => ({ ...p, sku: v.sku, n: `${p.n} – ${v.o}`, p: v.p, gid: k ? '' : p.gid, ean: k ? '' : p.ean, grp: p.sku, q: k ? `?v=${encodeURIComponent(v.sku)}` : '' })) : [p])).map(p => {
  const imgs = p.img.length ? p.img : [];
  const g = [`<g:id>${X(p.gid || (p.sku || p.h).slice(0, 50))}</g:id>`, `<title>${X(p.n.slice(0, 150))}</title>`, `<description>${X(p.d)}</description>`,
    `<link>${SITE}/tuote/${p.h}.html${p.q || ''}</link>`, p.grp ? `<g:item_group_id>${X(p.grp.slice(0, 50))}</g:item_group_id>` : '', imgs[0] ? `<g:image_link>${SITE}/${imgs[0]}</g:image_link>` : '',
    ...imgs.slice(1).map(im => `<g:additional_image_link>${SITE}/${im}</g:additional_image_link>`),
    `<g:availability>${p.a ? 'in_stock' : 'out_of_stock'}</g:availability>`, `<g:price>${Number(p.p).toFixed(2)} EUR</g:price>`,
    SALE ? `<g:sale_price>${salePrice(p.p)} EUR</g:sale_price><g:sale_price_effective_date>${SALE.start}/${SALE.end}</g:sale_price_effective_date>` : '',
    '<g:condition>new</g:condition>', `<g:brand>${X(p.b || 'Kokkiva')}</g:brand>`,
    `<g:product_type>${X(p.c + (p.s ? ' > ' + p.s : ''))}</g:product_type>`,
    '<g:shipping><g:country>FI</g:country><g:price>0.00 EUR</g:price></g:shipping>',
    p.ean ? `<g:gtin>${X(p.ean)}</g:gtin>` : `<g:mpn>${X(p.sku)}</g:mpn>`];
  return '<item>' + g.join('') + '</item>';
});
wr('feed.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>Kokkiva</title><link>${SITE}</link><description>Kokkiva – tuotesyöte</description>\n${items.join('\n')}\n</channel></rss>\n`);

// ---------- sitemap ----------
const pages = ['', 'tuotteet.html', 'meista.html', 'ota-yhteytta.html', 'toimitus-ja-palautusehdot.html', 'maksutavat.html', 'tietosuojaseloste.html', 'kayttoehdot.html', 'takuu.html'];
const urls = pages.map(x => `${SITE}/${x}`).concat(prods.map(p => `${SITE}/tuote/${p.h}.html`));
wr('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.map(u => `<url><loc>${u}</loc></url>`).join('') + '</urlset>\n');

// ---------- static pages: refresh product cards and category counts ----------
const byH = new Map(prods.map(p => [p.h, p]));
// header, footer and head assets of every static page come from tuotteet.html, like the product pages
const SKIN = base.slice(base.indexOf('<!--skin-->'), base.indexOf('<!--/skin-->') + 12);
function syncShell(html) {
  const cut = (s, a, z, by) => { const i = s.indexOf(a), j = s.indexOf(z, i); return i < 0 || j < 0 ? s : s.slice(0, i) + by + s.slice(j + z.length); };
  html = cut(html, '<!--skin-->', '<!--/skin-->', SKIN);
  html = cut(html, '<div class="topbar">', '</aside></div>', HEADER.trimEnd());
  return cut(html, '<footer class="foot">', '</footer>', FOOT.slice(0, FOOT.indexOf('</footer>') + 9));
}
// home page sections built from the catalogue: products with top: true come first
const tops = [...prods.filter(p => p.top && p.a), ...prods.filter(p => !p.top && p.a)];
const ARROW = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
function home(html) {
  const show = tops.slice(0, 8);
  html = between(html, 'hero', `<div class="hcard">${show.map((p, i) => `<a class="hs${i ? '' : ' on'}" href="tuote/${p.h}.html"${i ? ' tabindex="-1" aria-hidden="true"' : ''}><span class="htag">${E(p.s || p.c)}</span><img src="${p.img[0]}" alt="${E(p.n)}" width="640" height="640"${i ? ' loading="lazy"' : ' fetchpriority="high"'}><span class="hinfo"><span><small>${E(p.b)}</small><b>${E(cardName(p))}</b><i>${p.f ? 'alkaen ' : ''}${fmt(p.p)}</i></span><em>Katso ${ARROW}</em></span></a>`).join('')}</div><div class="hth" role="group" aria-label="Valitse tuote">${show.map((p, i) => `<button type="button" class="${i ? '' : 'on'}" aria-label="${E(p.n)}"><img src="${p.img[0]}" alt="" width="56" height="56" loading="lazy"></button>`).join('')}</div>`);
  html = between(html, 'depts', DEPTS.map(d => { const im = (inDept(d.n)[0] || { img: [] }).img[0]; return `<a class="dept ${d.tone}" href="${catlink(d.n)}"><span class="dt"><b>${E(d.n)}</b><small>${liveSubs(d).slice(0, 4).map(E).join(' · ')}</small><em>Katso ${ARROW}</em></span>${im ? `<span class="dph"><img src="${im}" alt="" loading="lazy" width="300" height="300"></span>` : ''}</a>`; }).join(''));
  html = between(html, 'popular', tops.slice(0, 12).map(p => card(p)).join(''));
  const brands = [...new Set(prods.filter(p => !p.demo && p.b).map(p => p.b))].sort((a, b) => a.localeCompare(b, 'fi'));
  const row = brands.map(x => `<a href="tuotteet.html?b=${encodeURIComponent(x)}">${E(x)}</a>`).join('');
  return between(html, 'brands', brands.length > 5 ? `<section class="sec brandsec"><div class="in shead"><div><p class="kicker">Merkit</p><h2>Merkit valikoimassamme</h2></div></div><div class="mq"><div>${row}</div><div aria-hidden="true">${row.replace(/<a /g, '<a tabindex="-1" ')}</div></div></section>` : '');
}
function refresh(html, pre) {
  html = html.replace(/<a class="(pcard[^"]*)" href="((?:\.\.\/)?)tuote\/([^"]+)\.html"(?: data-alt="\d")?>.*?<\/a>(?=<a class="pcard|<\/div>)/gs, (m, cls, pr, h) => {
    const p = byH.get(h);
    return p ? card(p, cls, pr) : '';
  });
  return home(html);
}
const LIVE = '<script src="/sk-live.js" defer></script>';
function inject(html) {
  html = html.replace('<meta name="robots" content="noindex">\n', '');
  if (DEMO) html = html.replace('<meta charset="utf-8">\n', '<meta charset="utf-8">\n<meta name="robots" content="noindex">\n');
  if (!html.includes(LIVE)) html = html.replace('</body>', LIVE + '\n</body>');
  // fields the live layer fills in on the order form (Netlify Forms only keeps fields that exist in the HTML)
  if (html.includes('name="tilaus"') && !html.includes('name="vid"')) html = html.replace('<input type="hidden" name="form-name" value="tilaus">', '<input type="hidden" name="form-name" value="tilaus"><input type="hidden" name="vid"><input type="hidden" name="source">');
  return html;
}
for (const f of fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && f !== 'admin.html')) {
  const s = rd(f), t = inject(refresh(f === 'tuotteet.html' ? s : syncShell(s), ''));
  if (t !== s) wr(f, t);
}
for (const f of fs.readdirSync(tdir)) {
  const s = rd('tuote/' + f), t = inject(refresh(s, '../'));
  if (t !== s) wr('tuote/' + f, t);
}

// ---------- hidden products: send old links to the catalogue ----------
if (hidden.length) {
  const red = rd('_redirects');
  const add = hidden.map(p => `/tuote/${p.h}.html  /tuotteet.html  302`).join('\n');
  wr('_redirects', add + '\n' + red);
}
console.log(`catalog: ${prods.length} products published, ${hidden.length} hidden, ${prods.filter(p => !p.a).length} out of stock`);
