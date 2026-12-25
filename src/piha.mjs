/* Yard planner: outdoor saunas and hot tubs as 3D models in their real outer dimensions, in photographed light.
   Source of ../piha.js. Rebuild: npx esbuild src/piha.mjs --bundle --minify --format=iife --outfile=piha.js  (needs npm i three)
   Pictures: img/piha/ (see LICENSE.txt there). */
import {
  Scene, PerspectiveCamera, WebGLRenderer, Group, Mesh, InstancedMesh, Object3D, Color, Fog, Vector2, Vector3, Raycaster, Plane,
  BufferGeometry, Float32BufferAttribute, BoxGeometry, SphereGeometry, PlaneGeometry, CylinderGeometry, IcosahedronGeometry, TorusGeometry, LatheGeometry, ShapeGeometry, Shape, Path,
  MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, PointsMaterial, Points, CanvasTexture, TextureLoader, RepeatWrapping, SRGBColorSpace, ACESFilmicToneMapping, PCFShadowMap, BackSide, DoubleSide,
  CustomBlending, OneFactor, OneMinusSrcAlphaFactor, AdditiveBlending, LinearFilter, EquirectangularReflectionMapping, PMREMGenerator,
  DirectionalLight, SpotLight, PointLight
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

const $ = id => document.getElementById(id);
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const num = (m, d = 1) => m.toFixed(d).replace('.', ',');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = matchMedia('(max-width: 980px), (pointer: coarse)').matches;

/* ---------- materials ---------- */
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let dirty = true, visible = true;
const pics = {}, loader = new TextureLoader();
const pic = (n, srgb = true) => pics[n] || (pics[n] = (() => { const t = loader.load('img/piha/' + n + '.webp', () => { dirty = true; }); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = SRGBColorSpace; return t; })());
function canvas(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t; }
const dot = canvas(64, 64, x => { const r = x.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(.4, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = r; x.fillRect(0, 0, 64, 64); });
const contact = canvas(128, 128, x => { x.filter = 'blur(11px)'; x.fillStyle = '#000'; x.fillRect(24, 24, 80, 80); });
// the board picture is neutral; the colour is the wood treatment
const WOOD = { warm: '#c98a55', light: '#e6c48f', oak: '#d3a468', black: '#3a3633', grey: '#5a5a5d', red: '#a4633b', inner: '#c98848' };
const mats = {}, std = (k, o) => mats[k] || (mats[k] = new MeshStandardMaterial(o));
const wood = k => std('w' + k, { map: pic('boards'), normalMap: pic('boards-n', false), normalScale: new Vector2(.9, .9), color: WOOD[k] || WOOD.warm, roughness: k === 'black' ? .62 : .72, side: DoubleSide });
// interior: lit by its own lamps, brightness per corner worked out in lit()
const inner = k => { const n = 'i' + k; if (mats[n]) return mats[n]; const o = { wood: { map: pic('boards'), emissiveMap: pic('boards'), color: WOOD.inner, emissive: '#ff8a35' }, stone: { color: '#6d6762', emissive: '#4a1a08' }, steel: { color: '#1b1b1c', emissive: '#1a0a05', metalness: .5 } }[k]; const m = std(n, { envMapIntensity: .12, roughness: .75, vertexColors: true, side: DoubleSide, ...o }); m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;'); }; return m; };
const M = {
  roof: () => std('roof', { map: pic('roof'), normalMap: pic('roof-n', false), roughness: .95, side: DoubleSide }), black: () => std('blk', { color: '#1a1a1a', roughness: .45, metalness: .35 }), metal: () => std('mtl', { color: '#cfd2d1', roughness: .28, metalness: 1 }),
  led: () => std('led', { color: '#000', emissive: '#ffb766', emissiveIntensity: 3 }),
  // reflections are added on top of a slightly tinted view into the sauna
  glass: () => std('gls', { color: '#000', roughness: .03, metalness: 0, transparent: true, opacity: .3, envMapIntensity: 1.15, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, depthWrite: false }),
  white: () => std('wht', { color: '#eef0ef', roughness: .16 }), basin: () => std('bas', { color: '#dfe9ea', roughness: .22, side: DoubleSide }), dark: () => std('drk', { color: '#26282a', roughness: .2, side: DoubleSide }),
  water: () => std('wtr', { color: '#4fa9b4', roughness: .06, normalMap: ripple(), normalScale: new Vector2(.1, .1), transparent: true, opacity: .78, envMapIntensity: .85, emissive: '#1f7f8c' }),
  snow: () => std('snw', { color: '#f3f7fb', roughness: .9, normalMap: pic('snow-n', false), normalScale: new Vector2(.7, .7), side: DoubleSide }),
  fence: () => std('fnc', { map: pic('fence'), normalMap: pic('fence-n', false), color: '#d9c7b4', roughness: .85 })
};
// water: normal map of a few overlapping waves that tile
let rip; function ripple() {
  if (rip) return rip; const n = 256, w = [...Array(14)].map(() => [Math.round(rnd() * 14 - 7), Math.round(rnd() * 14 - 7), rnd() * 6.28, .4 + rnd() * .6]);
  rip = canvas(n, n, x => { const d = x.createImageData(n, n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let a = 0, b = 0; w.forEach(([u, v, p, k]) => { const c = Math.cos((u * i + v * j) / n * 6.2832 + p) * k; a += c * u; b += c * v; }); const o = (j * n + i) * 4; d.data[o] = 128 + a * 6; d.data[o + 1] = 128 + b * 6; d.data[o + 2] = 235; d.data[o + 3] = 255; } x.putImageData(d, 0, 0); });
  rip.colorSpace = ''; rip.wrapS = rip.wrapT = RepeatWrapping; return rip;
}

/* ---------- geometry helpers (metres; the front looks towards +z) ---------- */
const T = 1 / 2.4;
function box(w, h, d, mat, x = 0, y = 0, z = 0, turn = 0, seg = 1) {
  const g = new BoxGeometry(w, h, d, seg, seg, seg), uv = g.attributes.uv, n = g.attributes.normal, o = rnd();
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(n.getX(i)) > .5, ay = Math.abs(n.getY(i)) > .5; let u = uv.getX(i) * (ax ? d : w) * T, v = uv.getY(i) * (ay ? d : h) * T;
    uv.setXY(i, (turn ? v : u) + (Math.min(w, d) < .3 ? o : 0), (turn ? u : v) + (Math.min(w, d) < .3 ? o * 3 : 0));
  }
  const m = new Mesh(g, mat); m.position.set(x, y + h / 2, z); return m;
}
// outline of a rounded rectangle, centred on x, standing on y = 0, counter-clockwise from the lower right corner
function outline(w, h, r, k = 18) {
  r = Math.min(r, w / 2, h / 2); const p = [];
  [[w / 2 - r, r, -90], [w / 2 - r, h - r, 0], [-w / 2 + r, h - r, 90], [-w / 2 + r, r, 180]].forEach(([cx, cy, a]) => { for (let i = 0; i <= k; i++) { const t = (a + 90 * i / k) * Math.PI / 180; p.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]); } });
  return p;
}
// sheet that follows an outline from z0 to z1 (or upwards when `up`), textured in metres
function sweep(pts, a, b, mat, closed = true, up = false, seg = 1) {
  const pos = [], uv = [], ix = [], P = closed ? [...pts, pts[0]] : pts; let s = 0, n = seg + 1;
  P.forEach(([x, y], i) => {
    if (i) s += Math.hypot(x - P[i - 1][0], y - P[i - 1][1]);
    for (let k = 0; k < n; k++) { const q = a + (b - a) * k / seg; if (up) pos.push(x, q, -y); else pos.push(x, y, q); uv.push(s * T, (q - a) * T); }
    if (i) for (let k = 0; k < seg; k++) { const q = i * n + k; ix.push(q - n, q, q - n + 1, q, q + 1, q - n + 1); }
  });
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals();
  return new Mesh(g, mat);
}
function face(pts, mat, z, holes = []) {
  const s = new Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); holes.forEach(h => { const p = new Path(); h.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); s.holes.push(p); });
  const g = new ShapeGeometry(s), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * T, uv.getY(i) * T);
  const m = new Mesh(g, mat); m.position.z = z; return m;
}
const pane = (pts, z) => face(pts, M.glass(), z);
const rect = (x0, x1, y0, y1) => [[x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const add = (g, ...m) => (m.forEach(x => x && g.add(x)), g);
// light falls off from the lamps: written into vertex colours
function lit(g, lamps) {
  g.updateMatrixWorld(true); const v = new Vector3(); g.traverse(o => { if (!o.isMesh || !o.material.vertexColors) return; const p = o.geometry.attributes.position, c = []; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); let k = .05; lamps.forEach(l => { k += 1.05 / (1 + 4.5 * v.distanceToSquared(l)); }); k = Math.min(1.45, k); c.push(k, k * .93, k * .84); } o.geometry.setAttribute('color', new Float32BufferAttribute(c, 3)); });
}
// one mesh per material keeps the frame rate up on phones
function pack(g) {
  g.updateMatrixWorld(true); const by = new Map(); g.traverse(o => { if (!o.isMesh) return; const k = o.material.uuid + o.name, q = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); q.applyMatrix4(o.matrixWorld); if (o.matrixWorld.determinant() < 0) return; Object.keys(q.attributes).forEach(a => { if (!['position', 'normal', 'uv', 'color'].includes(a) || (a === 'color' && !o.material.vertexColors)) q.deleteAttribute(a); }); if (!by.has(k)) by.set(k, { m: o.material, n: o.name, g: [] }); by.get(k).g.push(q); });
  const r = new Group(); r.userData = g.userData; by.forEach(({ m, n, g: L }) => { const q = new Mesh(mergeGeometries(L), m); q.name = n; q.castShadow = !m.transparent && !m.vertexColors; q.receiveShadow = !m.transparent; r.add(q); }); return r;
}
/* ---------- inside ---------- */
function heater(g, x, y, z) {
  const s = inner('steel'); add(g, box(.42, .5, .36, s, x, y + .08, z), box(.36, .08, .3, s, x, y, z)); for (let i = 0; i < 6; i++) add(g, box(.02, .2, .38, s, x - .2 + i * .08, y + .5, z));
  for (let i = 0; i < 46; i++) { const m = new Mesh(new IcosahedronGeometry(.045 + rnd() * .035, 0), inner('stone')); m.position.set(x + (rnd() - .5) * .34, y + .56 + rnd() * .17, z + (rnd() - .5) * .28); m.rotation.set(rnd() * 6, rnd() * 6, 0); m.scale.y = .8; g.add(m); }
}
// slatted bench along x (or along z when `side`)
function bench(g, x0, x1, y, z0, dep, side = 0, front = 1) {
  const n = Math.max(3, Math.round(dep / .1)), len = x1 - x0, w = inner('wood'), at = (a, b, c, l, h, q) => g.add(side ? box(q, h, l, w, a, b, c, 0, 5) : box(l, h, q, w, a, b, c, 1, 5));
  for (let i = 0; i < n; i++) { const c = z0 + (i + .5) * dep / n; const m = x0 + len / 2; side ? at(c, y, m, len, .03, dep / n - .014) : at(m, y, c, len, .03, dep / n - .014); }
  if (front) for (let i = 0; i < 3; i++) { const m = x0 + len / 2, f = z0 + (front > 0 ? dep - .02 : .02); side ? at(f, y - .1 - i * .11, m, len, .075, .024) : at(m, y - .1 - i * .11, f, len, .075, .024); }
}
function cabinRoom(g, x0, x1, y, h, z0, z1, heatSide = 1) {
  const w = inner('wood'), W = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, t = .02;
  add(g, box(W, h, t, w, cx, y, z0 + t, 1, 8), box(t, h, D, w, x0 + t, y, cz, 1, 8), box(W, t, D, w, cx, y, cz, 0, 8), box(W, t, D, w, cx, y + h - t, cz, 0, 8));
  const deep = D > 1.5, up = Math.min(.6, D * .36), a = x0 + .04, b = x1 - .04;
  bench(g, a, b, y + Math.min(1, h * .46), z0 + .04, up); if (deep) bench(g, a, b, y + Math.min(.56, h * .25), z0 + .04 + up * .85, up * .85);
  for (let i = 0; i < 3; i++) add(g, box(W - .3, .07, .03, w, cx, y + Math.min(1, h * .46) + .26 + i * .11, z0 + .08, 1, 6));
  const led = box(W - .4, .02, .03, M.led(), cx, y + Math.min(1, h * .46) + .62, z0 + .05); add(g, led, box(W - .3, .015, .02, M.led(), cx, y + Math.min(1, h * .46) - .06, z0 + up - .04));
  heater(g, heatSide > 0 ? x1 - .36 : x0 + .36, y + .02, z1 - .36);
  const L = []; for (let i = 0; i < 3; i++) L.push(new Vector3(x0 + W * (i + .5) / 3, y + h * .72, z0 + .25)); L.push(new Vector3(cx, y + h * .8, cz)); return L;
}

