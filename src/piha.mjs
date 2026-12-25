/* Yard planner: outdoor saunas and hot tubs as simple 3D models in their real outer dimensions.
   Source of ../piha.js. Rebuild: npx esbuild src/piha.mjs --bundle --minify --format=iife --outfile=piha.js  (needs npm i three) */
import {
  Scene, PerspectiveCamera, WebGLRenderer, Group, Mesh, InstancedMesh, Object3D, Color, Fog, Vector2, Vector3, Raycaster, Plane,
  BufferGeometry, Float32BufferAttribute, BoxGeometry, SphereGeometry, PlaneGeometry, CircleGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, LatheGeometry, ShapeGeometry, Shape, Path,
  MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, PointsMaterial, Points, CanvasTexture, RepeatWrapping, SRGBColorSpace, ACESFilmicToneMapping, PCFShadowMap, BackSide, DoubleSide,
  DirectionalLight, HemisphereLight, PointLight
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const $ = id => document.getElementById(id);
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const num = (m, d = 1) => m.toFixed(d).replace('.', ',');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- materials ---------- */
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t;
}
const shade = (hex, k) => '#' + new Color(hex).multiplyScalar(k).getHexString();
// one tile = 1.2 m of boards running along v
const boards = (hex, n = 10, gap = .45) => canvas(512, 512, (x, w, h) => {
  for (let i = 0; i < n; i++) {
    const bw = w / n; x.fillStyle = shade(hex, .82 + rnd() * .36); x.fillRect(i * bw, 0, bw, h);
    for (let k = 0; k < 14; k++) { x.strokeStyle = `rgba(30,14,4,${.05 + rnd() * .1})`; x.lineWidth = .6 + rnd() * 1.6; const a = i * bw + rnd() * bw; x.beginPath(); x.moveTo(a, 0); x.bezierCurveTo(a + rnd() * 8 - 4, h * .3, a + rnd() * 8 - 4, h * .7, a, h); x.stroke(); }
    if (rnd() < .5) { x.fillStyle = 'rgba(50,22,8,.35)'; x.beginPath(); x.ellipse(i * bw + bw * (.3 + rnd() * .4), rnd() * h, 3.5, 6, 0, 0, 7); x.fill(); }
    x.fillStyle = `rgba(15,8,4,${gap})`; x.fillRect(i * bw, 0, 2.4, h);
  }
});
const shingles = () => canvas(512, 512, (x, w, h) => {
  x.fillStyle = '#26282a'; x.fillRect(0, 0, w, h); const n = 8, s = w / n;
  for (let r = 0; r < n; r++) for (let c = -1; c < n; c++) { const v = 34 + rnd() * 20 | 0; x.fillStyle = `rgb(${v},${v + 1},${v + 4})`; x.fillRect(c * s + (r % 2 ? s / 2 : 0) + 1.5, r * s + 1.5, s - 3, s - 3); }
});
const grass = (a, b) => canvas(512, 512, (x, w, h) => {
  x.fillStyle = a; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) { x.strokeStyle = i % 2 ? b : shade(a, .8 + rnd() * .5); x.globalAlpha = .35; const px = rnd() * w, py = rnd() * h; x.beginPath(); x.moveTo(px, py); x.lineTo(px + rnd() * 4 - 2, py - 3 - rnd() * 5); x.stroke(); }
});
// what you see through sauna glass: benches, a heater and a warm light behind the back rest
const inside = canvas(512, 512, (x, w, h) => {
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#5d2c10'); g.addColorStop(.38, '#c86f2a'); g.addColorStop(.62, '#a5531d'); g.addColorStop(1, '#3a1808'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 13; i++) { x.fillStyle = 'rgba(40,14,2,.35)'; x.fillRect(0, i * 26, w, 2); }
  const l = x.createRadialGradient(w / 2, h * .36, 10, w / 2, h * .36, w * .55); l.addColorStop(0, 'rgba(255,205,130,.95)'); l.addColorStop(1, 'rgba(255,170,90,0)'); x.fillStyle = l; x.fillRect(0, 0, w, h);
  [[.47, .05], [.68, .055]].forEach(([y, t], i) => { x.fillStyle = i ? '#b26a32' : '#cf8a4a'; x.fillRect(0, h * y, w, h * t); x.fillStyle = 'rgba(25,8,0,.55)'; x.fillRect(0, h * (y + t), w, h * .15); for (let k = 0; k < 16; k++) { x.fillStyle = 'rgba(30,10,0,.25)'; x.fillRect(k * 32, h * y, 2, h * t); } });
  x.fillStyle = '#1b1512'; x.fillRect(w * .7, h * .66, w * .17, h * .3); for (let i = 0; i < 26; i++) { x.fillStyle = shade('#6b6460', .6 + rnd() * .6); x.beginPath(); x.arc(w * (.71 + rnd() * .15), h * (.63 + rnd() * .05), 7 + rnd() * 5, 0, 7); x.fill(); }
});
const ripple = canvas(256, 256, (x, w, h) => { x.fillStyle = '#5fb6c4'; x.fillRect(0, 0, w, h); x.lineCap = 'round'; for (let i = 0; i < 90; i++) { const a = rnd() * w, b = rnd() * h, r = 8 + rnd() * 22; x.strokeStyle = i % 3 ? 'rgba(255,255,255,.28)' : 'rgba(20,90,110,.25)'; x.lineWidth = 1 + rnd() * 2.4; x.beginPath(); x.ellipse(a, b, r, r * .5, rnd() * 3, 0, 2 + rnd() * 2); x.stroke(); } });
const WOOD = { warm: '#b0713d', light: '#d8b27c', grey: '#4b4b4d', black: '#2a2826', red: '#a65a30', oak: '#c4965c' };
const mats = {}, std = (k, o) => mats[k] || (mats[k] = new MeshStandardMaterial(o));
const wood = k => std('w' + k, { map: boards(WOOD[k] || WOOD.warm), roughness: .78 });
const M = {
  roof: () => std('roof', { map: shingles(), roughness: .95 }), black: () => std('blk', { color: '#1d1c1b', roughness: .6 }), metal: () => std('mtl', { color: '#c9ccca', roughness: .35, metalness: .8 }),
  glass: () => std('gls', { map: inside, emissiveMap: inside, emissive: '#ffffff', emissiveIntensity: .3, roughness: .12, metalness: .1 }),
  snow: () => std('snw', { color: '#f4f8fb', roughness: 1, side: DoubleSide }),
  white: () => std('wht', { color: '#f3f4f2', roughness: .3 }), water: () => std('wtr', { map: ripple, roughness: .05, metalness: .15, emissive: '#1c6f80', emissiveIntensity: .25 })
};

