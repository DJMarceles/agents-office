// Agents Office · Room light after sunset: warm where an agent works, amber where one waits for you, dim when empty.
// No extra lamps: every floor has a small map (seen from above) with the amount of light per spot, and the materials
// of that floor read it. The map is only painted again when the status changes.
// A second map holds the soft contact shadow under furniture and along walls. It is worked out once, when the floor is built.
import * as THREE from "three";
import { W, D, WALL_H } from "./kit.js";

const PX = 4, MW = Math.round(W * PX), MH = Math.round(D * PX);
const GX = 12, GW = Math.round(W * GX), GH = Math.round(D * GX), REACH = 1.4;   // contact shadow: finer map, and how high above the floor things still count
export const lampPower = { value: 0 };   // 0 by day, 1 at night; the same for all floors

const VERT = "vPlanPos = (modelMatrix * vec4(transformed, 1.0)).xyz - vec3(0.0, uPlanAt);";
const FRAG = (flat) => `if (uLamp > 0.004) {
  vec3 pp = vPlanPos; vec2 lim = vec2(${(W / 2 - 0.05).toFixed(2)}, ${(D / 2 - 0.05).toFixed(2)});
  // glass sits in the facade: it shows the light of the room right behind it
  if (uPlanGlass > 0.5) pp.xz = clamp(pp.xz, -lim + 0.35, lim - 0.35);
  if (abs(pp.x) < lim.x && abs(pp.z) < lim.y && pp.y > -0.03 && pp.y < ${WALL_H.toFixed(2)} + 0.02) {
    vec2 plan = texture2D(uPlan, pp.xz / vec2(${W.toFixed(1)}, ${D.toFixed(1)}) + 0.5).rg;
${flat ? "outgoingLight *= mix(1.0, 0.16 + min(0.84, plan.r + plan.g), uLamp);" : `float up = dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    vec3 lamp = (vec3(1.0, 0.76, 0.50) * plan.r * 1.1 + vec3(1.0, 0.31, 0.0) * plan.g * 1.7) * uLamp * (0.72 + 0.28 * up);
    outgoingLight *= mix(vec3(1.0), vec3(0.9, 0.5, 0.2), plan.g * uLamp);   // amber stays amber, also on white and purple
    outgoingLight += uPlanGlass > 0.5 ? lamp * 0.45 : material.diffuseColor * lamp;`}
  }
}
${flat ? "" : `float pixel = fwidth(vPlanPos.x) + fwidth(vPlanPos.z);
if (uPlanGlass > 0.5) {   // glass mirrors more when you look along it
  float edge = 1.0 - abs(dot(normal, normalize(vViewPosition)));
  diffuseColor.a *= 1.0 + 0.8 * edge * edge * edge;
} else if (vPlanPos.y > -0.01 && vPlanPos.y < 0.045 && abs(vPlanPos.x) < ${(W / 2).toFixed(1)} && abs(vPlanPos.z) < ${(D / 2).toFixed(1)}) {
#ifndef USE_MAP
  // rugs get a woven surface, but only from so close that it does not shimmer
  if (roughnessFactor > 0.98) outgoingLight *= 1.0 + 0.06 * sin(vPlanPos.x * 210.0) * sin(vPlanPos.z * 210.0) * (1.0 - smoothstep(0.004, 0.012, pixel));
#endif
  outgoingLight *= 1.0 - 0.9 * texture2D(uGround, vPlanPos.xz / vec2(${W.toFixed(1)}, ${D.toFixed(1)}) + 0.5).r;
} else if (vPlanPos.y > 0.0 && vPlanPos.y < 0.5) {   // and the foot of walls and furniture catches less light too
  float low = 1.0 - vPlanPos.y * 2.0;
  outgoingLight *= 1.0 - 0.22 * low * low * (1.0 - abs(dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)));
}`}
#include <opaque_fragment>`;

