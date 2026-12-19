// Saunakeskus admin API: login, catalogue editing (commits to GitHub -> Netlify rebuild),
// orders and messages (Netlify Forms), order status (Netlify Blobs), deploy status.
//
// Environment variables (Netlify > Site configuration > Environment variables):
//   ADMIN_PASSWORD     password for /admin (required)
//   GITHUB_TOKEN       fine-grained token with "Contents: read and write" on the repo (required for product edits)
//   NETLIFY_API_TOKEN  Netlify personal access token (required for orders, messages, deploy status)
//   GITHUB_REPO        optional, default wofofipofol12-pixel/kivi-sauna
//   GITHUB_BRANCH      optional, default main
import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';

export const config = { path: '/api/admin/*' };

const env = k => (globalThis.Netlify?.env?.get(k)) ?? process.env[k];
const REPO = () => env('GITHUB_REPO') || 'wofofipofol12-pixel/kivi-sauna';
const BRANCH = () => env('GITHUB_BRANCH') || 'main';
const CATALOG = 'data/catalog.json';
const COOKIE = 'sk_admin';
const TTL = 7 * 24 * 3600;

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const fail = (msg, status = 400) => json({ error: msg }, status);

// ---------- auth ----------
const secret = () => crypto.createHash('sha256').update('sk-admin:' + (env('ADMIN_SECRET') || env('ADMIN_PASSWORD') || '')).digest();
const sign = s => crypto.createHmac('sha256', secret()).update(s).digest('base64url');
function makeToken() {
  const body = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + TTL })).toString('base64url');
  return body + '.' + sign(body);
}
function authed(req) {
  const m = (req.headers.get('cookie') || '').match(new RegExp(COOKIE + '=([^;]+)'));
  if (!m || !env('ADMIN_PASSWORD')) return false;
  const [body, sig] = m[1].split('.');
  if (!body || !sig) return false;
  const good = sign(body);
  if (good.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(sig))) return false;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString()).exp > Date.now() / 1000; } catch { return false; }
}
const cookie = (v, age) => `${COOKIE}=${v}; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
function safeEq(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

// ---------- GitHub ----------
async function gh(path, opts = {}) {
  const token = env('GITHUB_TOKEN');
  if (!token) throw Object.assign(new Error('GITHUB_TOKEN puuttuu / missing'), { status: 503 });
  const r = await fetch(`https://api.github.com/repos/${REPO()}${path}`, {
    ...opts, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'saunakeskus-admin', ...(opts.headers || {}) } });
  if (!r.ok) throw Object.assign(new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 200)}`), { status: 502 });
  return r.status === 204 ? null : r.json();
}
async function readCatalog() {
  const ref = await gh(`/git/ref/heads/${BRANCH()}`);
  const head = ref.object.sha;
  const commit = await gh(`/git/commits/${head}`);
  const tree = await gh(`/git/trees/${commit.tree.sha}?recursive=0`);
  const data = tree.tree.find(t => t.path === 'data');
  const dtree = await gh(`/git/trees/${data.sha}`);
  const file = dtree.tree.find(t => t.path === 'catalog.json');
  const blob = await gh(`/git/blobs/${file.sha}`);
  return { head, baseTree: commit.tree.sha, catalog: JSON.parse(Buffer.from(blob.content, 'base64').toString('utf8')) };
}
async function imageDir(h) {
  try { return await gh(`/contents/img/p/${encodeURIComponent(h)}?ref=${BRANCH()}`); } catch { return []; }
}

const HANDLE = /^[a-z0-9][a-z0-9-]{1,120}$/;
const FIELDS = ['n', 'b', 'c', 's', 'p', 'f', 'a', 'i', 'd', 'sku', 'ean', 'spec', 'hidden', 'gid'];
function clean(p) {
  const o = {};
  for (const k of FIELDS) if (k in p) o[k] = p[k];
  if ('p' in o) { o.p = Math.round(Number(o.p) * 100) / 100; if (!(o.p >= 0)) throw new Error('Hinta virheellinen / bad price'); }
  for (const k of ['f', 'a', 'i', 'hidden']) if (k in o) o[k] = !!o[k];
  for (const k of ['n', 'b', 'c', 's', 'd', 'sku', 'ean', 'gid']) if (k in o) o[k] = String(o[k] ?? '').trim();
  if ('spec' in o) o.spec = (Array.isArray(o.spec) ? o.spec : []).filter(r => Array.isArray(r) && String(r[0]).trim()).map(r => [String(r[0]).trim(), String(r[1] ?? '').trim()]);
  if ('n' in o && !o.n) throw new Error('Nimi puuttuu / name missing');
  return o;
}

// changes: [{op:'update'|'create', h, data:{...}, images?:[{keep:'img/p/h/2.webp'}|{data:'<base64 webp>'}]}]
async function saveCatalog(changes, message) {
  if (!Array.isArray(changes) || !changes.length) throw new Error('Ei muutoksia / no changes');
  const { head, baseTree, catalog } = await readCatalog();
  const list = catalog.products;
  const byH = new Map(list.map(p => [p.h, p]));
  const treeEntries = [];
  for (const ch of changes) {
    const h = String(ch.h || '');
    if (!HANDLE.test(h)) throw new Error('Virheellinen tunniste / bad handle: ' + h);
    let p = byH.get(h);
    if (ch.op === 'create') {
      if (p) throw new Error('Tuote on jo olemassa / exists: ' + h);
      const d = clean(ch.data || {});
      if (!d.c) throw new Error('Kategoria puuttuu / category missing');
      p = { h, n: '', b: '', c: '', s: '', p: 0, f: false, a: true, i: false, d: '', sku: '', ean: '', img: [], spec: [], hidden: false, ...d };
      if (!p.sku) p.sku = h.toUpperCase().slice(0, 40);
      list.unshift(p); byH.set(h, p);
    } else if (ch.op === 'update') {
      if (!p) throw new Error('Tuotetta ei löydy / not found: ' + h);
      const d = clean(ch.data || {});
      if ('sku' in d && d.sku !== p.sku && !p.gid) p.gid = (p.sku || p.h).slice(0, 50); // keep Merchant Center id stable
      Object.assign(p, d);
    } else throw new Error('bad op');
    if (Array.isArray(ch.images)) {
      if (ch.images.length > 12) throw new Error('Max 12 kuvaa / images');
      const existing = Array.isArray(await imageDir(h)) ? await imageDir(h) : [];
      const shaOf = new Map(existing.map(f => [f.path, f.sha]));
      const img = [];
      for (let k = 0; k < ch.images.length; k++) {
        const im = ch.images[k], dest = `img/p/${h}/${k + 1}.webp`;
        let sha;
        if (im.keep) { sha = shaOf.get(im.keep); if (!sha) throw new Error('Kuvaa ei löydy / image missing: ' + im.keep); }
        else if (im.data) {
          const b = await gh('/git/blobs', { method: 'POST', body: JSON.stringify({ content: String(im.data), encoding: 'base64' }) });
          sha = b.sha;
        } else continue;
        treeEntries.push({ path: dest, mode: '100644', type: 'blob', sha });
        img.push(dest);
      }
      for (const f of existing) if (!img.includes(f.path)) treeEntries.push({ path: f.path, mode: '100644', type: 'blob', sha: null });
      p.img = img;
    }
  }
  catalog.products = list;
  catalog.updated = new Date().toISOString();
  const blob = await gh('/git/blobs', { method: 'POST', body: JSON.stringify({ content: JSON.stringify(catalog, null, 1), encoding: 'utf-8' }) });
  treeEntries.push({ path: CATALOG, mode: '100644', type: 'blob', sha: blob.sha });
  const tree = await gh('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: baseTree, tree: treeEntries }) });
  const commit = await gh('/git/commits', { method: 'POST', body: JSON.stringify({ message: message || `Admin: ${changes.length} tuotemuutos(ta)`, tree: tree.sha, parents: [head] }) });
  await gh(`/git/refs/heads/${BRANCH()}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) });
  return { commit: commit.sha, products: catalog.products.length };
}