/* ---------- models ---------- */
function tunnel(p, s) {
  const g = new Group(), W = p.w / 100, H = p.z / 100, L = p.d / 100, foot = .1, h = H - foot, r = s.r ? Math.min(s.r * W, h / 2) : W / 2, sk = wood(s.wood), z0 = -L / 2, z1 = L / 2, t = .055, porch = s.porch || .1;
  const rim = !s.rim ? sk : s.rim === 'black' ? M.black() : wood(s.rim), up = ([x, y]) => [x, y + t], o = outline(W - .04, h - .02, r), inn = outline(W - .04 - 2 * t, h - .02 - 2 * t, r - t).map(up), body = new Group(), zi = z1 - porch; body.position.y = foot; g.add(body);
  add(body, sweep(o, z0, z1, sk), sweep(inn, zi - .02, z1, sk), face(o, rim, z1, [inn]), face(o, sk, z0));
  const cut = h * (s.r ? .52 : .5); body.add(sweep(outline(W, h, r).filter(q => q[1] >= cut), z0 + .02, z1 - .03, M.roof(), false));
  const iw = W - 2 * t, fr = s.rim === 'black' ? M.black() : rim, dw = Math.min(.68, iw * .42), dh = Math.min(1.82, h * .8), dy = (h - dh) / 2, steel = M.metal();
  if (s.front === 'wide') {
    const m = .07, gl = outline(W - .04 - 2 * (t + m), h - 2 * (t + m), Math.max(.05, r - t - m)).map(([x, y]) => [x, y + t + m]); add(body, face(inn, fr, zi, [gl]), pane(gl, zi - .015));
    [-1, 1].forEach(k => body.add(box(.045, h - 2 * (t + m), .06, fr, k * (dw / 2 + .03), t + m, zi - .01)));
  } else { add(body, face(inn, sk, zi, [rect(-dw / 2, dw / 2, dy, dy + dh)]), pane(rect(-dw / 2, dw / 2, dy, dy + dh), zi - .01)); add(body, box(.06, dh + .12, .06, fr, -dw / 2 - .03, dy - .06, zi), box(.06, dh + .12, .06, fr, dw / 2 + .03, dy - .06, zi), box(dw, .06, .06, fr, 0, dy - .06, zi), box(dw, .06, .06, fr, 0, dy + dh, zi)); }
  // handle and hinges on the glass door
  add(body, box(.022, .42, .022, steel, dw / 2 - .08, h * .44, zi + .045), box(.05, .07, .02, M.black(), -dw / 2 + .04, dy + .25, zi + .02), box(.05, .07, .02, M.black(), -dw / 2 + .04, dy + dh - .32, zi + .02));
  // porch benches
  if (porch > .3) [-1, 1].forEach(k => { const c = k * (W / 2 - (s.r ? .3 : .42)); for (let i = 0; i < 4; i++) body.add(box(.085, .03, porch - .06, sk, c + (i - 1.5) * .1, .42, z1 - porch / 2)); body.add(box(.34, .3, .05, sk, c, .12, z1 - .1)); });
  // inside
  const w = inner('wood'), b0 = z0 + .06, b1 = zi - .06, lin = outline(iw - .02, h - .04 - 2 * t, r - t).map(([x, y]) => [x, y + t + .01]); body.add(sweep(lin, b0, zi - .03, w, true, false, 8)); const back = face(lin, w, b0 + .01); body.add(back);
  const lamps = []; if (s.r) { const u = Math.min(.55, (b1 - b0) * .5), hw = iw / 2 - .05; bench(body, -hw, hw, h * .46, b0, u); if (b1 - b0 > 1.1) bench(body, -hw, hw, h * .25, b0 + u * .85, u * .7); add(body, box(iw * .7, .02, .03, M.led(), 0, h * .7, b0 + .03)); heater(body, iw * .3, t + .06, b1 - .26); [-.3, .3].forEach(k => lamps.push(new Vector3(k * iw, foot + h * .75, b0 + .3))); }
  else { [-1, 1].forEach(k => bench(body, b0, b1, h * .36, k < 0 ? -W / 2 + .16 : W / 2 - .16 - .56, .56, 1, k < 0 ? 1 : -1)); for (let i = 0; i < 9; i++) body.add(box(.09, .025, b1 - b0, w, -.42 + i * .105, .19, (b0 + b1) / 2, 0, 3)); heater(body, 0, .21, b0 + .34); add(body, box(.9, .02, .03, M.led(), 0, h * .8, b0 + .03)); lamps.push(new Vector3(0, foot + h * .8, b0 + .3)); }
  lamps.push(new Vector3(0, foot + h * .75, (b0 + b1) / 2)); lit(g, lamps);
  if (!s.r) [.27, .73].forEach(k => body.add(sweep(outline(W + .008, h + .008, r + .004), z0 + L * k, z0 + L * k + .03, steel)));
  [.18, .82].forEach(k => g.add(box(W * .64, .2, .14, wood(s.wood === 'light' ? 'light' : 'warm'), 0, 0, z0 + L * k, 1)));
  const cap = sweep(outline(W + .1, h + .07, r + .03).filter(q => q[1] >= h * .84), z0 + .02, z1 - .02, M.snow(), false); cap.name = 'snow'; body.add(cap); const ends = outline(W + .1, h + .07, r + .03).filter(q => q[1] >= h * .84), low = outline(W, h - .01, r).filter(q => q[1] >= h * .82).reverse(); const fr2 = face([...ends, ...low], M.snow(), z1 - .02); fr2.name = 'snow'; body.add(fr2);
  g.userData.front = [0, zi, iw * .6, h]; return pack(g);
}
function cabin(p, s) {
  const g = new Group(), W = p.w / 100, H = p.z / 100, D = p.d / 100, w = wood(s.wood), f = s.frame ? M.black() : w, z = D / 2, rf = s.gable ? 0 : .14, base = .08, wall = H - rf - base, e = .06, th = .07;
  const [t0, t1] = s.terrace || [2, 2], X = k => -W / 2 + k * W, open = s.terrace, sideL = open && t0 === 0, x0 = open ? (sideL ? X(t1) : X(0) + e) : X(0) + e, x1 = open ? (sideL ? X(1) - e : X(t0)) : X(1) - e;
  const zr = z - e, hh = s.gable ? H * .7 - base : wall, y0 = base + .1, y1 = base + Math.min(hh - .12, 2.12);
  add(g, box(W - .04, base, D - .04, M.black()), box(x1 - x0, hh, th, w, (x0 + x1) / 2, base, -zr + th / 2), box(th, hh, zr * 2, w, x0 + th / 2, base, 0));
  // front wall around the glass
  if (s.round) { const R = Math.min(W, H) * .36, c = outline(2 * R, 2 * R, R, 24).map(([x, y]) => [x, y + (H - 2 * R) / 2]); add(g, face(rect(x0, x1, base, base + hh), w, zr, [c]), pane(c, zr - .03), sweep(c, zr - .07, zr + .015, M.black())); }
  else {
    const gl = s.glass || [[.1, .9]]; let q = x0; gl.forEach(([a, b], i) => {
      const a0 = X(a), a1 = X(b), n = Math.max(1, Math.round((a1 - a0) / .85)), door = Math.min(n - 1, n >> 1); if (a0 > q) g.add(box(a0 - q, hh, th, w, (q + a0) / 2, base, zr - th / 2)); q = a1;
      add(g, box(a1 - a0, y0 - base, th, w, (a0 + a1) / 2, base, zr - th / 2), box(a1 - a0, base + hh - y1, th, w, (a0 + a1) / 2, y1, zr - th / 2), pane(rect(a0, a1, y0, y1), zr - .02));
      for (let k = 0; k <= n; k++) g.add(box(.055, y1 - y0 + .05, .07, f, a0 + (a1 - a0) * k / n, y0 - .025, zr - .005)); [y0 - .045, y1 - .005].forEach(y => g.add(box(a1 - a0 + .05, .05, .07, f, (a0 + a1) / 2, y, zr - .005)));
      if (i === gl.length - 1) g.add(box(.022, .5, .022, M.metal(), a0 + (a1 - a0) * (door + .84) / n, base + .85, zr + .05));
    }); if (x1 > q) g.add(box(x1 - q, hh, th, w, (q + x1) / 2, base, zr - th / 2));
  }
  // right side wall, with a window where the product has one
  const xs = x1 - th / 2; if (s.side) { const c = D * .34; add(g, box(th, hh, zr - c, w, xs, base, -(zr + c) / 2), box(th, hh, zr - c, w, xs, base, (zr + c) / 2), box(th, y0 - base, 2 * c, w, xs, base, 0), box(th, base + hh - y1, 2 * c, w, xs, y1, 0)); const m = pane(rect(-c, c, y0, y1), 0); m.rotation.y = Math.PI / 2; m.position.x = x1 - .02; g.add(m); [-1, 0, 1].forEach(k => g.add(box(.07, y1 - y0, .055, f, x1 - .005, y0, k * c))); [y0 - .03, y1 - .02].forEach(y => g.add(box(.07, .05, 2 * c + .05, f, x1 - .005, y, 0))); }
  else if (s.disc) { const c = outline(.84, .84, .42, 24).map(([x, y]) => [x, y + 1.05]), q = new Group(); add(q, face(rect(-zr, zr, base, base + hh), w, 0, [c]), pane(c, -.02), sweep(c, -.05, .02, M.black())); q.rotation.y = Math.PI / 2; q.position.x = x1; g.add(q); }
  else g.add(box(th, hh, zr * 2, w, xs, base, 0));
  const lamps = cabinRoom(g, x0 + th, x1 - th, base, hh - .01, -zr + th, zr - th, s.side ? -1 : 1);
  if (open) {
    const o0 = sideL ? X(0) + e : X(t0), o1 = sideL ? X(t1) : X(1) - e, c = (o0 + o1) / 2, ow = o1 - o0, oi = sideL ? o0 : o1, dk = wood(s.wood === 'black' ? 'black' : 'warm');
    add(g, box(ow, .05, zr * 2, dk, c, base, 0, 1), box(ow, wall, .08, w, c, base, -zr + .04), box(ow, .02, zr * 2, w, c, base + wall - .03, 0));
    for (let i = 0; i < 5; i++) g.add(box(ow * .8, .035, .09, dk, c, base + .44, -zr + .16 + i * .1, 1)); for (let i = 0; i < 3; i++) g.add(box(ow * .8, .09, .03, dk, c, base + .62 + i * .13, -zr + .12, 1)); [-.36, 0, .36].forEach(k => g.add(box(.06, .42, .45, dk, c + k * ow, base + .02, -zr + .36)));
    const n = Math.round((zr * 2 - .5) / .11 * .6); for (let i = 0; i < n; i++) g.add(box(.05, wall, .045, f, oi, base, -zr + .1 + i * .11)); g.add(box(.1, wall, .1, f, oi, base, zr - .05));
  }
  if (s.gable) {
    const eave = H * .7, tri = [[W / 2 - e, hh], [0, H - base - .06], [-W / 2 + e, hh]], a = Math.atan2(H - eave, W / 2), len = Math.hypot(W / 2, H - eave);
    [zr, -zr].forEach(q => { const m = face(tri, w, q); m.position.y = base; g.add(m); });
    [1, -1].forEach(k => { const m = box(len, .08, D, M.black()); m.position.set(k * W / 4, (H + eave) / 2 - .04, 0); m.rotation.z = -k * a; g.add(m); const n = new Mesh(new RoundedBoxGeometry(len - .02, .11, D - .03, 3, .05), M.snow()); n.position.set(k * W / 4, (H + eave) / 2 + .05, 0); n.rotation.z = -k * a; n.name = 'snow'; g.add(n); for (let i = 1; i < 6; i++) { const b = box(.03, .035, D, M.black()); b.position.set(k * W / 2 * i / 6, H - (H - eave) * i / 6 + .015, 0); b.rotation.z = -k * a; g.add(b); } });
    if (s.frame) [1, -1].forEach(k => g.add(box(.08, eave, D, M.black(), k * (W / 2 - .04))));
  } else {
    const dark = s.frame || s.roof; add(g, box(W, rf, D, dark ? M.black() : w, 0, H - rf, 0, 1), box(W - .06, .015, D - .06, M.roof(), 0, H - .005)); const n = new Mesh(new RoundedBoxGeometry(W - .03, .14, D - .03, 4, .06), M.snow()); n.position.y = H + .05; n.name = 'snow'; g.add(n);
  }
  if (s.frame && !s.gable) [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([i, k]) => g.add(box(.1, H - rf, .1, f, i * (W / 2 - .05), 0, k * (D / 2 - .05))));
  lit(g, lamps); g.userData.front = [(x0 + x1) / 2, zr, (x1 - x0) * .6, hh]; return pack(g);
}
function tub(p, s) {
  const g = new Group(), W = p.w / 100, D = p.d / 100, H = p.z / 100, r = s.r === 1 ? Math.min(W, D) / 2 : (s.r || .1) * W, c = (w, d, q) => outline(w, d, q, 24).map(([x, y]) => [x, y - d / 2]), dark = s.rim === 'black', rim = dark ? M.dark() : M.white(), bas = dark ? M.dark() : M.basin();
  const o = c(W - .06, D - .06, r - .03), lip = c(W, D, r), inn = s.bowl ? c(W - .3, D - .3, W * .38) : c(W - .26, D - .26, Math.max(.05, r - .13)), seat = inn.map(([x, y]) => [x * .62, y * .62]);
  const flat = (pts, m, y, hole) => { const f = face(pts, m, 0, hole ? [hole] : []); f.rotation.x = -Math.PI / 2; f.position.y = y; return f; };
  add(g, sweep(o, 0, H - .05, wood(s.wood), true, true), sweep(lip, H - .055, H - .01, rim, true, true), flat(lip, rim, H - .055, inn), sweep(inn, H - .45, H, bas, true, true), flat(inn, bas, H - .45, seat), sweep(seat, H - .82, H - .45, bas, true, true), flat(seat, bas, H - .82));
  // rounded edge of the shell
  const bevel = [[1, -.012], [.996, -.004], [.988, 0]].map(([k, y]) => [lip.map(([a, b]) => [a * k, b * k]), H + y]); add(g, flat(bevel[2][0], rim, H, inn)); for (let i = 0; i < 2; i++) { const [a, ya] = bevel[i], [b, yb] = bevel[i + 1], pos = [], ix = [], uv = []; [...a, a[0]].forEach((q, k) => { const v = k < b.length ? b[k] : b[0]; pos.push(q[0], ya, -q[1], v[0], yb, -v[1]); uv.push(0, 0, 0, 0); if (k) { const n = k * 2; ix.push(n - 2, n, n - 1, n, n + 1, n - 1); } }); const q = new BufferGeometry(); q.setAttribute('position', new Float32BufferAttribute(pos, 3)); q.setAttribute('uv', new Float32BufferAttribute(uv, 2)); q.setIndex(ix); q.computeVertexNormals(); g.add(new Mesh(q, rim)); }
  const w = flat(inn, M.water(), H - .13); w.name = 'water'; g.add(w);
  if (s.bowl || !s.stove) for (let i = 0; i < 14; i++) { const q = inn[Math.floor(inn.length * (i + .5) / 14)], m = new Mesh(new CylinderGeometry(.035, .035, .015, 14), M.metal()); m.position.set(q[0] * .985, H - .27 - (i % 2) * .09, -q[1] * .985); m.lookAt(0, m.position.y, 0); m.rotateX(Math.PI / 2); g.add(m); }
  if (s.stove) {
    // wood-fired heater with its flue at the back corner
    const q = r * .3, x = W / 2 - q - .06, z = -D / 2 + q + .06, tube = (rad, a, b) => { const m = new Mesh(new CylinderGeometry(rad, rad, b - a, 28), M.metal()); m.position.set(x, (a + b) / 2, z); g.add(m); };
    tube(.17, 0, H * .92); tube(.065, H * .9, H + 1.3); [.35, .8].forEach(k => tube(.072, H + k, H + k + .04)); tube(.1, H + 1.36, H + 1.46); [0, 2, 4].forEach(a => { const m = box(.01, .08, .01, M.metal(), x + Math.cos(a) * .06, H + 1.29, z + Math.sin(a) * .06); g.add(m); });
  }
  if (s.r === 1) [.2, .76].forEach(k => g.add(sweep(c(W - .048, D - .048, r - .024), H * k, H * k + .035, M.metal(), true, true)));
  g.userData.steam = [W, D, H]; return pack(g);
}
// everyday things next to the door give the eye a sense of size: a bucket with a ladle and a lantern
function props() {
  const g = new Group(), w = wood('light'), v = a => a.map(([x, y]) => new Vector2(x, y)), at = (m, x, y, z) => (m.position.set(x, y, z), g.add(m), m);
  at(new Mesh(new LatheGeometry(v([[0, .02], [.115, .02], [.12, 0], [.145, .25], [.132, .25], [.11, .05], [0, .05]]), 32), w), 0, 0, 0); [.06, .19].forEach(y => at(new Mesh(new TorusGeometry(.122 + y * .1, .006, 6, 32), M.metal()), 0, y, 0).rotateX(Math.PI / 2)); const h = at(new Mesh(new TorusGeometry(.14, .007, 6, 24, Math.PI), M.metal()), 0, .24, 0); h.rotation.x = .5; const l = box(.02, .5, .014, w, .03, .08, 0); l.rotation.z = -.35; g.add(l);
  const k = M.black(), x = .42; add(g, box(.2, .02, .2, k, x, 0, .1), box(.2, .02, .2, k, x, .32, .1)); [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => g.add(box(.012, .3, .012, k, x + a * .09, .02, .1 + b * .09))); at(new Mesh(new CylinderGeometry(.035, .035, .13, 20), std('wax', { color: '#fff3dc', emissive: '#ffb45e', emissiveIntensity: .5 })), x, .085, .1);
  return pack(g);
}

