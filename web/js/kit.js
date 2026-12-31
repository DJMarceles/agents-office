// Agents Office · 3D building blocks: materials, rounded geometry and canvas textures.
import * as THREE from "three";
import { ACCENT } from "./i18n.js";

// size of a floor: width, depth, floor to floor, thickness of the slab, height of the walls
export const W = 30, D = 14, FH = 3.6, SLAB = 0.3, WALL_H = FH - SLAB;

export const C = {
  slate900: "#0F172A", slate800: "#1E293B", slate700: "#334155", slate600: "#475569", slate500: "#64748B",
  slate400: "#94A3B8", slate300: "#CBD5E1", slate200: "#E2E8F0", slate100: "#F1F5F9", slate50: "#F8FAFC",
  accent: ACCENT.base, accentD: ACCENT.dark, accentL: ACCENT.soft, accentPale: ACCENT.pale, emerald: "#10B981", amber: "#F59E0B", red: "#EF4444",
  wood: "#A9764A", woodL: "#C39B72", woodD: "#7A5538", wall: "#EDEAE4", wallD: "#D3CEC5", floor: "#D9CDBB",
  stone: "#D8D3CB", glass: "#CFE8F5",
};

export const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

// Plain opaque materials of one scope differ only in colour, roughness and metalness. bakeStatic stores those three
// per vertex, so everything of a floor that stands still shares one material and is drawn together, looking the same.
const PLAIN = new WeakMap();
function vertexMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aRM; varying vec2 vRM;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvRM = aRM;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vRM;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRM.x;").replace("#include <metalnessmap_fragment>", "float metalnessFactor = vRM.y;");
  };
  m.customProgramCacheKey = () => "plain-vertex";
  return m;
}

// ------------------------------------------------------------------ materials (per scope, so that a whole
// floor or the roof can fade as one without touching the other floors)
export class MatScope {
  constructor(name, { dim = false } = {}) { this.name = name; this.cache = new Map(); this.dim = dim; this.list = []; this.vis = 1; }
  tone(hex) {
    if (!this.dim) return new THREE.Color(hex);
    const c = new THREE.Color(hex); const hsl = {}; c.getHSL(hsl);
    return new THREE.Color().setHSL(hsl.h, hsl.s * 0.18, 0.28 + hsl.l * 0.42);
  }
  // room light after sunset (see lightplan.js): materials of this scope read the map of their floor
  add(m) { if (m.isMeshStandardMaterial) this.plan?.light(m); this.list.push(m); return m; }
  get(hex, o = {}) {
    const key = hex + JSON.stringify(o) + this.dim;
    let m = this.cache.get(key);
    if (m) return m;
    const p = { color: this.tone(hex), roughness: o.rough ?? 0.62, metalness: o.metal >= 0.4 ? 0.4 + 0.6 * o.metal : o.metal ?? 0 };   // real metal: tinted reflections, hardly any colour of its own
    if (o.emissive) { p.emissive = this.dim ? new THREE.Color("#000") : new THREE.Color(o.emissive); p.emissiveIntensity = o.ei ?? 1; }
    if (o.map) p.map = o.map;
    if (o.opacity != null && o.opacity < 1) { p.transparent = true; p.opacity = o.opacity; p.depthWrite = false; }
    if (o.side) p.side = o.side;
    m = o.basic ? new THREE.MeshBasicMaterial({ color: p.color, map: p.map, transparent: !!p.transparent || !!o.additive, opacity: p.opacity ?? 1, depthWrite: !o.additive && p.depthWrite !== false, blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending, side: o.side ?? THREE.FrontSide, toneMapped: o.toneMapped ?? true })
      : o.physical ? new THREE.MeshPhysicalMaterial({ ...p, clearcoat: o.clearcoat ?? 0.6, clearcoatRoughness: 0.25 })
        : new THREE.MeshStandardMaterial(p);
    m.userData.baseOpacity = m.opacity; m.userData.baseTransparent = m.transparent; m.userData.baseDepthWrite = m.depthWrite;
    this.cache.set(key, m); this.add(m);
    if (m.type === "MeshStandardMaterial" && !m.transparent && !o.emissive && !o.map && !o.side) PLAIN.set(m, this);
    return m;
  }
  // one material for all plain colours of this scope, for merged geometry
  get plain() { if (!this._plain) PLAIN.set(this._plain = this.own(vertexMaterial()), this); return this._plain; }
  own(m) { m.userData.baseOpacity = m.opacity; m.userData.baseTransparent = m.transparent; m.userData.baseDepthWrite = m.depthWrite; return this.add(m); }
  setVis(v) {
    if (Math.abs(v - this.vis) < 1e-4) return;
    this.vis = v;
    for (const m of this.list) {
      const fade = v < 0.999;
      const tr = fade || m.userData.baseTransparent;
      if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
      m.opacity = m.userData.baseOpacity * v;
      m.depthWrite = fade ? false : m.userData.baseDepthWrite;
    }
  }
  dispose() { for (const m of this.list) m.dispose(); this.cache.clear(); this.list = []; this._plain = null; }
}

