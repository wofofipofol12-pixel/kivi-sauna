// Regenerates every product-driven file from data/catalog.json.
// Runs on Netlify before each deploy (see netlify.toml), so edits made in /admin go live automatically.
// Outputs: tuote/<handle>.html, products.json, feed.xml, sitemap.xml, product cards + category counts in static pages,
// and redirects for hidden products. Header/footer come from tuotteet.html so the storefront design stays in one place.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SITE = 'https://saunakeskus.com';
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
// heater powers in kW: from the product name when it lists them, otherwise from the spec row
const heaterKw = p => {
  const spec = (p.spec.find(([k]) => k === 'Kiukaan teho (kW)') || [])[1];
  if (!spec) return null;
  const m = p.n.match(/((?:\d+(?:,\d+)?(?: kW)?(?:\s*\/\s*|\s+ja\s+))*\d+(?:,\d+)?) kW/);
  const nums = (m ? m[1].split(/\/|\bja\b/) : spec.split(/,\s+/)).map(x => parseFloat(x.trim().replace(',', '.'))).filter(x => x > 0 && x < 60);
  return [...new Set(nums)].sort((a, b) => a - b);
};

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

// ---------- template pieces from tuotteet.html ----------
const base = rd('tuotteet.html');
const HEAD = base.slice(0, base.indexOf('</head>'));
const HEADER = base.slice(base.indexOf('<div class="topbar">'), base.indexOf('</aside></div>') + '</aside></div>'.length) + '\n';
const FOOT = base.slice(base.indexOf('<footer class="foot">'), base.indexOf('</footer>') + '</footer>'.length) + '\n<script src="site.js"></script>\n';
const ORDER = JSON.parse(base.match(/window\.ORDER=(\[.*?\]);/)[1]);

const depth1 = s => s.replace(/(href|src|action|data-src)="(?!https?:|mailto:|#|\/|data:|\.\.\/)([^"]*)"/g, '$1="../$2"');

function card(p, cls = 'pcard', pre = '') {
  let tag = p.a ? '' : '<span class="tag no">Tilapäisesti loppu</span>';
  if (p.i) tag += '<span class="tag ins">Sis. asennus · 10 v takuu</span>';
  const from = p.f ? '<small>alkaen </small>' : '';
  const im = p.img[0] || 'favicon.svg';
  const alt = p.img[1] ? ` data-alt="${FIT[p.img[1]] ? 2 : 1}"` : '';
  return `<a class="${cls}" href="${pre}tuote/${p.h}.html"${alt}><div class="ph${FIT[im] ? ' photo' : ''}"><img loading="lazy" src="${pre}${im}" alt="${E(p.n)}" width="400" height="400">${tag}</div><p class="pb">${E(p.b)}</p><h3>${E(p.n)}</h3><p class="pp">${from}${fmt(p.p)}</p></a>`;
}

