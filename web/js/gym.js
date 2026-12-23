// Agents Office · Gym and yoga space in the garden. Atmosphere, not data: this is where agents without work are.
// The athlete (app.js) and the machine (update below) follow the same clock through sportMove.
import * as THREE from "three";
import { C, rbox, cyl, sphere, mesh, cylGeo, damp } from "./kit.js";
import { t as tt } from "./i18n.js";
import { floorSurface, plant, signPlane, signTex, textures } from "./building.js";

const R = Math.PI / 2, L = -Math.PI / 2, BACK = Math.PI;
const lerp = (a, b, u) => a + (b - a) * u, ease = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
const AISLE = 14.9, IN = 22.9;                       // centre aisle of the gym and the entrance to it
const PUSH = { x: 16.95, z: 16.45, a: 17.95, b: 20.8 }, PULL = { x: 17.0, z: 18.2, a: 18.5, b: 21.4 };
const CARRY = { x: 23.7, z: 16.45, b: 28.5 }, LUNGE = { x: 23.7, z: 18.2, b: 28.2 }, BURPEE = { x: 27.2, z: 13.1, b: 28.5 };
const SKI = [17.2, 18.8], ROW = [20.4, 21.7], WALL = [24.3, 25.7];

export function gymSeats() {
  const s = [], add = (kind, x, z, rot, o = {}) => s.push({ kind, x, z, rot, via: [[IN, AISLE], [x, AISLE]], y: 0.03, ...o });
  SKI.forEach((x, side) => add("ski", x, 12.85, BACK, { side }));
  ROW.forEach((x, side) => add("row", x, 13.2, BACK, { side, pose: "sit", y: -0.06 }));
  WALL.forEach((x, side) => add("wallball", x, 13.0, BACK, { side }));
  add("burpee", BURPEE.x, BURPEE.z, R);
  add("sledpush", PUSH.x, PUSH.z, R);
  add("sledpull", PULL.x, PULL.z, R, { via: [[IN, AISLE], [IN, 17.35], [PULL.x, 17.35]] });
  add("carry", CARRY.x, CARRY.z, R);
  add("lunge", LUNGE.x, LUNGE.z, R, { via: [[IN, AISLE], [IN, LUNGE.z]] });
  return s;
}
const MATS = [[31.7, 13.6, "lotus"], [33.7, 13.6, "tree"], [35.7, 13.6, "lotus"], [31.7, 16.9, "warrior"], [33.7, 16.9, "lotus"], [35.7, 16.9, "rest"]];
export function yogaSeats() {
  return MATS.map(([x, z, act]) => {
    const back = z > 15, via = back ? [[x - 1, z]] : [];
    if (act === "lotus") return { x, z, rot: 0, act, via, pose: "sit", y: -0.34 };
    if (act === "rest") return { x, z: z + 0.8, rot: 0, act, via: [[x - 1, z + 0.8]], pose: "lie", y: 0.3 };
    return { x, z, rot: 0, act, via, y: 0.08 };
  });
}

