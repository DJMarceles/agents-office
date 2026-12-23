// Agents Office · Greenery: trees, plants, hedges and borders. Leaves are small cards with a drawn twig on them. That looks more real than
// spheres and takes fewer triangles. The normals point outwards from the crown, so that light and shade fall softly over the whole.
import * as THREE from "three";
import { cylGeo, mesh, rboxGeo } from "./kit.js";
import { tube } from "./shapes.js";

const rnd = (seed) => { let s = (seed * 9301 + 49297) % 233280 || 1; return () => (s = (s * 9301 + 49297) % 233280) / 233280; };
const TONES = [[98, 30, 23], [94, 33, 34], [88, 37, 43], [81, 42, 52]];   // dark inside to light in the sun
let TEX = null;
function leafTex() {
  if (TEX) return TEX;
  const N = 512, H = N / 2, cv = document.createElement("canvas"); cv.width = cv.height = N;
  const c = cv.getContext("2d", { willReadFrequently: true });
  TONES.forEach(([h, s, l], q) => {
    const R = rnd(q + 3), ox = (q % 2) * H, oy = (q >> 1) * H;
    c.save(); c.beginPath(); c.rect(ox + 2, oy + 2, H - 4, H - 4); c.clip();
    for (let i = 0; i < 46; i++) {
      const a = R() * 6.28, r = Math.sqrt(R()) * H * 0.36, L = H * (0.13 + R() * 0.08), li = l - 7 + R() * 14 + (i > 30 ? 4 : 0);
      c.save(); c.translate(ox + H / 2 + Math.cos(a) * r, oy + H / 2 + Math.sin(a) * r); c.rotate(a + (R() - 0.5) * 1.6);
      c.fillStyle = `hsl(${h + R() * 12 - 6},${s}%,${li}%)`; c.beginPath(); c.moveTo(-L / 2, 0); c.quadraticCurveTo(0, -L * 0.36, L / 2, 0); c.quadraticCurveTo(0, L * 0.36, -L / 2, 0); c.fill();
      c.fillStyle = `hsla(${h},${s}%,${li - 9}%,.55)`; c.beginPath(); c.moveTo(-L / 2, 0); c.quadraticCurveTo(0, L * 0.36, L / 2, 0); c.fill();
      c.restore();
    }
    c.restore();
  });
  // transparent edges carry the leaf colour, otherwise black fringes appear
  const im = c.getImageData(0, 0, N, N), d = im.data, base = TONES.map(([h, s, l]) => { const k = new THREE.Color().setHSL(h / 360, s / 100, l / 100); return [k.r, k.g, k.b]; }), tmp = new THREE.Color();
  TONES.forEach(([h, s, l], q) => { tmp.set(`hsl(${h},${s}%,${l}%)`); const k = tmp.getHex(); base[q] = [k >> 16, k >> 8 & 255, k & 255]; });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; if (d[i + 3] < 200) { const b = base[(x >= H) + 2 * (y >= H)]; d[i] = b[0]; d[i + 1] = b[1]; d[i + 2] = b[2]; } }
  TEX = new THREE.DataTexture(new Uint8Array(d.buffer), N, N); TEX.colorSpace = THREE.SRGBColorSpace; TEX.generateMipmaps = true; TEX.minFilter = THREE.LinearMipmapLinearFilter; TEX.magFilter = THREE.LinearFilter; TEX.anisotropy = 4; TEX.needsUpdate = true;
  return TEX;
}
function own(S, key, make) { let m = S.cache.get(key); if (!m) { m = S.own(make()); S.cache.set(key, m); } return m; }
const oneSided = (m) => { m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0")); }; return m; };
const leafMat = (S) => own(S, "leaf", () => oneSided(new THREE.MeshStandardMaterial({ map: leafTex(), color: S.tone("#FFFFFF"), roughness: 0.72, alphaTest: 0.38, side: THREE.DoubleSide })));
const bladeMat = (S, hex) => own(S, "blade" + hex, () => oneSided(new THREE.MeshStandardMaterial({ color: S.tone(hex), roughness: 0.5, side: THREE.DoubleSide })));

// cards: [x, y, z, normal x, y, z, size, tone 0..3]
function cards(list, R) {
  const n = list.length, P = new Float32Array(n * 12), N = new Float32Array(n * 12), U = new Float32Array(n * 8), ix = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), f = new THREE.Vector3(), up = new THREE.Vector3();
  list.forEach(([x, y, z, nx, ny, nz, s, t], i) => {
    f.set(nx + (R() - 0.5) * 1.5, ny + (R() - 0.5) * 1.5, nz + (R() - 0.5) * 1.5).normalize(); up.set(R() - 0.5, R() - 0.5, R() - 0.5).normalize();
    a.crossVectors(f, up).normalize().multiplyScalar(s / 2); b.crossVectors(f, a).normalize().multiplyScalar(s / 2);
    const u0 = (t % 2) * 0.5, v0 = (t >> 1) * 0.5;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([p, q], k) => {
      const o = (i * 4 + k) * 3; P[o] = x + a.x * p + b.x * q; P[o + 1] = y + a.y * p + b.y * q; P[o + 2] = z + a.z * p + b.z * q;
      N[o] = nx; N[o + 1] = ny; N[o + 2] = nz; U[(i * 4 + k) * 2] = u0 + (p + 1) / 4 * 0.98 + 0.005; U[(i * 4 + k) * 2 + 1] = v0 + (q + 1) / 4 * 0.98 + 0.005;
    });
    ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.BufferAttribute(N, 3)); g.setAttribute("uv", new THREE.BufferAttribute(U, 2)); g.setIndex(ix);
  return g;
}
const cache = new Map(), once = (k, f) => { let g = cache.get(k); if (!g) { g = f(); g.userData.shared = true; cache.set(k, g); } return g; };