const ICON_TOOL = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/></svg>';
const ICON_SHIELD = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 6v6c0 4.6 3.4 8.4 8 9 4.6-.6 8-4.4 8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>';
const CHECK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const SEAL = `<svg class="seal" viewBox="0 0 120 120" aria-hidden="true"><defs><path id="sealpath" d="M60 60m-44 0a44 44 0 1 1 88 0a44 44 0 1 1-88 0"/></defs><circle cx="60" cy="60" r="57" fill="#c8643b"/><circle cx="60" cy="60" r="52" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1"/><g class="ring"><text font-size="10.5" font-weight="700" letter-spacing="2.6" fill="#fff"><textPath href="#sealpath">SAUNAKESKUS · VUODEN TAKUU · SAUNAKESKUS · VUODEN TAKUU ·</textPath></text></g><circle cx="60" cy="60" r="33" fill="#fff"/><text x="60" y="66" text-anchor="middle" font-size="30" font-weight="800" fill="#2e4a3c">10</text><text x="60" y="80" text-anchor="middle" font-size="8.5" font-weight="700" letter-spacing="1.5" fill="#2e4a3c">VUOTTA</text></svg>`;
const SERVICE = `<section class="svp" aria-label="Asennus ja takuu">
<div class="svh">${SEAL}<div><span class="svk">Saunakeskus-palvelu</span><h3>Avaimet käteen: asennus + 10 vuoden takuu</h3><p>Me toimitamme, asennamme ja otamme tuotteen käyttöön puolestasi. Sinun ei tarvitse etsiä asentajaa.</p></div></div>
<ul class="svl">
<li><span>${CHECK}</span><div><b>Asennus sisältyy hintaan</b>Ammattitaitoinen asentajamme kokoaa ja asentaa kaiken valmiiksi käyttöön kaikkialla Manner-Suomessa.</div></li>
<li><span>${CHECK}</span><div><b>Valtuutettu sähköasentaja</b>Kiukaiden, ohjauskeskusten ja muiden sähkölaitteiden kytkennät tekee valtuutettu sähköasentaja.</div></li>
<li><span>${CHECK}</span><div><b>10 vuoden takuu</b>Saunakeskuksen oma takuu rakenteille ja laitteille, myös asennuksessa tehdyille virheille. Korjaamme tai vaihdamme viallisen osan ilman kustannuksia.</div></li>
<li><span>${CHECK}</span><div><b>Käyttöopastus</b>Asentaja opastaa tuotteen käytössä, ja asiakaspalvelumme vastaa arkisin 24 tunnin kuluessa.</div></li>
</ul>
<ol class="svs"><li><i>1</i><b>Tilausvahvistus</b><small>Saat vahvistuksen sähköpostiisi</small></li><li><i>2</i><b>Asennusaika</b><small>Sovimme ajan kanssasi</small></li><li><i>3</i><b>Asennus ja opastus</b><small>Valmis käyttöön</small></li></ol>
<p class="svf">${ICON_SHIELD}<span>Takuun antaa Saunakeskus, Vantaa. Takuu ei rajoita kuluttajansuojalain mukaisia oikeuksiasi.</span><a href="takuu.html">Lue asennus- ja takuuehdot →</a></p>
</section>`;

// size / power picker: each option has its own SKU and price (sk-live.js switches price, stock and the cart line)
// configurator (supplier customizations): component = pick one, addon = optional extras; groups can depend on earlier choices
const czfmt = d => d ? `${d > 0 ? '+' : '−'}${String(Math.abs(d)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}\u00a0€` : '';
function czDefault(e) { return e.o.find(o => o.d === 0) || e.o[0]; }
function cfgBox(p) {
  const out = p.cz.map(e => {
    const req = !!e.r, radio = e.t === 'c', def = req ? czDefault(e) : null;
    const opts = (radio && !req ? [`<label class="co"><input type="radio" name="g${e.g}" value="" data-d="0" checked><span class="mk"></span><span class="cl">Ei valintaa</span></label>`] : []).concat(e.o.map(o =>
      `<label class="co"><input type="${radio ? 'radio' : 'checkbox'}" name="g${e.g}" value="${o.i}" data-d="${o.d}"${def === o ? ' checked' : ''}><span class="mk"></span><span class="cl">${E(o.l)}</span>` +
      (o.q ? `<input class="cq" type="number" min="1" max="20" value="1" aria-label="Määrä" data-q="${o.i}">` : '') + `<span class="cd">${czfmt(o.d)}</span></label>`));
    return `<fieldset class="cg" data-g="${e.g}"${e.if ? ` data-if='${JSON.stringify(e.if)}' hidden` : ''}><legend>${E(e.l)}${req ? '' : ' <em>(valinnainen)</em>'}</legend>${e.n ? `<p class="cn">${E(e.n)}</p>` : ''}<div class="copts">${opts.join('')}</div></fieldset>`;
  });
  return `<section class="cfg" aria-label="Valitse mallit ja varusteet"><p class="ch">Valitse malli ja varusteet</p>${out.join('')}<div class="csumbox" aria-live="polite"><p class="sh">Sinun kokoonpanosi</p><ul></ul><div class="st"><span>Yhteensä</span><b></b></div><p class="csave"></p><button type="button" class="btn cbuy">Lisää ostoskoriin</button></div><p class="csum">Hinta päivittyy valintojesi mukaan. Lisävarusteiden hinnat sisältävät ALV:n.</p></section>`;
}
function vsel(p, V) {
  return `<div class="vsel" data-o="${E(p.vo || 'Malli')}"><p class="vl">${E(p.vo || 'Malli')}: <b>${E(V[0].o)}</b></p><div class="vopts" role="radiogroup" aria-label="${E(p.vo || 'Malli')}">` +
    V.map((v, k) => `<button type="button" role="radio" aria-checked="${k === 0}" class="${k === 0 ? 'on' : ''}" data-s="${E(v.sku)}" data-p="${Number(v.p).toFixed(2)}" data-o="${E(v.o)}">${E(v.o)}<small>${fmt(v.p)}</small></button>`).join('') + '</div></div>';
}

