// Agents Office · Garden: where agents without work hang out. Atmosphere only, no data.
// Coordinates: local to the ground floor (x > W/2 is to the right of the building).
import * as THREE from "three";
import { C, rbox, cyl, sphere, mesh, rboxGeo, planeGeo, cylGeo, canvasTex, roundRect, FONT, glowSprite, bakeStatic } from "./kit.js";
import { buildGym, buildYoga, gymSeats, yogaSeats } from "./gym.js";
import { t } from "./i18n.js";
import { plant, stool, sofa, lounger, parasol, signPlane, signTex, floorSurface, rug, textures, tree } from "./building.js";

export const GARDEN = { x0: 15.4, x1: 37.6, z0: -8.6, z1: 20.4, gate: { x: 16.3, z: 3.8 }, front: 3.8, back: -2.9, cross: [17.0, 23.6, 30.6], south: 10.4, link: 25.9 };

export const BREAKS = {
  lunch: { ico: "🥪", text: t("having lunch") }, coffee: { ico: "☕", text: t("drinking coffee") }, pingpong: { ico: "🏓", text: t("playing table tennis") },
  pool: { ico: "🎱", text: t("playing pool") }, gaming: { ico: "🎮", text: t("gaming") }, lounge: { ico: "🔥", text: t("sitting by the fire") },
  sun: { ico: "😎", text: t("relaxing") }, chat: { ico: "🌿", text: t("taking a stroll") },
  ski: { ico: "🎿", text: t("training on the ski machine") }, row: { ico: "🚣", text: t("rowing") }, wallball: { ico: "🏐", text: t("doing wall balls") }, burpee: { ico: "🤸", text: t("doing burpee jumps") },
  sledpush: { ico: "🛷", text: t("pushing the sled") }, sledpull: { ico: "🪢", text: t("pulling the sled") }, carry: { ico: "🏋️", text: t("carrying kettlebells") }, lunge: { ico: "🦵", text: t("doing sandbag lunges") },
  yoga: { ico: "🧘", text: t("doing yoga") },
};

const FACE_R = Math.PI / 2, FACE_L = -Math.PI / 2, FACE_BACK = Math.PI, FACE_FRONT = 0;
function seatList() {
  const s = [];
  const add = (kind, x, z, rot, o = {}) => s.push({ area: o.area || "garden", floor: 0, key: `br-${kind}-${s.length}`, kind, x, z, rot, lane: o.lane ?? GARDEN.front, via: o.via || [], pose: o.pose || "stand", act: o.act || kind, y: o.y || 0, side: o.side || 0 });
  add("pingpong", 18.3, -0.2, FACE_R, { side: 0 }); add("pingpong", 22.3, -0.2, FACE_L, { side: 1 });
  add("pool", 25.35, -0.2, FACE_R, { side: 0 }); add("pool", 27.9, 1.15, FACE_BACK, { side: 1 });
  for (const x of [18.4, 19.8, 21.2]) add("gaming", x, -4.9, FACE_BACK, { lane: GARDEN.back, pose: "sit", y: -0.14 });
  add("coffee", 25.4, -5.75, FACE_BACK, { lane: GARDEN.back }); add("coffee", 26.6, -5.75, FACE_BACK, { lane: GARDEN.back });
  add("coffee", 28.35, -4.6, FACE_R, { lane: GARDEN.back }); add("coffee", 29.85, -4.6, FACE_L, { lane: GARDEN.back });
  for (const x of [32.5, 33.7, 34.9]) add("lunch", x, -4.55, FACE_BACK, { lane: GARDEN.back, pose: "sit" });
  for (const x of [32.5, 33.7, 34.9]) add("lunch", x, -6.65, FACE_FRONT, { lane: GARDEN.back, pose: "sit", via: [[31.3, GARDEN.back], [31.3, -6.65]] });
  add("lounge", 33.0, -1.3, FACE_FRONT, { pose: "sit", y: 0.02 }); add("lounge", 34.3, -1.3, FACE_FRONT, { pose: "sit", y: 0.02 });
  add("lounge", 35.8, 0.7, FACE_L, { pose: "sit", y: 0.02 });
  for (const x of [19.2, 21.6, 24.0]) add("sun", x, 7.55, FACE_FRONT, { pose: "lie", y: 0.42 });
  add("sun", 29.0, 6.7, FACE_R, { pose: "lie", y: 0.62 });
  for (const [x, r] of [[28.4, 0.6], [29.2, -1.2], [31.6, 0.5], [32.4, -1.4]]) add("chat", x, 4.9, r, { act: "chat" });
  for (const q of gymSeats()) add(q.kind, q.x, q.z, q.rot, { ...q, area: "gym", lane: GARDEN.south });
  for (const q of yogaSeats()) add("yoga", q.x, q.z, q.rot, { ...q, area: "yoga", lane: GARDEN.south });
  return s;
}