// crown from a few balls of leaves; blobs: [x, y, z, radius]
function crown(blobs, per, size, seed) {
  const R = rnd(seed + 11), L = [], C = blobs.reduce((q, b) => q.map((v, i) => v + b[i] / blobs.length), [0, 0, 0]), lo = Math.min(...blobs.map((b) => b[1] - b[3])), hi = Math.max(...blobs.map((b) => b[1] + b[3]));
  for (const [bx, by, bz, r] of blobs) for (let i = 0; i < Math.round(per * r * r); i++) {
    const y = R() * 2 - 1, a = R() * 6.283, q = Math.sqrt(1 - y * y), rr = r * (0.72 + R() * 0.3), x = bx + Math.cos(a) * q * rr, yy = by + y * rr * 0.86, z = bz + Math.sin(a) * q * rr;
    const n = new THREE.Vector3(x - C[0], (yy - C[1]) * 1.1 + 0.15 * r, z - C[2]).normalize().lerp(new THREE.Vector3(Math.cos(a) * q, y, Math.sin(a) * q), 0.45).normalize();
    const lit = (yy - lo) / (hi - lo) * 2.6 + y * 0.7 + R() * 1.1 - 0.35;
    L.push([x, yy, z, n.x, n.y, n.z, size * (0.75 + R() * 0.5), Math.max(0, Math.min(3, Math.floor(lit)))]);
  }
  return cards(L, R);
}
const core = (g, S, x, y, z, r) => { const m = mesh(g, once("core", () => new THREE.IcosahedronGeometry(1, 1)), S.get("#33472A", { rough: 1 }), x, y, z); m.scale.set(r, r * 0.86, r); return m; };