/* ---------- stage ---------- */
const box3d = $('stage'), cv = $('pcv'), labels = $('labels');
let R, scene, cam, ctl, sun, spill, fest, sky, ground, blades, fences = [], trees, snow, steam, halo, dims, who, pm;
const st = { w: 8, d: 7, seats: 0, max: 0, tab: 'sauna', mode: 'ilta', pick: { sauna: null, tub: null }, at: {} };
const items = {}; let P = [];

function start() {
  R = new WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' }); R.setPixelRatio(Math.min(devicePixelRatio, small ? 1.75 : 2)); R.shadowMap.enabled = true; R.shadowMap.type = PCFShadowMap; R.shadowMap.autoUpdate = false; R.toneMapping = ACESFilmicToneMapping; pm = new PMREMGenerator(R);
  scene = new Scene(); cam = new PerspectiveCamera(36, 1, .1, 200); ctl = new OrbitControls(cam, cv); Object.assign(ctl, { enableDamping: !still, dampingFactor: .08, minPolarAngle: .15, maxPolarAngle: 1.5, minDistance: 3, maxDistance: 34, enablePan: false, enableZoom: true }); ctl.addEventListener('change', () => { dirty = true; });
  // the page scrolls with the wheel; zooming needs ctrl or the buttons
  cv.addEventListener('wheel', e => { if (!e.ctrlKey) e.stopImmediatePropagation(); }, { capture: true, passive: true }); cv.style.touchAction = 'pan-y';
  sun = new DirectionalLight('#fff', 3); sun.castShadow = true; sun.shadow.mapSize.set(small ? 1536 : 2560, small ? 1536 : 2560); sun.shadow.bias = -.0003; sun.shadow.normalBias = .025; sun.shadow.radius = 3;
  spill = new SpotLight('#ff9a4e', 0, 6, 1, .9, 1.4); spill.castShadow = !small; spill.shadow.mapSize.set(512, 512); spill.shadow.bias = -.002; spill.shadow.radius = 4; fest = new PointLight('#ffb468', 0, 14, 1.5); scene.add(sun, sun.target, spill, spill.target, fest);
  sky = new Mesh(new SphereGeometry(120, 48, 24), new ShaderMaterial({ side: BackSide, depthWrite: false, fog: false, uniforms: { t: { value: null }, r: { value: 0 }, f: { value: new Color() }, k: { value: 1 }, e: { value: 0 } }, vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 p;uniform sampler2D t;uniform float r,k,e;uniform vec3 f;void main(){vec3 d=normalize(p);float u=fract((atan(d.z,d.x)-r)/6.2831853+.5),el=asin(clamp(d.y,0.,1.)),v=(1.5707963-e-el*(1.-e/1.5707963))/3.1415927*(2048./1088.);vec3 c=texture2D(t,vec2(u,1.-min(v,.94))).rgb*k;c=mix(f,c,smoothstep(-.005,.16,d.y));gl_FragColor=vec4(c,1.);\n#include <colorspace_fragment>\n}' })); sky.renderOrder = -1; scene.add(sky);
  land(); forest(); weather(); dims = new Group(); scene.add(dims); who = props(); scene.add(who);
  new ResizeObserver(size).observe(box3d); new IntersectionObserver(e => { visible = e[0].isIntersecting; }).observe(box3d); size(); drag(); requestAnimationFrame(loop);
}
const wave = (x, z) => Math.sin(x * .31 + 1.7) * Math.cos(z * .27) + .5 * Math.sin(x * .83 + z * .61) + .25 * Math.sin(x * 1.9 - z * 1.3);
function land() {
  // flat where the yard can be, gently rolling further out
  const g = new PlaneGeometry(150, 150, 150, 150); g.rotateX(-Math.PI / 2); const p = g.attributes.position, u = g.attributes.uv, c = []; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), d = Math.max(0, Math.hypot(x, z) - 11); p.setY(i, wave(x, z) * .35 * Math.min(1, d / 14) - .002); u.setXY(i, x / 3.1, z / 3.1); const k = .9 + wave(x * 1.7 + 3, z * 1.7) * .13; c.push(k * 1.02, k, k * .92); } g.setAttribute('color', new Float32BufferAttribute(c, 3)); g.computeVertexNormals();
  ground = new Mesh(g, std('gnd', { roughness: 1, vertexColors: true })); ground.receiveShadow = true; scene.add(ground);
  // tufts of five bent blades
  const pos = [], col = [], ix = [], nor = []; seed = 5; for (let b = 0; b < 6; b++) { const a = rnd() * 6.28, l = .035 + rnd() * .035, w = .0035 + rnd() * .002, x = (rnd() - .5) * .07, z = (rnd() - .5) * .07, dx = Math.cos(a), dz = Math.sin(a), k = .015 + rnd() * .025, n = pos.length / 3; pos.push(x - dz * w, 0, z + dx * w, x + dz * w, 0, z - dx * w, x - dz * w * .7 + dx * k * .35, l * .6, z + dx * w * .7 + dz * k * .35, x + dz * w * .7 + dx * k * .35, l * .6, z - dx * w * .7 + dz * k * .35, x + dx * k, l, z + dz * k); [.45, .45, .85, .85, 1.25].forEach(t => { col.push(t, t, t * .85); nor.push(dx * .25, 1, dz * .25); }); ix.push(n, n + 1, n + 2, n + 1, n + 3, n + 2, n + 2, n + 3, n + 4); }
  const q = new BufferGeometry(); q.setAttribute('position', new Float32BufferAttribute(pos, 3)); q.setAttribute('normal', new Float32BufferAttribute(nor, 3)); q.setAttribute('color', new Float32BufferAttribute(col, 3)); q.setIndex(ix);
  blades = new InstancedMesh(q, std('bld', { color: new Color('#7f9a48').multiplyScalar(1.35), roughness: .8, vertexColors: true, side: DoubleSide }), small ? 15000 : 46000); blades.receiveShadow = true; blades.frustumCulled = false; const t = new Color(); for (let i = 0; i < blades.instanceMatrix.count; i++) blades.setColorAt(i, t.setHSL(.2 + rnd() * .06, .1 + rnd() * .25, .55 + rnd() * .3)); scene.add(blades);
}
function forest() {
  // spruces: whorls of branches, each branch a photographed twig
  const pos = [], nor = [], uv = [], col = [], ix = [], v = new Vector3(), H = 8; seed = 23;
  for (let i = 0; i < 25; i++) {
    const t = i / 24, y = .7 + t * (H - .95), L = (1 - t) ** .85 * 1.75 + .3, n = 8 - Math.round(t * 3);
    for (let b = 0; b < n; b++) {
      const a = i * 2.4 + b / n * 6.283 + rnd() * .5, tilt = -.32 + t * 1.15 + rnd() * .14, len = L * (.82 + rnd() * .32), wd = len * .62;
      [.55, -.55].forEach(roll => { const o = new Object3D(); o.rotation.order = 'YZX'; o.rotation.set(roll, -a, tilt); o.updateMatrix(); const k = pos.length / 3; [[0, -1], [0, 1], [1, 1], [1, -1]].forEach(([q, w]) => { v.set(q * len, 0, w * wd * .5).applyMatrix4(o.matrix); pos.push(v.x, v.y + y - q * q * len * .12, v.z); const m = Math.hypot(v.x, v.z) || 1; nor.push(q ? v.x / m * .75 : 0, .7, q ? v.z / m * .75 : 0); uv.push(.5 + w * .5, q); const s = q ? 1.05 : .3; col.push(s, s, s); }); ix.push(k, k + 1, k + 2, k, k + 2, k + 3); });
    }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2)); g.setAttribute('color', new Float32BufferAttribute(col, 3)); g.setIndex(ix);
  const leaf = std('leaf', { map: pic('spruce'), color: new Color('#8fa79a'), alphaTest: .42, roughness: .9, vertexColors: true, side: DoubleSide }), frost = mats.frost = { value: 0 }; leaf.onBeforeCompile = s => { s.uniforms.frost = frost; s.fragmentShader = 'uniform float frost;\n' + s.fragmentShader.replace('#include <color_fragment>', 'float lu=dot(diffuseColor.rgb,vec3(.3,.6,.1));\n#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.9,.95),frost*smoothstep(.0,.16,lu)*min(1.,vColor.r*1.1));'); };
  const spots = []; for (let i = 0; i < (small ? 34 : 52); i++) { const a = rnd() * 6.283, r = 14.5 + rnd() * 13; spots.push([Math.cos(a) * r, Math.sin(a) * r, .55 + rnd() * .6]); } for (let i = 0; i < (small ? 130 : 210); i++) { const n = small ? 130 : 210, a = i / n * 6.283 + rnd() * .03, r = 30 + rnd() * 22; spots.push([Math.cos(a) * r, Math.sin(a) * r, .85 + rnd() * .75]); }
  const mesh = new InstancedMesh(g, leaf, spots.length), trunk = new InstancedMesh(new CylinderGeometry(.03, .15, H - .4, 8), std('trunk', { color: '#5a4636', roughness: 1 }), spots.length), o = new Object3D(), c = new Color(); trunk.geometry.translate(0, H / 2 - .2, 0);
  spots.forEach(([x, z, s], i) => { o.position.set(x, wave(x, z) * .35 * Math.min(1, Math.max(0, Math.hypot(x, z) - 11) / 14) - .1, z); o.rotation.y = i * 1.7; o.scale.set(s * (.9 + rnd() * .3), s, s * (.9 + rnd() * .3)); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); trunk.setMatrixAt(i, o.matrix); mesh.setColorAt(i, c.setHSL(.28, .1, .62 + rnd() * .3)); });
  mesh.castShadow = trunk.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = trunk.frustumCulled = false; trees = { spots, mesh, trunk, m: mesh.instanceMatrix.array.slice() }; scene.add(mesh, trunk);
}
function weather() {
  const N = 1100, p = new Float32Array(N * 3); for (let i = 0; i < N; i++) { p[i * 3] = rnd() * 26 - 13; p[i * 3 + 1] = rnd() * 9; p[i * 3 + 2] = rnd() * 26 - 13; }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(p, 3)); snow = new Points(g, new PointsMaterial({ map: dot, size: .075, transparent: true, depthWrite: false })); snow.frustumCulled = false; scene.add(snow);
  const S = 70, sg = new BufferGeometry(); sg.setAttribute('position', new Float32BufferAttribute(new Float32Array(S * 3), 3)); steam = new Points(sg, new PointsMaterial({ map: dot, size: 1.1, transparent: true, opacity: .1, depthWrite: false })); steam.userData = [...Array(S)].map(() => [rnd(), rnd(), rnd()]); steam.frustumCulled = false; scene.add(steam);
}
// sun: where it stands over the yard; az: where it is in the sky photo (share of the full circle)
const MODES = {
  paiva: { az: .5996, lift: .66, sun: ['#fff1dc', 3.6, [-6.5, 9, 7]], fog: ['#c6d3da', 26, 120], env: 1.05, sky: 1, inn: .55, spill: 0, glow: 0, exp: 1.12, wet: .05 },
  ilta: { az: .6675, lift: .2, sun: ['#ffb081', 1.7, [-9, 3.6, -5]], fog: ['#a58a94', 24, 105], env: .62, sky: .74, inn: 1.5, spill: 60, glow: .75, fest: 13, exp: 1.22, wet: .09, bulbs: 1 },
  talvi: { az: .5991, lift: .11, sun: ['#ffcf9c', 1.9, [8, 4.2, -6]], fog: ['#b3bfca', 22, 100], env: .8, sky: .95, inn: 1.1, spill: 34, glow: .45, fest: 5, exp: 1.05, wet: .15, bulbs: 1 }
};
const lights = {};
function mode(k) {
  st.mode = k; const m = MODES[k], u = sky.material.uniforms, [x, y, z] = m.sun[2], a = Math.atan2(z, x) - (m.az - .5) * 2 * Math.PI; scene.fog = new Fog(...m.fog);
  const t = pic('sky-' + k); t.generateMipmaps = false; t.minFilter = LinearFilter; u.t.value = t; u.r.value = a; u.f.value.set(m.fog[0]); u.k.value = m.sky; u.e.value = m.lift;
  sun.color.set(m.sun[0]); sun.intensity = m.sun[1]; sun.position.set(x, y, z).multiplyScalar(1.6); R.toneMappingExposure = m.exp; scene.environmentIntensity = m.env; scene.environmentRotation.set(0, -a, 0);
  const use = () => { if (st.mode === k) { scene.environment = lights[k]; dirty = true; } }; if (lights[k]) use(); else new HDRLoader().load('img/piha/light-' + k + '.hdr', h => { h.mapping = EquirectangularReflectionMapping; lights[k] = pm.fromEquirectangular(h).texture; h.dispose(); use(); });
  inner('wood').emissiveIntensity = m.inn; inner('stone').emissiveIntensity = m.inn * .6; inner('steel').emissiveIntensity = m.inn; M.led().emissiveIntensity = k === 'paiva' ? 1.6 : 4; fest.intensity = m.fest || 0;
  const w = k === 'talvi', G = mats.gnd; G.map = pic(w ? 'snow' : 'lawn'); G.normalMap = w ? pic('snow-n', false) : null; G.color.set(w ? '#eef3f8' : '#afc787').multiplyScalar(w ? 1 : 2.3); if (w) G.normalScale.set(1, 1); G.needsUpdate = true; blades.visible = !w; mats.frost.value = w ? .95 : 0; snow.visible = w; steam.material.opacity = m.wet; yardSize();
}
function yardSize() {
  const { w, d } = st, T0 = new Object3D(); fences.forEach(f => { scene.remove(f); f.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.dispose) o.dispose(); }); }); fences = [];
  // lawn: dense on the yard, thinning out around it
  seed = 99; const n = blades.instanceMatrix.count, ex = 3; for (let i = 0; i < n; i++) { const out = i % 3 === 0, m = out ? ex * 2 * rnd() ** 1.6 : .3, x = (rnd() - .5) * (w + m), z = (rnd() - .5) * (d + m); T0.position.set(x, 0, z); T0.rotation.y = rnd() * 6.28; const s = .8 + rnd() * .55; T0.scale.set(s * 1.2, s * (out ? 1.1 : 1), s * 1.2); T0.updateMatrix(); blades.setMatrixAt(i, T0.matrix); } blades.instanceMatrix.needsUpdate = true;
  const wd = M.fence(), post = M.black(); [[0, -d / 2, w, 0, 0, -1], [0, d / 2, w, 0, 0, 1], [-w / 2, 0, d, Math.PI / 2, -1, 0], [w / 2, 0, d, Math.PI / 2, 1, 0]].forEach(([x, z, len, ry, nx, nz]) => {
    const f = new Group(), b = box(len, 1.02, .035, wd, 0, .1, 0), uv = b.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2.4 / 1.1, uv.getY(i) * 2.4 / 1.1 + .02); f.add(b, box(len + .06, .035, .1, wd, 0, 1.12, 0, 1)); const k = Math.max(1, Math.round(len / 1.9)); for (let i = 0; i <= k; i++) f.add(box(.08, 1.16, .08, post, -len / 2 + len * i / k, 0, 0)); if (st.mode === 'talvi') { const s = new Mesh(new RoundedBoxGeometry(len + .04, .075, .13, 3, .035), M.snow()); s.position.y = 1.18; f.add(s); }
    f.traverse(o => { o.castShadow = o.receiveShadow = true; }); f.position.set(x + nx * .06, 0, z + nz * .06); f.rotation.y = ry; f.userData = [nx, nz]; scene.add(f); fences.push(f);
  });
  // evening and winter: festoon lights from corner to corner behind the yard
  if (MODES[st.mode].bulbs) {
    const L = new Group(), pole = M.black(), h = 2.9, runs = [[-w / 2, d / 2, -w / 2, -d / 2], [-w / 2, -d / 2, w / 2, -d / 2]], pts = [];
    [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2]].forEach(([x, z]) => L.add(box(.05, h, .05, pole, x, 0, z)));
    runs.forEach(([x0, z0, x1, z1]) => { const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / .5); let q = null; for (let i = 0; i <= n; i++) { const t = i / n, p = new Vector3(x0 + (x1 - x0) * t, h - Math.sin(Math.PI * t) * .55, z0 + (z1 - z0) * t); if (i && i < n) pts.push(p); if (q) { const c = new Mesh(new CylinderGeometry(.006, .006, p.distanceTo(q), 5), pole); c.position.copy(p).add(q).multiplyScalar(.5); c.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), p.clone().sub(q).normalize()); L.add(c); } q = p; } });
    const im = new InstancedMesh(new SphereGeometry(.035, 12, 10), mats.bulb || (mats.bulb = new MeshBasicMaterial({ color: '#ffe2b0', fog: false, toneMapped: false })), pts.length); pts.forEach((p, i) => { T0.rotation.set(0, 0, 0); T0.scale.set(1, 1.25, 1); T0.position.copy(p).setY(p.y - .07); T0.updateMatrix(); im.setMatrixAt(i, T0.matrix); }); im.frustumCulled = false; L.add(im);
    const hg = new BufferGeometry().setFromPoints(pts.map(p => p.clone().setY(p.y - .07))); halo = new Points(hg, mats.halo || (mats.halo = new PointsMaterial({ map: dot, color: '#ff9a3c', size: .62, transparent: true, opacity: .5, blending: AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }))); L.add(halo); L.userData = [0, 0]; scene.add(L); fences.push(L); fest.position.set(-w * .15, 2.5, -d * .2);
  }
  // trees never stand on the yard
  const z = new Object3D(); z.scale.setScalar(0); z.updateMatrix(); const { spots, mesh, trunk, m } = trees; mesh.instanceMatrix.array.set(m); trunk.instanceMatrix.array.set(m); spots.forEach(([x, q], i) => { if (Math.abs(x) < w / 2 + 3.4 && Math.abs(q) < d / 2 + 3.4) { trunk.setMatrixAt(i, z.matrix); mesh.setMatrixAt(i, z.matrix); } }); mesh.instanceMatrix.needsUpdate = trunk.instanceMatrix.needsUpdate = true;
  const s = Math.max(w, d) * .5 + 3.5, c = sun.shadow.camera; Object.assign(c, { left: -s, right: s, top: s, bottom: -s, near: .5, far: 60 }); c.updateProjectionMatrix(); dirty = true;
}
function size() { const r = box3d.getBoundingClientRect(); if (!r.width) return; R.setSize(r.width, r.height, false); cam.aspect = r.width / r.height; cam.updateProjectionMatrix(); dirty = true; }
function home() {
  const s = Math.max(st.w, st.d * .95) * .5 + 1.2, narrow = cam.aspect < 1, dist = s / Math.tan(cam.fov * Math.PI / 360) / Math.min(1.35, cam.aspect * 1.08) + 1; ctl.target.set(0, narrow ? .7 : 1.15, 0); const up = items.sauna || !items.tub ? (narrow ? .3 : .2) : .36, k = narrow ? .86 : 1; cam.position.set(dist * .4 * k, dist * up * k, dist * .9 * k); ctl.update(); dirty = true;
}