export function buildGarden(parent, S, colliders) {
  const g = new THREE.Group(); parent.add(g);
  const T = textures();
  const { x0, x1, z0, z1 } = GARDEN, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  rbox(g, w, 0.3, d, S.get("#F2ECE3", { rough: 0.8 }), cx, -0.32, cz, { r: 0.1 });
  const lawn = mesh(g, planeGeo(w - 0.4, d - 0.4), S.get("#9CCB86", { rough: 1 }), cx, 0.0, cz, { cast: false }); lawn.rotation.x = -Math.PI / 2;
  lawn.userData.pick = "zone"; lawn.userData.zone = "break";
  // wooden paths (main, back, cross)
  floorSurface(g, S, x0, x1 - 0.4, 3.05, 4.55, T.deck, "#FFFFFF", 2, 0.012);
  floorSurface(g, S, 16.4, x1 - 0.4, -3.6, -2.2, T.deck, "#FFFFFF", 2, 0.012);
  floorSurface(g, S, 16.4, x1 - 0.8, 9.75, 11.05, T.deck, "#FFFFFF", 2, 0.012);
  floorSurface(g, S, GARDEN.link - 0.65, GARDEN.link + 0.65, 4.55, 9.75, T.deck, "#FFFFFF", 2, 0.011);
  for (const x of GARDEN.cross) floorSurface(g, S, x - 0.6, x + 0.6, -2.2, 3.05, T.deck, "#FFFFFF", 2, 0.011);

  // --- table tennis
  rbox(g, 5.4, 0.03, 3.0, S.get("#E8795A", { rough: 1 }), 20.3, 0, -0.2, { r: 0.012, cast: false });
  const pt = new THREE.Group(); pt.position.set(20.3, 0, -0.2); g.add(pt);
  rbox(pt, 2.74, 0.06, 1.52, S.get("#1D6FA5", { rough: 0.45 }), 0, 0.72, 0, { r: 0.015 });
  const line = S.get("#FFFFFF", { rough: 0.8 });
  rbox(pt, 2.74, 0.006, 0.03, line, 0, 0.781, 0, { r: 0.002, cast: false });
  for (const s of [-1, 1]) { rbox(pt, 2.74, 0.006, 0.03, line, 0, 0.781, s * 0.74, { r: 0.002, cast: false }); rbox(pt, 0.03, 0.006, 1.5, line, s * 1.35, 0.781, 0, { r: 0.002, cast: false }); rbox(pt, 0.08, 0.72, 1.1, S.get("#334155"), s * 0.85, 0, 0, { r: 0.02 }); }
  rbox(pt, 0.02, 0.16, 1.7, S.get("#F8FAFC", { opacity: 0.8 }), 0, 0.78, 0, { r: 0.006, cast: false });
  const ball = sphere(pt, 0.045, S.get("#FFF7D6", { rough: 0.4 }), 0, 0.85, 0, { ws: 12, hs: 10 });
  colliders.push([18.9, 21.7, -1.0, 0.6]);

  // --- pool
  const pl = new THREE.Group(); pl.position.set(27.5, 0, -0.2); g.add(pl);
  rug(g, S, 27.4, -0.1, 5.2, 3.6, "#D9CBB8");
  rbox(pl, 2.9, 0.22, 1.7, S.get("#7A4A2B", { rough: 0.45 }), 0, 0.58, 0, { r: 0.07 });
  rbox(pl, 2.54, 0.03, 1.34, S.get("#15803D", { rough: 0.95 }), 0, 0.785, 0, { r: 0.012, cast: false });
  for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) cyl(pl, 0.075, 0.075, 0.02, S.get("#0B1220"), sx * 1.25, 0.803, sz * 0.66, { seg: 16, cast: false });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(pl, 0.09, 0.07, 0.6, S.get("#5B3620"), sx * 1.2, 0, sz * 0.62, { seg: 12 });
  const balls = [];
  ["#F8FAFC", "#FACC15", "#2563EB", "#DC2626", "#7C3AED", "#EA580C", "#0F172A", "#15803D"].forEach((col, i) => {
    const r = i === 0 ? -0.7 : 0.35 + ((i > 1 ? 1 : 0) + (i > 3 ? 1 : 0)) * 0.11, z = i === 0 ? 0 : [0, -0.06, 0.06, -0.12, 0, 0.12, 0.2][i - 1];
    const b = sphere(pl, 0.052, S.get(col, { rough: 0.15 }), r, 0.862, z, { ws: 14, hs: 10 }); b.userData.home = [r, z]; balls.push(b);
  });
  colliders.push([26.0, 29.0, -1.1, 0.7]);

  // --- gaming corner
  rug(g, S, 19.8, -5.6, 5.6, 4.2, "#4C3B7A");
  const gm = new THREE.Group(); gm.position.set(19.8, 0, -7.75); g.add(gm);
  rbox(gm, 4.4, 0.42, 0.6, S.get("#F8FAFC", { rough: 0.5 }), 0, 0, 0, { r: 0.05 });
  rbox(gm, 3.5, 2.0, 0.12, S.get("#0F172A", { rough: 0.3 }), 0, 0.55, 0, { r: 0.05 });
  const tvTex = canvasTex(384, 210, () => {});
  const tv = new THREE.Mesh(planeGeo(3.3, 1.8), S.own(new THREE.MeshBasicMaterial({ map: tvTex, toneMapped: false }))); tv.position.set(0, 1.55, 0.066); gm.add(tv);
  const tvGlow = glowSprite("#A78BFA", 5.5, 0); tvGlow.position.set(0, 1.5, 0.7); gm.add(tvGlow);
  for (const [i, x] of [18.4, 19.8, 21.2].entries()) {
    const b = mesh(g, rboxGeo(0.95, 0.42, 0.95, 0.2), S.get(["#F97316", "#0EA5E9", "#22C55E"][i], { rough: 0.95 }), x, 0.2, -4.85);
    b.scale.set(1, 0.85, 1);
    mesh(g, rboxGeo(0.85, 0.6, 0.34, 0.16), b.material, x, 0.52, -4.42).rotation.x = 0.25;
  }
  colliders.push([17.5, 22.1, -8.3, -7.2]);
  // arcade cabinet
  const ar = new THREE.Group(); ar.position.set(23.0, 0, -7.6); ar.rotation.y = -0.35; g.add(ar);
  rbox(ar, 0.85, 1.9, 0.7, S.get("#7C3AED", { rough: 0.4 }), 0, 0, 0, { r: 0.06 });
  rbox(ar, 0.7, 0.5, 0.04, S.get("#22D3EE", { emissive: "#22D3EE", ei: 0.9 }), 0, 1.05, 0.35, { r: 0.02, cast: false });
  rbox(ar, 0.8, 0.22, 0.05, S.get("#FACC15", { emissive: "#FACC15", ei: 0.7 }), 0, 1.62, 0.35, { r: 0.02, cast: false });

  // --- coffee cart
  const kk = new THREE.Group(); kk.position.set(26, 0, -7.1); g.add(kk);
  rbox(kk, 3.1, 1.0, 1.1, S.get("#0F766E", { rough: 0.5 }), 0, 0.22, 0, { r: 0.1 });
  rbox(kk, 3.3, 0.07, 1.35, S.get(C.woodL, { rough: 0.45 }), 0, 1.22, 0.05, { r: 0.03 });
  for (const sx of [-1.05, 1.05]) { const wh = mesh(kk, cylGeo(0.34, 0.34, 0.12, 24), S.get("#1E293B", { rough: 0.6 }), sx, 0.34, 0.6); wh.rotation.x = Math.PI / 2; const hub = mesh(kk, cylGeo(0.12, 0.12, 0.14, 16), S.get(C.accent), sx, 0.34, 0.61); hub.rotation.x = Math.PI / 2; }
  for (const sx of [-1.45, 1.45]) cyl(kk, 0.035, 0.035, 1.5, S.get("#E2E8F0", { metal: 0.5, rough: 0.3 }), sx, 1.25, -0.4, { seg: 8 });
  for (let i = 0; i < 8; i++) { const a = rbox(kk, 0.43, 0.06, 1.7, S.get(i % 2 ? "#FFFFFF" : C.accent, { rough: 0.8 }), -1.5 + i * 0.43, 2.68, 0.1, { r: 0.02 }); a.rotation.x = 0.16; }
  rbox(kk, 0.85, 0.5, 0.5, S.get("#CBD5E1", { metal: 0.75, rough: 0.22 }), -0.75, 1.29, -0.15, { r: 0.07 });
  for (let i = 0; i < 5; i++) cyl(kk, 0.05, 0.042, 0.1, S.get(i % 2 ? "#FFFFFF" : C.accentL), 0.2 + i * 0.16, 1.29, 0.0, { seg: 12 });
  const steam = [0, 1, 2].map((i) => sphere(kk, 0.05, S.get("#FFFFFF", { opacity: 0.35 }), -0.85 + i * 0.1, 1.8, 0.1, { cast: false, ws: 10, hs: 8 }));
  const board = canvasTex(256, 128, (ctx) => { ctx.fillStyle = "#1E293B"; roundRect(ctx, 0, 0, 256, 128, 16); ctx.fill(); ctx.fillStyle = C.accentL; ctx.font = `800 44px ${FONT}`; ctx.fillText(t("COFFEE"), 40, 58); ctx.fillStyle = "#E2E8F0"; ctx.font = `600 24px ${FONT}`; ctx.fillText(t("always fresh"), 62, 98); });
  signPlane(kk, S, board, 1.1, 0.55, 0, 0.72, 0.565);
  colliders.push([24.4, 27.6, -7.7, -6.4]);
  const ht = new THREE.Group(); ht.position.set(29.1, 0, -4.6); g.add(ht);
  cyl(ht, 0.24, 0.28, 0.04, S.get("#334155"), 0, 0, 0); cyl(ht, 0.035, 0.035, 1.0, S.get("#94A3B8", { metal: 0.6, rough: 0.3 }), 0, 0.03, 0, { seg: 10 });
  mesh(ht, cylGeo(0.42, 0.42, 0.05, 28), S.get("#FFFFFF", { rough: 0.45 }), 0, 1.04, 0);
  colliders.push([28.7, 29.5, -5.0, -4.2]);

  // --- lunch table under a pergola
  const lx = 33.7, lz = -5.6;
  floorSurface(g, S, 31.0, 36.4, -7.8, -3.6, T.tiles, "#FFFFFF", 1.4, 0.013);
  rbox(g, 3.9, 0.07, 0.95, S.get(C.woodL, { rough: 0.55 }), lx, 0.72, lz, { r: 0.03 });
  for (const sx of [-1.5, 1.5]) rbox(g, 0.12, 0.72, 0.7, S.get(C.woodD), lx + sx, 0, lz, { r: 0.03 });
  for (const s of [-1, 1]) { rbox(g, 3.9, 0.07, 0.42, S.get(C.wood, { rough: 0.6 }), lx, 0.38, lz + s * 1.05, { r: 0.03 }); for (const sx of [-1.5, 1.5]) rbox(g, 0.1, 0.38, 0.36, S.get(C.woodD), lx + sx, 0, lz + s * 1.05, { r: 0.03 }); }
  for (const [i, x] of [32.5, 33.7, 34.9].entries()) for (const s of [-1, 1]) {
    cyl(g, 0.17, 0.14, 0.025, S.get("#FFFFFF", { rough: 0.3 }), x, 0.79, lz + s * 0.28, { seg: 20, cast: false });
    sphere(g, 0.07, S.get(["#84CC16", "#F59E0B", "#EF4444"][(i + (s > 0 ? 1 : 0)) % 3], { rough: 0.7 }), x, 0.84, lz + s * 0.28, { ws: 12, hs: 8, cast: false }).scale.y = 0.6;
  }
  cyl(g, 0.16, 0.1, 0.12, S.get("#F97316"), 34.3, 0.79, lz, { seg: 16 });
  for (const [dx, dz, col] of [[0, 0.03, "#EF4444"], [0.08, -0.04, "#84CC16"], [-0.07, -0.03, "#FACC15"]]) sphere(g, 0.065, S.get(col, { rough: 0.5 }), 34.3 + dx, 0.93, lz + dz, { ws: 10, hs: 8, cast: false });
  for (const sx of [-2.4, 2.4]) for (const sz of [-1.8, 1.8]) rbox(g, 0.12, 2.5, 0.12, S.get(C.woodD), lx + sx, 0, lz + sz, { r: 0.03 });
  for (const sz of [-1.8, 1.8]) rbox(g, 5.4, 0.14, 0.12, S.get(C.woodD), lx, 2.5, lz + sz, { r: 0.03 });
  for (let i = 0; i < 9; i++) rbox(g, 0.07, 0.1, 4.1, S.get(C.wood), lx - 2.4 + i * 0.6, 2.62, lz, { r: 0.02 });
  for (let i = 0; i < 7; i++) sphere(g, 0.2 + (i % 3) * 0.05, S.get(["#4CAF6A", "#5FBF7A", "#3E9A5C"][i % 3], { rough: 0.85 }), lx - 2.4 + i * 0.8, 2.72, lz - 1.8 + (i % 2) * 0.2, { ws: 12, hs: 8 });
  colliders.push([31.7, 35.7, -6.9, -4.3]);

  // --- fire pit with sofas
  rug(g, S, 34.0, 0.4, 5.0, 4.6, "#E7DFD2", true);
  sofa(g, S, 33.65, -1.45, 0, 3.0, "#F8FAFC"); sofa(g, S, 35.95, 0.7, -Math.PI / 2, 2.2, "#0F766E");
  cyl(g, 0.5, 0.55, 0.32, S.get("#64748B", { rough: 0.9 }), 33.65, 0, 0.8, { seg: 24 });
  cyl(g, 0.42, 0.42, 0.02, S.get("#1F2937"), 33.65, 0.32, 0.8, { seg: 24, cast: false });
  const flames = [0, 1, 2, 3].map((i) => {
    const m = S.own(new THREE.MeshBasicMaterial({ color: ["#F97316", "#FBBF24", "#FDE68A", "#EF4444"][i], transparent: true, opacity: 0.85, toneMapped: false }));
    return mesh(g, cylGeo(0.0, 0.15, 0.55, 10), m, 33.65 + [0, 0.12, -0.12, 0.02][i], 0.58, 0.8 + [0.05, -0.08, -0.05, 0.12][i], { cast: false, receive: false });
  });
  const fireGlow = glowSprite("#FB923C", 3.0, 0.5); fireGlow.position.set(33.65, 1.25, 0.9); g.add(fireGlow);
  colliders.push([32.1, 35.2, -2.0, -0.9], [33.1, 34.2, 0.25, 1.35], [35.4, 36.5, -0.4, 1.8]);

  // --- loungers, pond and hammock
  for (const x of [19.2, 21.6, 24.0]) lounger(g, S, x, 6.9);
  parasol(g, S, 20.4, 6.3, C.accent); parasol(g, S, 22.8, 6.3, "#0F766E");
  colliders.push([18.8, 24.4, 5.9, 7.9]);
  const pond = mesh(g, cylGeo(1.7, 1.7, 0.03, 40), S.get("#5EC4DE", { rough: 0.08, metal: 0.15 }), 34.4, 0.03, 7.0, { cast: false }); pond.scale.z = 0.72;
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; sphere(g, 0.17 + (i % 3) * 0.04, S.get(["#CBD5E1", "#94A3B8", "#E2E8F0"][i % 3], { rough: 0.9 }), 34.4 + Math.cos(a) * 1.8, 0.05, 7.0 + Math.sin(a) * 1.32, { ws: 10, hs: 8 }).scale.y = 0.6; }
  const duck = new THREE.Group(); g.add(duck);
  sphere(duck, 0.16, S.get("#FDE047", { rough: 0.5 }), 0, 0.12, 0, { ws: 14, hs: 10 }).scale.set(0.8, 0.7, 1.2); sphere(duck, 0.09, S.get("#FDE047", { rough: 0.5 }), 0, 0.28, 0.13, { ws: 12, hs: 9 }); rbox(duck, 0.06, 0.03, 0.08, S.get(C.accent), 0, 0.25, 0.24, { r: 0.01 });
  colliders.push([32.5, 36.3, 5.6, 8.4]);
  for (const x of [26.9, 31.1]) cyl(g, 0.09, 0.12, 1.7, S.get("#7C5A3C", { rough: 0.9 }), x, 0, 6.7, { seg: 10 });
  const hm = mesh(g, cylGeo(0.52, 0.52, 2.5, 20), S.own(new THREE.MeshStandardMaterial({ color: "#F59E0B", roughness: 0.9, side: THREE.DoubleSide })), 29.0, 0.95, 6.7);
  hm.geometry = new THREE.CylinderGeometry(0.62, 0.62, 2.5, 20, 1, true, Math.PI * 0.22, Math.PI * 0.56); hm.rotation.set(0, 0, Math.PI / 2); hm.rotation.order = "XYZ";
  for (const s of [-1, 1]) { const r = cyl(g, 0.012, 0.012, 1.15, S.get("#F8FAFC"), 29 + s * 1.65, 0.45, 6.7, { seg: 6 }); r.rotation.z = -s * 1.05; r.position.y = 0.98; }
  colliders.push([27.6, 30.4, 6.2, 7.2]);

  // --- greenery, fence and light
  const hedge = S.get("#4C9F5E", { rough: 0.95 });
  rbox(g, w - 0.8, 0.7, 0.5, hedge, cx, 0, z0 + 0.35, { r: 0.16 }); rbox(g, 0.5, 0.7, d - 0.6, hedge, x1 - 0.4, 0, cz, { r: 0.16 });
  rbox(g, w - 0.8, 0.32, 0.4, hedge, cx, 0, z1 - 0.3, { r: 0.12 }); rbox(g, 0.4, 0.32, z1 - 9.4, hedge, x0 + 0.35, 0, (z1 + 9.1) / 2, { r: 0.12 });
  for (const [a, b] of [[x0 + 0.4, GARDEN.link - 0.9], [GARDEN.link + 0.9, x1 - 0.5]]) { rbox(g, b - a, 0.32, 0.4, hedge, (a + b) / 2, 0, 9.1, { r: 0.12 }); colliders.push([a, b, 8.85, 9.35]); }
  // --- sports and relaxing, at the front of the garden
  const gym = buildGym(g, S, colliders), yoga = buildYoga(g, S, colliders);
  tree(g, S, 36.0, -7.6, 0.75, 2); tree(g, S, 30.4, -7.8, 0.6, 5); tree(g, S, 16.6, 8.0, 0.55, 1);
  plant(g, S, 16.4, 2.2, 1.1, 1, "terra"); plant(g, S, 16.4, 5.4, 1.1, 4, "terra"); plant(g, S, 24.0, 1.6, 0.9, 3, "terra"); plant(g, S, 30.2, 2.2, 0.9, 6, "terra");
  const bulbM = S.own(new THREE.MeshStandardMaterial({ color: "#FDE68A", emissive: "#FDE68A", emissiveIntensity: 1.6 }));
  for (const x of [17.2, 24.0, 30.8, 37.0]) for (const z of [-3.9, 2.7]) cyl(g, 0.04, 0.05, 2.7, S.get("#334155"), x, 0, z, { seg: 8 });
  for (const z of [-3.9, 2.7]) for (let k = 0; k < 3; k++) for (let i = 0; i <= 9; i++) { const t = i / 9; sphere(g, 0.05, bulbM, 17.2 + k * 6.7 + t * 6.7, 2.68 - Math.sin(t * Math.PI) * 0.45, z, { cast: false, ws: 8, hs: 6 }); }
  // gate
  for (const sz of [-1.05, 1.05]) rbox(g, 0.16, 2.6, 0.16, S.get(C.accent), 16.0, 0, 3.8 + sz, { r: 0.04 });
  rbox(g, 0.18, 0.5, 2.6, S.get(C.accent), 16.0, 2.35, 3.8, { r: 0.06 });
  signPlane(g, S, signTex(t("Garden"), null, C.accent, { w: 460, h: 110 }), 2.0, 0.44, 16.1, 2.6, 3.8, Math.PI / 2);

  for (const o of [ball, ...balls, ...steam, ...flames, duck, tv, ...gym.moving]) o.userData.dyn = true;
  bakeStatic(g);

  const seats = seatList();
  let tvT = 0;
  // present: Set of spot keys where someone actually sits or stands
  function update(t, dt, present) {
    const has = (kind, side) => seats.some((s) => s.kind === kind && (side == null || s.side === side) && present.has(s.key));
    // table tennis: back and forth (period 2 s); only while there are players
    const l = has("pingpong", 0), r = has("pingpong", 1);
    ball.visible = l || r;
    if (l && r) {
      const p = (t * 1.1) % 2, u = p < 1 ? p : 2 - p, k = p < 1 ? p : p - 1;
      ball.position.set(-1.5 + 3 * u, k < 0.7 ? 1.12 - 0.3 * Math.pow(k / 0.7, 2) + 0.28 * Math.sin(Math.PI * k / 0.7) : 0.82 + 0.3 * Math.sin((k - 0.7) / 0.3 * Math.PI / 2), Math.sin(t * 0.9) * 0.35);
    } else ball.position.set(l ? -1.42 : 1.42, 0.98 + 0.3 * Math.abs(Math.sin(t * 5)), 0.2);
    // pool: a shot every 6 s
    if (has("pool")) {
      const c = t % 6, shot = Math.max(0, c - 1.2);
      balls.forEach((b, i) => {
        const [hx, hz] = b.userData.home, e = 1 - Math.exp(-shot * 1.8);
        const turn = Math.floor(t / 6);
        if (i === 0) { b.position.x = hx + (shot > 0 ? Math.min(1.0, shot * 5) : 0) - (shot > 0.2 ? e * 0.25 : 0); b.position.z = shot > 0.2 ? e * 0.12 : 0; } else {
          const a = i * 2.4 + turn * 1.7; b.position.x = Math.max(-1.1, Math.min(1.1, hx + (shot > 0.2 ? Math.cos(a) * e * 0.6 : 0))); b.position.z = Math.max(-0.55, Math.min(0.55, hz + (shot > 0.2 ? Math.sin(a) * e * 0.45 : 0)));
        }
      });
    }
    // game screen: a small racing game, ~10 frames per second
    const playing = has("gaming");
    tvT += dt;
    if (tvT > 0.1) { tvT = 0; drawGame(tvTex, t, playing); }
    tvGlow.material.opacity = playing ? 0.4 + Math.sin(t * 9) * 0.06 : 0.06;
    steam.forEach((s, i) => { const k = (t * 0.5 + i / 3) % 1; s.position.y = 1.8 + k * 0.6; s.scale.setScalar(0.6 + k * 1.2); s.material.opacity = 0.3; });
    flames.forEach((f, i) => { const k = 0.8 + Math.sin(t * (7 + i * 1.3) + i) * 0.25; f.scale.set(1, k, 1); f.position.y = 0.33 + 0.275 * k; });
    fireGlow.material.opacity = 0.42 + Math.sin(t * 8) * 0.07;
    gym.update(t, dt, has);
    duck.position.set(34.4 + Math.cos(t * 0.25) * 1.0, 0.03 + Math.sin(t * 2) * 0.01, 7.0 + Math.sin(t * 0.25) * 0.65); duck.rotation.y = -t * 0.25;
  }
  return { seats, update, label: new THREE.Vector3(26.5, 3.4, -8.2), center: new THREE.Vector3(26.5, 0.5, 5.2), gym, yoga, bulbM };
}