/* ---------- geometry helpers (metres; the front looks towards +z) ---------- */
const T = 1 / 1.2;
function box(w, h, d, mat, x = 0, y = 0, z = 0, turn = 0) {
  const g = new BoxGeometry(w, h, d), uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(n.getX(i)) > .5, ay = Math.abs(n.getY(i)) > .5; let u = uv.getX(i) * (ax ? d : w) * T, v = uv.getY(i) * (ay ? d : h) * T;
    uv.setXY(i, turn ? v : u, turn ? u : v);
  }
  const m = new Mesh(g, mat); m.position.set(x, y + h / 2, z); m.castShadow = m.receiveShadow = true; return m;
}
// outline of a rounded rectangle, centred on x, standing on y = 0, counter-clockwise from the lower right corner
function outline(w, h, r, k = 14) {
  r = Math.min(r, w / 2, h / 2); const p = [];
  [[w / 2 - r, r, -90], [w / 2 - r, h - r, 0], [-w / 2 + r, h - r, 90], [-w / 2 + r, r, 180]].forEach(([cx, cy, a]) => { for (let i = 0; i <= k; i++) { const t = (a + 90 * i / k) * Math.PI / 180; p.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]); } });
  return p;
}
// sheet that follows an outline from z0 to z1 (or upwards when `up`), textured in metres
function sweep(pts, a, b, mat, closed = true, up = false) {
  const pos = [], uv = [], ix = [], P = closed ? [...pts, pts[0]] : pts; let s = 0;
  P.forEach(([x, y], i) => {
    if (i) s += Math.hypot(x - P[i - 1][0], y - P[i - 1][1]);
    if (up) pos.push(x, a, -y, x, b, -y); else pos.push(x, y, a, x, y, b); uv.push(s * T, 0, s * T, (b - a) * T);
    if (i) { const q = i * 2; ix.push(q - 2, q, q - 1, q, q + 1, q - 1); }
  });
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals();
  const m = new Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
}
const shapeOf = pts => { const s = new Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); return s; };
function face(pts, mat, z, hole, tile = T) {
  const s = shapeOf(pts); if (hole) { const p = new Path(); hole.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); s.holes.push(p); }
  const g = new ShapeGeometry(s), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * tile, uv.getY(i) * tile);
  const m = new Mesh(g, mat); m.position.z = z; m.receiveShadow = true; m.castShadow = true; return m;
}
// glass with its own full picture of the interior, whatever its outline
function pane(pts, z) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), m = face(pts, M.glass(), z), uv = m.geometry.attributes.uv, ps = m.geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (ps.getX(i) - x0) / (x1 - x0), (ps.getY(i) - y0) / (y1 - y0)); m.castShadow = false; return m;
}
const rect = (x0, x1, y0, y1) => [[x1, y0], [x1, y1], [x0, y1], [x0, y0]];

