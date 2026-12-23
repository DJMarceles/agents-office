// Agents Office · Music studio: how a room looks when a music project works there.
// Same spots and routes as an office. What moves or lights up (spectrum, records, ON AIR) follows real work in that room.
import * as THREE from "three";
import { rbox, cyl, sphere, mesh, planeGeo, cylGeo, canvasTex, roundRect, FONT } from "./kit.js";
import { rug } from "./building.js";

const DARK = "#1B1826", STEEL = "#94A3B8";
const EQ_W = 512, EQ_H = 96;
let EQ = null, AIR = null;

function drawEq(tex, t) {
  const ctx = tex.userData.ctx, n = 40, bw = EQ_W / n;
  ctx.fillStyle = "#0B0A14"; ctx.fillRect(0, 0, EQ_W, EQ_H);
  for (let i = 0; i < n; i++) {
    const beat = t == null ? 0 : Math.pow(Math.max(0, Math.sin(t * 6.6)), 3);   // around 126 beats per minute
    const v = t == null ? 0.08 : 0.16 + 0.42 * Math.abs(Math.sin(t * 2.3 + i * 0.47) * Math.sin(t * 3.7 + i * 0.21)) + (i < 9 ? 0.4 : 0.14) * beat;
    const lit = Math.round(Math.min(1, v) * 10);
    for (let k = 0; k < 10; k++) {
      ctx.fillStyle = k < lit ? (k > 7 ? "#F472B6" : k > 4 ? "#A78BFA" : "#38BDF8") : "#191627";
      ctx.fillRect(i * bw + 2, EQ_H - 9 - k * 9, bw - 4, 6);
    }
  }
  tex.needsUpdate = true;
}
export function eqTextures() {
  if (!EQ) { EQ = { on: canvasTex(EQ_W, EQ_H, () => {}), off: canvasTex(EQ_W, EQ_H, () => {}) }; drawEq(EQ.on, 0); drawEq(EQ.off, null); }
  return EQ;
}
export const tickEq = (t) => drawEq(eqTextures().on, t);
function airTextures() {
  if (AIR) return AIR;
  const make = (on) => canvasTex(256, 84, (ctx) => {
    ctx.fillStyle = on ? "#DC2626" : "#3B1D24"; roundRect(ctx, 0, 0, 256, 84, 18); ctx.fill();
    ctx.fillStyle = on ? "#FFFFFF" : "#8A6A70"; ctx.font = `800 46px ${FONT}`; ctx.textAlign = "center"; ctx.fillText("ON AIR", 128, 59); ctx.textAlign = "left";
  });
  return AIR = { on: make(true), off: make(false) };
}

function speaker(g, S, x, y, z, s = 1, ry = 0) {
  const b = new THREE.Group(); b.position.set(x, y, z); b.rotation.y = ry; b.scale.setScalar(s); g.add(b);
  rbox(b, 0.42, 0.7, 0.36, S.get(DARK, { rough: 0.5 }), 0, 0, 0, { r: 0.03 });
  const cone = (r, cy, col, z = 0) => { const m = cyl(b, r, r, 0.03, S.get(col, { rough: 0.4 }), 0, 0, 0.18 + z, { seg: 22, cast: false }); m.rotation.x = Math.PI / 2; m.position.y = cy; };
  cone(0.155, 0.24, "#F59E0B"); cone(0.115, 0.24, "#0F0D18", 0.012); cone(0.045, 0.24, "#F59E0B", 0.022); cone(0.07, 0.53, "#CBD5E1");
}

