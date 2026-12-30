// Agents Office · Smooth shapes from cross-sections, merged into one geometry. Roughness, metal and light are stored per vertex,
// so that a whole character or a whole car fits in one draw call.
import * as THREE from "three";

export const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s));

// Collects parts. `bone` ties a part to a joint; r = roughness, m = metal, g = light (negative: glows in its own colour).
export class Kit {
  constructor() { this.p = []; this.n = []; this.c = []; this.m = []; this.b = []; this.ix = []; }
  add(geo, col, { r = 0.5, m = 0, g = 0, bone = 0, mat = null } = {}) {
    if (mat) geo.applyMatrix4(mat);
    if (this.base) geo.applyMatrix4(this.base);         // position of the whole object
    const o = this.p.length / 3, P = geo.attributes.position, N = geo.attributes.normal, c = new THREE.Color(col);
    for (let i = 0; i < P.count; i++) {
      this.p.push(P.getX(i), P.getY(i), P.getZ(i)); this.n.push(N.getX(i), N.getY(i), N.getZ(i));
      this.c.push(c.r, c.g, c.b); this.m.push(r, m, g); this.b.push(bone);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) this.ix.push(geo.index.getX(i) + o); else for (let i = 0; i < P.count; i++) this.ix.push(o + i);
    geo.dispose();
    return this;
  }
  build({ skin = false } = {}) {
    const g = new THREE.BufferGeometry(), f = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
    f("position", this.p, 3); f("normal", this.n, 3); f("color", this.c, 3); f("aM", this.m, 3);
    if (skin) {
      const n = this.b.length, si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { si[i * 4] = this.b[i]; sw[i * 4] = 1; }
      g.setAttribute("skinIndex", new THREE.Uint8BufferAttribute(si, 4)); g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sw, 4));
    }
    g.setIndex(this.ix); return g;
  }
}

const DEF = [0, 0, 0, 0, 2, 0];                      // a ring: [height, radius x, radius z, offset z, squareness (2 = round), offset x]
const val = (q, k) => q[k] ?? DEF[k];
function smooth(rings, sub) {                        // smooth between the rings (Catmull-Rom)
  const R = [], g = (i) => rings[Math.max(0, Math.min(rings.length - 1, i))];
  for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < sub; s++) {
    const t = s / sub;
    R.push(DEF.map((_, k) => {
      const [w, x, y, z] = [g(i - 1), g(i), g(i + 1), g(i + 2)].map((q) => val(q, k));
      return k ? 0.5 * (2 * x + (y - w) * t + (2 * w - 5 * x + 4 * y - z) * t * t + (3 * x - w - 3 * y + z) * t * t * t) : x + (y - x) * t;
    }));
  }
  R.push(DEF.map((_, k) => val(rings.at(-1), k)));
  return R;
}
function shell(R, seg, a0, a1, caps) {
  const pos = [], ix = [], W = seg + 1, full = a1 - a0 > 6.28, up = R.at(-1)[0] > R[0][0];
  for (const [y, rx, rz, cz, n, cx, sh = 1] of R) for (let i = 0; i <= seg; i++) {
    const t = (a0 + (a1 - a0) * i / seg) * sh, co = Math.sin(t), si = Math.cos(t), e = 2 / n;
    pos.push(cx + Math.max(0, rx) * Math.sign(co) * Math.abs(co) ** e, y, cz + Math.max(0, rz) * Math.sign(si) * Math.abs(si) ** e);
  }
  for (let j = 0; j < R.length - 1; j++) for (let i = 0; i < seg; i++) { const a = j * W + i, b = a + 1, c = a + W, d = c + 1; if (up) ix.push(a, b, c, b, d, c); else ix.push(a, c, b, b, c, d); }
  if (full && caps) for (const [j, f] of [[0, up], [R.length - 1, !up]]) {
    if (R[j][1] < 0.004) continue;
    const k = pos.length / 3; pos.push(R[j][5], R[j][0], R[j][3]);
    for (let i = 0; i < seg; i++) if (f) ix.push(k, j * W + i + 1, j * W + i); else ix.push(k, j * W + i, j * W + i + 1);
  }
  const q = new THREE.BufferGeometry(); q.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(ix); q.computeVertexNormals();
  if (full) {                                        // close the seam: first and last vertex get the same normal
    const N = q.attributes.normal;
    for (let j = 0; j < R.length; j++) { const a = j * W, b = a + seg, x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1; N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); }
  }
  return q;
}
export const loft = (rings, seg = 20, sub = 3, a0 = 0, a1 = Math.PI * 2, caps = true) => shell(smooth(rings, sub), seg, a0, a1, caps);
// a panel that lies exactly on a shell, slightly outwards, with rounded corners
const ROWS = [0, 0.03, 0.09, 0.2, 0.36, 0.5, 0.64, 0.8, 0.91, 0.97, 1], ROWS_FAR = [0, 0.12, 0.5, 0.88, 1];
export function patch(rings, y0, y1, off, half, { seg = 14, round = 0.25, far = false } = {}) {
  const R = smooth(rings, 8);
  const Q = (far ? ROWS_FAR : ROWS).map((u) => {
    const y = y0 + (y1 - y0) * u; let i = R.findIndex((q) => q[0] > y); i = i < 1 ? R.length - 1 : i;
    const a = R[i - 1], b = R[i], t = (y - a[0]) / (b[0] - a[0]), q = a.map((v, k) => v + (b[k] - v) * t), e = Math.min(1, Math.min(u, 1 - u) / round);
    q[1] += off; q[2] += off; q[6] = 1 - 0.42 * (1 - Math.sqrt(1 - (1 - e) ** 2)); return q;
  });
  return shell(Q, seg, -half, half, false);
}
export const box = (w, h, d, r = 0.01, seg = 12) => loft([[-h / 2, w / 2 - r, d / 2 - r, 0, 6], [-h / 2 + r, w / 2, d / 2, 0, 6], [h / 2 - r, w / 2, d / 2, 0, 6], [h / 2, w / 2 - r, d / 2 - r, 0, 6]], seg, 1);
export const tube = (pts, r, seg = 12, rs = 5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, rs);

// material that reads roughness, metal and light per vertex; `col` is the light colour, `amp` the shared strength
// fill: a little light of its own, so that figures stay readable in the dark
export function glowMaterial(col, amp, fill = { value: 0 }) {
  const u = { uGlow: { value: new THREE.Color(col) }, uAmp: amp, uFill: fill };
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1.6 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aM; varying vec3 vM;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvM=aM;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vM; uniform vec3 uGlow; uniform float uAmp, uFill;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor=vM.x;").replace("#include <metalnessmap_fragment>", "float metalnessFactor=vM.y;")
      .replace("#include <emissivemap_fragment>", "float gl=max(vM.z,0.); totalEmissiveRadiance+=uGlow*uAmp*gl+vColor.rgb*uAmp*max(-vM.z,0.); diffuseColor.rgb=mix(diffuseColor.rgb,uGlow*.4,gl); totalEmissiveRadiance+=diffuseColor.rgb*uFill;");
  };
  m.customProgramCacheKey = () => "glow-shapes";
  return m;
}