/* ---------- placing ---------- */
const foot = (k, i = items[k]) => { const p = i.p, t = [p.w, p.d]; return (st.at[k].r % 2 ? [t[1], t[0]] : t).map(x => x / 100); };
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
  st.pick[k] = p ? p.h : null; if (p) { const g = (p.x.t === 'tub' ? tub : p.x.t === 'cabin' ? cabin : tunnel)(p, p.x); const sh = new Mesh(new PlaneGeometry(p.w / 100 * 1.55, p.d / 100 * 1.55), mats.touch || (mats.touch = new MeshBasicMaterial({ map: contact, transparent: true, opacity: .62, depthWrite: false }))); sh.rotation.x = -Math.PI / 2; sh.position.y = .015; sh.name = 'touch'; g.add(sh); items[k] = { p, g, ok: false }; st.at[k] = st.at[k] || { x: null, z: null, r: 0 }; scene.add(g); }
  place();
}
function place() {
  ['sauna', 'tub'].forEach(k => { const i = items[k]; if (!i) return; i.ok = false; i.ok = settle(k); i.g.visible = i.ok; });
  if (items.tub && !items.tub.ok && items.sauna) { items.sauna.ok = false; st.at.tub.x = st.at.sauna.x = null; items.sauna.ok = settle('sauna'); items.tub.ok = settle('tub'); items.sauna.g.visible = items.sauna.ok; items.tub.g.visible = items.tub.ok; }
  sync();
}
function sync() {
  ['sauna', 'tub'].forEach(k => { const i = items[k]; if (i && i.ok) { const a = st.at[k]; i.g.position.set(a.x, 0, a.z); i.g.rotation.y = a.r * Math.PI / 2; } });
  const s = items.sauna && items.sauna.ok, t = items.tub && items.tub.ok, m = MODES[st.mode]; spill.intensity = s ? m.spill : 0; M.water().emissiveIntensity = m.glow; steam.visible = !!t;
  // light from the sauna falls through the glass onto the lawn
  if (s) { const a = st.at.sauna, [fx, fz, fw, fh] = items.sauna.g.userData.front, r = a.r * Math.PI / 2, c = Math.cos(r), n = Math.sin(r), to = (o, x, y, z) => o.position.set(a.x + x * c + z * n, y, a.z - x * n + z * c); to(spill, fx, fh * .82, fz - .5); to(spill.target, fx, 0, fz + 1.5); spill.angle = Math.min(1.1, .55 + fw * .16); }
  // bucket and lantern beside the front, where there is room
  const k = s ? 'sauna' : t ? 'tub' : null; who.visible = false; if (k) { const a = st.at[k], [w, d] = foot(k); for (const [x, z] of [[a.x + w / 2 - .3, a.z + d / 2 + .3], [a.x - w / 2 + .2, a.z + d / 2 + .3], [a.x + w / 2 + .3, a.z + d / 2 - .2], [a.x - w / 2 - .8, a.z + d / 2 - .2]]) { const o = other(k), b = st.at[o], f = items[o] && items[o].ok && foot(o); if (x < -st.w / 2 + .2 || x > st.w / 2 - .7 || Math.abs(z) > st.d / 2 - .25 || (f && Math.abs(x + .2 - b.x) < f[0] / 2 + .4 && Math.abs(z - b.z) < f[1] / 2 + .3)) continue; who.position.set(x, 0, z); who.visible = true; break; } }
  ['sauna', 'tub'].forEach(q => items[q] && items[q].g.traverse(o => { if (o.name === 'snow') { o.visible = st.mode === 'talvi'; o.castShadow = false; } }));
  measure(); ui(); dirty = true;
}
let marks = [];
function measure() {
  dims.children.slice().forEach(o => { dims.remove(o); o.geometry.dispose(); }); labels.textContent = ''; marks = []; const mat = mats.dim || (mats.dim = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .85, fog: false }));
  const line = (x0, z0, x1, z1, txt, c) => { const L = Math.hypot(x1 - x0, z1 - z0); if (L < .04) return; const m = new Mesh(new BoxGeometry(Math.abs(x1 - x0) + .025, .008, Math.abs(z1 - z0) + .025), mat); m.position.set((x0 + x1) / 2, .085, (z0 + z1) / 2); dims.add(m); if (L < .25) return; const e = el('span', c, txt || num(L) + ' m'); labels.appendChild(e); marks.push([e, new Vector3((x0 + x1) / 2, .05, (z0 + z1) / 2)]); };
  [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([x, z]) => { const m = new Mesh(new BoxGeometry(x ? .05 : st.w + .05, .008, z ? .05 : st.d + .05), mat); m.position.set(x * st.w / 2, .08, z * st.d / 2); dims.add(m); });
  const k = items[st.tab] && items[st.tab].ok ? st.tab : other(st.tab), i = items[k]; if (i && i.ok) { const a = st.at[k], [w, d] = foot(k), W = st.w / 2, D = st.d / 2; line(a.x - w / 2, a.z, -W, a.z); line(a.x + w / 2, a.z, W, a.z); line(a.x, a.z + d / 2, a.x, D); line(a.x, a.z - d / 2, a.x, -D);
    // height, up the corner nearest the viewer
    const hz = i.p.z / 100, x = a.x - w / 2 - .12, z = a.z + d / 2, v = new Mesh(new BoxGeometry(.018, hz, .018), mat); v.position.set(x, hz / 2, z); dims.add(v); [0, hz].forEach(y => { const e = new Mesh(new BoxGeometry(.16, .018, .018), mat); e.position.set(x, y + .01, z); dims.add(e); }); const e = el('span', null, num(hz, 2) + ' m'); e.dataset.h = 1; labels.appendChild(e); marks.push([e, new Vector3(x, hz * .62, z)]); }
  [[num(st.w) + ' m', new Vector3(0, 0, st.d / 2 + .5)], [num(st.d) + ' m', new Vector3(st.w / 2 + .6, 0, 0)]].forEach(([t, v]) => { const e = el('span', 'edge', t); labels.appendChild(e); marks.push([e, v]); });
}
// slow graphics: fewer pixels and less grass instead of a stuttering picture
let last = 0, slow = 0, seen = 0, level = 0;
function pace(t) {
  const d = t - last; last = t; if (d > 400) return; seen++; if (d > 34) slow++; if (seen < 40) return; if (slow > 24 && level < 3) { level++; R.setPixelRatio(level > 1 ? Math.min(1, devicePixelRatio) : Math.min(1.25, devicePixelRatio)); blades.count = Math.round(blades.instanceMatrix.count / (level + 1)); if (level > 1) spill.castShadow = false; size(); } seen = slow = 0;
}
const v3 = new Vector3(), eye = new Raycaster();
const covered = p => { v3.copy(p).sub(cam.position); eye.far = v3.length() - .1; eye.set(cam.position, v3.normalize()); return eye.intersectObjects(['sauna', 'tub'].filter(k => items[k] && items[k].ok).map(k => items[k].g), true).length > 0; };
function loop(t) {
  requestAnimationFrame(loop); if (!visible) return; ctl.update(); const live = !still && (snow.visible || steam.visible); if (!dirty && !live) return; pace(t); const moved = dirty; dirty = false; if (moved) R.shadowMap.needsUpdate = true; if (!still && rip) rip.offset.set(t / 60000 % 1, t / 90000 % 1);
  if (!still) {
    if (snow.visible) { const p = snow.geometry.attributes.position; for (let i = 0; i < p.count; i++) { let y = p.getY(i) - .012 - (i % 5) * .002; if (y < 0) y = 9; p.setY(i, y); p.setX(i, p.getX(i) + Math.sin(t / 1400 + i) * .003); } p.needsUpdate = true; }
  }
  if (steam.visible) { const [W, D, H] = items.tub.g.userData.steam, a = st.at.tub, p = steam.geometry.attributes.position; steam.userData.forEach(([x, z, o], i) => { const q = (o + (still ? 0 : t / 7000)) % 1; p.setXYZ(i, a.x + (x - .5) * W * .7 * (1 - q * .3) + Math.sin(q * 5 + i) * .12, H + q * 1.3, a.z + (z - .5) * D * .7 * (1 - q * .3)); }); p.needsUpdate = true; }
  // nothing stands between the viewer and the yard
  const cx = cam.position.x, cz = cam.position.z; fences.forEach(f => { const [nx, nz] = f.userData; if (nx || nz) f.visible = !(nx * cx > st.w / 2 || nz * cz > st.d / 2); });
  sky.position.copy(cam.position); R.render(scene, cam); const w = box3d.clientWidth, h = box3d.clientHeight; marks.forEach(([e, p]) => { v3.copy(p).project(cam); const lx = Math.max(34, Math.min(w - 34, (v3.x + 1) / 2 * w)); e.style.transform = `translate(-50%,-50%) translate(${lx.toFixed(1)}px,${((1 - v3.y) / 2 * h).toFixed(1)}px)`; if (moved) e.hidden = v3.z > 1 || covered(p); });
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
  mode(st.mode); home(); wire(); put('sauna', any ? s : P.find(p => /HALO COMFY/.test(p.n)) || P[0]); put('tub', t || null); home(); list(); box3d.classList.add('rdy');
});