// Things on a desk: mixing console, synthesizer, deck controller or drum pads
export function studioDesk(dk, S, i, w, accent) {
  const g = new THREE.Group(); g.position.set(0, 0.75, 0.13); g.rotation.x = 0.1; dk.add(g);
  const body = S.get(DARK, { rough: 0.45 }), light = S.get("#E2E8F0", { rough: 0.5 }), led = S.get(accent, { emissive: accent, ei: 1.1 }), pick = (a, k) => S.get(a[k % a.length], { rough: 0.4 });
  const W = w - 0.12, no = { cast: false };
  if (i === 0) {
    rbox(g, W, 0.07, 0.44, body, 0, 0, 0, { r: 0.02 });
    for (let k = 0; k < 10; k++) {
      const x = -W / 2 + 0.07 + k * (W - 0.14) / 9;
      rbox(g, 0.008, 0.004, 0.16, light, x, 0.07, 0.11, no); rbox(g, 0.045, 0.02, 0.028, light, x, 0.07, 0.05 + (k * 7 % 5) * 0.026, { r: 0.004, ...no });
      for (let q = 0; q < 3; q++) cyl(g, 0.016, 0.016, 0.022, pick(["#38BDF8", "#F472B6", "#FACC15", "#34D399"], k + q), x, 0.07, -0.04 - q * 0.055, { seg: 10, ...no });
    }
  } else if (i === 1) {
    rbox(g, W, 0.08, 0.36, S.get("#B91C1C", { rough: 0.4 }), 0, 0, 0, { r: 0.02 });
    rbox(g, W - 0.08, 0.025, 0.17, S.get("#F8FAFC", { rough: 0.3 }), 0, 0.082, 0.08, { r: 0.005, ...no });
    for (let k = 1; k < 18; k++) { const x = -W / 2 + 0.04 + k * (W - 0.08) / 18; rbox(g, 0.005, 0.002, 0.17, S.get("#94A3B8"), x, 0.107, 0.08, no); if (![0, 3].includes(k % 7)) rbox(g, 0.03, 0.018, 0.1, S.get("#0F172A", { rough: 0.3 }), x, 0.107, 0.045, { r: 0.003, ...no }); }
    for (let k = 0; k < 7; k++) cyl(g, 0.015, 0.015, 0.02, light, -W / 2 + 0.14 + k * 0.08, 0.08, -0.1, { seg: 10, ...no });
    rbox(g, 0.24, 0.005, 0.07, led, W / 2 - 0.2, 0.08, -0.1, no);
  } else if (i === 2) {
    rbox(g, W, 0.07, 0.42, body, 0, 0, 0, { r: 0.02 });
    for (const s of [-1, 1]) { cyl(g, 0.155, 0.155, 0.025, S.get("#334155", { metal: 0.4, rough: 0.3 }), s * (W / 2 - 0.2), 0.07, -0.02, { seg: 26, ...no }); cyl(g, 0.05, 0.05, 0.028, led, s * (W / 2 - 0.2), 0.07, -0.02, { seg: 18, ...no }); for (let k = 0; k < 4; k++) rbox(g, 0.05, 0.01, 0.03, pick(["#22C55E", "#F59E0B", "#38BDF8", "#EC4899"], k), s * (W / 2 - 0.2) + (k - 1.5) * 0.062, 0.07, 0.17, no); }
    for (const x of [-0.06, 0, 0.06]) for (let q = 0; q < 4; q++) cyl(g, 0.013, 0.013, 0.02, light, x, 0.07, -0.15 + q * 0.06, { seg: 8, ...no });
    rbox(g, 0.14, 0.006, 0.01, light, 0, 0.07, 0.15, no); rbox(g, 0.02, 0.02, 0.04, light, 0.02, 0.07, 0.15, no);
  } else {
    rbox(g, 0.42, 0.05, 0.38, body, -0.28, 0, 0, { r: 0.02 });
    for (let k = 0; k < 16; k++) rbox(g, 0.07, 0.012, 0.07, pick(["#F97316", "#A78BFA", "#38BDF8", "#F472B6", "#FACC15"], k * 3 + (k >> 2)), -0.415 + (k % 4) * 0.09, 0.05, -0.13 + (k >> 2) * 0.088, { r: 0.008, ...no });
    rbox(g, 0.5, 0.05, 0.2, S.get("#F8FAFC", { rough: 0.3 }), 0.3, 0, 0.06, { r: 0.012, ...no });
    for (let k = 1; k < 8; k++) rbox(g, 0.022, 0.02, 0.1, S.get("#0F172A"), 0.06 + k * 0.06, 0.045, 0.02, no);
  }
  for (const s of [-1, 1]) speaker(dk, S, s * (w / 2 - 0.11), 0.75, -0.22, 0.46, -s * 0.25);
}