// ------------------------------------------------------------------ rounded geometry (cached)
const geoCache = new Map();
const cached = (key, fn) => { let g = geoCache.get(key); if (!g) { g = fn(); g.userData.shared = true; geoCache.set(key, g); } return g; };

// Rounded box: every edge rounded (extrude with bevel), centred on the origin.
export function rboxGeo(w, h, d, r = 0.04) {
  if (r <= 0.006 || Math.min(w, h, d) <= 0.03) return boxGeo(w, h, d);   // edges this small are invisible, and they cost a lot of work
  r = Math.max(0.002, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
  const key = `rb${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${r.toFixed(3)}`;
  return cached(key, () => {
    const iw = w - 2 * r, id = d - 2 * r, cr = Math.min(r * 0.9, iw / 2, id / 2);
    const s = new THREE.Shape();
    const x = -iw / 2, y = -id / 2;
    s.moveTo(x + cr, y); s.lineTo(x + iw - cr, y); s.quadraticCurveTo(x + iw, y, x + iw, y + cr);
    s.lineTo(x + iw, y + id - cr); s.quadraticCurveTo(x + iw, y + id, x + iw - cr, y + id);
    s.lineTo(x + cr, y + id); s.quadraticCurveTo(x, y + id, x, y + id - cr);
    s.lineTo(x, y + cr); s.quadraticCurveTo(x, y, x + cr, y);
    const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, h - 2 * r), bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 3, curveSegments: 4 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -(h - 2 * r) / 2, 0);
    g.computeVertexNormals();
    return g;
  });
}
export const boxGeo = (w, h, d) => cached(`b${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d));
export const sphereGeo = (r, ws = 20, hs = 14) => cached(`s${r}|${ws}|${hs}`, () => new THREE.SphereGeometry(r, ws, hs));
export const capsuleGeo = (r, len, cs = 6, rs = 14) => cached(`c${r}|${len}|${cs}|${rs}`, () => new THREE.CapsuleGeometry(r, len, cs, rs));
export const cylGeo = (rt, rb, h, seg = 20) => cached(`y${rt}|${rb}|${h}|${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
export const planeGeo = (w, h) => cached(`p${w}|${h}`, () => new THREE.PlaneGeometry(w, h));
export const torusGeo = (r, t, rs = 8, ts = 24, arc = Math.PI * 2) => cached(`t${r}|${t}|${arc}`, () => new THREE.TorusGeometry(r, t, rs, ts, arc));

// mesh helpers: y is the BOTTOM of the object (handy for furniture on a floor)
export function mesh(parent, geo, mat, x = 0, y = 0, z = 0, { cast = true, receive = true, ry = 0 } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.y = ry;
  m.castShadow = cast; m.receiveShadow = receive;
  parent.add(m);
  return m;
}
export function rbox(parent, w, h, d, mat, x = 0, y = 0, z = 0, o = {}) {
  return mesh(parent, rboxGeo(w, h, d, o.r ?? Math.min(0.05, w / 4, h / 4, d / 4)), mat, x, y + h / 2, z, o);
}
export function box(parent, w, h, d, mat, x = 0, y = 0, z = 0, o = {}) {
  return mesh(parent, boxGeo(w, h, d), mat, x, y + h / 2, z, o);
}
export function cyl(parent, rt, rb, h, mat, x = 0, y = 0, z = 0, o = {}) {
  return mesh(parent, cylGeo(rt, rb, h, o.seg ?? 20), mat, x, y + h / 2, z, o);
}
export function sphere(parent, r, mat, x = 0, y = 0, z = 0, o = {}) {
  return mesh(parent, sphereGeo(r, o.ws ?? 20, o.hs ?? 14), mat, x, y, z, o);
}

// ------------------------------------------------------------------ canvas textures
export const FONT = `-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;

export function canvasTex(w, h, draw, { repeat = null, srgb = true } = {}) {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.userData.canvas = cv; t.userData.ctx = ctx;
  return t;
}
export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
export function fitText(ctx, text, maxW, size, weight = 700) {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${FONT}`; if (ctx.measureText(text).width <= maxW) break; s -= 2; } while (s > 10);
  return s;
}