// ---------- Netlify ----------
async function nf(path, opts = {}) {
  const token = env('NETLIFY_API_TOKEN');
  if (!token) throw Object.assign(new Error('NETLIFY_API_TOKEN puuttuu / missing'), { status: 503 });
  const r = await fetch(`https://api.netlify.com/api/v1${path}`, { ...opts, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(opts.headers || {}) } });
  if (!r.ok) throw Object.assign(new Error(`Netlify ${r.status}: ${(await r.text()).slice(0, 200)}`), { status: 502 });
  return r.status === 204 ? null : r.json();
}
const siteId = ctx => ctx?.site?.id || env('SITE_ID') || env('NETLIFY_SITE_ID');
async function submissions(ctx, formName) {
  const forms = await nf(`/sites/${siteId(ctx)}/forms`);
  const form = forms.find(f => f.name === formName);
  if (!form) return [];
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await nf(`/forms/${form.id}/submissions?per_page=100&page=${page}`);
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out.map(s => ({ id: s.id, number: s.number, created: s.created_at, data: s.data || {} }));
}
const store = () => getStore({ name: 'admin', consistency: 'strong' });
async function getMeta(key) { return (await store().get(key, { type: 'json' })) || {}; }

const STATUSES = ['uusi', 'vahvistettu', 'kasittelyssa', 'lahetetty', 'toimitettu', 'peruttu'];