const KINDS = 4;
function treeShape(k) {
  const R = rnd(k * 17 + 5), blobs = [[0, 3.75, 0, 1.0]], n = 5 + k % 2;
  for (let i = 0; i < n; i++) { const a = i / n * 6.283 + k, r = 0.72 + R() * 0.28; blobs.push([Math.cos(a) * (0.75 + R() * 0.25), 2.75 + R() * 0.8, Math.sin(a) * (0.75 + R() * 0.25), r]); }
  return blobs;
}
export function tree(g, S, x, z, s, seed) {
  const k = seed % KINDS, t = new THREE.Group(), blobs = once("shape" + k, () => Object.assign(treeShape(k), { userData: {} })); t.position.set(x, -0.3, z); t.scale.setScalar(s); t.rotation.y = seed * 1.7; g.add(t);
  const bark = S.get("#6B5A4B", { rough: 0.95 });
  mesh(t, once("trunk", () => tube([[0, 0, 0], [0.04, 0.9, 0.02], [-0.03, 1.8, 0], [0.02, 2.7, 0.03], [0, 3.4, 0]], 0.115, 8, 7)), bark);
  mesh(t, cylGeo(0.12, 0.2, 0.35, 8), bark, 0, 0.17, 0);
  blobs.slice(1).forEach((b, i) => { if (i % 2 === 0) mesh(t, once(`branch${k}|${i}`, () => tube([[0, 1.7 + i * 0.12, 0], [b[0] * 0.45, 2.25 + i * 0.06, b[2] * 0.45], [b[0] * 0.85, b[1], b[2] * 0.85]], 0.05, 5, 5)), bark); });
  for (const b of blobs) core(t, S, b[0], b[1], b[2], b[3] * 0.72);
  mesh(t, once("crown" + k, () => crown(blobs, 88, 0.62, k)), leafMat(S));
}
// hedge: dark core with leaves on the sides and on top
export function hedge(g, S, x, y, z, w, h, d, seed = 1) {
  const R = rnd(seed + Math.abs(x * 7 + z * 13 | 0)), L = [], per = 26;
  mesh(g, rboxGeo(w - 0.1, h - 0.06, d - 0.1, 0.05), S.get("#33472A", { rough: 1 }), x, y + h / 2 - 0.03, z);
  const put = (n, f) => { for (let i = 0; i < n; i++) { const [px, py, pz, nx, ny, nz] = f(); const q = 0.35 + (py / h) * 1.9 + (ny > 0.5 ? 0.5 : 0) + R() * 0.9; L.push([x + px, y + py, z + pz, nx, ny, nz, 0.26 + R() * 0.1, Math.min(3, Math.floor(q))]); } };
  put(Math.round(w * d * per * 1.1), () => [(R() - 0.5) * w, h - 0.02 - R() * 0.03, (R() - 0.5) * d, 0, 1, 0]);
  for (const s of [-1, 1]) { put(Math.round(w * h * per), () => [(R() - 0.5) * w, R() * h, s * (d / 2 - 0.02), 0, 0.35, s * 0.94]); put(Math.round(d * h * per), () => [s * (w / 2 - 0.02), R() * h, (R() - 0.5) * d, s * 0.94, 0.35, 0]); }
  return mesh(g, cards(L, R), leafMat(S));
}
// low mass of leaves for planters and borders
export function shrubs(g, S, x, y, z, w, h, d, seed = 1) {
  const n = Math.max(2, Math.round(w / 0.38)), blobs = []; const R = rnd(seed + 3);
  for (let i = 0; i < n; i++) blobs.push([(i - (n - 1) / 2) * w / n, h * (0.45 + R() * 0.15), (R() - 0.5) * d * 0.3, h * (0.5 + R() * 0.2)]);
  const m = mesh(g, once(`shrub${w}|${h}|${seed % 5}`, () => crown(blobs, 620, 0.2, seed)), leafMat(S), x, y, z);
  for (const b of blobs) core(g, S, x + b[0], y + b[1], z + b[2], b[3] * 0.5);
  return m;
}
// house plant with long hanging leaves
function blades(n, len, wide, seed) {
  const R = rnd(seed + 7), P = [], N = [], ix = []; const SEG = 5;
  for (let i = 0; i < n; i++) {
    const a = i / n * 6.283 * 2.4 + R(), L = len * (0.65 + R() * 0.45), lean = 0.35 + (i / n) * 0.75 + R() * 0.15, ca = Math.cos(a), sa = Math.sin(a), b0 = P.length / 3;
    for (let j = 0; j <= SEG; j++) {
      const t = j / SEG, out = Math.sin(lean * t * 1.25) * L * 0.75, up = Math.sin(Math.min(1.9, t * (1.15 + lean * 0.75))) * L * (1.05 - lean * 0.35), w = wide * Math.sin(Math.PI * Math.min(0.97, 0.12 + t * 0.86)) ** 0.8;
      for (const s of [-1, 0, 1]) { P.push(ca * out - sa * w * s, up - Math.abs(s) * -w * 0.35, sa * out + ca * w * s); const nn = new THREE.Vector3(ca * 0.35 - sa * s * -0.45, 0.85, sa * 0.35 + ca * s * -0.45).normalize(); N.push(nn.x, nn.y, nn.z); }
    }
    for (let j = 0; j < SEG; j++) for (const s of [0, 1]) { const p = b0 + j * 3 + s; ix.push(p, p + 1, p + 3, p + 1, p + 4, p + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(ix); return g;
}
const POT = (terra) => terra ? ["#A9765A", 0.85] : ["#E4E1DB", 0.55];
function planter(p, S, r, h, [c, rough]) {
  mesh(p, once(`pot${r}|${h}`, () => new THREE.LatheGeometry([[0, 0], [r * 0.74, 0], [r * 0.8, h * 0.05], [r, h], [r * 0.9, h], [r * 0.88, h * 0.9], [0, h * 0.9]].map(([a, b]) => new THREE.Vector2(a, b)), 24)), S.get(c, { rough }));
  mesh(p, cylGeo(r * 0.87, r * 0.87, 0.02, 16), S.get("#3A2F27", { rough: 1 }), 0, h * 0.9, 0, { cast: false });
}
export function plant(g, S, x, z, s = 1, seed = 0, pot = "white") {
  const p = new THREE.Group(); p.position.set(x, 0, z); p.scale.setScalar(s); p.rotation.y = seed * 1.3; g.add(p);
  planter(p, S, 0.2, 0.4, POT(pot === "terra"));
  if (seed % 2) mesh(p, once("leafplant" + seed % 3, () => blades(17, 0.72, 0.055, seed)), bladeMat(S, ["#5C7F49", "#4F7443", "#6A8A50"][seed % 3]), 0, 0.36, 0);
  else mesh(p, once("bushplant" + seed % 3, () => crown([[0, 0.72, 0, 0.27], [0.13, 0.6, 0.06, 0.2], [-0.12, 0.62, -0.06, 0.21]], 720, 0.22, seed)), leafMat(S));
  return p;
}
export function tallPlant(g, S, x, z, seed = 0) {
  const p = new THREE.Group(); p.position.set(x, 0, z); p.rotation.y = seed * 1.9; g.add(p);
  planter(p, S, 0.25, 0.52, ["#3A3F45", 0.6]);
  if (seed % 2) { mesh(p, once("palm" + seed % 3, () => blades(20, 1.35, 0.075, seed + 2)), bladeMat(S, "#547846"), 0, 0.46, 0); return p; }
  const bark = S.get("#75634F", { rough: 0.95 });
  mesh(p, once("stem", () => tube([[0, 0.42, 0], [0.03, 0.85, 0.02], [-0.02, 1.3, 0], [0.02, 1.7, 0]], 0.024, 6, 6)), bark);
  mesh(p, once("olive" + seed % 3, () => crown([[0, 1.75, 0, 0.34], [0.2, 1.5, 0.1, 0.26], [-0.18, 1.55, -0.12, 0.27], [0.02, 1.4, -0.2, 0.22]], 380, 0.27, seed)), leafMat(S));
  return p;
}
export function bambooLeaves(g, S, x, y, z0, z1) {
  const R = rnd(9), L = [];
  for (let i = 0; i < 230; i++) { const h = 0.7 + R() * 1.65, a = R() * 6.28; L.push([x + Math.cos(a) * 0.22, y + h, z0 + R() * (z1 - z0), Math.cos(a) * 0.8, 0.6, Math.sin(a) * 0.5, 0.36, 1 + Math.min(2, Math.floor(h * 0.9 + R() * 0.8))]); }
  mesh(g, cards(L, R), leafMat(S));
}
