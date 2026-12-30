// Agents Office · Room light after sunset: warm where an agent works, amber where one waits for you, dim when empty.
// No extra lamps: every floor has a small map (seen from above) with the amount of light per spot, and the materials
// of that floor read it. The map is only painted again when the status changes.
import * as THREE from "three";
import { W, D, WALL_H } from "./kit.js";

const PX = 4, MW = Math.round(W * PX), MH = Math.round(D * PX);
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
#include <opaque_fragment>`;

export class LightPlan {
  constructor() {
    this.now = new Float32Array(MW * MH * 2); this.goal = new Float32Array(MW * MH * 2); this.sig = ""; this.busy = false;
    this.data = new Uint8Array(MW * MH * 4);
    this.tex = new THREE.DataTexture(this.data, MW, MH); this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; this.tex.needsUpdate = true;
    this.at = new THREE.Vector2();
  }
  // Lets a material of this floor read the map, next to what it already does. Unlit materials (ceiling panels) dim where it is dark.
  light(m) {
    const before = m.onBeforeCompile, key = m.customProgramCacheKey(), glass = { value: m.transparent ? 1 : 0 };
    m.onBeforeCompile = (s, r) => {
      before.call(m, s, r);
      Object.assign(s.uniforms, { uPlan: { value: this.tex }, uPlanAt: { value: this.at }, uLamp: lampPower, uPlanGlass: glass });
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vPlanPos; uniform vec2 uPlanAt;").replace("#include <project_vertex>", "#include <project_vertex>\n" + VERT);
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vPlanPos; uniform sampler2D uPlan; uniform float uLamp, uPlanGlass;").replace("#include <opaque_fragment>", FRAG(!m.isMeshStandardMaterial));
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
  dispose() { this.tex.dispose(); }
}