// Fixed furniture of the studio; returns the parts that move along with real work
export function studioGear(g, S, { x0, x1, z0, cx, ax, accent, front, seed }) {
  const body = S.get(DARK, { rough: 0.55 }), light = S.get("#E2E8F0", { rough: 0.5 }), steel = S.get(STEEL, { metal: 0.6, rough: 0.3 }), led = S.get(accent, { emissive: accent, ei: 1.3 }), no = { cast: false };
  const w = x1 - x0;
  // acoustic panels and spectrum on the back wall
  const cols = 9, pw = (w - 0.5) / cols, foam = ["#2E2842", "#3D3558", new THREE.Color(accent).lerp(new THREE.Color("#2E2842"), 0.55).getStyle()];
  for (let k = 0; k < cols * 2; k++) {
    const m = S.get(foam[(k + (k >= cols ? 1 : 0) + seed) % 3], { rough: 1 }), px = x0 + 0.25 + pw * (k % cols + 0.5), py = 0.98 + (k >= cols ? 0.5 : 0);
    rbox(g, pw - 0.03, 0.47, 0.05, m, px, py, z0 + 0.05, { r: 0.015, ...no });
    for (let q = 0; q < 3; q++) rbox(g, pw - 0.09, 0.05, 0.06, m, px, py + 0.07 + q * 0.14, z0 + 0.08, { r: 0.02, ...no });
  }
  rbox(g, 5.3, 1.0, 0.1, body, cx, 2.02, z0 + 0.08, { r: 0.03 });
  const eq = new THREE.Mesh(planeGeo(5.16, 0.88), S.own(new THREE.MeshBasicMaterial({ map: eqTextures().off, toneMapped: false, color: S.dim ? "#777777" : "#FFFFFF" })));
  eq.position.set(cx, 2.52, z0 + 0.135); eq.userData.dyn = true; g.add(eq);
  rbox(g, w - 0.3, 0.05, 0.05, led, cx, 3.06, z0 + 0.1, { r: 0.01, ...no });
  for (const x of [x0 + 0.1, x1 - 0.1]) rbox(g, 0.045, 0.045, front - z0 - 0.3, led, x, 2.62, (front + z0) / 2, { r: 0.01, ...no });
  // speakers on stands
  for (const s of [-1, 1]) { const x = s < 0 ? x0 + 0.36 : x1 - 0.36, z = z0 + 0.5; cyl(g, 0.16, 0.18, 0.04, body, x, 0, z, { seg: 18 }); cyl(g, 0.03, 0.03, 0.95, steel, x, 0, z, { seg: 8 }); speaker(g, S, x, 0.95, z, 1.15, -s * 0.35); }
  // record cabinet
  const sh = new THREE.Group(); sh.position.set(x0 + 0.32, 0, -2.5); sh.rotation.y = Math.PI / 2; g.add(sh);
  rbox(sh, 1.5, 1.5, 0.36, S.get("#3A2A22", { rough: 0.7 }), 0, 0, 0, { r: 0.02 });
  const sleeves = ["#F97316", "#38BDF8", "#F472B6", "#FACC15", "#34D399", "#F8FAFC", "#A78BFA", "#EF4444"];
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) {
    const bx = -0.48 + c * 0.48, by = 0.07 + r * 0.48;
    rbox(sh, 0.43, 0.42, 0.02, S.get("#120F1A"), bx, by, 0.175, no);
    for (let k = 0; k < 12; k++) rbox(sh, 0.026, 0.33 + (k * 5 % 3) * 0.012, 0.03, S.get(sleeves[(k * 3 + c + r * 2 + seed) % 8], { rough: 0.6 }), bx - 0.18 + k * 0.032, by + 0.01, 0.19, no);
  }
  for (const [x, col] of [[-0.35, "#F472B6"], [0.15, "#38BDF8"]]) rbox(sh, 0.4, 0.4, 0.02, S.get(col, { rough: 0.5 }), x, 1.5, 0, { r: 0.004 }).rotation.x = -0.15;
  // table with two turntables and a mixer
  const dj = new THREE.Group(); dj.position.set(ax, 0, -1.45); g.add(dj);
  rbox(dj, 1.95, 0.8, 0.8, body, 0, 0, 0, { r: 0.04 }); rbox(dj, 2.0, 0.05, 0.9, S.get("#3B3452", { rough: 0.4 }), 0, 0.8, 0, { r: 0.015 });
  for (const s of [-1, 1]) rbox(dj, 1.9, 0.04, 0.02, led, 0, 0.12, s * 0.405, no);
  const platters = [];
  for (const s of [-1, 1]) {
    rbox(dj, 0.62, 0.09, 0.56, S.get("#0F172A", { rough: 0.3 }), s * 0.62, 0.85, 0, { r: 0.02 });
    const p = new THREE.Group(); p.position.set(s * 0.62 - 0.05, 0.95, 0); p.userData.dyn = true; dj.add(p);
    mesh(p, cylGeo(0.23, 0.23, 0.025, 32), S.get("#050409", { rough: 0.25 }), 0, 0, 0, no); mesh(p, cylGeo(0.075, 0.075, 0.03, 20), led, 0, 0, 0, no);
    rbox(p, 0.03, 0.006, 0.14, light, 0.14, 0.013, 0, no);
    platters.push(p);
    rbox(dj, 0.018, 0.018, 0.34, steel, s * 0.62 + 0.24, 0.97, 0.02, { r: 0.005, ...no }).rotation.y = -0.25;
  }
  rbox(dj, 0.46, 0.11, 0.56, S.get("#334155", { rough: 0.4 }), 0, 0.85, 0, { r: 0.02 });
  for (let c = 0; c < 4; c++) { for (let r = 0; r < 4; r++) cyl(dj, 0.018, 0.018, 0.025, S.get(["#F8FAFC", "#F472B6", "#38BDF8", "#FACC15"][(c + r) % 4], { rough: 0.4 }), -0.15 + c * 0.1, 0.96, -0.2 + r * 0.07, { seg: 10, ...no }); rbox(dj, 0.04, 0.02, 0.03, light, -0.15 + c * 0.1, 0.96, 0.12 + (c % 3) * 0.04, no); }
  // vocal corner: microphone with a sound screen
  const mx = x1 - 0.62, mz = front - 0.55;
  rug(g, S, mx, mz, 1.05, 1.05, "#4C3B7A", true);
  cyl(g, 0.17, 0.2, 0.03, body, mx, 0.01, mz, { seg: 18 }); cyl(g, 0.016, 0.016, 1.45, steel, mx, 0.02, mz, { seg: 8 });
  const cap = cyl(g, 0.05, 0.05, 0.17, steel, mx, 1.44, mz, { seg: 14 }); cap.rotation.z = 0.2; sphere(g, 0.055, S.get("#475569", { metal: 0.7, rough: 0.35 }), mx - 0.03, 1.63, mz, { ws: 14, hs: 10 });
  for (let k = 0; k < 7; k++) { const a = -0.95 + k * 0.32; rbox(g, 0.13, 0.5, 0.04, S.get(foam[k % 2], { rough: 1 }), mx + Math.cos(a) * 0.36, 1.25, mz + Math.sin(a) * 0.36, { r: 0.012, ry: -a + Math.PI / 2 }); }
  // guitar on a stand
  const gt = new THREE.Group(); gt.position.set(x0 + 0.55, 0.12, front - 0.45); gt.rotation.set(-0.14, 0.5, 0); g.add(gt);
  const wood = S.get("#D97706", { rough: 0.25 });
  for (const [y, r] of [[0.2, 0.2], [0.44, 0.15]]) { const m = cyl(gt, r, r, 0.09, wood, 0, y, 0, { seg: 26 }); m.rotation.x = Math.PI / 2; m.position.y = y; }
  const hole = cyl(gt, 0.055, 0.055, 0.095, S.get("#1C1008"), 0, 0.36, 0, { seg: 18, ...no }); hole.rotation.x = Math.PI / 2; hole.position.y = 0.36;
  rbox(gt, 0.055, 0.62, 0.04, S.get("#5B3620"), 0, 0.46, 0.03, { r: 0.01 }); rbox(gt, 0.1, 0.15, 0.035, S.get("#3A2212"), 0, 1.07, 0.03, { r: 0.015 });
  // light above the door
  rbox(g, 0.92, 0.32, 0.06, body, cx + 1.72, 2.03, front + 0.04, { r: 0.03 });
  const air = new THREE.Mesh(planeGeo(0.84, 0.27), S.own(new THREE.MeshBasicMaterial({ map: airTextures().off, transparent: true, toneMapped: false })));
  air.position.set(cx + 1.72, 2.19, front + 0.075); air.userData.dyn = true; g.add(air);
  let on = null;
  return {
    // live = real work is going on here right now
    update(live, dt) {
      if (live) for (const p of platters) p.rotation.y -= dt * 3.5;
      if (live === on) return;
      on = live; eq.material.map = eqTextures()[live ? "on" : "off"]; air.material.map = airTextures()[live ? "on" : "off"];
    },
  };
}
