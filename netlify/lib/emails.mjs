// Customer email templates (Finnish). Table layout + inline styles so they render the same in Gmail, Apple Mail and Outlook.
import { STORE, SITE, BY_SKU, esc, money, orderNo, imageUrl, productUrl } from './core.mjs';

const C = { green: '#2e4a3c', greenDark: '#22382d', accent: '#d9663a', bg: '#f6f4ef', ink: '#1d2620', muted: '#6b726d', line: '#e7e3da', soft: '#f6f4ef', ...(STORE.colors ? { green: STORE.colors.primary, accent: STORE.colors.accent, bg: STORE.colors.bg, ink: STORE.colors.text } : {}) };
const F = `font-family:'Helvetica Neue',Helvetica,Arial,sans-serif`;
const link = (href, text, color = C.green) => `<a href="${esc(href)}" style="color:${color};text-decoration:underline">${text}</a>`;
const fmtDate = d => new Intl.DateTimeFormat('fi-FI', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: STORE.tz }).format(d ? new Date(d) : new Date());
const first = n => esc(String(n || '').trim().split(/\s+/)[0] || '');

// ---------- building blocks ----------
function layout({ title, preheader, body, footerNote = '' }) {
  return `<!DOCTYPE html><html lang="fi" xmlns="http://www.w3.org/1999/xhtml"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>${esc(title)}</title>
<style>@media (max-width:620px){.wrap{width:100%!important}.px{padding-left:22px!important;padding-right:22px!important}.col{display:block!important;width:100%!important;padding:0 0 18px!important}.h1{font-size:26px!important}.hide-m{display:none!important}.img{width:56px!important;height:56px!important}.ib{display:block!important;width:auto!important;border-left:0!important;padding:12px 18px!important}.wc{display:block!important;width:auto!important;margin-bottom:10px}}
a{color:${C.green}}</style></head>
<body style="margin:0;padding:0;background:${C.bg};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg}">${esc(preheader || '')}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.bg}"><tr><td align="center" style="padding:24px 10px 32px">
<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px">
<tr><td align="center" style="padding:0 0 14px;${F};font-size:12px;color:${C.muted};letter-spacing:.2px">Ilmainen toimitus Manner-Suomeen &nbsp;·&nbsp; 14 päivän palautusoikeus &nbsp;·&nbsp; Suomalainen verkkokauppa</td></tr>
<tr><td style="background:#ffffff;border-radius:16px 16px 0 0;border-bottom:1px solid ${C.line}" align="center" class="px">
  <a href="${SITE}" style="display:block;padding:26px 0 22px;text-decoration:none"><img src="${SITE}/img/email/logo.png" width="180" height="54" alt="Saunakeskus" style="display:block;border:0;width:180px;height:auto;margin:0 auto;${F};font-size:24px;color:${C.ink}"></a>
</td></tr>
<tr><td style="background:#ffffff;padding:36px 40px 8px;${F};color:${C.ink};font-size:15px;line-height:1.65" class="px">${body}</td></tr>
${help()}
<tr><td style="background:${C.green};border-radius:0 0 16px 16px;padding:30px 40px 28px;${F};color:#cfd8d2;font-size:12px;line-height:1.7" class="px" align="center">
  <a href="${SITE}" style="text-decoration:none"><img src="${SITE}/img/email/logo-white.png" width="140" height="42" alt="Saunakeskus" style="display:block;border:0;width:140px;height:auto;margin:0 auto 16px;color:#fff;${F};font-size:18px"></a>
  <p style="margin:0 0 12px">${[['Tuotteet', '/tuotteet.html'], ['Toimitus ja palautukset', STORE.returns_path || '/toimitus-ja-palautusehdot.html'], ['Takuu', '/takuu.html'], ['Ota yhteyttä', '/ota-yhteytta.html']]
    .map(([t, h]) => `<a href="${SITE}${h}" style="color:#ffffff;text-decoration:none;font-weight:600">${t}</a>`).join('&nbsp;&nbsp;·&nbsp;&nbsp;')}</p>
  <p style="margin:0">${esc(STORE.name)} · ${esc(STORE.address || '')}<br><a href="mailto:${esc(STORE.email)}" style="color:#cfd8d2">${esc(STORE.email)}</a> · ma–pe 9–17</p>
  ${footerNote ? `<p style="margin:14px 0 0;color:#a9b8ae">${footerNote}</p>` : ''}
</td></tr>
</table></td></tr></table></body></html>`;
}
function help() {
  return `<tr><td style="background:#ffffff;padding:8px 40px 36px" class="px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${C.line}"><tr>
  <td style="padding:22px 0 0;${F};font-size:14px;line-height:1.6;color:${C.ink}"><b>Tarvitsetko apua?</b><br><span style="color:${C.muted}">Vastaa tähän viestiin tai kirjoita ${link('mailto:' + STORE.email, esc(STORE.email))}. Vastaamme arkisin 24 tunnin kuluessa.</span></td></tr></table></td></tr>`;
}
const h1 = t => `<h1 class="h1" style="margin:0 0 12px;${F};font-size:30px;line-height:1.2;font-weight:700;color:${C.ink};letter-spacing:-.3px">${t}</h1>`;
const p = (t, extra = '') => `<p style="margin:0 0 16px;${extra}">${t}</p>`;
const eyebrow = t => `<p style="margin:0 0 8px;${F};font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:${C.accent}">${t}</p>`;
const button = (href, label, color = C.accent) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 30px"><tr><td style="border-radius:10px;background:${color}">
  <a href="${esc(href)}" style="display:inline-block;padding:15px 30px;${F};font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px">${esc(label)} &rarr;</a></td></tr></table>`;
const section = t => `<p style="margin:30px 0 12px;${F};font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${C.muted}">${t}</p>`;

// progress tracker: Vastaanotettu → Käsittelyssä → Lähetetty → Perillä
function tracker(step) {
  const labels = ['Vastaanotettu', 'Käsittelyssä', 'Lähetetty', 'Perillä'];
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 6px"><tr>${labels.map((l, i) => {
    const done = i <= step;
    return `<td width="25%" align="center" valign="top" style="${F}">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td width="50%" style="border-top:3px solid ${i === 0 ? 'transparent' : (i <= step ? C.green : C.line)};font-size:0;line-height:0">&nbsp;</td>
        <td width="50%" style="border-top:3px solid ${i === 3 ? 'transparent' : (i < step ? C.green : C.line)};font-size:0;line-height:0">&nbsp;</td></tr></table>
      <div style="width:22px;height:22px;line-height:22px;margin:-13px auto 8px;border-radius:50%;background:${done ? C.green : '#ffffff'};border:2px solid ${done ? C.green : C.line};color:#fff;font-size:12px;font-weight:700">${done ? '&#10003;' : ''}</div>
      <div style="font-size:12px;line-height:1.3;color:${i === step ? C.ink : C.muted};font-weight:${i === step ? 700 : 400}">${l}</div></td>`;
  }).join('')}</tr></table>`;
}
function infoBox(rows) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 8px;background:${C.soft};border-radius:12px"><tr>${rows.map(([k, v], i) =>
    `<td class="ib" valign="top" style="padding:16px 18px;${F};${i ? `border-left:1px solid ${C.line};` : ''}"><div style="font-size:11px;letter-spacing:.8px;text-transform:uppercase;color:${C.muted};margin-bottom:3px">${k}</div><div style="font-size:15px;font-weight:700;color:${C.ink}">${v}</div></td>`).join('')}</tr></table>`;
}
function items(list, { prices = true } = {}) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${(list || []).map(i => {
    const p = BY_SKU.get(String(i.sku || "").split("~")[0]);
    const img = p && imageUrl(p);
    const href = p ? productUrl(p) : SITE;
    const unit = i.qty ? Math.round((i.total_cents ?? (i.price_cents || 0) * i.qty) / i.qty) : 0;
    const total = i.total_cents ?? (i.price_cents || 0) * (i.qty || 1);
    return `<tr><td width="76" valign="top" style="padding:14px 0;border-bottom:1px solid ${C.line}">
        <a href="${esc(href)}">${img ? `<img class="img" src="${esc(img)}" width="64" height="64" alt="" style="display:block;width:64px;height:64px;object-fit:cover;border-radius:10px;border:1px solid ${C.line};background:${C.soft}">`
          : `<div style="width:64px;height:64px;border-radius:10px;background:${C.soft}"></div>`}</a></td>
      <td valign="top" style="padding:14px 10px;border-bottom:1px solid ${C.line};${F};font-size:14px;line-height:1.45">
        <a href="${esc(href)}" style="color:${C.ink};text-decoration:none;font-weight:600">${esc(i.name)}</a>
        <div style="color:${C.muted};font-size:13px;margin-top:3px">Määrä: ${i.qty || 1}${prices && i.qty > 1 ? ` · ${money(unit)} / kpl` : ''}</div>
        ${p?.install ? `<div style="margin-top:6px;font-size:12px;color:${C.green};font-weight:600">&#10003; Asennus ja 10 vuoden takuu</div>` : ''}</td>
      ${prices ? `<td valign="top" align="right" style="padding:14px 0;border-bottom:1px solid ${C.line};${F};font-size:14px;font-weight:600;white-space:nowrap">${money(total)}</td>` : ''}</tr>`;
  }).join('')}</table>`;
}
function totals(o) {
  const row = (k, v, strong) => `<tr><td style="padding:5px 0;${F};font-size:${strong ? 17 : 14}px;${strong ? 'font-weight:700' : `color:${C.muted}`}">${k}</td><td align="right" style="padding:5px 0;${F};font-size:${strong ? 17 : 14}px;${strong ? 'font-weight:700' : ''}">${v}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:14px 0 0">
    ${row('Välisumma', money(o.subtotal_cents ?? o.total_cents))}
    ${row(o.shipping_cents > 0 ? 'Pikatoimitus' : 'Toimitus', o.shipping_cents > 0 ? money(o.shipping_cents) : '<span style="color:' + C.green + ';font-weight:600">Ilmainen</span>')}
    <tr><td colspan="2" style="border-top:1px solid ${C.line};font-size:0;line-height:0;padding-top:6px">&nbsp;</td></tr>
    ${row('Yhteensä', money(o.total_cents), true)}
    <tr><td colspan="2" style="${F};font-size:12px;color:${C.muted};padding-top:2px">Sisältää ALV ${String(STORE.vat_rate || 25.5).replace('.', ',')} %: ${money(o.tax_cents)}</td></tr></table>`;
}
function address(s) {
  if (!s) return '';
  const a = s.address || {};
  return [s.name, a.line1, a.line2, [a.postal_code, a.city].filter(Boolean).join(' '), a.country === 'FI' ? 'Suomi' : a.country].filter(Boolean).map(esc).join('<br>');
}
function twoCols(cols) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 6px"><tr>${cols.map(([k, v]) =>
    `<td class="col" width="50%" valign="top" style="padding:0 14px 0 0;${F};font-size:14px;line-height:1.6"><div style="font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${C.muted};margin:22px 0 8px">${k}</div>${v}</td>`).join('')}</tr></table>`;
}
function steps(list) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${list.map((t, i) => `<tr>
    <td width="40" valign="top" style="padding:6px 0"><div style="width:28px;height:28px;line-height:28px;border-radius:50%;background:${C.soft};color:${C.green};text-align:center;${F};font-size:13px;font-weight:700">${i + 1}</div></td>
    <td valign="top" style="padding:9px 0 6px;${F};font-size:14px;line-height:1.55">${t}</td></tr>`).join('')}</table>`;
}
function callout(html, color = C.green) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0"><tr><td style="background:${C.soft};border-left:4px solid ${color};border-radius:10px;padding:16px 18px;${F};font-size:14px;line-height:1.6">${html}</td></tr></table>`;
}
function trackUrl(carrier, no) {
  const c = String(carrier || '').toLowerCase(), n = encodeURIComponent(no || '');
  if (/posti|itella/.test(c)) return `https://www.posti.fi/fi/seuranta#/lahetys/${n}`;
  if (/matkahuolto|mh/.test(c)) return `https://www.matkahuolto.fi/seuranta?parcelNumber=${n}`;
  if (/dhl/.test(c)) return `https://www.dhl.com/fi-fi/home/tracking.html?tracking-id=${n}`;
  if (/db ?schenker|schenker/.test(c)) return `https://www.dbschenker.com/app/tracking-public/?refNumber=${n}`;
  if (/ups/.test(c)) return `https://www.ups.com/track?loc=fi_FI&tracknum=${n}`;
  if (/gls/.test(c)) return `https://gls-group.com/FI/fi/seuranta?match=${n}`;
  if (/budbee/.test(c)) return `https://budbee.com/fi/tracking?id=${n}`;
  return `https://www.google.com/search?q=${encodeURIComponent(`${carrier || ''} ${no || ''} seuranta`)}`;
}
const hasInstall = o => (o.items || []).some(i => BY_SKU.get(String(i.sku || "").split("~")[0])?.install);
const installNote = `<b>Asennus sisältyy.</b> Asentajamme ottaa sinuun yhteyttä ja sopii asennusajan. Tuotteella on myös meidän 10 vuoden takuumme (${link(SITE + '/takuu.html', 'lue lisää')}).`;