/* ---------- models ---------- */
const dbl = m => { const k = 'd' + m.uuid; if (!mats[k]) { mats[k] = m.clone(); mats[k].side = DoubleSide; } return mats[k]; };
function tunnel(p, s) {
  const g = new Group(), W = p.w / 100, H = p.z / 100, L = p.d / 100, foot = .1, h = H - foot, r = s.r ? Math.min(s.r * W, h / 2) : W / 2, sk = dbl(wood(s.wood)), z0 = -L / 2, z1 = L / 2, t = .05, porch = s.porch || .1;
  const rim = !s.rim ? sk : s.rim === 'black' ? dbl(M.black()) : dbl(wood(s.rim)); const o = outline(W - .04, h - .02, r), inn = outline(W - .04 - 2 * t, h - .02 - 2 * t, r - t).map(([x, y]) => [x, y + t]), body = new Group(); body.position.y = foot; g.add(body);
  body.add(sweep(o, z0, z1, sk), sweep(inn, z1 - porch - .02, z1, sk), face(o, rim, z1, inn), face(inn, wood(s.wood), z1 - porch), face(o, dbl(wood(s.wood)), z0));
  const cut = h * (s.r ? .52 : .5), top = outline(W, h, r).filter(q => q[1] >= cut); body.add(sweep(top, z0 + .02, z1 - .03, dbl(M.roof()), false));
  const zf = z1 - porch + .02, iw = W - 2 * t;
  if (s.front === 'wide') {
    const m = .1, gl = outline(W - .04 - 2 * (t + m), h - 2 * (t + m), Math.max(.05, r - t - m)).map(([x, y]) => [x, y + t + m]); body.add(pane(gl, zf));
    const fr = rim; [-.2, .2].forEach(k => body.add(box(.05, h - 2 * (t + m), .05, fr, k * iw, t + m, zf)));
  } else {
    const dw = Math.min(.66, iw * .42), dh = Math.min(1.8, h * .8), y = (h - dh) / 2; body.add(box(dw + .1, dh + .1, .05, rim, 0, y - .05, zf - .01)); body.add(pane(rect(-dw / 2, dw / 2, y, y + dh), zf + .03));
  }
  if (!s.r) [.28, .72].forEach(k => { const b = sweep(outline(W + .01, h + .01, r + .005).filter(q => q[1] < cut), z0 + L * k, z0 + L * k + .025, dbl(M.metal()), false); body.add(b); });
  [.18, .82].forEach(k => g.add(box(W * .62, .2, .14, wood(s.wood), 0, 0, z0 + L * k, 1)));
  const cap = sweep(outline(W + .1, h + .06, r + .03).filter(q => q[1] >= h * .8), z0 + .04, z1 - .05, M.snow(), false); cap.name = 'snow'; body.add(cap);
  return g;
}
function cabin(p, s) {
  const g = new Group(), W = p.w / 100, H = p.z / 100, D = p.d / 100, w = wood(s.wood), f = s.frame ? M.black() : w, z = D / 2, rf = s.gable ? 0 : .14, base = .08, wall = H - rf - base, e = .06;
  g.add(box(W - .04, base, D - .04, M.black()));
  const [t0, t1] = s.terrace || [2, 2], X = k => -W / 2 + k * W, open = s.terrace, sideL = open && t0 < .5, x0 = open ? (sideL ? X(t1) : X(0) + e) : X(0) + e, x1 = open ? (sideL ? X(1) - e : X(t0)) : X(1) - e;
  const zr = z - e, hh = s.gable ? H * .7 : wall;
  g.add(box(x1 - x0, hh, zr * 2, w, (x0 + x1) / 2, base));
  if (open) {
    const o0 = sideL ? X(0) + e : X(t0), o1 = sideL ? X(t1) : X(1) - e, c = (o0 + o1) / 2, ow = o1 - o0, oi = sideL ? o0 : o1;
    g.add(box(ow, .05, zr * 2, wood(s.wood === 'black' ? 'black' : 'warm'), c, base, 0, 1), box(ow, wall, .08, w, c, base, -zr + .04), box(ow * .8, .08, .5, w, c, base + .42, -zr + .4, 1), box(ow * .8, .5, .06, w, c, base + .5, -zr + .16));
    for (let i = 0; i < 9; i++) g.add(box(.05, wall, .045, f, oi, base, -zr + .1 + i * (zr * 2 - .5) / 14)); g.add(box(.1, wall, .1, f, oi, base, zr - .05));
  }
  if (s.gable) {
    const eave = H * .7, tri = [[W / 2 - e, hh], [0, H - base - .08], [-W / 2 + e, hh]];
    [zr, -zr].forEach(q => { const m = face(tri, dbl(w), q); m.position.y = base; g.add(m); });
    [1, -1].forEach(k => { const len = Math.hypot(W / 2, H - eave), m = box(len, .08, D, M.black()); m.position.set(k * W / 4, (H + eave) / 2 - .04, 0); m.rotation.z = -k * Math.atan2(H - eave, W / 2); g.add(m); });
    if (s.frame) [1, -1].forEach(k => g.add(box(.08, eave, D, M.black(), k * (W / 2 - .04))));
  } else { g.add(box(W, rf, D, s.frame || s.roof ? M.black() : w, 0, H - rf)); }
  if (s.gable) [1, -1].forEach(k => { const e = H * .7, m = box(Math.hypot(W / 2, H - e) - .05, .09, D - .1, M.snow()); m.position.set(k * W / 4, (H + e) / 2 + .05, 0); m.rotation.z = -k * Math.atan2(H - e, W / 2); m.name = 'snow'; g.add(m); });
  else { const m = box(W - .1, .1, D - .1, M.snow(), 0, H); m.name = 'snow'; g.add(m); }
  if (s.frame && !s.gable) [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([i, k]) => g.add(box(.1, H - rf, .1, f, i * (W / 2 - .05), 0, k * (D / 2 - .05))));
  const y0 = base + .1, y1 = base + Math.min(hh - .12, 2.12);
  if (s.round) { const R = Math.min(W, H) * .36, pts = outline(2 * R, 2 * R, R, 20).map(([x, y]) => [x, y + (H - 2 * R) / 2]); g.add(pane(pts, zr + .012)); }
  else (s.glass || [[.1, .9]]).forEach(([q0, q1]) => {
    const a0 = X(q0), a1 = X(q1), n = Math.max(1, Math.round((a1 - a0) / .85)); g.add(pane(rect(a0, a1, y0, y1), zr + .012));
    for (let i = 0; i <= n; i++) g.add(box(.06, y1 - y0 + .06, .06, f, a0 + (a1 - a0) * i / n, y0 - .03, zr + .02)); [y0 - .05, y1].forEach(y => g.add(box(a1 - a0 + .06, .06, .06, f, (a0 + a1) / 2, y, zr + .02)));
  });
  if (s.disc) { const r = .42, m = pane(outline(2 * r, 2 * r, r, 20).map(([x, y]) => [x, y + 1.05]), 0); m.rotation.y = Math.PI / 2; m.position.x = W / 2 - e + .012; g.add(m); }
  if (s.side) { const m = pane(rect(-D * .34, D * .34, y0, y1), 0); m.rotation.y = Math.PI / 2; m.position.x = W / 2 - e + .012; g.add(m);[-.34, 0, .34].forEach(k => g.add(box(.06, y1 - y0, .06, f, W / 2 - e + .02, y0, k * D))); }
  return g;
}
function tub(p, s) {
  const g = new Group(), W = p.w / 100, D = p.d / 100, H = p.z / 100, r = s.r === 1 ? Math.min(W, D) / 2 : (s.r || .1) * W, c = (w, d, q) => outline(w, d, q).map(([x, y]) => [x, y - d / 2]), rim = s.rim === 'black' ? M.black() : M.white();
  const o = c(W - .06, D - .06, r - .03), lip = c(W, D, r), inn = s.bowl ? c(W - .3, D - .3, W * .38) : c(W - .26, D - .26, Math.max(.05, r - .13));
  g.add(sweep(o, 0, H - .05, wood(s.wood), true, true), sweep(lip, H - .06, H, rim, true, true), sweep(inn, H - .5, H, dbl(rim), true, true));
  const flat = (pts, m, y, hole) => { const f = face(pts, m, 0, hole); f.rotation.x = -Math.PI / 2; f.position.y = y; return f; };
  g.add(flat(lip, rim, H, inn)); const w = flat(inn, M.water(), H - .14); w.castShadow = false; w.name = 'water'; g.add(w);
  if (s.stove) {
    // wood-fired heater with its flue at the back corner
    const q = r * .3, x = W / 2 - q - .06, z = -D / 2 + q + .06, tube = (rad, y0, y1) => { const m = new Mesh(new CylinderGeometry(rad, rad, y1 - y0, 20), M.metal()); m.position.set(x, (y0 + y1) / 2, z); m.castShadow = true; g.add(m); };
    tube(.17, 0, H * .92); tube(.065, H * .9, H + 1.35); tube(.1, H + 1.35, H + 1.47);
  }
  if (s.r === 1) [.3, .72].forEach(k => g.add(sweep(c(W - .045, D - .045, r - .02), H * k, H * k + .03, M.metal(), true, true)));
  g.userData.steam = [W, D, H]; return g;
}
function person() {
  const g = new Group(), robe = std('robe', { color: '#e9e4da', roughness: .95 }), skin = std('skin', { color: '#d9a27c', roughness: .7 }), felt = std('felt', { color: '#7d7a74', roughness: 1 }), belt = std('belt', { color: '#1f3d31', roughness: 1 });
  const pr = [[.0, .28], [.2, .28], [.205, .4], [.175, .8], [.155, 1.02], [.185, 1.25], [.2, 1.38], [.16, 1.47], [.07, 1.52], [0, 1.53]].map(([a, b]) => new Vector2(a, b));
  const add = (geo, m, x, y, z = 0, rz = 0) => { const q = new Mesh(geo, m); q.position.set(x, y, z); q.rotation.z = rz; q.castShadow = true; g.add(q); return q; };
  add(new LatheGeometry(pr, 24), robe, 0, 0).scale.z = .72; add(new CylinderGeometry(.166, .168, .055, 24), belt, 0, 1.02).scale.z = .73;
  [-1, 1].forEach(k => { add(new CapsuleGeometry(.045, .3, 4, 10), skin, k * .085, .16); add(new CapsuleGeometry(.05, .1, 4, 10), skin, k * .085, .05, .05).rotation.x = Math.PI / 2; add(new CapsuleGeometry(.062, .48, 4, 12), robe, k * .235, 1.12, 0, k * .13); add(new SphereGeometry(.05, 12, 10), skin, k * .275, .8); });
  add(new CylinderGeometry(.05, .055, .1, 12), skin, 0, 1.55); add(new SphereGeometry(.108, 20, 16), skin, 0, 1.66).scale.y = 1.14; add(new LatheGeometry([[.165, 0], [.135, .03], [.122, .08], [.1, .14], [.06, .185], [0, .2]].map(([a, b]) => new Vector2(a, b)), 24), dbl(felt), 0, 1.695); g.userData.person = 1; return g;
}