// Where is the athlete now, relative to the spot? `do` is the movement at this moment.
export function sportMove(act, t) {
  switch (act) {
    case "row": return { z: 0.2 * Math.cos(t * 2.9) * -1 };
    case "carry": return shuttle(t, 6, CARRY, "carry");
    case "lunge": return shuttle(t, 11, LUNGE, "lunge");
    case "burpee": {
      const c = t % 8.4, back = c >= 4.2, u = ease((c % 4.2 - 2.5) / 0.6), d = BURPEE.b - BURPEE.x;
      return { x: d * (back ? 1 - u : u), rot: back !== c % 4.2 > 3.5 ? L : R };
    }
    case "sledpush": {
      const s = sled(t);
      return { x: s.p - PUSH.x, z: s.side, rot: s.rot, do: s.side ? "stride" : "push" };
    }
    case "sledpull": {
      const s = rope(t);
      return { x: s.p - PULL.x, rot: s.rot, do: s.do };
    }
  }
  return null;
}
function shuttle(t, T, lane, act) {
  const c = t % (2 * T), back = c >= T, u = Math.min(1, (c % T) / (T - 0.5));
  return { x: (lane.b - lane.x) * (back ? 1 - u : u), rot: back ? L : R, do: u < 1 ? act : `${act}rest` };
}
// sled: push there, walk around, push back, walk around
function sled(t) {
  const c = t % 17, w = (u) => Math.sin(Math.PI * u) * -0.95;
  if (c < 6.5) { const x = lerp(PUSH.a, PUSH.b, ease(c / 6.5)); return { x, p: x - 1, side: 0, rot: R }; }
  if (c < 8.5) { const u = (c - 6.5) / 2; return { x: PUSH.b, p: PUSH.b - 1 + 2 * u, side: w(u) || -0.001, rot: u < 0.85 ? R : L }; }
  if (c < 15) { const x = lerp(PUSH.b, PUSH.a, ease((c - 8.5) / 6.5)); return { x, p: x + 1, side: 0, rot: L }; }
  const u = (c - 15) / 2; return { x: PUSH.a, p: PUSH.a + 1 - 2 * u, side: w(u) || -0.001, rot: u < 0.85 ? L : R };
}
// rope: pull the sled towards you, push it back, walk back
function rope(t) {
  const c = t % 15;
  if (c < 6.5) return { x: lerp(PULL.b, PULL.a, c / 6.5), p: PULL.x, rot: R, do: "pull" };
  if (c < 7.2) return { x: PULL.a, p: lerp(PULL.x, PULL.a - 1, (c - 6.5) / 0.7), rot: R, do: "stride" };
  if (c < 12) { const x = lerp(PULL.a, PULL.b, ease((c - 7.2) / 4.8)); return { x, p: x - 1, rot: R, do: "push" }; }
  return { x: PULL.b, p: lerp(PULL.b - 1, PULL.x, (c - 12) / 3), rot: c < 14.7 ? L : R, do: "stride" };
}
export const WALL_T = 2.4;                            // length of one wall ball; 0 to 0.9 is the squat, then the throw