// Soft radial glow (for screens, lamps, logo), additive.
let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  glowTex = canvasTex(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.25, "rgba(255,255,255,.55)"); g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  });
  return glowTex;
}
export function glowSprite(color, size, opacity = 0.8) {
  const m = new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(color), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  const s = new THREE.Sprite(m);
  s.scale.set(size, size, 1);
  s.userData.baseOpacity = opacity;
  // a glow that is off adds nothing to the picture, so it is not drawn either
  Object.defineProperty(s, "visible", { get: () => m.opacity > 0.004, set() {} });
  return s;
}

// Soft contact shadow under characters (cheap, next to the real shadows).
let blobTex = null;
export function blobShadow(size = 0.7, opacity = 0.28) {
  if (!blobTex) blobTex = canvasTex(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(15,23,42,1)"); g.addColorStop(1, "rgba(15,23,42,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  });
  const m = new THREE.Mesh(planeGeo(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.scale.set(size, size, 1); m.position.y = 0.012;
  m.renderOrder = 1;
  return m;
}

export const easeInOut = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
export const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));

// Merges static meshes per material, and all plain colours of a scope together (far fewer draw calls). Moving parts: userData.dyn = true.
export function bakeStatic(group) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert(), sets = new Map();
  (function walk(o) {
    if (o.userData.dyn) return;
    for (const c of o.children) walk(c);
    if (!o.isMesh || o.children.length || Array.isArray(o.material)) return;
    const k = `${PLAIN.get(o.material)?.plain.uuid || o.material.uuid}|${o.castShadow}|${o.receiveShadow}|${o.renderOrder}`;
    if (!sets.has(k)) sets.set(k, []);
    sets.get(k).push(o);
  })(group);
  const v = new THREE.Vector3(), nm = new THREE.Matrix3(), m4 = new THREE.Matrix4();
  for (const list of sets.values()) {
    if (list.length < 2) continue;
    const plain = PLAIN.get(list[0].material)?.plain;
    const count = list.reduce((n, o) => n + (o.geometry.index || o.geometry.attributes.position).count, 0);
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2), col = plain && new Float32Array(count * 3), rm = plain && new Float32Array(count * 2);
    let i = 0;
    for (const o of list) {
      const mt = o.material, g = o.geometry, K = g.attributes.color, R = g.attributes.aRM, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, ix = g.index;
      m4.multiplyMatrices(inv, o.matrixWorld); nm.getNormalMatrix(m4);
      for (let q = 0, n = (ix || P).count; q < n; q++, i++) {
        const a = ix ? ix.getX(q) : q;
        v.fromBufferAttribute(P, a).applyMatrix4(m4).toArray(pos, i * 3);
        v.fromBufferAttribute(N, a).applyMatrix3(nm).normalize().toArray(nor, i * 3);
        if (U) { uv[i * 2] = U.getX(a); uv[i * 2 + 1] = U.getY(a); }
        if (plain && R) { col[i * 3] = K.getX(a); col[i * 3 + 1] = K.getY(a); col[i * 3 + 2] = K.getZ(a); rm[i * 2] = R.getX(a); rm[i * 2 + 1] = R.getY(a); }   // was merged before
        else if (plain) { mt.color.toArray(col, i * 3); rm[i * 2] = mt.roughness; rm[i * 2 + 1] = mt.metalness; }
      }
      o.removeFromParent();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    if (plain) { geo.setAttribute("color", new THREE.BufferAttribute(col, 3)); geo.setAttribute("aRM", new THREE.BufferAttribute(rm, 2)); }
    const m = new THREE.Mesh(geo, plain || list[0].material);
    m.castShadow = list[0].castShadow; m.receiveShadow = list[0].receiveShadow; m.renderOrder = list[0].renderOrder; m.userData.baked = true;
    group.add(m);
  }
}
