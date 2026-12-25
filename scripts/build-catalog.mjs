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

const SUBS = JSON.parse(base.match(/window\.SUBS=(\{.*?\});/)[1]);

// card texts: brand has its own line, so the name drops it; one line of facts people compare by
const cardName = p => {
  let n = p.n;
  if (p.b && n.toLowerCase().startsWith(p.b.toLowerCase() + ' ')) { n = n.slice(p.b.length + 1); n = n[0].toUpperCase() + n.slice(1); }
  return n;
};
const specOf = (p, k) => (p.spec.find(([x]) => x === k) || [])[1] || '';
const num = x => String(x).replace('.', ',');
// "207 cm, 247 cm" → [207, 247]; ranges and combined values are left out because they cannot be drawn or compared
const cms = v => (!v || /[–/]/.test(v) ? [] : v.split(/,\s+/).map(x => parseFloat(x.replace(',', '.'))).filter(x => x > 0));
// outer dimensions in cm: { w, d, h, round: 'barrel' | 'tub' | '', more: other lengths }
function dims(p) {
  const m = specOf(p, 'Mitat (L×S×K)').replace(/cm/g, '').split('x').map(x => parseFloat(x.trim().replace(',', '.')));
  if (m.length === 3 && m.every(x => x > 0)) {
    // the supplier lists QUADRA side first: its long side is the front with the door and windows
    if (/^QUADRA /.test(p.n)) return { w: m[1], d: m[0], h: m[2], round: '', more: [] };
    return { w: m[0], d: m[1], h: m[2], round: '', more: [] };
  }
  const L = cms(specOf(p, 'Pituus')), W = cms(specOf(p, 'Leveys')), D = cms(specOf(p, 'Syvyys')), H = cms(specOf(p, 'Korkeus')), O = cms(specOf(p, 'Halkaisija'));
  if (O.length && L.length) return { w: O[0], d: L[0], h: O[0], round: 'barrel', more: L.slice(1) };
  if (O.length && H.length) return { w: O[0], d: O[0], h: H[0], round: 'tub', more: O.slice(1) };
  const d = D.length ? D : L;
  if (W.length && d.length && H.length) return { w: W[0], d: d[0], h: H[0], round: '', more: d.slice(1) };
  return null;
}
const seats = p => parseInt(specOf(p, 'Henkilömäärä'), 10) || 0;
const BIG = new Set(['Saunat', 'Porealtaat ja kylpytynnyrit', 'Uima-altaat']);
const isBig = p => !!p.i && BIG.has(p.c);
function fact(p) {
  if (isBig(p)) {
    const s = seats(p), D = p.s === 'Vilvoittelu' ? null : dims(p);
    return [s ? `${s} hlö` : '', D ? (D.round === 'tub' ? `⌀ ${num(D.w)} cm` : D.round === 'barrel' ? `⌀ ${num(D.w)} × ${[D.d, ...D.more].map(num).join('/')} cm` : `${num(D.w)} × ${[D.d, ...D.more].map(num).join('/')} cm`) : ''].filter(Boolean).join(' · ');
  }
  const kw = heaterKw(p), kg = specOf(p, 'Kivimäärä enint. (kg)');
  if (!kw || !kw.length) return '';
  return [kw.length > 1 ? `${num(kw[0])}–${num(kw[kw.length - 1])} kW` : `${num(kw[0])} kW`, /^\d+([.,]\d+)?$/.test(kg) ? `${kg} kg kiviä` : ''].filter(Boolean).join(' · ');
}

const depth1 = s => s.replace(/(href|src|action|data-src)="(?!https?:|mailto:|#|\/|data:|\.\.\/)([^"]*)"/g, '$1="../$2"');