/* ---------- stage ---------- */
const box3d = $('stage'), cv = $('pcv'), labels = $('labels');
let R, scene, cam, ctl, sun, hemi, lamp, glow, sky, yard, ground, fences = [], trees, snow, steam, dims, dirty = true, visible = true;
const st = { w: 8, d: 7, seats: 0, max: 0, tab: 'sauna', mode: 'ilta', pick: { sauna: null, tub: null }, at: {} };
const items = {}; let P = [], who;

function start() {
  R = new WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' }); R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.shadowMap.enabled = true; R.shadowMap.type = PCFShadowMap; R.toneMapping = ACESFilmicToneMapping;
  scene = new Scene(); cam = new PerspectiveCamera(36, 1, .1, 200); ctl = new OrbitControls(cam, cv); Object.assign(ctl, { enableDamping: !still, dampingFactor: .08, minPolarAngle: .15, maxPolarAngle: 1.5, minDistance: 4, maxDistance: 34, enablePan: false, enableZoom: true }); ctl.addEventListener('change', () => { dirty = true; });
  // the page scrolls with the wheel; zooming needs ctrl or the buttons
  cv.addEventListener('wheel', e => { if (!e.ctrlKey) e.stopImmediatePropagation(); }, { capture: true, passive: true }); cv.style.touchAction = 'pan-y';
  sun = new DirectionalLight('#fff', 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03; hemi = new HemisphereLight('#fff', '#555', 1); lamp = new PointLight('#ff9a4a', 0, 9, 1.6); glow = new PointLight('#59d0e6', 0, 5, 1.8); scene.add(sun, sun.target, hemi, lamp, glow);
  sky = new Mesh(new SphereGeometry(90, 32, 16), new ShaderMaterial({ side: BackSide, depthWrite: false, fog: false, uniforms: { a: { value: new Color() }, b: { value: new Color() }, c: { value: new Color() } }, vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 p;uniform vec3 a,b,c;void main(){float h=p.y;vec3 k=mix(b,a,smoothstep(.0,.5,h));k=mix(c,k,smoothstep(-.03,.13,h));gl_FragColor=vec4(k,1.);\n#include <colorspace_fragment>\n}' })); scene.add(sky);
  ground = new Mesh(new CircleGeometry(80, 48), std('gnd', { roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.position.y = -.03; ground.receiveShadow = true; scene.add(ground);
  yard = new Mesh(new PlaneGeometry(1, 1), std('yrd', { roughness: 1 })); yard.rotation.x = -Math.PI / 2; yard.receiveShadow = true; scene.add(yard);
  forest(); weather(); dims = new Group(); scene.add(dims); who = person(); scene.add(who);
  new ResizeObserver(size).observe(box3d); new IntersectionObserver(e => { visible = e[0].isIntersecting; }).observe(box3d); size(); drag(); requestAnimationFrame(loop);
}
function forest() {
  // spruces: stacked cones, instanced
  trees = new Group(); const spots = []; seed = 11;
  for (let i = 0; i < 90; i++) { const a = rnd() * 6.283, r = 13 + rnd() * 20; spots.push([Math.cos(a) * r, Math.sin(a) * r, .6 + rnd() * .6]); }
  for (let i = 0; i < 260; i++) { const a = i / 260 * 6.283 + rnd() * .03, r = 36 + rnd() * 16; spots.push([Math.cos(a) * r, Math.sin(a) * r, .8 + rnd() * .9]); }
  const o = new Object3D(), n = spots.length, leaf = std('leaf', { color: '#29463a', roughness: 1 }), layers = 6, cone = new ConeGeometry(1, 1, 9, 1), mesh = new InstancedMesh(cone, leaf, n * layers), trunk = new InstancedMesh(new CylinderGeometry(.09, .14, 1.4, 7), std('trunk', { color: '#4a3524', roughness: 1 }), n);
  spots.forEach(([x, z, s], i) => { o.rotation.set(0, i, 0); o.position.set(x, .7 * s, z); o.scale.setScalar(s); o.updateMatrix(); trunk.setMatrixAt(i, o.matrix); for (let k = 0; k < layers; k++) { const q = k / layers; o.position.set(x, (1.3 + k * .82) * s, z); o.scale.set((1.15 - q * .95) * s, 1.35 * s, (1.15 - q * .95) * s); o.rotation.set((rnd() - .5) * .08, i + k, (rnd() - .5) * .08); o.updateMatrix(); mesh.setMatrixAt(i * layers + k, o.matrix); } });
  mesh.castShadow = true; trees.add(mesh, trunk); trees.userData = { spots, mesh, trunk, layers }; mesh.frustumCulled = trunk.frustumCulled = false; scene.add(trees);
}
function weather() {
  const N = 900, p = new Float32Array(N * 3); for (let i = 0; i < N; i++) { p[i * 3] = rnd() * 26 - 13; p[i * 3 + 1] = rnd() * 9; p[i * 3 + 2] = rnd() * 26 - 13; }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(p, 3)); const dot = canvas(32, 32, x => { const r = x.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, '#fff'); r.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = r; x.fillRect(0, 0, 32, 32); });
  snow = new Points(g, new PointsMaterial({ map: dot, size: .07, transparent: true, depthWrite: false })); snow.frustumCulled = false; scene.add(snow);
  const S = 46, sp = new Float32Array(S * 3), sg = new BufferGeometry(); sg.setAttribute('position', new Float32BufferAttribute(sp, 3)); steam = new Points(sg, new PointsMaterial({ map: dot, size: .85, transparent: true, opacity: .1, depthWrite: false })); steam.userData = [...Array(S)].map(() => [rnd(), rnd(), rnd()]); steam.frustumCulled = false; scene.add(steam);
}
const MODES = {
  paiva: { sky: ['#6fa9cf', '#cfe3ec', '#eef1ef'], fog: '#d5e2e4', sun: ['#fff3df', 3.4, [7, 11, 8]], hemi: ['#dcecf5', '#6d7a5a', 1.35], glass: .32, lamp: 0, glow: 0, exp: .95, lawn: ['#6f8d4d', '#86a45d'], soil: '#7c8f63', leaf: '#35543f', wet: .06 },
  ilta: { sky: ['#24345c', '#8a83a6', '#f0b184'], fog: '#c79c8c', sun: ['#ffbd8a', 2.2, [-9, 5, 6]], hemi: ['#a9b2de', '#5a5642', 1.9], glass: 1.05, lamp: 3.5, glow: 2.5, exp: 1.05, lawn: ['#58733f', '#6d884e'], soil: '#5d7148', leaf: '#2c4a3f', wet: .1, bulbs: 1 },
  talvi: { sky: ['#5f7894', '#a9bccb', '#e3e8ec'], fog: '#c3d0d9', sun: ['#ffe2c0', 2, [-8, 6, 7]], hemi: ['#e6eef8', '#c3ccd6', 2], glass: .9, lamp: 3, glow: 2, exp: 1.02, bulbs: 1, lawn: ['#e4eaee', '#f5f8fa'], soil: '#dde4e9', leaf: '#6f8a86', wet: .16 }
};
function mode(k) {
  st.mode = k; const m = MODES[k], u = sky.material.uniforms; [u.a, u.b, u.c].forEach((x, i) => x.value.set(m.sky[i])); scene.fog = new Fog(m.fog, 17, 74);
  sun.color.set(m.sun[0]); sun.intensity = m.sun[1]; sun.position.set(...m.sun[2]); hemi.color.set(m.hemi[0]); hemi.groundColor.set(m.hemi[1]); hemi.intensity = m.hemi[2]; R.toneMappingExposure = m.exp; M.glass().emissiveIntensity = m.glass; lamp.userData.on = m.lamp; glow.userData.on = m.glow;
  const y = mats.yrd; if (!m.tex) m.tex = grass(...m.lawn); y.map = m.tex; y.needsUpdate = true; mats.gnd.color.set(m.soil); mats.leaf.color.set(m.leaf); snow.visible = k === 'talvi'; steam.material.opacity = m.wet; yardSize();
}
function yardSize() {
  const { w, d } = st; yard.scale.set(w, d, 1); const g = yard.geometry.attributes.uv; [[0, 1], [1, 1], [0, 0], [1, 0]].forEach(([u, v], i) => g.setXY(i, u * w / 2, v * d / 2)); g.needsUpdate = true;
  fences.forEach(f => { scene.remove(f); f.traverse(o => o.geometry && o.geometry.dispose()); }); fences = [];
  const wd = wood('red'); [[0, -d / 2, w, 0, 0, -1], [0, d / 2, w, 0, 0, 1], [-w / 2, 0, d, Math.PI / 2, -1, 0], [w / 2, 0, d, Math.PI / 2, 1, 0]].forEach(([x, z, len, ry, nx, nz]) => {
    const f = new Group(), n = Math.round(len / .13), im = new InstancedMesh(new BoxGeometry(.1, 1.05, .022), wd, n), o = new Object3D(); for (let i = 0; i < n; i++) { o.position.set(-len / 2 + (i + .5) * len / n, .6, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); } im.castShadow = im.receiveShadow = true; im.frustumCulled = false;
    f.add(im, box(len, .07, .04, wd, 0, .3, -.03, 1), box(len, .07, .04, wd, 0, .9, -.03, 1)); f.position.set(x + nx * .04, 0, z + nz * .04); f.rotation.y = ry; f.userData = [nx, nz]; scene.add(f); fences.push(f);
  });
  // evening and winter: festoon lights from corner to corner behind the yard
  if (MODES[st.mode].bulbs) {
    const L = new Group(), pole = M.black(), bulb = mats.bulb || (mats.bulb = new MeshBasicMaterial({ color: '#ffd9a0', fog: false })), h = 2.9, runs = [[-w / 2, d / 2, -w / 2, -d / 2], [-w / 2, -d / 2, w / 2, -d / 2]], pts = [];
    [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2]].forEach(([x, z]) => L.add(box(.06, h, .06, pole, x, 0, z)));
    runs.forEach(([x0, z0, x1, z1]) => { const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / .55); let q = null; for (let i = 0; i <= n; i++) { const t = i / n, p = new Vector3(x0 + (x1 - x0) * t, h - Math.sin(Math.PI * t) * .55, z0 + (z1 - z0) * t); if (i && i < n) pts.push(p); if (q) { const c = new Mesh(new CylinderGeometry(.008, .008, p.distanceTo(q), 5), pole); c.position.copy(p).add(q).multiplyScalar(.5); c.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), p.clone().sub(q).normalize()); L.add(c); } q = p; } });
    const im = new InstancedMesh(new SphereGeometry(.05, 10, 8), bulb, pts.length), o = new Object3D(); pts.forEach((p, i) => { o.position.copy(p).setY(p.y - .07); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.frustumCulled = false; L.add(im); L.userData = [0, 0]; scene.add(L); fences.push(L);
  }
  // trees never stand on the yard
  const { spots, mesh, trunk, layers } = trees.userData, z = new Object3D(); z.scale.setScalar(0); z.updateMatrix(); if (!trees.userData.m) trees.userData.m = [mesh.instanceMatrix.array.slice(), trunk.instanceMatrix.array.slice()]; mesh.instanceMatrix.array.set(trees.userData.m[0]); trunk.instanceMatrix.array.set(trees.userData.m[1]);
  spots.forEach(([x, q], i) => { if (Math.abs(x) < w / 2 + 2.4 && Math.abs(q) < d / 2 + 2.4) { trunk.setMatrixAt(i, z.matrix); for (let k = 0; k < layers; k++) mesh.setMatrixAt(i * layers + k, z.matrix); } }); mesh.instanceMatrix.needsUpdate = trunk.instanceMatrix.needsUpdate = true;
  const s = Math.max(w, d) * .5 + 5, c = sun.shadow.camera; Object.assign(c, { left: -s, right: s, top: s, bottom: -s, near: .5, far: 50 }); c.updateProjectionMatrix(); dirty = true;
}
function size() { const r = box3d.getBoundingClientRect(); if (!r.width) return; R.setSize(r.width, r.height, false); cam.aspect = r.width / r.height; cam.updateProjectionMatrix(); dirty = true; }
function home() {
  const s = Math.max(st.w, st.d * .95) * .5 + 1.2, narrow = cam.aspect < 1, dist = s / Math.tan(cam.fov * Math.PI / 360) / Math.min(1.35, cam.aspect * 1.08) + 1; ctl.target.set(0, narrow ? .4 : .7, 0); cam.position.set(dist * .4, dist * (narrow ? .5 : .36), dist * .84); ctl.update(); dirty = true;
}

/* ---------- placing ---------- */
const foot = (k, i = items[k]) => { const p = i.p, t = p.x.turn ? [p.d, p.w] : [p.w, p.d]; return (st.at[k].r % 2 ? [t[1], t[0]] : t).map(x => x / 100); };
const fits = (p, w = st.w, d = st.d) => (p.w / 100 <= w && p.d / 100 <= d) || (p.d / 100 <= w && p.w / 100 <= d);
const other = k => k === 'sauna' ? 'tub' : 'sauna';
function free(k, x, z) {
  const [w, d] = foot(k); if (Math.abs(x) + w / 2 > st.w / 2 + .001 || Math.abs(z) + d / 2 > st.d / 2 + .001) return false; const o = other(k); if (!items[o] || !items[o].ok) return true;
  const [ow, od] = foot(o), a = st.at[o]; return Math.abs(x - a.x) >= (w + ow) / 2 + .1 || Math.abs(z - a.z) >= (d + od) / 2 + .1;
}
function settle(k) {
  const a = st.at[k]; if (a.x != null && free(k, a.x, a.z)) return true;
  for (const r of [a.r, a.r + 1]) {
    a.r = r % 4; const [w, d] = foot(k), X = st.w / 2 - w / 2, Z = st.d / 2 - d / 2; if (X < -.001 || Z < -.001) continue; let best = null; const tx = k === 'tub' ? X - Math.min(.6, X) : items.tub ? -X + Math.min(.6, X) : 0, tz = k === 'tub' ? Math.min(Z, .4) : -Z + Math.min(.8, Z);
    for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) { const x = -X + 2 * X * i / 24, z = -Z + 2 * Z * j / 24; if (free(k, x, z)) { const q = (x - tx) ** 2 + (z - tz) ** 2; if (!best || q < best[0]) best = [q, x, z]; } }
    if (best) { a.x = best[1]; a.z = best[2]; return true; }
  }
  return false;
}
function put(k, p) {
  if (items[k]) { scene.remove(items[k].g); items[k].g.traverse(o => o.geometry && o.geometry.dispose()); delete items[k]; }
  st.pick[k] = p ? p.h : null; if (p) { const g = (p.x.t === 'tub' ? tub : p.x.t === 'cabin' ? cabin : tunnel)(p, p.x); items[k] = { p, g, ok: false }; st.at[k] = st.at[k] || { x: null, z: null, r: 0 }; scene.add(g); }
  place();
}
function place() {
  ['sauna', 'tub'].forEach(k => { const i = items[k]; if (!i) return; i.ok = false; i.ok = settle(k); i.g.visible = i.ok; });
  if (items.tub && !items.tub.ok && items.sauna) { items.sauna.ok = false; st.at.tub.x = st.at.sauna.x = null; items.sauna.ok = settle('sauna'); items.tub.ok = settle('tub'); items.sauna.g.visible = items.sauna.ok; items.tub.g.visible = items.tub.ok; }
  sync();
}
function sync() {
  ['sauna', 'tub'].forEach(k => { const i = items[k]; if (i && i.ok) { const a = st.at[k]; i.g.position.set(a.x, 0, a.z); i.g.rotation.y = a.r * Math.PI / 2; } });
  const s = items.sauna && items.sauna.ok, t = items.tub && items.tub.ok; lamp.intensity = s ? lamp.userData.on : 0; glow.intensity = t ? glow.userData.on : 0; steam.visible = !!t;
  if (s) { const a = st.at.sauna, [w, d] = foot('sauna'), r = a.r * Math.PI / 2, q = (a.r % 2 ? w : d) / 2 + .9; lamp.position.set(a.x + Math.sin(r) * q, 1.2, a.z + Math.cos(r) * q); } if (t) glow.position.set(st.at.tub.x, items.tub.p.z / 100 + .35, st.at.tub.z);
  // a person for scale, on the free side in front
  const k = s ? 'sauna' : t ? 'tub' : null; who.visible = false; if (k) { const a = st.at[k], [w, d] = foot(k); for (const [x, z] of [[a.x + w / 2 + .35, a.z + d / 2 + .1], [a.x - w / 2 - .35, a.z + d / 2 + .1], [a.x + w * .3, a.z + d / 2 + .5], [a.x + w / 2 + .35, a.z - d * .2], [a.x - w / 2 - .35, a.z - d * .2]]) { const o = other(k), b = st.at[o], f = items[o] && items[o].ok && foot(o); if (Math.abs(x) > st.w / 2 - .25 || Math.abs(z) > st.d / 2 - .25 || (f && Math.abs(x - b.x) < f[0] / 2 + .3 && Math.abs(z - b.z) < f[1] / 2 + .3)) continue; who.position.set(x, 0, z); who.rotation.y = x < a.x ? .5 : -.5; who.visible = true; break; } }
  ['sauna', 'tub'].forEach(q => items[q] && items[q].g.traverse(o => { if (o.name === 'snow') o.visible = st.mode === 'talvi'; }));
  measure(); ui(); dirty = true;
}
let marks = [];
function measure() {
  dims.children.slice().forEach(o => { dims.remove(o); o.geometry.dispose(); }); labels.textContent = ''; marks = []; const mat = mats.dim || (mats.dim = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .85, fog: false }));
  const line = (x0, z0, x1, z1, txt, c) => { const L = Math.hypot(x1 - x0, z1 - z0); if (L < .04) return; const m = new Mesh(new BoxGeometry(Math.abs(x1 - x0) + .025, .008, Math.abs(z1 - z0) + .025), mat); m.position.set((x0 + x1) / 2, .02, (z0 + z1) / 2); dims.add(m); if (L < .25) return; const e = el('span', c, txt || num(L) + ' m'); labels.appendChild(e); marks.push([e, new Vector3((x0 + x1) / 2, .05, (z0 + z1) / 2)]); };
  [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([x, z]) => { const m = new Mesh(new BoxGeometry(x ? .05 : st.w + .05, .008, z ? .05 : st.d + .05), mat); m.position.set(x * st.w / 2, .012, z * st.d / 2); dims.add(m); });
  const k = items[st.tab] && items[st.tab].ok ? st.tab : other(st.tab), i = items[k]; if (i && i.ok) { const a = st.at[k], [w, d] = foot(k), W = st.w / 2, D = st.d / 2; line(a.x - w / 2, a.z, -W, a.z); line(a.x + w / 2, a.z, W, a.z); line(a.x, a.z + d / 2, a.x, D); line(a.x, a.z - d / 2, a.x, -D); }
  [[num(st.w) + ' m', new Vector3(0, 0, st.d / 2 + .5)], [num(st.d) + ' m', new Vector3(st.w / 2 + .6, 0, 0)]].forEach(([t, v]) => { const e = el('span', 'edge', t); labels.appendChild(e); marks.push([e, v]); });
}
const v3 = new Vector3(), eye = new Raycaster();
const covered = p => { v3.copy(p).sub(cam.position); eye.far = v3.length() - .1; eye.set(cam.position, v3.normalize()); return eye.intersectObjects(['sauna', 'tub'].filter(k => items[k] && items[k].ok).map(k => items[k].g), true).length > 0; };
function loop(t) {
  requestAnimationFrame(loop); if (!visible) return; ctl.update(); const live = !still && (snow.visible || steam.visible); if (!dirty && !live) return; const moved = dirty; dirty = false;
  if (!still) {
    if (snow.visible) { const p = snow.geometry.attributes.position; for (let i = 0; i < p.count; i++) { let y = p.getY(i) - .012 - (i % 5) * .002; if (y < 0) y = 9; p.setY(i, y); p.setX(i, p.getX(i) + Math.sin(t / 1400 + i) * .003); } p.needsUpdate = true; }
  }
  if (steam.visible) { const [W, D, H] = items.tub.g.userData.steam, a = st.at.tub, p = steam.geometry.attributes.position; steam.userData.forEach(([x, z, o], i) => { const q = (o + (still ? 0 : t / 7000)) % 1; p.setXYZ(i, a.x + (x - .5) * W * .7 * (1 - q * .3) + Math.sin(q * 5 + i) * .12, H + q * 1.3, a.z + (z - .5) * D * .7 * (1 - q * .3)); }); p.needsUpdate = true; }
  // nothing stands between the viewer and the yard
  const cx = cam.position.x, cz = cam.position.z; fences.forEach(f => { const [nx, nz] = f.userData; if (nx || nz) f.visible = !(nx * cx > st.w / 2 || nz * cz > st.d / 2); });
  R.render(scene, cam); const w = box3d.clientWidth, h = box3d.clientHeight; marks.forEach(([e, p]) => { v3.copy(p).project(cam); const lx = Math.max(34, Math.min(w - 34, (v3.x + 1) / 2 * w)); e.style.transform = `translate(-50%,-50%) translate(${lx.toFixed(1)}px,${((1 - v3.y) / 2 * h).toFixed(1)}px)`; if (moved) e.hidden = v3.z > 1 || covered(p); });
}
function drag() {
  const ray = new Raycaster(), m = new Vector2(), pl = new Plane(new Vector3(0, 1, 0), 0), hit = new Vector3(); let on = null, off = [0, 0];
  const at = e => { const r = cv.getBoundingClientRect(); m.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(m, cam); };
  const over = e => { at(e); return ['sauna', 'tub'].map(k => { if (!items[k] || !items[k].ok) return null; const h = ray.intersectObject(items[k].g, true)[0]; return h && [h.distance, k]; }).filter(Boolean).sort((a, b) => a[0] - b[0]).map(x => x[1])[0]; };
  cv.addEventListener('pointerdown', e => { const k = over(e); if (!k) return; on = k; ctl.enabled = false; cv.setPointerCapture(e.pointerId); ray.ray.intersectPlane(pl, hit); off = [st.at[k].x - hit.x, st.at[k].z - hit.z]; if (st.tab !== k) { st.tab = k; list(); } sync(); $('hint').classList.add('off'); }, true);
  cv.addEventListener('pointermove', e => { if (!on) { if (e.pointerType === 'mouse' && !e.buttons) cv.style.cursor = over(e) ? 'move' : 'grab'; return; } at(e); if (ray.ray.intersectPlane(pl, hit)) nudge(on, hit.x + off[0], hit.z + off[1]); });
  const up = () => { if (on) { on = null; ctl.enabled = true; save(); } }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  // a finger on a model moves it instead of scrolling the page
  cv.addEventListener('touchstart', e => { if (over(e.touches[0])) e.preventDefault(); }, { passive: false }); cv.addEventListener('touchmove', e => { if (on) e.preventDefault(); }, { passive: false });
  cv.addEventListener('keydown', e => { const d = { ArrowLeft: [-.1, 0], ArrowRight: [.1, 0], ArrowUp: [0, -.1], ArrowDown: [0, .1] }[e.key], k = active(); if (e.key === 'r' && k) return turn(); if (!d || !k) return; e.preventDefault(); nudge(k, st.at[k].x + d[0], st.at[k].z + d[1]); save(); });
}
function nudge(k, x, z) {
  const [w, d] = foot(k), a = st.at[k], X = st.w / 2 - w / 2, Z = st.d / 2 - d / 2; x = Math.max(-X, Math.min(X, x)); z = Math.max(-Z, Math.min(Z, z));
  if (free(k, x, z)) { a.x = x; a.z = z; } else if (free(k, x, a.z)) a.x = x; else if (free(k, a.x, z)) a.z = z; sync();
}
const active = () => items[st.tab] && items[st.tab].ok ? st.tab : items[other(st.tab)] && items[other(st.tab)].ok ? other(st.tab) : null;
function turn() { const k = active(); if (!k) return; const a = st.at[k], old = { ...a }; for (const s of [1, 2]) { a.r = (old.r + s) % 4; if (free(k, a.x, a.z)) { sync(); return save(); } const [w, d] = foot(k), X = st.w / 2 - w / 2, Z = st.d / 2 - d / 2; if (X >= 0 && Z >= 0) { const x = Math.max(-X, Math.min(X, a.x)), z = Math.max(-Z, Math.min(Z, a.z)); if (free(k, x, z)) { a.x = x; a.z = z; sync(); return save(); } } } Object.assign(a, old); say('Tässä kohdassa ei ole tilaa kääntää.'); }

/* ---------- panel ---------- */
const price = p => window.SK_PRICE ? window.SK_PRICE(p) : p.p, eur = p => window.SK.fmt(price(p));
let tm; function say(t) { const s = $('psay'); s.textContent = t; s.classList.add('on'); clearTimeout(tm); tm = setTimeout(() => s.classList.remove('on'), 3200); }
const pool = () => P.filter(p => (p.x.t === 'tub') === (st.tab === 'tub') && fits(p) && (!st.seats || p.m >= st.seats) && (!st.max || price(p) <= st.max)).sort((a, b) => price(a) - price(b));
function list() {
  const L = pool(), box = $('plist'); box.textContent = ''; document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === st.tab));
  const all = P.filter(p => (p.x.t === 'tub') === (st.tab === 'tub')).length; $('pcount').textContent = L.length ? `${L.length} / ${all} mallia mahtuu pihalle` : 'Mikään malli ei mahdu näillä valinnoilla. Suurenna pihaa tai väljennä rajauksia.';
  L.forEach(p => { const b = el('button', 'pi'); b.type = 'button'; const on = st.pick[st.tab] === p.h; b.setAttribute('aria-pressed', on); const im = el('img'); im.src = 'img/p/' + encodeURIComponent(p.h) + '/1.webp'; im.alt = ''; im.loading = 'lazy'; im.width = im.height = 64; const t = el('span'); t.append(el('b', null, window.SK.name(p)), el('small', null, `${p.m ? p.m + ' hlö · ' : ''}${String(p.w).replace('.', ',')} × ${String(p.d).replace('.', ',')} cm`)); b.append(im, t, el('em', null, (p.f ? 'alk. ' : '') + eur(p))); b.addEventListener('click', () => { put(st.tab, on ? null : p); list(); save(); if (!on && items[st.tab] && !items[st.tab].ok) say('Molemmat eivät mahdu samalle pihalle. Suurenna pihaa tai vaihda mallia.'); }); box.appendChild(b); });
}
function ui() {
  const c = $('chosen'); c.textContent = ''; let sum = 0, n = 0;
  ['sauna', 'tub'].forEach(k => { const i = items[k]; if (!i) return; const p = i.p, a = el('a', 'cho'); a.href = 'tuote/' + encodeURIComponent(p.h) + '.html'; a.append(el('b', null, window.SK.name(p)), el('span', null, (p.f ? 'alkaen ' : '') + eur(p)), el('i', null, 'Katso tuote')); if (p.l.length) a.append(el('u', null, (p.x.t === 'tub' ? 'Kuvassa ⌀ ' + String(p.w) : 'Kuvassa pituus ' + String(p.d)) + ' cm, saatavilla myös ' + p.l.join(', ') + ' cm')); if (!i.ok) a.append(el('small', null, 'Ei mahdu nykyiselle pihalle')); c.appendChild(a); sum += price(p); n++; });
  if (n > 1) { const t = el('p', 'chs'); t.append(el('span', null, 'Yhteensä alkaen'), el('b', null, window.SK.fmt(sum))); c.appendChild(t); } $('turn').disabled = !active();
}
function save() { const q = new URLSearchParams(); q.set('w', st.w); q.set('d', st.d); if (st.pick.sauna) q.set('sauna', st.pick.sauna); if (st.pick.tub) q.set('allas', st.pick.tub); q.set('nakyma', st.mode); try { history.replaceState(null, '', '?' + q); } catch (e) { /* preview frames */ } }
function wire() {
  ['w', 'd'].forEach(k => { const r = $('y' + k); r.value = st[k]; const f = () => { st[k] = +r.value; $('o' + k).textContent = num(st[k]) + ' m'; r.style.setProperty('--p', (r.value - r.min) / (r.max - r.min) * 100 + '%'); }; f(); r.addEventListener('input', () => { f(); yardSize(); ['sauna', 'tub'].forEach(q => { if (items[q] && !free(q, st.at[q].x, st.at[q].z)) st.at[q].x = null; }); place(); home(); list(); }); r.addEventListener('change', save); });
  document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { st.tab = b.dataset.tab; list(); measure(); dirty = true; }));
  document.querySelectorAll('[data-mode]').forEach(b => { const f = () => document.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', x.dataset.mode === st.mode)); f(); b.addEventListener('click', () => { mode(b.dataset.mode); f(); sync(); save(); }); });
  document.querySelectorAll('[data-seat]').forEach(b => b.addEventListener('click', () => { st.seats = st.seats === +b.dataset.seat ? 0 : +b.dataset.seat; document.querySelectorAll('[data-seat]').forEach(x => x.setAttribute('aria-pressed', +x.dataset.seat === st.seats)); list(); }));
  $('ymax').addEventListener('change', e => { st.max = +e.target.value; list(); }); $('turn').addEventListener('click', turn);
  const zoom = k => { cam.position.sub(ctl.target).multiplyScalar(k).clampLength(4, 34).add(ctl.target); dirty = true; }; $('zin').addEventListener('click', () => zoom(.84)); $('zout').addEventListener('click', () => zoom(1.19)); $('zhome').addEventListener('click', () => home());
  document.addEventListener('sk-live', () => { list(); ui(); });
}
fetch('piha.json').then(r => r.json()).then(d => {
  P = d; const q = new URLSearchParams(location.search), cl = (v, a, b, f) => v ? Math.max(a, Math.min(b, +v || f)) : f; st.w = cl(q.get('w'), 3, 14, 8); st.d = cl(q.get('d'), 3, 14, 7); if (MODES[q.get('nakyma')]) st.mode = q.get('nakyma');
  const by = h => P.find(p => p.h === h), s = by(q.get('sauna')), t = by(q.get('allas')), any = q.get('sauna') || q.get('allas'); if (!s && t) st.tab = 'tub';
  const need = [s, t].filter(Boolean); need.forEach(p => { if (!fits(p)) { st.w = Math.max(st.w, Math.ceil(Math.max(p.w, p.d) / 50) / 2 + 1); st.d = Math.max(st.d, Math.ceil(Math.min(p.w, p.d) / 50) / 2 + 1); } });
  try { start(); } catch (e) { box3d.classList.add('nogl'); return; }
  mode(st.mode); home(); wire(); put('sauna', any ? s : P.find(p => /HALO COMFY/.test(p.n)) || P[0]); put('tub', t || null); list(); box3d.classList.add('rdy');
});