export function buildGym(parent, S, colliders) {
  const g = new THREE.Group(); parent.add(g);
  const T = textures(), steel = S.get("#334155", { metal: 0.5, rough: 0.4 }), dark = S.get("#111827", { rough: 0.6 }), yellow = S.get("#FACC15", { rough: 0.5 }), white = S.get("#F8FAFC", { rough: 0.7 }), no = { cast: false };
  rbox(g, 13.6, 0.03, 8.75, S.get("#2B3340", { rough: 0.95 }), 22.6, 0, 15.62, { r: 0.012, cast: false });
  // lanes
  for (const [x, w, z, col] of [[19.3, 6.4, PUSH.z, "#3E9A5C"], [19.3, 6.4, PULL.z, "#3E9A5C"], [26.1, 6.0, CARRY.z, "#2F6FA8"], [26.1, 6.0, LUNGE.z, "#B4532A"]]) {
    rbox(g, w, 0.012, 1.25, S.get(col, { rough: 1 }), x, 0.028, z, { r: 0.005, ...no });
    for (const s of [-1, 1]) rbox(g, w, 0.006, 0.05, white, x, 0.04, z + s * 0.6, { r: 0.002, ...no });
    for (const s of [-1, 1]) rbox(g, 0.07, 0.006, 1.2, yellow, x + s * (w / 2 - 0.3), 0.04, z, { r: 0.002, ...no });
  }
  rbox(g, 2.9, 0.03, 1.2, S.get("#7C3AED", { rough: 0.9 }), 27.9, 0.028, BURPEE.z, { r: 0.012, ...no });
  for (const x of [BURPEE.x, BURPEE.b]) rbox(g, 0.05, 0.006, 1.1, white, x, 0.058, BURPEE.z, { r: 0.002, ...no });

  // ski machine: post with a flywheel at the top and two handles
  const grips = SKI.map((x) => {
    rbox(g, 0.62, 0.06, 0.8, dark, x, 0.03, 12.1, { r: 0.02 }); rbox(g, 0.2, 2.0, 0.1, steel, x, 0.05, 11.8, { r: 0.03 });
    const wh = cyl(g, 0.3, 0.3, 0.16, dark, x, 0, 11.86, { seg: 28 }); wh.rotation.x = R; wh.position.y = 2.1;
    const hub = cyl(g, 0.12, 0.12, 0.18, yellow, x, 0, 11.88, { seg: 18 }); hub.rotation.x = R; hub.position.y = 2.1;
    rbox(g, 0.24, 0.18, 0.04, S.get("#38BDF8", { emissive: "#38BDF8", ei: 0.7 }), x, 1.45, 11.88, { r: 0.015, ...no });
    return [-1, 1].map((s) => { const m = cyl(g, 0.022, 0.022, 0.18, yellow, x + s * 0.24, 1.9, 12.15, { seg: 8 }); m.rotation.z = R; return m; });
  });
  colliders.push([16.8, 19.2, 11.5, 12.4]);
  // rowers: rail, flywheel, foot rest, sliding seat and handle
  const rows = ROW.map((x) => {
    rbox(g, 0.12, 0.08, 2.1, S.get("#94A3B8", { metal: 0.6, rough: 0.3 }), x, 0.3, 12.95, { r: 0.02 });
    for (const z of [12.15, 13.9]) rbox(g, 0.5, 0.3, 0.08, dark, x, 0.03, z, { r: 0.02 });
    const wh = cyl(g, 0.32, 0.32, 0.2, dark, x, 0, 11.75, { seg: 28 }); wh.rotation.z = R; wh.position.set(x, 0.42, 11.85);
    rbox(g, 0.05, 0.62, 0.05, steel, x, 0.5, 11.95, { r: 0.015 }); rbox(g, 0.24, 0.17, 0.04, S.get("#38BDF8", { emissive: "#38BDF8", ei: 0.7 }), x, 1.08, 11.98, { r: 0.015, ...no });
    for (const s of [-1, 1]) rbox(g, 0.12, 0.26, 0.05, yellow, x + s * 0.14, 0.26, 12.42, { r: 0.015 }).rotation.x = -0.5;
    const seat = rbox(g, 0.32, 0.06, 0.26, dark, x, 0.38, 13.2, { r: 0.025 }), bar = cyl(g, 0.02, 0.02, 0.5, yellow, x, 0, 12.4, { seg: 8 }); bar.rotation.z = R; bar.position.set(x, 0.85, 12.3);
    return { seat, bar };
  });
  colliders.push([20.0, 22.1, 11.5, 14.0]);
  // rig with targets for the wall balls and the board above it
  for (const x of [23.6, 25.0, 26.4]) rbox(g, 0.1, 3.0, 0.1, steel, x, 0, 11.6, { r: 0.02 });
  for (const y of [2.15, 2.95]) rbox(g, 2.9, 0.09, 0.09, steel, 25.0, y, 11.6, { r: 0.02 });
  for (const x of WALL) { const t = cyl(g, 0.34, 0.34, 0.04, yellow, x, 0, 11.68, { seg: 28 }); t.rotation.x = R; t.position.y = 2.55; const q = cyl(g, 0.2, 0.2, 0.05, S.get("#DC2626", { rough: 0.6 }), x, 0, 11.685, { seg: 24 }); q.rotation.x = R; q.position.y = 2.55; }
  const balls = WALL.map((x) => sphere(g, 0.17, S.get("#1F2937", { rough: 0.8 }), x, 0.2, 12.5, { ws: 18, hs: 12 }));
  colliders.push([23.5, 26.5, 11.4, 11.8]);
  // sign above the entrance
  for (const x of [21.0, 24.8]) rbox(g, 0.12, 3.5, 0.12, steel, x, 0, 11.35, { r: 0.03 });
  signPlane(g, S, signTex(tt("Gym").toUpperCase(), null, "#FACC15", { w: 520, h: 110 }), 3.7, 0.78, 22.9, 3.3, 11.4);
  rbox(g, 3.9, 0.9, 0.06, dark, 22.9, 2.85, 11.34, { r: 0.03 });
  // sleds
  const mkSled = (x, z, col) => {
    const s = new THREE.Group(); s.position.set(x, 0.04, z); g.add(s);
    for (const k of [-1, 1]) rbox(s, 0.95, 0.07, 0.09, steel, 0, 0, k * 0.27, { r: 0.02 });
    rbox(s, 0.7, 0.05, 0.62, steel, 0, 0.07, 0, { r: 0.015 });
    for (const [i, c2] of [col, "#1F2937", col].entries()) cyl(s, 0.23, 0.23, 0.065, S.get(c2, { rough: 0.5 }), 0, 0.12 + i * 0.068, 0, { seg: 24 });
    for (const k of [-1, 1]) for (const q of [-1, 1]) rbox(s, 0.05, 0.95, 0.05, steel, k * 0.4, 0.05, q * 0.24, { r: 0.015 });
    s.userData.dyn = true;
    return s;
  };
  const s1 = mkSled(PUSH.a, PUSH.z, "#DC2626"), s2 = mkSled(PULL.b, PULL.z, "#2563EB");
  const cord = mesh(g, cylGeo(0.022, 0.022, 1, 8), S.get("#E7C48A", { rough: 0.9 }), 19, 0.6, PULL.z); cord.visible = false;
  // rack with kettlebells, sandbags and a bench
  rbox(g, 3.4, 0.07, 0.45, steel, 27.0, 0.42, 19.6, { r: 0.02 }); for (const x of [25.5, 27.0, 28.5]) rbox(g, 0.08, 0.42, 0.4, steel, x, 0, 19.6, { r: 0.02 });
  ["#DC2626", "#2563EB", "#FACC15", "#16A34A", "#7C3AED", "#F97316"].forEach((c, i) => {
    const x = 25.6 + i * 0.55; sphere(g, 0.13, S.get(c, { rough: 0.45 }), x, 0.61, 19.6, { ws: 16, hs: 12 });
    mesh(g, new THREE.TorusGeometry(0.075, 0.02, 8, 18), steel, x, 0.76, 19.6);
  });
  for (const [x, z, r] of [[23.4, 19.6, 0.1], [24.2, 19.55, -0.2]]) rbox(g, 0.7, 0.22, 0.32, S.get("#8B6B45", { rough: 0.95 }), x, 0.03, z, { r: 0.1 }).rotation.y = r;
  rbox(g, 2.2, 0.08, 0.42, S.get(C.woodL, { rough: 0.6 }), 18.2, 0.42, 19.6, { r: 0.03 }); for (const x of [17.4, 19.0]) rbox(g, 0.08, 0.42, 0.36, steel, x, 0, 19.6, { r: 0.02 });
  colliders.push([25.2, 28.8, 19.3, 19.9], [17.0, 19.4, 19.3, 19.9], [23.0, 24.6, 19.3, 19.9]);

  const moving = [...grips.flat(), ...rows.flatMap((r) => [r.seat, r.bar]), ...balls, s1, s2, cord];
  const k = { push: 0, pull: 0 };
  function update(t, dt, has) {
    SKI.forEach((x, i) => { const y = has("ski", i) ? 1.05 + 0.85 * skiUp(t + i * 0.8) : 1.9; for (const m of grips[i]) { m.position.y = damp(m.position.y, y, 14, dt); m.position.z = 12.15 + 0.35 * (1.9 - m.position.y); } });
    ROW.forEach((x, i) => { const on = has("row", i), z = on ? 13.2 + sportMove("row", t).z : 13.2; rows[i].seat.position.z = damp(rows[i].seat.position.z, z, 12, dt); rows[i].bar.position.z = damp(rows[i].bar.position.z, on ? 12.82 - 0.36 * Math.cos(t * 2.9) : 12.15, 12, dt); });
    balls.forEach((b, i) => {
      if (!has("wallball", i)) { b.position.set(WALL[i], 0.2, 12.45); return; }
      const c = (t + i * 1.1) % WALL_T, u = (c - 0.9) / (WALL_T - 0.9);
      if (u <= 0) b.position.set(WALL[i], 1.1 - 0.3 * Math.sin(Math.PI * c / 0.9), 12.6);
      else { const up = u < 0.45 ? u / 0.45 : 1 - (u - 0.45) / 0.55; b.position.set(WALL[i], 1.1 + 1.45 * (u < 0.45 ? 1 - (1 - up) ** 2 : 1 - (1 - up) ** 2), 12.6 - 0.72 * up); }
    });
    k.push = damp(k.push, has("sledpush") ? 1 : 0, 6, dt); k.pull = damp(k.pull, has("sledpull") ? 1 : 0, 6, dt);
    s1.position.x = lerp(PUSH.a, sled(t).x, k.push);
    const r = rope(t); s2.position.x = lerp(PULL.b, r.x, k.pull);
    cord.visible = k.pull > 0.9 && r.do === "pull";
    if (cord.visible) { const a = PULL.x + 0.45, b = s2.position.x - 0.45, dy = 0.5; cord.position.set((a + b) / 2, 0.68, PULL.z); cord.scale.y = Math.hypot(b - a, dy); cord.rotation.z = Math.atan2(b - a, dy); }
  }
  return { moving, update, label: new THREE.Vector3(22.6, 4.3, 11.4), center: new THREE.Vector3(22.6, 0.6, 15.4) };
}
export const skiUp = (t) => { const c = (t * 0.52) % 1; return c < 0.4 ? 1 - ease(c / 0.4) : ease((c - 0.4) / 0.6); };