function card(p, cls = 'pcard', pre = '') {
  let tag = p.a ? '' : '<span class="tag no">Tilapäisesti loppu</span>';
  const from = p.f ? '<small>alkaen </small>' : '';
  const im = p.img[0] || 'favicon.svg';
  const alt = p.img[1] ? ` data-alt="${FIT[p.img[1]] ? 2 : 1}"` : '';
  return `<a class="${cls}" href="${pre}tuote/${p.h}.html"${alt}><div class="ph${FIT[im] ? ' photo' : ''}"><img loading="lazy" src="${pre}${im}" alt="${E(p.n)}" width="400" height="400">${tag}</div><p class="pb">${E(p.b)}</p><h3>${E(cardName(p))}</h3>${fact(p) ? `<p class="pf">${E(fact(p))}</p>` : ''}<p class="pp">${from}${fmt(p.p)}</p>${p.i ? '<p class="pi">Sis. asennuksen ja 10 vuoden takuun</p>' : ''}</a>`;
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
const isNone = o => /^Ilman /.test(o.l) && !o.d;
const isHeater = e => /kiuastyyppi|^kiukaat$/i.test(e.l);
function cfgGroups(p) {
  // models that follow from the chosen heater type must be picked, so they get no "nothing chosen" row
  const types = new Set(p.cz.filter(e => isHeater(e) && e.o.some(isNone)).map(e => e.g));
  return p.cz.map(e => {
    const none = e.o.find(isNone), model = e.t === 'c' && !e.r && (e.if || []).some(([g]) => types.has(g));
    const radio = e.t === 'c', req = !!e.r || (radio && (!!none || model)), def = !radio && !e.r ? null : none || (model ? null : e.r ? czDefault(e) : null);
    const opts = (radio && !req ? [`<label class="co"><input type="radio" name="g${e.g}" value="" data-d="0" checked><span class="mk"></span><span class="cl">Ei valintaa</span></label>`] : []).concat(e.o.map(o =>
      `<label class="co"><input type="${radio ? 'radio' : 'checkbox'}" name="g${e.g}" value="${o.i}" data-d="${o.d}"${def === o ? ' checked' : ''}><span class="mk"></span><span class="cl">${E(o.l)}</span>` +
      (o.q ? `<input class="cq" type="number" min="1" max="20" value="1" aria-label="Määrä" data-q="${o.i}">` : '') + `<span class="cd">${czfmt(o.d)}</span></label>`));
    return `<fieldset class="cg" data-g="${e.g}"${types.has(e.g) ? ' data-type' : ''}${model ? ' data-model' : ''}${e.if ? ` data-if='${JSON.stringify(e.if)}' hidden` : ''}><legend>${E(e.l)}${model ? ' <em>(valitse malli)</em>' : e.r ? '' : ' <em>(valinnainen)</em>'}</legend>${e.n ? `<p class="cn">${E(e.n)}</p>` : ''}<div class="copts">${opts.join('')}</div></fieldset>`;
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
  ['Toimitus', p.i ? 'Sovimme toimitus- ja asennusajan kanssasi tilauksen vahvistuksen jälkeen. Tuote toimitetaan rahtina kotiovelle ja asennetaan paikan päällä. Toimitus Manner-Suomeen 0,00 €.' : 'Käsittelemme tilauksen 1–2 arkipäivässä, ja kuljetus kestää 2–5 arkipäivää. Toimitus Manner-Suomeen 0,00 €.'],
  ['Palautus', 'Sinulla on 14 vuorokauden palautusoikeus kuluttajansuojalain mukaan. <a class="lnk" href="toimitus-ja-palautusehdot.html">Lue ehdot</a>'],
  ...(p.i ? [['Asennus ja takuu', 'Asennus sisältyy hintaan, ja saat Saunakeskuksen oman 10 vuoden takuun. <a class="lnk" href="takuu.html">Lue takuuehdot</a>']] : []),
  ['Kysyttävää?', `Vastaamme arkisin 24 tunnin kuluessa. <a class="lnk" href="ota-yhteytta.html?tuote=${E(p.sku)}">Kysy tästä tuotteesta</a>`],
].map(([q, a], k) => `<details${k ? '' : ' open'}><summary>${q}</summary><p>${a}</p></details>`).join('');

// the product drawn to scale next to a 180 cm person, from the outer dimensions in the spec
function scaleDrawing(p) {
  const D = p.s === 'Vilvoittelu' ? null : dims(p);
  if (!D) return '';
  const { w, d, h, round } = D, dx = round === 'tub' ? 0 : d * .42, dy = round === 'tub' ? 0 : d * .24;
  const T = Math.max(180, h + dy), person = 62, X = person + 34, W = X + w + dx, f = n => n.toFixed(1);
  const k = Math.min(400 / W, 270 / T), ox = (500 - W * k) / 2, oy = 330, sx = x => f(ox + x * k), sy = y => f(oy - y * k);
  let shape;
  if (round === 'tub') {
    const rx = w / 2 * k, ry = rx * .24, cx = ox + (X + w / 2) * k, top = oy - h * k;
    shape = `<path class="b" d="M${f(cx - rx)} ${f(top)}V${f(oy - ry)}A${f(rx)} ${f(ry)} 0 0 0 ${f(cx + rx)} ${f(oy - ry)}V${f(top)}"/><ellipse class="b" cx="${f(cx)}" cy="${f(top)}" rx="${f(rx)}" ry="${f(ry)}"/><ellipse class="l" cx="${f(cx)}" cy="${f(top)}" rx="${f(rx * .9)}" ry="${f(ry * .8)}"/>`;
  } else {
    const r = round === 'barrel' ? w / 2 : /kulmikas tynnyri/.test(p.n) ? w * .2 : 0;
    const len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len; // normal pointing up and left
    const box = (x, y, c) => `<rect class="${c}" x="${sx(x)}" y="${sy(y + h)}" width="${f(w * k)}" height="${f(h * k)}" rx="${f(r * k)}"/>`;
    const ul = [X + r + nx * r, h - r + ny * r], lr = [X + w - r - nx * r, r - ny * r], pt = ([a, b]) => `${sx(a)} ${sy(b)}`, bk = ([a, b]) => [a + dx, b + dy];
    shape = box(X + dx, dy, 'b') + `<path class="fil" d="M${pt(ul)}L${pt(bk(ul))}L${pt(bk(lr))}L${pt(lr)}Z"/><path class="l" d="M${pt(ul)}L${pt(bk(ul))}M${pt(lr)}L${pt(bk(lr))}${r ? '' : `M${pt([X + w, h])}L${pt(bk([X + w, h]))}`}"/>` + box(X, 0, 'b');
  }
  const man = `<g transform="translate(${sx(person / 2)} ${sy(0)}) scale(${(k * 1.8).toFixed(3)})"><path class="man" d="M0-100a7.2 7.2 0 1 1 0 14.4 7.2 7.2 0 0 1 0-14.4zM-5-83.500H5q8 0 8.600 8L15.500-48q0 3-2.600 3-2.400 0-2.800-3L8.200-66V-3q0 3-3.500 3T1.200-3L.8-44H-.8L-1.200-3q0 3-3.500 3T-8.200-3V-66l-1.900 18q-.4 3-2.800 3-2.600 0-2.600-3l1.900-27.500q.6-8 8.600-8z"/></g>`;
  const t = (x, y, s, a = 'middle') => `<text x="${f(x)}" y="${f(y)}" text-anchor="${a}">${s}</text>`;
  const mid = ox + (X + w / 2) * k;
  const lab = t(mid, 356, `${round ? '⌀ ' : ''}${num(w)} cm`) + t(ox + person / 2 * k, 356, '180 cm') +
    (round === 'tub' ? t(ox + (X + w) * k + 10, oy - h * k / 2, `${num(h)} cm`, 'start') : t(ox + (X + w + dx / 2) * k + 14, oy - dy * k / 2 + 14, `${num(d)} cm`, 'start') + (round ? '' : t(ox + (X + w / 2 + dx) * k, oy - (h + dy) * k - 12, `korkeus ${num(h)} cm`)));
  const more = D.more.length ? (round === 'tub' ? `Kuvassa ⌀ ${num(w)} cm, muut koot ⌀ ${D.more.map(num).join(', ')} cm` : `Kuvassa pituus ${num(d)} cm, muut pituudet ${D.more.map(num).join(', ')} cm`) : 'Ulkomitat oikeassa mittakaavassa';
  return `<figure class="scale"><svg viewBox="-24 0 560 372" role="img" aria-label="${E(`Mittapiirros: ${num(w)} × ${num(d)} × ${num(h)} cm, vieressä 180 cm pitkä henkilö`)}"><path class="g" d="M-4 330H516"/>${shape}${man}${lab}</svg><figcaption>${more}</figcaption>${inYard.has(p.h) ? `<a class="btn light" href="pihasuunnittelija.html?${round === 'tub' || p.c !== 'Saunat' ? 'allas' : 'sauna'}=${p.h}">Kokeile pihallasi 3D:nä</a>` : ''}</figure>`;
}

// saunas, hot tubs and pools: pictures and size first, then the choices next to a live summary
const GROUPS = [['Mitat ja tila', /mita|pituus|leveys|syvyys|korkeus|halkaisija|tilavuus|henkil|veden m|vesim/i], ['Tekniikka', /jännite|teho|lämmity|asennus|sijoitus/i], ['Toimitus', /toimitus|pakkau/i]];
function specGroups(p) {
  const rows = [...(p.b ? [['Merkki', p.b]] : []), ...p.spec], put = [[], [], [], []];
  for (const r of rows) { const i = /pakkau|toimitus/i.test(r[0]) ? 2 : GROUPS.findIndex(([, re]) => re.test(r[0])); put[i < 0 ? 3 : i].push(r); }
  put[2].push(['Tuotekoodi', p.v && p.v.length ? p.v[0].sku : p.sku]); if (p.ean) put[2].push(['EAN', p.ean]);
  return [[GROUPS[0][0], put[0]], ['Materiaali ja väri', put[3]], [GROUPS[1][0], put[1]], ['Toimitus ja tunnisteet', put[2]]].filter(([, r]) => r.length)
    .map(([t, r]) => `<div><h3>${t}</h3><table class="spec">${r.map(([k, v]) => `<tr><th>${E(k)}</th><td${k === 'Tuotekoodi' ? ' class="sku"' : ''}>${E(v)}</td></tr>`).join('')}</table></div>`).join('');
}
function bigBody(p, { imgs, avail, V, CZ, pre, note, buy, crumbs, rel }) {
  const D = dims(p), draw = scaleDrawing(p), s = seats(p);
  const shots = [...imgs].sort((a, b) => !!FIT[b] - !!FIT[a]).slice(0, 4).map((im, k) => `<button type="button" class="th ${fitClass(im)}" data-src="${im}" aria-label="Suurenna kuva ${k + 1}"><img${k ? ' loading="lazy"' : ' id="pimg" fetchpriority="high"'} src="${im}" alt="${k ? '' : E(p.n)}" width="1000" height="1000"></button>`).join('');
  const heater = CZ && CZ.find(e => isHeater(e) && e.o.some(isNone));
  const facts = [s ? ['Tilaa', `${s} hengelle`] : null, D ? ['Ulkomitat', D.round === 'tub' ? `⌀ ${num(D.w)} × ${num(D.h)} cm` : D.round === 'barrel' ? `⌀ ${num(D.w)} × ${[D.d, ...D.more].map(num).join('/')} cm` : `${num(D.w)} × ${[D.d, ...D.more].map(num).join('/')} × ${num(D.h)} cm`] : null,
    specOf(p, 'Tilavuus') ? ['Tilavuus', specOf(p, 'Tilavuus').replace(/ L\b/g, ' l')] : specOf(p, 'Materiaali') ? ['Materiaali', specOf(p, 'Materiaali')] : null, heater ? ['Kiuas', 'Valitset itse'] : null, ['Asennus', 'Sisältyy hintaan'], ['Takuu', '10 vuotta']].filter(Boolean).slice(0, 6);
  const side = (sum) => `<div class="oside"><div class="csumbox" aria-live="polite"><p class="sh">${CZ ? 'Sinun kokoonpanosi' : 'Tilaa asennettuna'}</p>${sum}${avail}${buy}</div><a class="ask" href="ota-yhteytta.html?tuote=${E(p.sku)}">Kysy tuotteesta →</a></div>`;
  const lead = `<p class="lead">${E(p.d)}</p>${note}`;
  const order = CZ ? `<section class="cfg bord" id="tilaa" aria-label="Valitse mallit ja varusteet"><div class="bl">${lead}<h2 class="ch">Kokoa omasi</h2>${cfgGroups(p)}<p class="csum">Hinta päivittyy valintojesi mukaan. Lisävarusteiden hinnat sisältävät ALV:n.</p></div>${side('<ul></ul><div class="st"><span>Yhteensä</span><b></b></div><p class="csave"></p>')}</section>`
    : `<section class="bord" id="tilaa"><div class="bl">${lead}${V ? vsel(p, V) : ''}</div>${side('<p class="bxp" data-price></p>')}</section>`;
  return `<main class="in pd big">
 ${crumbs}
 <div class="info">
  <div class="btop"><div><p class="bn">${E(p.b)}</p><h1>${E(cardName(p))}</h1></div><div class="bpr"><p class="price">${pre}${fmt(p.p)}</p><p class="vat">sis. ALV 25,5 %, toimituksen ja asennuksen</p></div></div>
  <div class="bento n${Math.min(imgs.length, 4)}${draw ? ' dr' : ''}">${shots}${draw}</div>
  <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${E(v)}</dd></div>`).join('')}</dl>
  ${order}
 </div>
 ${SERVICE}
 <section class="bspec"><h2>Tekniset tiedot</h2><div class="sg">${specGroups(p)}</div></section>
 <section class="bspec acc"><h2>Toimitus ja palautus</h2>${ACC(p)}</section>
 ${rel}
</main>
`;
}

// heaters with a separate control unit: say so before the buy button and show what fits next to it
const isUnit = p => /ohjauskesku(s|ssarja)\b/i.test(p.n) && p.c === 'Kiukaat';
const isStone = p => /kiuaskivet/i.test(p.n) && p.c === 'Kiukaat';
function needs(p) {
  if (p.c !== 'Kiukaat' || !heaterKw(p) || isUnit(p)) return '';
  const own = f => prods.filter(x => x.b === p.b && f(x)), bio = p.s.startsWith('BIO');
  const unit = specOf(p, 'Ohjauskeskus') === 'Erillinen ohjauskeskus', kg = specOf(p, 'Kivimäärä enint. (kg)');
  if (!unit && !kg) return '';
  const units = unit ? own(x => isUnit(x) && (/biosaun/i.test(x.n) === bio || x.s.startsWith('Kiuaskivet'))).sort((a, b) => a.p - b.p).slice(0, 2) : [];
  const stones = kg ? own(isStone).slice(0, 1) : [], list = [...units, ...stones];
  const ask = `<a class="lnk" href="ota-yhteytta.html?tuote=${E(p.sku)}">Kysy sopivuus</a>`;
  return `<section class="need" aria-label="Tarvitset myös"><h2>Tarvitset myös</h2><ul>${unit ? `<li><b>Ohjauskeskus.</b> Tätä kiuasta käytetään erillisellä ohjauskeskuksella. ${units.length ? 'Alla saman merkin ohjauskeskuksia.' : '<a class="lnk" href="tuotteet.html?q=ohjauskeskus">Katso ohjauskeskukset</a>.'} ${ask}</li>` : ''}${kg ? `<li><b>Kiuaskivet,</b> enintään ${E(kg)} kg.${stones.length ? '' : ` <a class="lnk" href="${catlink('Kiukaat', 'Kiuaskivet ja kiuastarvikkeet')}">Katso kiuaskivet</a>`}</li>` : ''}</ul>${list.length ? `<div class="nl">${list.map(x => card(x, 'pcard sm')).join('')}</div>` : ''}</section>`;
}
// closest alternatives first: similar price, shared power, in stock
function related(p) {
  const kw = heaterKw(p) || [], sc = x => Math.abs(Math.log(x.p / p.p)) + (kw.length && !(heaterKw(x) || []).some(k => kw.includes(k)) ? 1 : 0) + (x.a ? 0 : .5) + (isUnit(x) !== isUnit(p) ? 3 : 0) + (x.s === p.s ? 0 : 5);
  return prods.filter(x => x.c === p.c && x.h !== p.h).map(x => [sc(x), x]).sort((a, b) => a[0] - b[0]).slice(0, 4).map(x => x[1]);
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
// ---------- piha.json (yard planner): outer dimensions + a simple model described after the product photos ----------
const MODELS = [
  [/CUBE MINI/, { t: 'tunnel', r: .16, wood: 'light' }], [/^CUBE 125 BLACK/, { t: 'tunnel', r: .2, front: 'wide', rim: 'black' }], [/^CUBE 385/, { t: 'tunnel', r: .2, porch: .45 }], [/^CUBE/, { t: 'tunnel', r: .2, front: 'wide' }],
  [/^NORA/, { t: 'tunnel', r: .1, front: 'wide', porch: .5 }], [/^SOLA/, { t: 'tunnel', r: .1, front: 'wide' }],
  [/^HALO.*BLACK/, { t: 'tunnel', wood: 'black', rim: 'warm' }], [/^HALO/, { t: 'tunnel' }], [/^LUMA.*BLACK/, { t: 'tunnel', porch: .4, wood: 'black', rim: 'warm' }], [/^LUMA/, { t: 'tunnel', porch: .4 }],
  [/^QUADRA.*terassi/, { t: 'cabin', wood: 'oak', terrace: [.42, 1], glass: [[.04, .19], [.27, .38]] }], [/^QUADRA.*isolla/, { t: 'cabin', wood: 'oak', glass: [[.06, .3], [.4, .58], [.7, .94]], side: 1 }], [/^QUADRA.*pukuhuone/, { t: 'cabin', wood: 'oak', glass: [[.06, .34], [.56, .82]], side: 1 }], [/^QUADRA/, { t: 'cabin', wood: 'oak', glass: [[.14, .62]], side: 1 }],
  [/^CHALET/, { t: 'cabin', wood: 'oak', gable: 1, frame: 1, glass: [[.12, .88]] }], [/^KATRI/, { t: 'cabin', wood: 'black', gable: 1, glass: [[.1, .9]] }], [/^JULIA/, { t: 'cabin', wood: 'black', glass: [[.06, .94]] }],
  [/^ANNA/, { t: 'cabin', frame: 1, glass: [[.3, .94]], side: 1 }], [/^ANNIKA/, { t: 'cabin', frame: 1, glass: [[.08, .92]] }],
  [/PATIO L PLUS/, { t: 'cabin', frame: 1, terrace: [.6, 1], glass: [[.13, .25], [.37, .57]] }], [/PATIO S PLUS/, { t: 'cabin', frame: 1, terrace: [.52, 1], glass: [[.2, .5]] }], [/PATIO L/, { t: 'cabin', frame: 1, glass: [[.14, .9]] }], [/PATIO M/, { t: 'cabin', frame: 1, glass: [[.1, .9]] }], [/PATIO S/, { t: 'cabin', frame: 1, glass: [[.24, .94]], side: 1 }], [/PATIO/, { t: 'cabin', frame: 1, glass: [[.08, .92]] }],
  [/^KAIA/, { t: 'cabin', roof: 1, glass: [[.42, .74]], disc: 1 }], [/^KOPPI/, { t: 'cabin', wood: 'light', glass: [[.36, .72]] }], [/^EMMI.*pukuhuone/, { t: 'cabin', wood: 'black', glass: [[.12, .4], [.5, .95]] }], [/^EMMI.*terassi/, { t: 'cabin', wood: 'light', terrace: [0, .5], glass: [[.54, .96]] }], [/^EMMI/, { t: 'cabin', wood: 'light', glass: [[.1, .9]], side: 1 }],
  [/^DROP ulkosauna/, { t: 'cabin', wood: 'grey', round: 1 }],
  [/design-verhoilulla/, { t: 'tub', wood: 'black', rim: 'black', bowl: 1 }], [/VUOLLE/, { t: 'tub', wood: 'light', rim: 'black' }], [/^DROP/, { t: 'tub', wood: 'light', bowl: 1 }],
  [/CLASSIC/, { t: 'tub', wood: 'red', r: 1, stove: 1 }], [/JACUZZI/, { t: 'tub', wood: 'black', r: .22, stove: 1 }], [/OFURO/, { t: 'tub', wood: 'red', r: 1, stove: 1 }], [/RUUT/, { t: 'tub', wood: 'red', r: .22, stove: 1 }],
];
const yard = prods.filter(p => ['Ulkosaunat', 'DROP-ympärivuotiset porealtaat', 'VESI-kylpytynnyrit'].includes(p.s) && dims(p) && p.a)
  .map(p => { const D = dims(p), y = MODELS.find(([re]) => re.test(cardName(p)) || re.test(p.n)); return y && { h: p.h, k: p.sku, n: p.n, b: p.b, c: p.c, p: Number(p.p), f: !!p.f, w: D.w, d: D.d, l: D.more, z: D.h, m: seats(p), x: y[1] }; }).filter(Boolean);
wr('piha.json', JSON.stringify(yard));
const inYard = new Set(yard.map(p => p.h));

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
  const ld = { '@context': 'https://schema.org/', '@type': 'Product', name: p.n, description: p.d, image: imgs.map(im => `${SITE}/${im}`), sku: p.sku,
    brand: { '@type': 'Brand', name: p.b || 'Saunakeskus' },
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
  const body = isBig(p) ? bigBody(p, { imgs, avail, V, CZ, pre, note, buy, crumbs, rel }) : `<main class="in pd">
 ${crumbs}
 <div class="pd2">
  <div class="gal"><button type="button" class="main ${fitClass(imgs[0])}" style="view-transition-name:pimg" aria-label="Suurenna kuva"><img id="pimg" src="${imgs[0]}" alt="${E(p.n)}" width="1000" height="1000" fetchpriority="high"><span class="zm" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg></span></button><div class="thumbs">${thumbs}</div></div>
  <div class="info">
   <p class="bn">${E(p.b)}</p><h1>${E(p.n)}</h1>
   <p class="price">${pre}${fmt(p.p)}</p><p class="vat">sis. ALV 25,5 % · Toimitus Manner-Suomeen 0,00 €</p>${note}${V ? vsel(p, V) : ''}${CZ ? cfgBox(p) : ''}
   <p class="lead">${E(p.d)}</p>${avail}
   ${needs(p)}${buy}
   <a class="ask" href="ota-yhteytta.html?tuote=${E(p.sku)}">Kysy tuotteesta →</a>${p.i ? SERVICE : ''}
   <ul class="perks">${p.i ? '<li>Toimitus- ja asennusaika sovitaan kanssasi tilauksen vahvistuksen jälkeen</li><li>Toimitus rahtina kotiovelle ja asennus paikan päällä</li>' : '<li>Käsittely 1–2 arkipäivää, kuljetus 2–5 arkipäivää</li>'}<li>Toimitus Manner-Suomeen 0,00 €</li><li>14 vuorokauden palautusoikeus</li></ul>
  </div>
 </div>
 <div class="pdsec"><div><h2>Tekniset tiedot</h2><table class="spec">${spec}</table></div><div class="acc"><h2>Toimitus ja palautus</h2>${ACC(p)}</div></div>
 ${rel}
</main>
`;
  const extra = `<link rel="canonical" href="${url}">\n<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>\n`;
  wr(`tuote/${p.h}.html`, page(`${p.n} · Saunakeskus`, p.d, body, p.c, extra));
}

// ---------- products.json (storefront catalogue) ----------
// Default order of the shop: main products of each category first, real photos and available ones ahead, brands taking turns.
const shopOrder = [];
for (const c of ORDER) for (const s of [...(SUBS[c] || []), null]) {
  const pool = prods.filter(p => p.c === c && (s ? p.s === s : !(SUBS[c] || []).includes(p.s)));
  for (const late of [false, true]) {
    const by = new Map();
    for (const p of pool.filter(x => (isUnit(x) && x.s !== 'Kiuaskivet ja kiuastarvikkeet' || !x.a) === late).sort((a, b) => !!FIT[b.img[0]] - !!FIT[a.img[0]])) by.set(p.b, [...(by.get(p.b) || []), p]);
    for (let q = [...by.values()]; q.length; q = q.filter(l => l.length)) for (const l of q) shopOrder.push(l.shift());
  }
}
for (const p of prods) if (!shopOrder.includes(p)) shopOrder.push(p);
wr('products.json', JSON.stringify(shopOrder.map(p => ({ h: p.h, k: p.sku, n: p.n, b: p.b, c: p.c, s: p.s, p: Number(p.p), f: !!p.f, ...(FIT[p.img[0]] ? { x: 1 } : {}), ...(p.img[1] ? { g: FIT[p.img[1]] ? 2 : 1 } : {}), ...(heaterKw(p) ? { kw: heaterKw(p) } : {}), ...(fact(p) ? { t: fact(p) } : {}), ...(isBig(p) && seats(p) ? { m: seats(p) } : {}), ...(p.v ? { v: p.v.map(v => [v.sku, Number(v.p)]) } : {}), a: !!p.a, i: p.i ? 1 : 0 }))));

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
const pages = ['', 'tuotteet.html', 'meista.html', 'ota-yhteytta.html', 'toimitus-ja-palautusehdot.html', 'maksutavat.html', 'tietosuojaseloste.html', 'kayttoehdot.html', 'takuu.html', 'pihasuunnittelija.html'];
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