const ACC = p => [
  ['Toimitus', p.i ? 'Sovimme toimitus- ja asennusajan kanssasi tilauksen vahvistuksen jälkeen. Tuote toimitetaan rahtina kotiovelle ja asennetaan paikan päällä. Toimitus Manner-Suomeen 0,00 €.' : 'Käsittelemme tilauksen 1–2 arkipäivässä, ja kuljetus kestää 2–5 arkipäivää. Toimitus Manner-Suomeen 0,00 €.'],
  ['Palautus', 'Sinulla on 14 vuorokauden palautusoikeus kuluttajansuojalain mukaan. <a class="lnk" href="toimitus-ja-palautusehdot.html">Lue ehdot</a>'],
  ...(p.i ? [['Asennus ja takuu', 'Asennus sisältyy hintaan, ja saat Saunakeskuksen oman 10 vuoden takuun. <a class="lnk" href="takuu.html">Lue takuuehdot</a>']] : []),
  ['Kysyttävää?', `Vastaamme arkisin 24 tunnin kuluessa. <a class="lnk" href="ota-yhteytta.html?tuote=${E(p.sku)}">Kysy tästä tuotteesta</a>`],
].map(([q, a], k) => `<details${k ? '' : ' open'}><summary>${q}</summary><p>${a}</p></details>`).join('');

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
  const avail = p.i
    ? (p.a ? '<span class="av ok" data-ins="1">● Saatavilla – toimitus- ja asennusaika sovitaan kanssasi</span>' : '<span class="av no" data-ins="1">● Tilaustuote – toimitus- ja asennusaika sovitaan kanssasi</span>')
    : (p.a ? '<span class="av ok">● Varastossa – lähetetään 1–2 arkipäivässä</span>' : '<span class="av no">● Tilapäisesti loppu – voit silti tilata, ilmoitamme toimitusajan</span>');
  const V = Array.isArray(p.v) && p.v.length ? p.v : null;
  const CZ = Array.isArray(p.cz) && p.cz.length ? p.cz : null;
  const pre = p.f && !V && !CZ ? '<span class="from">alkaen</span> ' : '';
  const note = p.f && !V && !CZ ? '<p class="pnote">Hinta on edullisimman mallin hinta. Lopullinen hinta riippuu valitusta koosta, tehosta tai varustelusta – vahvistamme sen ennen maksua.</p>' : '';
  let rel = prods.filter(x => x.c === p.c && x.s === p.s && x.h !== p.h).slice(0, 4);
  if (rel.length < 4) rel = rel.concat(prods.filter(x => x.c === p.c && x.h !== p.h && !rel.includes(x)).slice(0, 4 - rel.length));
  const ld = { '@context': 'https://schema.org/', '@type': 'Product', name: p.n, description: p.d, image: imgs.map(im => `${SITE}/${im}`), sku: p.sku,
    brand: { '@type': 'Brand', name: p.b || 'Saunakeskus' },
    offers: { '@type': 'Offer', url, priceCurrency: 'EUR', price: Number(p.p).toFixed(2), availability: p.a ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      shippingDetails: { '@type': 'OfferShippingDetails', shippingRate: { '@type': 'MonetaryAmount', value: '0', currency: 'EUR' }, shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'FI' } },
      hasMerchantReturnPolicy: { '@type': 'MerchantReturnPolicy', applicableCountry: 'FI', returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow', merchantReturnDays: 14 } } };
  if (p.ean) ld.gtin13 = p.ean;
  const sub = p.s ? ` / <a href="${catlink(p.c, p.s)}">${E(p.s)}</a>` : '';
  const body = `<main class="in pd">
 <nav class="crumbs"><a href="index.html">Etusivu</a> / <a href="${catlink(p.c)}">${E(p.c)}</a>${sub}</nav>
 <div class="pd2">
  <div class="gal"><button type="button" class="main ${fitClass(imgs[0])}" style="view-transition-name:pimg" aria-label="Suurenna kuva"><img id="pimg" src="${imgs[0]}" alt="${E(p.n)}" width="1000" height="1000" fetchpriority="high"><span class="zm" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg></span></button><div class="thumbs">${thumbs}</div></div>
  <div class="info">
   <p class="bn">${E(p.b)}</p><h1>${E(p.n)}</h1>
   <p class="price">${pre}${fmt(p.p)}</p><p class="vat">sis. ALV 25,5 % · Toimitus Manner-Suomeen 0,00 €</p>${note}${V ? vsel(p, V) : ''}${CZ ? cfgBox(p) : ''}
   <p class="lead">${E(p.d)}</p>${avail}
   <div class="buyrow"><div class="qty"><button type="button" data-d="-1" aria-label="Vähemmän">−</button><input id="qty" value="1" inputmode="numeric" aria-label="Määrä"><button type="button" data-d="1" aria-label="Enemmän">+</button></div>
   <button class="btn pri" id="buy" data-h="${E(p.h)}" data-n="${E(V ? `${p.n} – ${V[0].o}` : p.n)}" data-p="${Number(V ? V[0].p : p.p).toFixed(2)}" data-f="${p.f && !V && !CZ ? 1 : 0}" data-s="${E(V ? V[0].sku : p.sku)}"${V || CZ ? ` data-base="${E(p.n)}"` : ''}>Lisää ostoskoriin</button></div>
   <a class="ask" href="ota-yhteytta.html?tuote=${E(p.sku)}">Kysy tuotteesta →</a>${p.i ? SERVICE : ''}
   <ul class="perks">${p.i ? '<li>Toimitus- ja asennusaika sovitaan kanssasi tilauksen vahvistuksen jälkeen</li><li>Toimitus rahtina kotiovelle ja asennus paikan päällä</li>' : '<li>Käsittely 1–2 arkipäivää, kuljetus 2–5 arkipäivää</li>'}<li>Toimitus Manner-Suomeen 0,00 €</li><li>14 vuorokauden palautusoikeus</li></ul>
  </div>
 </div>
 <div class="pdsec"><div><h2>Tekniset tiedot</h2><table class="spec">${spec}</table></div><div class="acc"><h2>Toimitus ja palautus</h2>${ACC(p)}</div></div>
 <div class="rel"><div class="shead"><h2>Samankaltaisia tuotteita</h2><a class="lnk" href="${catlink(p.c, p.s)}">Näytä kaikki</a></div><div class="prow">${rel.map(x => card(x)).join('')}</div></div>
</main>
`;
  const extra = `<link rel="canonical" href="${url}">\n<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>\n`;
  wr(`tuote/${p.h}.html`, page(`${p.n} · Saunakeskus`, p.d, body, p.c, extra));
}

// ---------- products.json (storefront catalogue) ----------
wr('products.json', JSON.stringify(prods.map(p => ({ h: p.h, k: p.sku, n: p.n, b: p.b, c: p.c, s: p.s, p: Number(p.p), f: !!p.f, ...(FIT[p.img[0]] ? { x: 1 } : {}), ...(p.img[1] ? { g: FIT[p.img[1]] ? 2 : 1 } : {}), ...(heaterKw(p) ? { kw: heaterKw(p) } : {}), ...(p.v ? { v: p.v.map(v => [v.sku, Number(v.p)]) } : {}), a: !!p.a, i: p.i ? 1 : 0 }))));

// ---------- Google Merchant feed ----------
// Google product taxonomy ids (https://www.google.com/basepages/producttype/taxonomy-with-ids.en-US.txt)
const GPC_SUB = { 'Ulkosaunat': 3992, 'Sisäsaunat': 3992, 'DROP-ympärivuotiset porealtaat': 2982, 'VESI-kylpytynnyrit': 2982,
  'Porealtaan kemikaalit': 2832, 'Porealtaan lisävarusteet': 2832, 'Porealtaan tarvikkeet': 2832,
  'Maanpäälliset ja puoliupotettavat altaat': 2810, 'Maanpäälliset minialtaat': 2810, 'Allaskemikaalit ja huolto': 2832,
  'Saunatuoksut': 543687, 'Kylpypyyhkeet ja pyyhkeet': 576 };
const GPC_CAT = { 'Saunat': 543687, 'Kiukaat': 543687, 'Saunatarvikkeet': 543687, 'Porealtaat ja kylpytynnyrit': 2982 };
const gpc = p => GPC_SUB[p.s] || GPC_CAT[p.c] || 0;
// default campaign from store.config.json (admin-panel sales reach Google through /google-feed.xml)
const STORE_CFG = JSON.parse(rd('store.config.json'));
const SALE = STORE_CFG.sale && STORE_CFG.sale.enabled && new Date(STORE_CFG.sale.end) > new Date() ? STORE_CFG.sale : null;
const salePrice = v => (Math.round(Number(v) * (100 - SALE.pct)) / 100).toFixed(2);
const items = prods.flatMap(p => (Array.isArray(p.v) && p.v.length ? p.v.map((v, k) => ({ ...p, sku: v.sku, n: `${p.n} – ${v.o}`, p: v.p, gid: k ? '' : p.gid, ean: k ? '' : p.ean, grp: p.sku, q: k ? `?v=${encodeURIComponent(v.sku)}` : '' })) : [p])).map(p => {
  const imgs = p.img.length ? p.img : [];
  const g = [`<g:id>${X(p.gid || (p.sku || p.h).slice(0, 50))}</g:id>`, `<title>${X(p.n.slice(0, 150))}</title>`, `<description>${X(p.d)}</description>`,
    `<link>${SITE}/tuote/${p.h}.html${p.q || ''}</link>`, p.grp ? `<g:item_group_id>${X(p.grp.slice(0, 50))}</g:item_group_id>` : '', imgs[0] ? `<g:image_link>${SITE}/${imgs[0]}</g:image_link>` : '',
    ...imgs.slice(1).map(im => `<g:additional_image_link>${SITE}/${im}</g:additional_image_link>`),
    `<g:availability>${p.a ? 'in_stock' : 'out_of_stock'}</g:availability>`, `<g:price>${Number(p.p).toFixed(2)} EUR</g:price>`,
    SALE ? `<g:sale_price>${salePrice(p.p)} EUR</g:sale_price><g:sale_price_effective_date>${SALE.start}/${SALE.end}</g:sale_price_effective_date>` : '',
    '<g:condition>new</g:condition>', `<g:brand>${X(p.b || 'Saunakeskus')}</g:brand>`,
    gpc(p) ? `<g:google_product_category>${gpc(p)}</g:google_product_category>` : '',
    `<g:product_type>${X(p.c + (p.s ? ' > ' + p.s : ''))}</g:product_type>`,
    '<g:shipping><g:country>FI</g:country><g:price>0.00 EUR</g:price></g:shipping>',
    p.ean ? `<g:gtin>${X(p.ean)}</g:gtin>` : `<g:mpn>${X(p.sku)}</g:mpn>`];
  return '<item>' + g.join('') + '</item>';
});
wr('feed.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>Saunakeskus</title><link>${SITE}</link><description>Saunakeskus – tuotesyöte</description>\n${items.join('\n')}\n</channel></rss>\n`);

// ---------- sitemap ----------
const pages = ['', 'tuotteet.html', 'meista.html', 'ota-yhteytta.html', 'toimitus-ja-palautusehdot.html', 'maksutavat.html', 'tietosuojaseloste.html', 'kayttoehdot.html', 'takuu.html'];
const urls = pages.map(x => `${SITE}/${x}`).concat(prods.map(p => `${SITE}/tuote/${p.h}.html`));
wr('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.map(u => `<url><loc>${u}</loc></url>`).join('') + '</urlset>\n');

// ---------- static pages: refresh product cards and category counts ----------
const byH = new Map(prods.map(p => [p.h, p]));
const count = (c, s) => prods.filter(p => p.c === c && (!s || p.s === s)).length;
const cats = {};
for (const c of ORDER) { cats[slug(c)] = c; }
const subOf = {};
for (const p of prods) if (p.s) subOf[slug(p.c) + '|' + slug(p.s)] = p.s;
// header, footer and head assets of every static page come from tuotteet.html, like the product pages
const SKIN = base.slice(base.indexOf('<!--skin-->'), base.indexOf('<!--/skin-->') + 12);
function syncShell(html) {
  const cut = (s, a, z, by) => { const i = s.indexOf(a), j = s.indexOf(z, i); return i < 0 || j < 0 ? s : s.slice(0, i) + by + s.slice(j + z.length); };
  html = cut(html, '<!--skin-->', '<!--/skin-->', SKIN);
  html = cut(html, '<div class="topbar">', '</aside></div>', HEADER.trimEnd());
  return cut(html, '<footer class="foot">', '</footer>', FOOT.slice(0, FOOT.indexOf('</footer>') + 9));
}
function refresh(html, pre) {
  html = html.replace(/<a class="(pcard[^"]*)" href="((?:\.\.\/)?)tuote\/([^"]+)\.html"(?: data-alt="\d")?>.*?<\/a>(?=<a class="pcard|<\/div>)/gs, (m, cls, pr, h) => {
    const p = byH.get(h);
    return p ? card(p, cls, pr) : '';
  });
  html = html.replace(/href="((?:\.\.\/)?)tuotteet\.html\?k=([a-z0-9-]+)(?:&amp;s=([a-z0-9-]+))?">([^<]*)<\/a> <small>\d+<\/small>/g, (m, pr, k, s, inner) => {
    const c = cats[k]; if (!c) return m;
    const sub = s ? subOf[k + '|' + s] : '';
    if (s && !sub) return m;
    return `href="${pr}tuotteet.html?k=${k}${s ? '&amp;s=' + s : ''}">${inner}</a> <small>${count(c, sub)}</small>`;
  });
  html = html.replace(/window\.CATS=(\{.*?\});/s, (m, j) => {
    try { const o = JSON.parse(j); for (const c of Object.keys(o)) o[c].n = count(c); return `window.CATS=${JSON.stringify(o)};`; } catch { return m; }
  });
  return html;
}
const LIVE = '<script src="/sk-live.js" defer></script>';
function inject(html) {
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