export function buildYoga(parent, S, colliders) {
  const g = new THREE.Group(); parent.add(g);
  const T = textures(), wood = S.get(C.woodD, { rough: 0.6 }), no = { cast: false };
  floorSurface(g, S, 30.2, 37.0, 11.4, 19.9, T.deck, "#F3DFC4", 2, 0.03);
  // mats with a rolled edge
  MATS.forEach(([x, z], i) => {
    const m = S.get(["#8B9DE8", "#7CC5B4", "#F2A7A0", "#F4C77B", "#B79AE0", "#8CC8E8"][i], { rough: 0.95 }), turn = i === 3;
    rbox(g, turn ? 1.9 : 0.85, 0.03, turn ? 0.85 : 1.95, m, x, 0.035, z, { r: 0.012, ...no });
    const roll = cyl(g, 0.06, 0.06, 0.85, m, x, 0, z, { seg: 14, ...no });
    if (turn) { roll.rotation.x = R; roll.position.set(x - 0.95, 0.08, z); } else { roll.rotation.z = R; roll.position.set(x, 0.08, z - 0.98); }
  });
  // bamboo between gym and yoga
  rbox(g, 0.42, 0.4, 7.6, S.get("#E7DFD2", { rough: 0.8 }), 29.85, 0, 16.0, { r: 0.05 });
  for (let i = 0; i < 22; i++) {
    const z = 12.4 + i * 0.34, h = 1.7 + (i * 7 % 5) * 0.16, x = 29.85 + (i % 2 ? 0.08 : -0.08);
    cyl(g, 0.03, 0.035, h, S.get(i % 3 ? "#8FB85C" : "#A9C76B", { rough: 0.7 }), x, 0.38, z, { seg: 8 });
    for (let q = 0; q < 2; q++) { const l = sphere(g, 0.17, S.get(q ? "#5FA552" : "#74B85F", { rough: 0.9 }), x + (q ? 0.13 : -0.12), 0.38 + h * (0.72 + q * 0.24), z + (q ? 0.08 : -0.07), { ws: 8, hs: 6 }); l.scale.set(1, 0.35, 0.5); l.rotation.y = i * 1.3 + q; }
  }
  colliders.push([29.6, 30.1, 12.2, 19.8]);
  // wooden gate with name and cloths
  for (const x of [31.0, 36.4]) rbox(g, 0.14, 2.9, 0.14, wood, x, 0, 11.75, { r: 0.03 });
  rbox(g, 6.0, 0.14, 0.18, wood, 33.7, 2.9, 11.75, { r: 0.03 });
  signPlane(g, S, signTex(tt("Yoga space"), null, "#7CC5B4", { w: 420, h: 110 }), 2.0, 0.52, 33.7, 2.52, 11.8);
  for (const x of [31.35, 36.05]) { const d = rbox(g, 0.5, 2.6, 0.04, S.get("#FDF6EC", { rough: 1 }), x, 0.28, 11.75, { r: 0.015 }); d.rotation.y = 0.12; }
  // lanterns, stacked stones and greenery
  for (const [x, z] of [[30.7, 19.4], [36.6, 12.5], [36.6, 19.4]]) { rbox(g, 0.3, 0.07, 0.3, wood, x, 0.03, z, { r: 0.02 }); rbox(g, 0.24, 0.36, 0.24, S.get("#FDE7B0", { emissive: "#FBBF24", ei: 0.55, rough: 0.8 }), x, 0.1, z, { r: 0.03 }); rbox(g, 0.32, 0.06, 0.32, wood, x, 0.46, z, { r: 0.02 }); }
  let y = 0.03; for (const [r, c] of [[0.3, "#94A3B8"], [0.22, "#CBD5E1"], [0.15, "#7C8798"], [0.09, "#E2E8F0"]]) { sphere(g, r, S.get(c, { rough: 0.9 }), 34.7, y + r * 0.45, 19.2, { ws: 16, hs: 10 }).scale.y = 0.45; y += r * 0.86; }
  plant(g, S, 32.2, 19.3, 1.0, 2, "terra"); plant(g, S, 36.6, 15.3, 1.0, 5, "terra");
  colliders.push([34.4, 35.0, 18.9, 19.5]);
  return { label: new THREE.Vector3(33.7, 3.7, 11.7), center: new THREE.Vector3(33.8, 0.5, 15.4) };
}