function drawGame(tex, t, on) {
  const ctx = tex.userData.ctx, w = 384, h = 210;
  if (!on) {
    ctx.fillStyle = "#1E1B4B"; ctx.fillRect(0, 0, w, h); ctx.fillStyle = "#C4B5FD"; ctx.font = `800 34px ${FONT}`; ctx.textAlign = "center"; ctx.fillText("PRESS START", w / 2, h / 2 + 12); ctx.textAlign = "left"; tex.needsUpdate = true; return;
  }
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.5); sky.addColorStop(0, "#4C1D95"); sky.addColorStop(1, "#F472B6"); ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h * 0.5);
  ctx.fillStyle = "#FDE047"; ctx.beginPath(); ctx.arc(w / 2, h * 0.42, 34, 0, 7); ctx.fill();
  const bend = Math.sin(t * 0.7) * 60;
  for (let y = Math.floor(h * 0.5); y < h; y += 5) {
    const k = (y - h * 0.5) / (h * 0.5), z = 1 / (k + 0.05), s = Math.sin(z * 2.2 + t * 12) > 0, c = w / 2 + bend * (1 - k) * (1 - k), hw = 16 + k * 150;
    ctx.fillStyle = s ? "#16A34A" : "#15803D"; ctx.fillRect(0, y, w, 5); ctx.fillStyle = s ? "#F8FAFC" : "#EF4444"; ctx.fillRect(c - hw * 1.1, y, hw * 2.2, 5);
    ctx.fillStyle = "#475569"; ctx.fillRect(c - hw, y, hw * 2, 5); if (s) { ctx.fillStyle = "#F8FAFC"; ctx.fillRect(c - 2 - k * 3, y, 4 + k * 6, 5); }
  }
  [["#F97316", 0, 0.9], ["#0EA5E9", 2, 0.7], ["#22C55E", 4, 0.78]].forEach(([col, ph, k]) => {
    const x = w / 2 + Math.sin(t * 1.3 + ph) * 90 * k, y = h * 0.5 + h * 0.5 * k - 26 * k, s = k;
    ctx.fillStyle = "#0F172A"; ctx.fillRect(x - 25 * s, y + 10 * s, 50 * s, 12 * s); ctx.fillStyle = col; ctx.fillRect(x - 22 * s, y, 44 * s, 15 * s); ctx.fillStyle = "#BAE6FD"; ctx.fillRect(x - 13 * s, y - 9 * s, 26 * s, 10 * s);
  });
  tex.needsUpdate = true;
}