// ---------- templates ----------
export function renderEmail(kind, d) {
  const o = d.order || {};
  const no = d.order ? orderNo(o.id) : '';
  const hi = name => `Hei${name ? ' ' + first(name) : ''},`;
  switch (kind) {
    case 'order': {
      const paid = o.paid !== false;
      return { subject: `Tilausvahvistus ${no} – kiitos tilauksestasi!`, html: layout({ title: 'Tilausvahvistus', preheader: `Tilauksesi ${no} (${money(o.total_cents)}) on vastaanotettu. Lähetämme sen 1–2 arkipäivässä.`, body:
        eyebrow('Tilausvahvistus') + h1('Kiitos tilauksestasi!') +
        p(`${hi(o.name)} olemme vastaanottaneet tilauksesi ja aloitamme sen käsittelyn. Lähetämme sinulle uuden viestin seurantanumeron kanssa, kun paketti lähtee matkaan.`, `color:${C.muted}`) +
        tracker(0) +
        infoBox([['Tilausnumero', no], ['Päivämäärä', fmtDate(o.created_at)], ['Maksu', paid ? 'Maksettu' : 'Lasku / maksulinkki']]) +
        (paid ? '' : callout('<b>Maksu puuttuu vielä.</b> Lähetämme sinulle maksulinkin tai laskun sähköpostitse. Tilaus lähetetään, kun maksu on vastaanotettu.', C.accent)) +
        (hasInstall(o) ? callout(installNote) : '') +
        section('Tilauksesi') + items(o.items) + totals(o) +
        twoCols([['Toimitusosoite', address(o.shipping) || esc(o.name || '—')], ['Yhteystiedot', [o.email, o.phone].filter(Boolean).map(esc).join('<br>') || '—']]) +
        section('Mitä seuraavaksi?') + steps([
          '<b>Käsittelemme tilauksesi</b> 1–2 arkipäivän kuluessa.',
          '<b>Saat lähetysilmoituksen</b> ja seurantanumeron sähköpostiisi.',
          `<b>Paketti on perillä</b> yleensä 2–5 arkipäivässä. Toimitus on ilmainen.`]) +
        button(SITE + '/tuotteet.html', 'Jatka ostoksia', C.green) }) };
    }
    case 'shipped': {
      const url = trackUrl(o.tracking_carrier, o.tracking_number);
      return { subject: `Pakettisi on matkalla – tilaus ${no}`, html: layout({ title: 'Tilauksesi on lähetetty', preheader: `Tilaus ${no} on lähetetty. Seurantanumero ${o.tracking_number || ''}.`, body:
        eyebrow('Lähetetty') + h1('Pakettisi on matkalla!') +
        p(`${hi(o.name)} hyviä uutisia: tilauksesi ${no} on pakattu ja lähetetty. Voit seurata pakettia alla olevasta painikkeesta.`, `color:${C.muted}`) +
        tracker(2) +
        infoBox([['Kuljetusyhtiö', esc(o.tracking_carrier || '—')], ['Seurantanumero', `<span style="font-family:Menlo,Consolas,monospace;font-size:14px">${esc(o.tracking_number || '—')}</span>`]]) +
        button(url, 'Seuraa pakettia') +
        (hasInstall(o) ? callout(installNote) : '') +
        section('Paketin sisältö') + items(o.items, { prices: false }) +
        twoCols([['Toimitusosoite', address(o.shipping) || '—'], ['Arvioitu toimitus', '2–5 arkipäivää lähetyksestä']]) +
        callout(`Jos paketti ei ole perillä viikon kuluessa, ${link('mailto:' + STORE.email, 'ota meihin yhteyttä')}, niin selvitämme asian.`) }) };
    }
    case 'refunded': return { subject: `Hyvitys tilaukselle ${no}`, html: layout({ title: 'Hyvitys', preheader: `Olemme hyvittäneet ${money(o.total_cents)} tilauksesta ${no}.`, body:
      eyebrow('Hyvitys') + h1('Hyvitys on tehty') +
      p(`${hi(o.name)} olemme hyvittäneet tilauksesi ${no}. Summa palautuu samalle maksutavalle, jolla maksoit.`, `color:${C.muted}`) +
      infoBox([['Tilausnumero', no], ['Hyvitetty summa', money(o.total_cents)]]) +
      callout('Hyvitys näkyy tililläsi yleensä <b>5–10 pankkipäivän</b> kuluessa pankistasi riippuen.') +
      section('Hyvitetyt tuotteet') + items(o.items) + button(SITE + '/tuotteet.html', 'Tutustu tuotteisiin', C.green) }) };
    case 'cancelled': return { subject: `Tilaus ${no} on peruttu`, html: layout({ title: 'Tilaus peruttu', preheader: `Tilauksesi ${no} on peruttu.`, body:
      eyebrow('Tilaus peruttu') + h1('Tilauksesi on peruttu') +
      p(`${hi(o.name)} tilauksesi ${no} on peruttu. Jos maksu on jo veloitettu, palautamme sen samalle maksutavalle 5–10 pankkipäivän kuluessa.`, `color:${C.muted}`) +
      infoBox([['Tilausnumero', no], ['Summa', money(o.total_cents)]]) +
      section('Perutut tuotteet') + items(o.items) +
      p(`Peruitko vahingossa tai haluatko tilata uudelleen? Vastaa tähän viestiin, niin autamme.`, 'margin-top:22px') +
      button(SITE + '/tuotteet.html', 'Takaisin kauppaan', C.green) }) };
    case 'contact': return { subject: 'Saimme viestisi – Saunakeskus', html: layout({ title: 'Viesti vastaanotettu', preheader: 'Kiitos viestistäsi! Vastaamme arkisin 24 tunnin kuluessa.', body:
      eyebrow('Asiakaspalvelu') + h1('Kiitos viestistäsi!') +
      p(`${hi(d.name)} saimme viestisi ja asiantuntijamme vastaa sinulle <b>arkisin 24 tunnin kuluessa</b> (ma–pe klo 9–17).`, `color:${C.muted}`) +
      section('Viestisi') + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background:${C.soft};border-radius:12px;padding:18px 20px;${F};font-size:14px;line-height:1.6;color:#3b443e;font-style:italic">${esc(d.message || '').replace(/\n/g, '<br>')}</td></tr></table>` +
      section('Sillä välin') + steps([`Katso ${link(SITE + (STORE.returns_path || '/toimitus-ja-palautusehdot.html'), 'toimitus- ja palautusehdot')}.`, `Tutustu ${link(SITE + '/takuu.html', '10 vuoden takuuseemme')} saunoille ja kiukaille.`, `Selaa ${link(SITE + '/tuotteet.html', 'koko valikoimaa')}.`]) }) };
    case 'welcome': return { subject: 'Tervetuloa Saunakeskukseen! 🔥', html: layout({ title: 'Tervetuloa', preheader: 'Kiitos, että liityit! Saat ensimmäisenä tiedon uutuuksista ja tarjouksista.', footerNote: `Saat tämän viestin, koska tilasit uutiskirjeemme. <a href="${esc(d.unsub || SITE)}" style="color:#ffffff">Peru tilaus</a>`, body:
      eyebrow('Uutiskirje') + h1('Tervetuloa löylyihin!') +
      p('Kiitos, että liityit Saunakeskuksen uutiskirjeeseen. Saat meiltä ensimmäisenä tiedon uutuuksista, kampanjoista ja parhaat saunavinkit suoraan sähköpostiisi.', `color:${C.muted}`) +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 4px"><tr>${[['🚚', 'Ilmainen toimitus', 'Manner-Suomeen'], ['🛠️', 'Asennus', 'saunoille ja kiukaille'], ['🛡️', '10 vuoden takuu', 'isoille tuotteille']].map(([ic, t, s]) =>
        `<td class="wc" width="33%" align="center" valign="top" style="padding:18px 8px;background:${C.soft};border-radius:12px;${F}"><div style="font-size:24px">${ic}</div><div style="font-size:14px;font-weight:700;margin-top:6px">${t}</div><div style="font-size:12px;color:${C.muted}">${s}</div></td>`).join('<td width="10" class="hide-m"></td>')}</tr></table>` +
      button(SITE + '/tuotteet.html', 'Tutustu valikoimaan') }) };
    case 'reminder': return { subject: 'Ostoskorisi odottaa sinua', html: layout({ title: 'Ostoskorisi odottaa', preheader: 'Tuotteesi ovat vielä tallessa. Jatka tilausta siitä, mihin jäit.', footerNote: `Lähetämme tämän muistutuksen vain kerran. <a href="${esc(d.stop || SITE)}" style="color:#ffffff">Älä lähetä muistutuksia</a>`, body:
      eyebrow('Ostoskori') + h1('Unohtuiko jotain?') +
      p('Huomasimme, että tilauksesi jäi kesken. Tallensimme ostoskorisi, joten voit jatkaa siitä, mihin jäit.', `color:${C.muted}`) +
      button(d.link || SITE + '/ostoskori.html', 'Palaa ostoskoriin') +
      section('Ostoskorissasi') + items(d.items) +
      twoCols([['Ilmainen toimitus', 'Kaikki tilaukset Manner-Suomeen ilman toimituskuluja.'], ['Turvallinen maksu', 'Maksa kortilla, Apple Paylla tai Google Paylla.']]) +
      button(d.link || SITE + '/ostoskori.html', 'Viimeistele tilaus', C.green) }) };
  }
  throw new Error('unknown template');
}

export function sampleData() {
  const pick = (n, filter) => [...BY_SKU.values()].filter(filter).slice(0, n);
  const big = pick(1, p => p.install && p.img.length)[0];
  const small = pick(2, p => !p.install && p.img.length && p.price_cents < 10000);
  const lines = [big && { sku: big.sku, name: big.name, qty: 1, total_cents: big.price_cents }, ...small.map((p, i) => ({ sku: p.sku, name: p.name, qty: i + 1, total_cents: p.price_cents * (i + 1) }))].filter(Boolean);
  const total = lines.reduce((a, i) => a + i.total_cents, 0);
  const order = { id: 1, name: 'Matti Meikäläinen', email: 'matti@example.com', phone: '+358 40 123 4567', items: lines, paid: true, created_at: new Date().toISOString(),
    subtotal_cents: total, tax_cents: Math.round(total - total / 1.255), total_cents: total, shipping_cents: 0, tracking_carrier: 'Posti', tracking_number: 'JJFI64000012345678',
    shipping: { name: 'Matti Meikäläinen', address: { line1: 'Esimerkkikatu 1 A 2', postal_code: '00100', city: 'Helsinki', country: 'FI' } } };
  return { order, name: 'Matti Meikäläinen', message: 'Hei! Onko tämä kiuas saatavilla ensi viikolla, ja sisältyykö asennus hintaan?', items: lines, link: SITE + '/ostoskori.html', stop: SITE, unsub: SITE };
}