export default async (req, ctx) => {
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api\/admin\/?/, '').replace(/\/$/, '');
  const method = req.method;
  try {
    if (route === 'login' && method === 'POST') {
      const pw = env('ADMIN_PASSWORD');
      if (!pw) return fail('ADMIN_PASSWORD puuttuu Netlifystä / not set in Netlify', 503);
      const body = await req.json().catch(() => ({}));
      if (!safeEq(body.password || '', pw)) { await new Promise(r => setTimeout(r, 900)); return fail('Väärä salasana / wrong password', 401); }
      return json({ ok: true }, 200, { 'set-cookie': cookie(makeToken(), TTL) });
    }
    if (route === 'logout') return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
    if (!authed(req)) return fail('Kirjaudu sisään / login required', 401);
    if (method !== 'GET' && req.headers.get('x-admin') !== '1') return fail('bad request', 400);

    if (route === 'me') return json({ ok: true, setup: { github: !!env('GITHUB_TOKEN'), netlify: !!env('NETLIFY_API_TOKEN'), repo: REPO(), branch: BRANCH() } });

    if (route === 'catalog' && method === 'GET') {
      const { head, catalog } = await readCatalog();
      return json({ head, catalog });
    }
    if (route === 'catalog' && method === 'POST') {
      const body = await req.json();
      const res = await saveCatalog(body.changes, body.message);
      const log = await getMeta('log');
      const entries = (log.entries || []).slice(-199);
      entries.push({ at: new Date().toISOString(), commit: res.commit, summary: (body.changes || []).map(c => `${c.op} ${c.h}`).slice(0, 30) });
      await store().setJSON('log', { entries });
      return json(res);
    }
    if (route === 'log') return json(await getMeta('log'));

    if (route === 'orders' && method === 'GET') {
      const [subs, meta] = await Promise.all([submissions(ctx, 'tilaus'), getMeta('orders')]);
      return json({ orders: subs.map(s => ({ ...s, status: meta[s.id]?.status || 'uusi', note: meta[s.id]?.note || '', history: meta[s.id]?.history || [] })) });
    }
    let m;
    if ((m = route.match(/^orders\/([a-f0-9]+)$/)) && method === 'PATCH') {
      const body = await req.json();
      const meta = await getMeta('orders');
      const cur = meta[m[1]] || { status: 'uusi', note: '', history: [] };
      if (body.status !== undefined) {
        if (!STATUSES.includes(body.status)) return fail('bad status');
        if (body.status !== cur.status) cur.history = [...(cur.history || []), { at: new Date().toISOString(), status: body.status }];
        cur.status = body.status;
      }
      if (body.note !== undefined) cur.note = String(body.note).slice(0, 4000);
      meta[m[1]] = cur;
      await store().setJSON('orders', meta);
      return json({ ok: true, order: cur });
    }
    if ((m = route.match(/^submissions\/([a-f0-9]+)$/)) && method === 'DELETE') {
      await nf(`/submissions/${m[1]}`, { method: 'DELETE' });
      return json({ ok: true });
    }
    if (route === 'messages' && method === 'GET') {
      const [subs, meta] = await Promise.all([submissions(ctx, 'yhteydenotto'), getMeta('messages')]);
      return json({ messages: subs.map(s => ({ ...s, done: !!meta[s.id]?.done })) });
    }
    if ((m = route.match(/^messages\/([a-f0-9]+)$/)) && method === 'PATCH') {
      const body = await req.json();
      const meta = await getMeta('messages');
      meta[m[1]] = { done: !!body.done };
      await store().setJSON('messages', meta);
      return json({ ok: true });
    }
    if (route === 'deploys') {
      const d = await nf(`/sites/${siteId(ctx)}/deploys?per_page=8`);
      return json({ deploys: d.map(x => ({ id: x.id, state: x.state, created: x.created_at, published: x.published_at, title: x.title, commit: x.commit_ref, error: x.error_message, context: x.context, branch: x.branch })) });
    }
    return fail('not found', 404);
  } catch (e) {
    return fail(e.message || String(e), e.status || 500);
  }
};