function blur(a, r) {   // two box blurs in both directions: close to a soft round one
  const b = new Float32Array(a.length), n = 2 * r + 1;
  const line = (src, dst, o, step, len) => { let sum = 0; const at = (i) => src[o + Math.min(len - 1, Math.max(0, i)) * step]; for (let i = -r; i <= r; i++) sum += at(i); for (let i = 0; i < len; i++) { dst[o + i * step] = sum / n; sum += at(i + r + 1) - at(i - r); } };
  for (let k = 0; k < 2; k++) { for (let j = 0; j < GH; j++) line(a, b, j * GW, 1, GW); for (let i = 0; i < GW; i++) line(b, a, i, GW, GH); }
  return a;
}

export class LightPlan {
  constructor() {
    this.now = new Float32Array(MW * MH * 2); this.goal = new Float32Array(MW * MH * 2); this.sig = ""; this.busy = false;
    this.data = new Uint8Array(MW * MH * 4);
    this.tex = new THREE.DataTexture(this.data, MW, MH); this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; this.tex.needsUpdate = true;
    this.ground = new THREE.DataTexture(new Uint8Array(GW * GH), GW, GH, THREE.RedFormat); this.ground.minFilter = this.ground.magFilter = THREE.LinearFilter; this.ground.unpackAlignment = 1; this.ground.needsUpdate = true;
    this.at = new THREE.Vector2();
  }
  // Contact shadow: everything that stands still leaves its outline on the floor, stronger the lower it hangs, and that is blurred.
  // The power lifts thin things such as walls, which would otherwise nearly vanish in the blur.
  contact(group) {
    group.updateMatrixWorld(true);
    const inv = group.matrixWorld.clone().invert(), m4 = new THREE.Matrix4(), v = new THREE.Vector3(), box = new THREE.Box3(), near = new Float32Array(GW * GH);
    const mark = (i, j, w) => { if (i >= 0 && j >= 0 && i < GW && j < GH) { const o = j * GW + i; if (w > near[o]) near[o] = w; } };
    group.traverse((o) => {
      if (!o.isMesh || !o.castShadow || o.material.transparent) return;
      const g = o.geometry, P = g.attributes.position, ix = g.index;
      if (!g.boundingBox) g.computeBoundingBox();
      m4.multiplyMatrices(inv, o.matrixWorld); box.copy(g.boundingBox).applyMatrix4(m4);
      if (box.max.y < 0.03 || box.min.y > REACH || box.min.x > W / 2 || box.max.x < -W / 2 || box.min.z > D / 2 || box.max.z < -D / 2) return;
      const q = new Float32Array(P.count * 3);
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m4); q[i * 3] = (v.x + W / 2) * GX; q[i * 3 + 1] = Math.max(0, 1 - Math.max(0, v.y) / REACH); q[i * 3 + 2] = (v.z + D / 2) * GX; }
      for (let t = 0, n = (ix || P).count; t < n; t += 3) {
        const [a, b, c] = [t, t + 1, t + 2].map((k) => (ix ? ix.getX(k) : k) * 3), w = Math.min(q[a + 1], q[b + 1], q[c + 1]);
        if (w <= 0) continue;
        const x0 = q[a], z0 = q[a + 2], x1 = q[b], z1 = q[b + 2], x2 = q[c], z2 = q[c + 2], area = (x1 - x0) * (z2 - z0) - (x2 - x0) * (z1 - z0);
        mark(Math.floor(x0), Math.floor(z0), w * 0.6);   // thin legs fall between the points of the map
        if (Math.abs(area) < 1e-4) continue;
        const i1 = Math.min(GW - 1, Math.floor(Math.max(x0, x1, x2))), j1 = Math.min(GH - 1, Math.floor(Math.max(z0, z1, z2)));
        for (let j = Math.max(0, Math.floor(Math.min(z0, z1, z2))); j <= j1; j++) for (let i = Math.max(0, Math.floor(Math.min(x0, x1, x2))); i <= i1; i++) {
          const x = i + 0.5, z = j + 0.5, u = ((x - x0) * (z2 - z0) - (x2 - x0) * (z - z0)) / area, s = ((x1 - x0) * (z - z0) - (x - x0) * (z1 - z0)) / area;
          if (u >= 0 && s >= 0 && u + s <= 1) mark(i, j, w);
        }
      }
    });
    const wide = blur(near.slice(), 4), tight = blur(near, 1), out = this.ground.image.data;
    for (let i = 0; i < out.length; i++) out[i] = 255 * (1 - (1 - 0.6 * tight[i]) * (1 - 0.85 * wide[i] ** 0.6));
    this.ground.needsUpdate = true;
  }
  // Lets a material of this floor read the map, next to what it already does. Unlit materials (ceiling panels) dim where it is dark.
  light(m) {
    const before = m.onBeforeCompile, key = m.customProgramCacheKey(), glass = { value: m.transparent ? 1 : 0 };
    m.onBeforeCompile = (s, r) => {
      before.call(m, s, r);
      Object.assign(s.uniforms, { uPlan: { value: this.tex }, uPlanAt: { value: this.at }, uLamp: lampPower, uPlanGlass: glass, uGround: { value: this.ground } });
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vPlanPos; uniform vec2 uPlanAt;").replace("#include <project_vertex>", "#include <project_vertex>\n" + VERT);
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vPlanPos; uniform sampler2D uPlan, uGround; uniform float uLamp, uPlanGlass;").replace("#include <opaque_fragment>", FRAG(!m.isMeshStandardMaterial));
    };
    m.customProgramCacheKey = () => key + "|plan";
    return m;
  }
  // zones: [{ x0, x1, z0, z1, work, wait, spots: [{ x, z, wait }] }]
  paint(zones) {
    const sig = JSON.stringify(zones);
    if (sig === this.sig) return;
    this.sig = sig; this.busy = true; this.goal.fill(0);
    for (const Z of zones) {
      if (!Z.work && !Z.wait) continue;
      const i0 = Math.max(0, Math.round((Z.x0 + W / 2) * PX)), i1 = Math.min(MW, Math.round((Z.x1 + W / 2) * PX)), j0 = Math.max(0, Math.round((Z.z0 + D / 2) * PX)), j1 = Math.min(MH, Math.round((Z.z1 + D / 2) * PX));
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const x = (i + 0.5) / PX - W / 2, z = (j + 0.5) / PX - D / 2, o = (j * MW + i) * 2;
        let work = Z.work ? 0.5 : 0, wait = Z.wait ? Z.work ? 0.12 : 0.35 : 0;
        for (const s of Z.spots) { const near = Math.exp(-((x - s.x) ** 2 + (z - s.z) ** 2) / (s.wait ? 9 : 4.5)); if (s.wait) wait = Math.max(wait, near); else work = Math.max(work, 0.5 + near * 0.5); }
        this.goal[o] = work * (1 - wait * 0.95); this.goal[o + 1] = wait;
      }
    }
  }
  update(dt, cur) {
    this.at.set(cur.y, cur.z);
    if (!this.busy) return;
    const k = 1 - Math.exp(-3 * dt), a = this.now, b = this.goal; let far = 0;
    for (let i = 0; i < a.length; i++) { const d = b[i] - a[i]; if (d) { far = Math.max(far, Math.abs(d)); a[i] = Math.abs(d) < 0.004 ? b[i] : a[i] + d * k; } }
    for (let i = 0, o = 0; i < a.length; i += 2, o += 4) { this.data[o] = a[i] * 255; this.data[o + 1] = a[i + 1] * 255; }
    this.tex.needsUpdate = true; this.busy = far > 0.004;
  }
  dispose() { this.tex.dispose(); this.ground.dispose(); }
}
