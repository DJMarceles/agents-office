// Agents Office · The headquarters as a 3D model (Three.js). Company name, logo and colour come from the settings.
// Local coordinates per floor: x = width (left→right), z = depth (back → front = +z), y = up.
import * as THREE from "three";
import { LightPlan } from "./lightplan.js";
import { W, D, FH, SLAB, WALL_H, C, MatScope, hash, rbox, box, cyl, sphere, mesh, rboxGeo, planeGeo, cylGeo, sphereGeo, canvasTex, roundRect, fitText, FONT, glowSprite, bakeStatic } from "./kit.js";
import { tube } from "./shapes.js";
import { buildCars } from "./cars.js";
import { hedge, plant, shrubs, tallPlant, tree } from "./greenery.js";
import { BAR_STOOLS, HIGH_TABLES, LONG_TABLE, LOUNGERS, TERRACE_TABLES, stoolsAround, indoorSeats } from "./breaks.js";
import { buildGarden } from "./garden.js";
import { buildConnect, STAIR } from "./connect.js";
import { studioGear, studioDesk } from "./studio.js";
import { ACCENT, UI, t, tn } from "./i18n.js";

export { W, D, FH, SLAB, WALL_H };
export const SILL = 0.95, CORR_Z = 1.5, WT = 0.24;
export const ROOM_ACCENTS = ["#F97316", "#0EA5E9", "#8B5CF6", "#10B981", "#EC4899", "#14B8A6", "#F59E0B", "#6366F1"];
export const floorName = (i) => i === 0 ? t("Ground floor") : i === 1 ? t("1st floor") : i === 2 ? t("2nd floor") : i === 3 ? t("3rd floor") : t("{n}th floor", { n: i });
const BOT_HUES = ["#14B8A6", "#8B5CF6", "#0EA5E9", "#F43F5E", "#6366F1", "#84CC16", "#06B6D4", "#A855F7", "#22C55E", "#3B82F6"];
export const botHue = (bot) => bot.role === "director" ? C.accent : BOT_HUES[hash(bot.id) % BOT_HUES.length];
const trunc = (s, n) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

// ------------------------------------------------------------------ shared textures
let TEX = null;
export function textures() {
  if (TEX) return TEX;
  const R = (() => { let q = 7; return () => (q = (q * 16807) % 2147483647) / 2147483647; })();
  const speck = (ctx, w, h, n, tones, a, b) => { for (let i = 0; i < n; i++) { ctx.fillStyle = tones[i % tones.length]; const r = a + R() * (b - a); ctx.fillRect(R() * w, R() * h, r, r); } };
  const boards = (w, h, rows, hue, sat, lum, spread, gap) => canvasTex(w, h, (ctx) => {
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      let x = -R() * w * 0.4; const first = x;
      while (x < w) {
        const len = w * (0.34 + R() * 0.22), l = lum + (R() - 0.5) * spread, end = x + len > w * 0.9 ? w : x + len;
        ctx.fillStyle = `hsl(${hue + R() * 6 - 3},${sat + R() * 6 - 3}%,${l}%)`; ctx.fillRect(x, r * rh, end - x, rh);
        ctx.save(); ctx.beginPath(); ctx.rect(x, r * rh, end - x, rh); ctx.clip();
        for (let k = 0; k < 12; k++) { ctx.strokeStyle = `hsla(${hue - 6},${sat}%,${l - 14 - R() * 10}%,${0.1 + R() * 0.16})`; ctx.lineWidth = 0.6 + R() * 1.4; const y = r * rh + R() * rh, d = (R() - 0.5) * rh * 0.3; ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x + len * 0.3, y + d, x + len * 0.6, y - d, x + len, y + d * 0.5); ctx.stroke(); }
        ctx.restore();
        ctx.fillStyle = gap; ctx.fillRect(end - 1, r * rh, 1.6, rh); x = end;
      }
      ctx.fillStyle = gap; ctx.fillRect(0, r * rh, w, 1.6);
    }
  });
  const planks = boards(1024, 1024, 14, 32, 31, 68, 9, "rgba(70,48,28,.5)");
  const deck = boards(512, 512, 8, 24, 27, 45, 8, "rgba(25,16,10,.85)");
  const stoneTex = (n, tone, joint) => canvasTex(512, 512, (ctx, w, h) => {
    const q = w / n; ctx.fillStyle = joint; ctx.fillRect(0, 0, w, h);
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { ctx.fillStyle = `hsl(${tone[0]},${tone[1]}%,${tone[2] + R() * 4 - 2}%)`; ctx.fillRect(a * q + 1.2, b * q + 1.2, q - 2.4, q - 2.4); }
    speck(ctx, w, h, 5200, ["rgba(60,55,50,.07)", "rgba(255,255,255,.10)", "rgba(90,80,70,.06)"], 1, 3.4);
  });
  const tiles = stoneTex(2, [36, 9, 82], "#A8A299");
  const carpet = canvasTex(256, 256, (ctx, w, h) => { ctx.fillStyle = "#B9B5AE"; ctx.fillRect(0, 0, w, h); speck(ctx, w, h, 12000, ["rgba(70,68,66,.16)", "rgba(240,236,228,.2)", "rgba(110,104,98,.16)"], 1, 2.2); });
  // outside: mown grass, large concrete tiles and asphalt
  const lawn = canvasTex(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = "#6C8449"; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) { const x = R() * w, y = R() * h, r = 50 + R() * 130, g = ctx.createRadialGradient(x, y, 0, x, y, r), c = i % 2 ? "118,138,76" : "82,108,58"; g.addColorStop(0, `rgba(${c},.22)`); g.addColorStop(1, `rgba(${c},0)`); ctx.fillStyle = g; for (const dx of [0, -w, w]) for (const dy of [0, -h, h]) { ctx.save(); ctx.translate(dx, dy); ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.restore(); } }
    for (let i = 0; i < 26000; i++) { const x = R() * w, y = R() * h, l = 4 + R() * 7; ctx.strokeStyle = ["rgba(52,74,34,.4)", "rgba(150,170,98,.34)", "rgba(90,116,58,.45)", "rgba(178,182,116,.2)"][i % 4]; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (R() - 0.5) * 5, y - l); ctx.stroke(); }
  });
  const paving = canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#918C84"; ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++) for (let c = -1; c < 2; c++) { ctx.fillStyle = `hsl(35,7%,${70 + R() * 5}%)`; ctx.fillRect(c * 256 + (r % 2) * 128 + 1.5, r * 128 + 1.5, 253, 125); }
    speck(ctx, w, h, 7000, ["rgba(50,48,45,.09)", "rgba(255,255,255,.12)", "rgba(100,92,84,.08)"], 1, 3);
  });
  const asphalt = canvasTex(512, 512, (ctx, w, h) => { ctx.fillStyle = "#46494D"; ctx.fillRect(0, 0, w, h); speck(ctx, w, h, 16000, ["rgba(20,20,22,.3)", "rgba(150,150,150,.16)", "rgba(90,92,96,.25)"], 1, 2.6); });
  const code = canvasTex(256, 160, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#14223A"); g.addColorStop(1, "#0B1424");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const cols = [C.accentL, "#6EE7B7", "#93C5FD", "#F9A8D4", "#FDE68A"];
    for (let i = 0; i < 11; i++) {
      const ind = [0, 1, 2, 2, 1, 2, 3, 3, 2, 1, 0][i] * 14;
      let x = 14 + ind;
      for (let k = 0; k < 3; k++) { const len = 16 + ((i * 7 + k * 13) % 50); ctx.fillStyle = cols[(i + k) % cols.length]; roundRect(ctx, x, 12 + i * 13, len, 6, 3); ctx.fill(); x += len + 7; }
    }
    ctx.fillStyle = `rgba(${ACCENT.rgb},.9)`; ctx.fillRect(0, 0, 4, h);
  });
  const botScreen = canvasTex(256, 160, (ctx, w, h) => {
    ctx.fillStyle = "#0B1424"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#2DD4BF"; ctx.lineWidth = 4; ctx.beginPath();
    for (let x = 0; x <= w; x += 8) ctx.lineTo(x, 95 - Math.sin(x / 18) * 22 - Math.sin(x / 7) * 8);
    ctx.stroke();
    ctx.fillStyle = "rgba(45,212,191,.25)"; for (let i = 0; i < 8; i++) ctx.fillRect(16 + i * 29, 130 - (i * 13 % 40), 18, 30 + (i * 13 % 40));
  });
  // how each floor feels: roughness, how much darker spots (gaps, grain, joints) are duller, and how deep the relief is
  for (const [tex, rough, dull, relief] of [[planks, 0.56, 0.9, 1.2], [deck, 0.68, 0.8, 1.6], [tiles, 0.36, 1.2, 0.8], [carpet, 1, 0, 2.4]]) tex.userData.feel = { rough, dull, relief };
  TEX = { planks, tiles, carpet, deck, lawn, paving, asphalt, code, botScreen };
  return TEX;
}
function texRepeat(t, rx, ry) { const c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.repeat.set(rx, ry); c.needsUpdate = true; return c; }

// ------------------------------------------------------------------ furniture
export function chair(g, S, x, z, ry, acc) {
  const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = ry; g.add(c);
  const dark = S.get("#23272C", { rough: 0.45 }), steel = S.get("#A7ADB3", { metal: 0.85, rough: 0.28 }), cloth = S.get("#2E3338", { rough: 0.95 }), hue = S.get(acc, { rough: 0.85 });
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; rbox(c, 0.035, 0.03, 0.3, steel, Math.sin(a) * 0.15, 0.06, Math.cos(a) * 0.15, { r: 0.012, ry: a }); mesh(c, cylGeo(0.028, 0.028, 0.03, 10), dark, Math.sin(a) * 0.29, 0.028, Math.cos(a) * 0.29).rotation.set(0, a, Math.PI / 2); }
  cyl(c, 0.024, 0.024, 0.3, steel, 0, 0.08, 0, { seg: 10 }); rbox(c, 0.2, 0.05, 0.24, dark, 0, 0.36, 0, { r: 0.02 });
  rbox(c, 0.48, 0.07, 0.47, hue, 0, 0.41, 0, { r: 0.034 });
  // slightly curved back in a thin frame
  mesh(c, backGeo(), cloth, 0, 0.56, -0.02); mesh(c, frameGeo(), dark, 0, 0.56, -0.02);
  rbox(c, 0.05, 0.3, 0.025, dark, 0, 0.38, -0.27, { r: 0.012 });
  for (const s of [-1, 1]) { rbox(c, 0.03, 0.2, 0.04, dark, s * 0.265, 0.42, -0.03, { r: 0.012 }); rbox(c, 0.065, 0.022, 0.25, dark, s * 0.265, 0.62, 0, { r: 0.01 }); }
  return c;
}
let BACK = null, FRAME = null;
const bend = (u) => -0.255 + (1 - Math.cos(u * 0.75)) * 0.36;   // the back rest follows the back
const backGeo = () => BACK ||= Object.assign((() => { const g = new THREE.BoxGeometry(0.42, 0.5, 0.022, 8, 4, 1), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const u = P.getX(i) / 0.21, y = P.getY(i) + 0.25; P.setXYZ(i, P.getX(i) * (1 - y * 0.12), y, P.getZ(i) + bend(u) + Math.sin(y * 5) * 0.02 - y * 0.06); } g.computeVertexNormals(); return g; })(), { userData: { shared: true } });
const frameGeo = () => FRAME ||= Object.assign(tube([...Array(9)].map((_, i) => { const u = i / 4 - 1; return [u * 0.215 * 0.94, 0.5, bend(u) - 0.02]; }).concat([[0.222, 0.25, bend(1) + 0.004], [0.2, 0.0, bend(1)], [0, -0.005, bend(0)], [-0.2, 0.0, bend(-1)], [-0.222, 0.25, bend(-1) + 0.004], [-0.215 * 0.94, 0.5, bend(-1) - 0.02]]), 0.012, 40, 5), { userData: { shared: true } });

// Desk; screen at the "back" (−z local), person sits at +z. Returns the screen.
export function desk(g, S, x, z, ry, w = 1.5, d = 0.75, o = {}) {
  const dk = new THREE.Group(); dk.position.set(x, 0, z); dk.rotation.y = ry; g.add(dk);
  const top = S.get(o.top || (o.director ? "#E3B07F" : C.woodL), { rough: 0.55 });
  rbox(dk, w, 0.035, d, top, 0, 0.715, 0, { r: 0.008 });
  const legM = S.get("#1F2328", { rough: 0.42, metal: 0.4 });
  for (const sx of [-1, 1]) { for (const sz of [-1, 1]) rbox(dk, 0.045, 0.7, 0.045, legM, sx * (w / 2 - 0.06), 0, sz * (d / 2 - 0.07), { r: 0.008 }); rbox(dk, 0.045, 0.03, d - 0.16, legM, sx * (w / 2 - 0.06), 0.67, 0, { r: 0.006 }); }
  rbox(dk, w - 0.2, 0.3, 0.02, S.get(o.front || (o.director ? C.orange : "#8E9499"), { rough: 0.9 }), 0, 0.3, -d / 2 + 0.08, { r: 0.012 });
  if (o.director) rbox(dk, w, 0.04, 0.03, S.get(C.orange, { rough: 0.4 }), 0, 0.68, d / 2 - 0.01, { r: 0.01 });
  const screens = [];
  const monN = o.dual ? 2 : 1;
  for (let i = 0; i < monN; i++) {
    const mx = monN === 1 ? (o.monX ?? -0.1) : (i - 0.5) * 0.62;
    const ang = monN === 1 ? 0 : (i === 0 ? 0.18 : -0.18);
    const mon = new THREE.Group(); mon.position.set(mx, 0.75, -d / 2 + 0.2); mon.rotation.y = ang; dk.add(mon);
    rbox(mon, 0.22, 0.02, 0.16, legM, 0, 0, 0, { r: 0.008 });
    rbox(mon, 0.04, 0.2, 0.03, legM, 0, 0.01, -0.02, { r: 0.012 });
    rbox(mon, 0.58, 0.355, 0.022, S.get("#15181C", { rough: 0.3 }), 0, 0.183, 0.005, { r: 0.008 });
    const scr = new THREE.Mesh(planeGeo(0.55, 0.33), S.get("#1E293B", { rough: 0.3 }));
    scr.position.set(0, 0.36, 0.019); scr.userData.dyn = true; mon.add(scr);
    const glow = glowSprite(o.glow || "#FDBA74", 1.0, 0); glow.position.set(0, 0.36, 0.12); mon.add(glow);
    screens.push({ screen: scr, glow });
  }
  if (!o.gear) {
    rbox(dk, 0.46, 0.022, 0.15, S.get("#E2E8F0", { rough: 0.5 }), -0.05, 0.75, 0.08, { r: 0.008, cast: false });
    sphere(dk, 0.03, S.get("#E2E8F0"), 0.28, 0.765, 0.1, { ws: 10, hs: 8, cast: false }).scale.set(1, 0.5, 1.4);
  }
  if (o.mug) { cyl(dk, 0.04, 0.035, 0.1, S.get(o.mug, { rough: 0.4 }), w / 2 - 0.22, 0.75, -0.05, { seg: 12 }); }
  if (o.papers) { rbox(dk, 0.28, 0.03, 0.2, S.get("#FFFFFF", { rough: 0.9 }), w / 2 - 0.3, 0.75, 0.12, { r: 0.004, ry: 0.2, cast: false }); }
  if (o.plant) plant(dk, S, w / 2 - 0.14, -0.18, 0.45, o.seed || 0).position.y = 0.75;
  return { group: dk, screens };
}

function bookshelf(g, S, x, z, ry, w = 1.6, h = 1.9, seed = 0) {
  const b = new THREE.Group(); b.position.set(x, 0, z); b.rotation.y = ry; g.add(b);
  const wood = S.get(C.wood, { rough: 0.6 });
  rbox(b, w, h, 0.36, S.get("#F4EDE3", { rough: 0.7 }), 0, 0, 0, { r: 0.03 });
  const cols = ["#F97316", "#334155", "#10B981", "#F59E0B", "#0EA5E9", "#94A3B8", "#EA580C", "#8B5CF6", "#E2E8F0"];
  const shelves = 4;
  for (let s = 0; s < shelves; s++) {
    const y = 0.08 + s * (h - 0.16) / shelves;
    rbox(b, w - 0.08, 0.035, 0.32, wood, 0, y, 0.02, { r: 0.01, cast: false });
    let bx = -w / 2 + 0.1, i = 0;
    while (bx < w / 2 - 0.14) {
      const bw = 0.05 + (hash(seed + "|" + s + "|" + i) % 4) * 0.012;
      const bh = 0.24 + (hash("h" + seed + s + i) % 5) * 0.025;
      if (hash("gap" + seed + s + i) % 9 === 0) { bx += 0.16; i++; continue; }
      const tilt = hash("t" + seed + s + i) % 11 === 0 ? 0.25 : 0;
      const m = rbox(b, bw, bh, 0.22, S.get(cols[hash(seed * 7 + s * 3 + i) % cols.length], { rough: 0.7 }), bx + bw / 2, y + 0.035, 0.04, { r: 0.008, cast: false });
      m.rotation.z = tilt;
      bx += bw + 0.012; i++;
    }
  }
  return b;
}

function archiveTable(g, S, x, z, w = 2.0, d = 0.95, seed = 0) {
  const t = new THREE.Group(); t.position.set(x, 0, z); g.add(t);
  rbox(t, w, 0.06, d, S.get("#FBF7F1", { rough: 0.5 }), 0, 0.72, 0, { r: 0.025 });
  const legM = S.get(C.wood, { rough: 0.6 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(t, 0.035, 0.03, 0.72, legM, sx * (w / 2 - 0.12), 0, sz * (d / 2 - 0.12), { seg: 10 });
  const boxes = ["#D6B48A", "#E3C7A2", "#C9A57C"];
  rbox(t, 0.42, 0.26, 0.32, S.get(boxes[seed % 3], { rough: 0.85 }), -w / 2 + 0.35, 0.78, -0.15, { r: 0.02 });
  rbox(t, 0.42, 0.2, 0.32, S.get(boxes[(seed + 1) % 3], { rough: 0.85 }), -w / 2 + 0.38, 1.04, -0.12, { r: 0.02, ry: 0.15 });
  for (let i = 0; i < 4; i++) rbox(t, 0.06, 0.3, 0.24, S.get(["#F97316", "#0EA5E9", "#10B981", "#334155"][i], { rough: 0.6 }), 0.05 + i * 0.07, 0.78, -0.22, { r: 0.01 });
  for (let i = 0; i < 3; i++) rbox(t, 0.3, 0.012, 0.22, S.get("#FFFFFF", { rough: 0.9 }), 0.25 + i * 0.12, 0.78 + i * 0.012, 0.18, { r: 0.003, ry: -0.3 + i * 0.25, cast: false });
  // reading lamp
  cyl(t, 0.08, 0.1, 0.03, S.get("#334155"), w / 2 - 0.25, 0.78, -0.2, { seg: 14 });
  const arm = cyl(t, 0.012, 0.012, 0.45, S.get("#334155"), w / 2 - 0.25, 0.8, -0.2, { seg: 6 });
  arm.rotation.z = 0.3;
  const shade = mesh(t, cylGeo(0.05, 0.11, 0.12, 14), S.get("#26292C", { rough: 0.45, metal: 0.4 }), w / 2 - 0.36, 1.24, -0.2);
  shade.rotation.z = -0.5;
  return t;
}

// QA board with a real status lamp (green/red/amber) and canvas text.
function qaBoard(g, S, x, z, ry, accent) {
  const b = new THREE.Group(); b.position.set(x, 0, z); b.rotation.y = ry; g.add(b);
  const leg = S.get("#475569", { rough: 0.4, metal: 0.3 });
  for (const sx of [-1, 1]) { rbox(b, 0.05, 1.95, 0.05, leg, sx * 0.78, 0, 0, { r: 0.02 }); rbox(b, 0.08, 0.04, 0.5, leg, sx * 0.78, 0, 0, { r: 0.015 }); }
  rbox(b, 1.66, 1.12, 0.06, S.get("#E2E8F0", { rough: 0.4 }), 0, 0.72, 0, { r: 0.03 });
  const tex = canvasTex(512, 340, () => {});
  const face = new THREE.Mesh(planeGeo(1.56, 1.02), S.own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, color: S.dim ? "#9CA3AF" : "#FFFFFF" })));
  face.position.set(0, 1.28, 0.033); b.add(face);
  // lamp housing on top
  rbox(b, 0.4, 0.16, 0.16, S.get("#1E293B", { rough: 0.4 }), 0, 1.84, 0, { r: 0.05 });
  const lamps = {};
  [["red", "#EF4444", -0.11], ["amber", "#F59E0B", 0], ["green", "#10B981", 0.11]].forEach(([k, col, lx]) => {
    const off = S.get("#3B4556", { rough: 0.3 });
    const on = S.dim ? off : S.get(col, { emissive: col, ei: 2.2, rough: 0.3 });
    const m = sphere(b, 0.045, off, lx, 1.92, 0.07, { ws: 12, hs: 10, cast: false }); m.userData.dyn = true;
    const halo = glowSprite(col, 0.9, 0); halo.position.set(lx, 1.92, 0.14); b.add(halo);
    lamps[k] = { mesh: m, on, off, halo };
  });
  const board = { group: b, tex, lamps, accent, state: null };
  drawBoard(board, { result: null, busy: false });
  return board;
}
export function drawBoard(board, st) {
  const key = JSON.stringify(st);
  if (board.state === key) return;
  board.state = key;
  const ctx = board.tex.userData.ctx, w = 512, h = 340;
  ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = board.accent; ctx.fillRect(0, 0, w, 10);
  ctx.fillStyle = "#0F172A"; ctx.font = `800 40px ${FONT}`; ctx.fillText(t("QA · tests"), 28, 66);
  const res = st.busy ? "busy" : st.result;
  const col = res === "pass" ? "#10B981" : res === "fail" ? "#EF4444" : res === "busy" ? "#F59E0B" : "#94A3B8";
  const txt = res === "pass" ? t("last run: passed") : res === "fail" ? t("last run: failed") : res === "busy" ? t("tests running…") : st.unknown ? t("result unknown") : t("no test run yet");
  ctx.fillStyle = col; roundRect(ctx, 28, 96, 22, 22, 11); ctx.fill();
  ctx.fillStyle = "#334155"; ctx.font = `650 30px ${FONT}`; ctx.fillText(txt, 64, 117);
  ctx.fillStyle = "#E2E8F0"; roundRect(ctx, 28, 150, w - 56, 26, 13); ctx.fill();
  if (res) { ctx.fillStyle = col; roundRect(ctx, 28, 150, res === "busy" ? (w - 56) * 0.5 : w - 56, 26, 13); ctx.fill(); }
  ctx.strokeStyle = "#CBD5E1"; ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(28, 220 + i * 30); ctx.lineTo(28 + 160 + ((i * 97) % 220), 220 + i * 30); ctx.stroke(); }
  if (res === "pass") { ctx.strokeStyle = "#10B981"; ctx.lineWidth = 12; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(390, 260); ctx.lineTo(420, 292); ctx.lineTo(474, 222); ctx.stroke(); }
  if (res === "fail") { ctx.strokeStyle = "#EF4444"; ctx.lineWidth = 12; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(400, 222); ctx.lineTo(466, 292); ctx.moveTo(466, 222); ctx.lineTo(400, 292); ctx.stroke(); }
  board.tex.needsUpdate = true;
  for (const [k, l] of Object.entries(board.lamps)) {
    const lit = (k === "green" && res === "pass") || (k === "red" && res === "fail") || (k === "amber" && res === "busy");
    l.mesh.material = lit ? l.on : l.off;
    l.lit = lit;
    l.halo.material.opacity = lit ? 0.9 : 0;
  }
}

export function sofa(g, S, x, z, ry, w = 2.4, col = C.accent) {
  const s = new THREE.Group(); s.position.set(x, 0, z); s.rotation.y = ry; g.add(s);
  const base = new THREE.Color(col).offsetHSL(0, -0.22, -0.03), m = S.get(base.getStyle(), { rough: 0.95 }), m2 = S.get(base.clone().offsetHSL(0, -0.02, 0.035).getStyle(), { rough: 0.95 }), leg = S.get("#1F2328", { rough: 0.4, metal: 0.5 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) rbox(s, 0.03, 0.13, 0.03, leg, sx * (w / 2 - 0.12), 0, sz * 0.36, { r: 0.005 });
  rbox(s, w, 0.17, 0.88, m, 0, 0.12, 0, { r: 0.035 });
  rbox(s, w, 0.42, 0.16, m, 0, 0.27, -0.36, { r: 0.045 });
  for (const sx of [-1, 1]) rbox(s, 0.14, 0.32, 0.88, m, sx * (w / 2 - 0.07), 0.24, 0, { r: 0.045 });
  const nc = Math.max(2, Math.round((w - 0.3) / 0.9)), cw = (w - 0.3) / nc;
  for (let i = 0; i < nc; i++) { const cx = -w / 2 + 0.15 + cw * (i + 0.5); rbox(s, cw - 0.012, 0.17, 0.68, m2, cx, 0.28, 0.09, { r: 0.045 }); const b = rbox(s, cw - 0.02, 0.36, 0.17, m2, cx, 0.42, -0.2, { r: 0.06 }); b.rotation.x = -0.16; }
  const k = rbox(s, 0.4, 0.38, 0.12, S.get("#D9D3C8", { rough: 1 }), -w / 2 + 0.42, 0.45, -0.03, { r: 0.055, ry: 0.25 }); k.rotation.x = -0.3;
  return s;
}

export function stool(g, S, x, z, seat = C.accent) {
  const s = new THREE.Group(); s.position.set(x, 0, z); g.add(s);
  cyl(s, 0.18, 0.2, 0.03, S.get("#334155", { metal: 0.4, rough: 0.3 }), 0, 0, 0);
  cyl(s, 0.025, 0.025, 0.68, S.get("#94A3B8", { metal: 0.7, rough: 0.25 }), 0, 0.02, 0, { seg: 10 });
  cyl(s, 0.14, 0.14, 0.025, S.get("#94A3B8", { metal: 0.7, rough: 0.25 }), 0, 0.3, 0, { seg: 16 }).scale.set(1, 1, 1);
  mesh(s, rboxGeo(0.38, 0.08, 0.38, 0.04), S.get(seat, { rough: 0.7 }), 0, 0.74, 0);
  return s;
}

function lamp(g, S, x, y, z, color = "#FDE68A") {
  cyl(g, 0.006, 0.006, 0.9, S.get("#334155"), x, y - 0.9, z, { seg: 6, cast: false });
  const sh = mesh(g, cylGeo(0.06, 0.16, 0.16, 16), S.get("#1E293B", { rough: 0.4 }), x, y - 0.98, z, { cast: false });
  const bulb = sphere(g, 0.06, S.dim ? S.get("#64748B") : S.get(color, { emissive: color, ei: 1.6, rough: 1 }), x, y - 1.07, z, { cast: false });
  return [sh, bulb];
}

// ------------------------------------------------------------------ facades
// Facade along local x from 0..L, outside at −z (gets rotated). The lower band always stays;
// "upper" (everything above the parapet) can be folded away for the cutaway view.
function facade(S, L, wins, { color = C.wall, h = WALL_H } = {}) {
  const grp = new THREE.Group();
  const wallM = S.get(color, { rough: 0.85 }), capM = S.get(C.wallD, { rough: 0.8 });
  const frameM = S.get("#3B4556", { rough: 0.4, metal: 0.2 });
  const glassM = S.get("#BFE3F5", { opacity: 0.22, rough: 0.05, metal: 0.1 });
  rbox(grp, L, SILL, WT, wallM, L / 2, 0, 0, { r: 0.03 });
  rbox(grp, L + 0.002, 0.05, WT + 0.04, capM, L / 2, SILL - 0.02, 0, { r: 0.02, cast: false });
  const upper = new THREE.Group(); upper.position.y = SILL; grp.add(upper);
  const uh = h - SILL, topH = 0.5;
  let x = 0;
  const sorted = wins.slice().sort((a, b) => a[0] - b[0]);
  for (const [a, b] of sorted) {
    if (a - x > 0.01) rbox(upper, a - x, uh, WT, wallM, (x + a) / 2, 0, 0, { r: 0.02 });
    const ww = b - a, wh = uh - topH;
    rbox(upper, ww, topH, WT, wallM, (a + b) / 2, wh, 0, { r: 0.02 });
    const gl = new THREE.Mesh(planeGeo(ww, wh), glassM); gl.position.set((a + b) / 2, wh / 2, 0); gl.castShadow = false; upper.add(gl);
    const glb = new THREE.Mesh(planeGeo(ww, wh), glassM); glb.rotation.y = Math.PI; glb.position.copy(gl.position); upper.add(glb);
    rbox(upper, ww, 0.05, 0.08, frameM, (a + b) / 2, 0, 0, { r: 0.015, cast: false });
    rbox(upper, ww, 0.05, 0.08, frameM, (a + b) / 2, wh - 0.05, 0, { r: 0.015, cast: false });
    for (const fx of [a, b]) rbox(upper, 0.05, wh, 0.08, frameM, fx, 0, 0, { r: 0.015, cast: false });
    const mullions = Math.max(1, Math.round(ww / 1.3));
    for (let k = 1; k < mullions; k++) rbox(upper, 0.035, wh, 0.06, frameM, a + ww * k / mullions, 0, 0, { r: 0.012, cast: false });
    x = b;
  }
  if (L - x > 0.01) rbox(upper, L - x, uh, WT, wallM, (x + L) / 2, 0, 0, { r: 0.02 });
  return { group: grp, upper };
}
function windowsAlong(L, ww = 2.1, pier = 0.9, margin = 0.7) {
  const n = Math.max(1, Math.floor((L - 2 * margin + pier) / (ww + pier)));
  const used = n * ww + (n - 1) * pier, start = (L - used) / 2, out = [];
  for (let i = 0; i < n; i++) out.push([start + i * (ww + pier), start + i * (ww + pier) + ww]);
  return out;
}

// Full glass front with slim mullions; optionally a door opening.
function curtainWall(g, S, { door = null, h = WALL_H, x0 = -W / 2, x1 = W / 2 } = {}) {
  const z = D / 2;
  const frameM = S.get("#334155", { rough: 0.35, metal: 0.3 });
  const glassM = S.get("#CBEAF8", { opacity: 0.14, rough: 0.04, metal: 0.1 });
  const bandM = S.get("#F4EEE6", { rough: 0.7 });
  const segs = door ? [[x0, door[0]], [door[1], x1]] : [[x0, x1]];
  for (const [a, b] of segs) {
    if (b - a < 0.05) continue;
    const gl = new THREE.Mesh(planeGeo(b - a, h - 0.32), glassM); gl.position.set((a + b) / 2, 0.08 + (h - 0.32) / 2, z); g.add(gl);
    const gl2 = gl.clone(); gl2.rotation.y = Math.PI; g.add(gl2);
    rbox(g, b - a, 0.08, 0.14, frameM, (a + b) / 2, 0, z, { r: 0.02 });
    const n = Math.max(1, Math.round((b - a) / 2.5));
    for (let k = 0; k <= n; k++) rbox(g, 0.07, h - 0.24, 0.12, frameM, a + (b - a) * k / n, 0.08, z, { r: 0.025 });
    rbox(g, b - a, 0.18, 0.12, frameM, (a + b) / 2, 2.35, z, { r: 0.02, cast: false }).scale.y = 0.35;
  }
  rbox(g, x1 - x0 + 0.2, 0.24, 0.3, bandM, (x0 + x1) / 2, h - 0.24, z, { r: 0.04 });
}

// Glass partition with profiles (height 2.6), along x or z, with an optional door.
function glassPartition(g, S, a, b, fixed, axis, door = null, h = 2.6) {
  const frameM = S.get("#475569", { rough: 0.35, metal: 0.3 });
  const glassM = S.get("#D7EEF9", { opacity: 0.2, rough: 0.03, metal: 0.05 });
  const segs = door ? [[a, door[0]], [door[1], b]] : [[a, b]];
  const put = (u, y, len, hh, m, thick = 0.06, opts = {}) => axis === "x"
    ? rbox(g, len, hh, thick, m, u, y, fixed, opts) : rbox(g, thick, hh, len, m, fixed, y, u, opts);
  for (const [s, e] of segs) {
    if (e - s < 0.05) continue;
    const len = e - s, mid = (s + e) / 2;
    const gl = new THREE.Mesh(planeGeo(len, h - 0.1), glassM);
    if (axis === "x") gl.position.set(mid, h / 2, fixed); else { gl.position.set(fixed, h / 2, mid); gl.rotation.y = Math.PI / 2; }
    g.add(gl);
    const gl2 = gl.clone(); gl2.rotation.y += Math.PI; g.add(gl2);
    put(mid, 0, len, 0.06, frameM, 0.08, { r: 0.015, cast: false });
    put(mid, h - 0.05, len, 0.05, frameM, 0.07, { r: 0.015 });
    put(mid, 1.05, len, 0.035, S.get("#FFFFFF", { opacity: 0.55 }), 0.065, { r: 0.01, cast: false });
    for (const u of [s, e]) put(u, 0, 0.05, h, frameM, 0.07, { r: 0.015 });
    const n = Math.max(1, Math.round(len / 1.8));
    for (let k = 1; k < n; k++) put(s + len * k / n, 0, 0.035, h, frameM, 0.05, { r: 0.012, cast: false });
  }
}

export function signTex(title, sub, accent, { w = 640, h = 150, dark = true } = {}) {
  return canvasTex(w, h, (ctx) => {
    ctx.fillStyle = dark ? "#0F172A" : "#FFFFFF"; roundRect(ctx, 0, 0, w, h, 28); ctx.fill();
    ctx.fillStyle = accent; roundRect(ctx, 18, 22, 14, h - 44, 7); ctx.fill();
    ctx.fillStyle = dark ? "#F8FAFC" : "#0F172A";
    fitText(ctx, title, w - 80, sub ? 58 : 66, 800); ctx.fillText(title, 52, sub ? 72 : 96);
    if (sub) { ctx.fillStyle = dark ? "#94A3B8" : "#64748B"; fitText(ctx, sub, w - 80, 34, 600); ctx.fillText(sub, 52, 120); }
  });
}
export function signPlane(g, S, tex, w, h, x, y, z, ry = 0) {
  const m = new THREE.Mesh(planeGeo(w, h), S.own(new THREE.MeshBasicMaterial({ map: tex, transparent: true, color: S.dim ? "#8A93A3" : "#FFFFFF" })));
  m.position.set(x, y, z); m.rotation.y = ry; g.add(m);
  return m;
}

// Own logo from the settings, otherwise the first letter of the company name.
const LOGO = UI.logo ? await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = "/api/logo"; }) : null;
function logoTex(w = 1024, h = 300, { bg = C.accent, fg = "#FFFFFF", sub = null } = {}) {
  return canvasTex(w, h, (ctx) => {
    if (bg) { const gr = ctx.createLinearGradient(0, 0, w, h); gr.addColorStop(0, ACCENT.light); gr.addColorStop(1, ACCENT.dark); ctx.fillStyle = gr; roundRect(ctx, 0, 0, w, h, h * 0.18); ctx.fill(); }
    const s = h * 0.56, x0 = h * 0.22, y0 = (h - s) / 2;
    ctx.fillStyle = fg; roundRect(ctx, x0, y0, s, s, s * 0.26); ctx.fill();
    if (LOGO) { const k = s * 0.78 / Math.max(LOGO.naturalWidth || 1, LOGO.naturalHeight || 1), iw = LOGO.naturalWidth * k, ih = LOGO.naturalHeight * k; ctx.drawImage(LOGO, x0 + (s - iw) / 2, y0 + (s - ih) / 2, iw, ih); }
    else { ctx.fillStyle = ACCENT.dark; ctx.font = `800 ${s * 0.74}px ${FONT}`; ctx.textAlign = "center"; ctx.fillText([...UI.company.trim()][0]?.toUpperCase() || "A", x0 + s / 2, y0 + s * 0.77); ctx.textAlign = "left"; }
    ctx.fillStyle = fg; const tx = x0 + s + h * 0.16;
    fitText(ctx, UI.company, w - tx - h * 0.15, h * 0.42, 800);
    ctx.fillText(UI.company, tx, sub ? h * 0.55 : h * 0.64);
    if (sub) { ctx.globalAlpha = 0.85; ctx.font = `600 ${h * 0.15}px ${FONT}`; ctx.fillText(sub, tx, h * 0.8); ctx.globalAlpha = 1; }
  });
}

// ------------------------------------------------------------------ floors
export function floorSurface(g, S, x0, x1, z0, z1, tex, color = "#FFFFFF", rep = 3, y = 0.004) {
  const w = x1 - x0, d = z1 - z0;
  const t = texRepeat(tex, w / rep, d / rep);
  const feel = tex.userData.feel, mat = new THREE.MeshStandardMaterial({ map: t, color: S.tone(color), roughness: feel?.rough ?? 0.72 });
  if (feel) {
    mat.bumpMap = t; mat.bumpScale = feel.relief;
    if (feel.dull) {
      const line = `float roughnessFactor = clamp(roughness + (0.45 - sampledDiffuseColor.g) * ${feel.dull.toFixed(2)}, 0.2, 1.0);`;
      mat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <roughnessmap_fragment>", line); };
      mat.customProgramCacheKey = () => "floor" + feel.dull;
    }
  }
  const m = new THREE.Mesh(planeGeo(w, d), S.own(mat));
  m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.receiveShadow = true;
  g.add(m);
  return m;
}
export function rug(g, S, x, z, w, d, col, round = false) {
  const m = round ? mesh(g, cylGeo(w / 2, w / 2, 0.02, 40), S.get(col, { rough: 1 }), x, 0.006, z, { cast: false })
    : rbox(g, w, 0.02, d, S.get(col, { rough: 1 }), x, 0.006, z, { r: 0.01, cast: false });
  if (round && d !== w) m.scale.z = d / w;
  return m;
}

function shell(g, S, idx, { door = null, terraceFrom = null, sideDoor = null } = {}) {
  // floor slab with a coloured edge
  rbox(g, W + 0.36, SLAB, D + 0.36, S.get("#F2ECE3", { rough: 0.8 }), 0, -SLAB, 0, { r: 0.06 });
  rbox(g, W + 0.4, 0.05, D + 0.4, S.get(C.accent, { rough: 0.5 }), 0, -SLAB * 0.55, 0, { r: 0.02, cast: false });
  const xR = terraceFrom ?? W / 2;
  const walls = {};
  // back facade (outside −z)
  const back = facade(S, xR + W / 2, windowsAlong(xR + W / 2));
  back.group.position.set(-W / 2, 0, -D / 2 + WT / 2); g.add(back.group);
  walls.back = { ...back, n: new THREE.Vector3(0, 0, -1), c: new THREE.Vector3((xR - W / 2) / 2, 1.6, -D / 2) };
  // left facade (outside −x): local x runs from front to back
  const left = facade(S, D - WT, windowsAlong(D - WT, 2.2, 1.0, 1.2));
  left.group.rotation.y = -Math.PI / 2; left.group.position.set(-W / 2 + WT / 2, 0, -D / 2 + WT / 2); g.add(left.group);
  walls.left = { ...left, n: new THREE.Vector3(-1, 0, 0), c: new THREE.Vector3(-W / 2, 1.6, 0) };
  if (sideDoor) {
    // right facade in two parts with an open passage to the garden
    const [da, db] = sideDoor;
    for (const [key, za, zb] of [["right", db, D / 2 - WT / 2], ["right2", -D / 2 + WT / 2, da]]) {
      const f = facade(S, zb - za, zb - za > 4 ? windowsAlong(zb - za, 2.2, 1.0, 1.0) : []);
      f.group.rotation.y = Math.PI / 2; f.group.position.set(W / 2 - WT / 2, 0, zb); g.add(f.group);
      walls[key] = { ...f, n: new THREE.Vector3(1, 0, 0), c: new THREE.Vector3(W / 2, 1.6, (za + zb) / 2) };
    }
    curtainWall(g, S, { door });
  } else if (terraceFrom == null) {
    const right = facade(S, D - WT, windowsAlong(D - WT, 2.2, 1.0, 1.2));
    right.group.rotation.y = Math.PI / 2; right.group.position.set(W / 2 - WT / 2, 0, D / 2 - WT / 2); g.add(right.group);
    walls.right = { ...right, n: new THREE.Vector3(1, 0, 0), c: new THREE.Vector3(W / 2, 1.6, 0) };
    curtainWall(g, S, { door });
  } else {
    // terrace: glass inner facade between War Room and terrace, railing around the terrace
    curtainWall(g, S, { x0: -W / 2, x1: terraceFrom });
    // the corridor opens onto the terrace: glass up to the corridor, then a free passage
    const zOpen = 2.5, len = zOpen + D / 2 - WT / 2;
    const sideGlass = facade(S, len, [[0.8, len - 0.5]]);
    sideGlass.group.rotation.y = Math.PI / 2; sideGlass.group.position.set(terraceFrom, 0, zOpen); g.add(sideGlass.group);
    rbox(g, WT, 0.24, D, S.get("#F4EEE6"), terraceFrom, WALL_H - 0.24, 0, { r: 0.04 });
    const balM = S.get("#D7EEF9", { opacity: 0.28, rough: 0.05 }), railM = S.get("#94A3B8", { metal: 0.6, rough: 0.3 });
    const rails = [[terraceFrom, W / 2, D / 2 - 0.08, "x"], [terraceFrom, W / 2, -D / 2 + 0.08, "x"], [-D / 2, D / 2, W / 2 - 0.08, "z"]];
    for (const [a, b, f, ax] of rails) {
      const len = b - a, mid = (a + b) / 2;
      const p = new THREE.Mesh(planeGeo(len, 1.0), balM);
      if (ax === "x") p.position.set(mid, 0.55, f); else { p.position.set(f, 0.55, mid); p.rotation.y = Math.PI / 2; }
      g.add(p); const p2 = p.clone(); p2.rotation.y += Math.PI; g.add(p2);
      if (ax === "x") rbox(g, len, 0.06, 0.1, railM, mid, 1.05, f, { r: 0.03 }); else rbox(g, 0.1, 0.06, len, railM, f, 1.05, mid, { r: 0.03 });
    }
  }
  return walls;
}

function liftCore(g, S, colliders, idx) {
  const x0 = -W / 2 + WT, x1 = -W / 2 + 2.3, z0 = 3.7, z1 = D / 2 - 0.15;
  rbox(g, x1 - x0, WALL_H, z1 - z0, S.get("#E7DED1", { rough: 0.8 }), (x0 + x1) / 2, 0, (z0 + z1) / 2, { r: 0.05 });
  const door = S.get("#B8C2CF", { metal: 0.7, rough: 0.25 });
  rbox(g, 0.06, 2.2, 0.5, door, x1 + 0.01, 0, (z0 + z1) / 2 - 0.27, { r: 0.01 });
  rbox(g, 0.06, 2.2, 0.5, door, x1 + 0.01, 0, (z0 + z1) / 2 + 0.27, { r: 0.01 });
  rbox(g, 0.05, 2.34, 1.18, S.get("#475569", { rough: 0.4 }), x1 + 0.005, 0, (z0 + z1) / 2, { r: 0.01, cast: false });
  const t = canvasTex(256, 96, (ctx) => { ctx.fillStyle = "#0F172A"; roundRect(ctx, 0, 0, 256, 96, 20); ctx.fill(); ctx.fillStyle = C.accent; ctx.font = `800 54px ${FONT}`; ctx.fillText(idx + "  ▲▼", 28, 68); });
  signPlane(g, S, t, 0.5, 0.19, x1 + 0.04, 2.55, (z0 + z1) / 2, Math.PI / 2);
  colliders.push([x0, x1 + 0.1, z0, z1]);
}

const deskPlate = (name, empty) => canvasTex(512, 110, (ctx) => { ctx.fillStyle = "#0F172A"; roundRect(ctx, 0, 0, 512, 110, 22); ctx.fill(); ctx.fillStyle = empty ? "#64748B" : "#14B8A6"; roundRect(ctx, 18, 22, 12, 66, 6); ctx.fill(); ctx.fillStyle = empty ? "#94A3B8" : "#fff"; ctx.font = `800 50px ${FONT}`; ctx.fillText(name, 50, 72); });

// Glass lift on the right: the route between project rooms and garden
export const LIFT = { x: 13.75, z: 5.75 };
function glassLift(g, S, colliders) {
  const { x, z } = LIFT, fr = S.get("#475569", { rough: 0.35, metal: 0.4 }), gl = S.get("#BFE3F5", { opacity: 0.24, rough: 0.04 });
  for (const sx of [-0.8, 0.8]) for (const sz of [-0.8, 0.8]) rbox(g, 0.08, WALL_H, 0.08, fr, x + sx, 0, z + sz, { r: 0.02 });
  rbox(g, 1.7, 0.05, 1.7, S.get("#94A3B8", { metal: 0.5, rough: 0.3 }), x, 0, z, { r: 0.02 });
  for (const ry of [0, 1]) for (const s of [-1, 1]) { if (s < 0) continue; // open towards the corridor and the slanted shaft
    const m = mesh(g, planeGeo(1.6, WALL_H - 0.1), gl, x + (ry ? s * 0.8 : 0), WALL_H / 2, z + (ry ? 0 : s * 0.8), { cast: false, ry: ry ? Math.PI / 2 : 0 }); void m; }
  rbox(g, 0.1, 0.28, 1.7, S.get(C.accent, { rough: 0.5 }), x - 0.8, 2.6, z, { r: 0.03 });
  colliders.push([x - 0.8, x + 0.9, z + 0.75, z + 0.85]);
}

// Opening in the floor where the stairs come up, with a railing around it
function stairWell(g, S) {
  const xb = STAIR.x0 - 3.8, xa = STAIR.x0, z = STAIR.zb, hw = STAIR.w / 2 + 0.08;
  rbox(g, xa - xb, 0.012, hw * 2, S.get("#1E293B", { rough: 1 }), (xa + xb) / 2, 0.008, z, { r: 0.004, cast: false });
  const post = S.get("#475569", { rough: 0.35, metal: 0.4 }), top = S.get(C.accent, { rough: 0.5 }), gl = S.get("#BFE3F5", { opacity: 0.22, rough: 0.04, side: THREE.DoubleSide });
  for (const s of [-1, 1]) { rbox(g, xa - xb, 0.06, 0.07, top, (xa + xb) / 2, 0.98, z + s * hw, { r: 0.02 }); mesh(g, planeGeo(xa - xb, 0.9), gl, (xa + xb) / 2, 0.5, z + s * hw, { cast: false }); for (const x of [xa, xb]) rbox(g, 0.06, 1, 0.06, post, x, 0, z + s * hw, { r: 0.02 }); }
  rbox(g, 0.07, 0.06, hw * 2, top, xb, 0.98, z, { r: 0.02 });
  mesh(g, planeGeo(hw * 2, 0.9), gl, xb, 0.5, z, { cast: false, ry: Math.PI / 2 });
}

// Project rooms, or music studios with studio = true: same sizes and routes, different furniture
function projectRooms(g, S0, floorIdx, list, startIdx, minDesks, out, colliders, n = 4, { studio = false, base = 0 } = {}) {
  const rw = W / 4;
  for (let k = 0; k < n; k++) {
    const room = list[k] || null;
    const ri = startIdx + k;
    const S = room && !room._dim ? S0 : S0.dimScope;
    const x0 = -W / 2 + k * rw, x1 = x0 + rw, cx = (x0 + x1) / 2;
    const accent = room ? ROOM_ACCENTS[(ri - base + (studio ? 2 : 0)) % ROOM_ACCENTS.length] : "#94A3B8";
    const rg = new THREE.Group(); g.add(rg);
    const z0 = -D / 2 + WT, z1 = CORR_Z;
    const fl = floorSurface(rg, S, x0 + (k === 0 ? WT : 0.03), x1 - (k === n - 1 ? WT : 0.03), z0, z1 - 0.03, textures().planks, studio ? "#6B4A3A" : "#FFFFFF", 2.4, 0.006);
    fl.userData.roomId = room?.id || null; fl.userData.pick = "room";
    rug(rg, S, cx - 0.2, -4.4, rw - 1.6, 2.4, new THREE.Color(accent).lerp(new THREE.Color(studio ? "#1E1B2E" : "#A8A49C"), 0.86).getStyle());
    if (k > 0) glassPartition(g, S0, -D / 2 + WT, CORR_Z, x0, "z");
    glassPartition(g, S0, x0 + (k === 0 ? WT : 0), x1 - (k === n - 1 ? WT : 0), CORR_Z, "x", [cx - 0.65, cx + 0.65]);
    if (k > 0) colliders.push([x0 - 0.06, x0 + 0.06, -D / 2, CORR_Z]);
    colliders.push([x0, cx - 0.65, CORR_Z - 0.06, CORR_Z + 0.06], [cx + 0.65, x1, CORR_Z - 0.06, CORR_Z + 0.06]);
    // desks (follow the number of agents in the room, min. 3, max. 4)
    const nd = Math.max(3, Math.min(4, minDesks));
    const desks = [];
    const span = rw - 1.4;
    for (let d = 0; d < nd; d++) {
      const dx = x0 + 0.7 + span * (d + 0.5) / nd;
      const dz = -5.35;
      const dw = Math.min(1.5, span / nd - 0.2);
      const res = desk(rg, S, dx, dz, 0, dw, 0.75, studio ? { gear: true, top: "#2B2438", front: "#15121F", glow: "#C4B5FD" } : { mug: d % 2 ? null : C.accent, papers: d % 2 === 1, plant: d === nd - 1 && nd < 4, seed: ri + d });
      if (studio) studioDesk(res.group, S, d, dw, accent);
      chair(rg, S, dx - 0.05, dz + 0.95, Math.PI, accent);
      desks.push({ seat: { x: dx - 0.05, z: dz + 0.95, rot: Math.PI }, monitor: res.screens[0] });
      colliders.push([dx - dw / 2, dx + dw / 2, dz - 0.4, dz + 0.4]);
    }
    if (!studio) bookshelf(rg, S, x0 + 0.32 + (k === 0 ? WT : 0), -2.5, Math.PI / 2, 1.5, 1.75, ri);
    colliders.push([x0, x0 + 0.55 + (k === 0 ? WT : 0), -3.3, -1.7]);
    const ax = x0 + 2.35;
    const gear = studio ? studioGear(rg, S, { x0: x0 + (k === 0 ? WT : 0), x1: x1 - (k === n - 1 ? WT : 0), z0, cx, ax, accent, front: CORR_Z, seed: ri }) : null;
    if (!studio) archiveTable(rg, S, ax, -1.45, 1.9, 0.9, ri);
    colliders.push([ax - 0.95, ax + 0.95, -1.9, -1.0]);
    const read = [{ x: ax - 0.45, z: -0.55, rot: Math.PI }, { x: ax + 0.5, z: -0.55, rot: Math.PI }, { x: ax + 1.25, z: -1.45, rot: -Math.PI / 2 }];
    const bx = x1 - 1.55;
    const board = qaBoard(rg, S, bx, -1.75, 0, accent);
    colliders.push([bx - 0.85, bx + 0.85, -2.0, -1.5]);
    const test = [{ x: bx - 0.35, z: -0.8, rot: Math.PI }, { x: bx + 0.45, z: -0.75, rot: Math.PI }, { x: bx - 1.05, z: -0.9, rot: Math.PI * 0.85 }];
    if (!studio) {
      plant(rg, S, x0 + 0.55 + (k === 0 ? WT : 0), CORR_Z - 0.5, 1.1, ri);
      tallPlant(rg, S, x1 - 0.5 - (k === n - 1 ? WT : 0), CORR_Z - 0.55, ri);
    }
    // sign above the door (corridor side)
    const name = room ? room.name : studio ? t("Free studio") : t("Free room");
    const sub = room ? (room._dim ? t("not in this recording") : studio ? t("Music studio") : room.branch ? `⎇ ${room.branch}` : "") : t("no project");
    signPlane(g, S0, signTex(trunc(name, 24), trunc(sub, 36), accent), 2.3, 0.54, cx, 2.18, CORR_Z + 0.05);
    // glowing edge around the room floor: only lit when there is real work going on
    const edgeM = S0.own(new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    for (const [ew, ed, ex, ez] of [[rw - 0.3, 0.1, cx, z1 - 0.18], [rw - 0.3, 0.1, cx, z0 + 0.1], [0.1, z1 - z0 - 0.3, x0 + 0.2, (z0 + z1) / 2], [0.1, z1 - z0 - 0.3, x1 - 0.2, (z0 + z1) / 2]]) {
      const e = new THREE.Mesh(planeGeo(ew, ed), edgeM); e.rotation.x = -Math.PI / 2; e.position.set(ex, 0.035, ez); rg.add(e);
    }
    const halo = glowSprite(accent, 8, 0); halo.scale.set(9, 5, 1); halo.position.set(cx, 1.0, -4.6); rg.add(halo);
    const ln = { xl: cx, zAisle: -3.25, zFront: CORR_Z - 0.85 };
    out.push({
      i: ri, room, studio: gear, floor: floorIdx, x0, x1, cx, z0, z1, accent, desks, read, test, board, lane: ln,
      door: { x: cx, z: CORR_Z + 0.75 }, inner: { x: cx, z: CORR_Z - 0.7 }, floorMesh: fl, group: rg, edgeM, halo, glow: 0,
      label: new THREE.Vector3(cx, 2.95, CORR_Z),
    });
  }
}

function corridorDecor(g, S, colliders, xT = W / 2) {
  for (const x of [-7.5, 0]) {
    if (x > xT - 1) continue;
    const b = new THREE.Group(); b.position.set(x, 0, D / 2 - 0.75); g.add(b);
    rbox(b, 1.6, 0.42, 0.45, S.get(C.woodL, { rough: 0.6 }), 0, 0, 0, { r: 0.05 });
    colliders.push([x - 0.8, x + 0.8, D / 2 - 1, D / 2]);
  }
  plant(g, S, -11.3, D / 2 - 0.6, 1.0, 3, "terra");
  if (xT > 10) plant(g, S, 9.6, D / 2 - 0.45, 0.8, 5, "terra");
}

export const LEAVE_BOARD = { x: -8.5, z: -0.6, ry: 0.42 };
function groundFloor(g, S, bots, out, colliders, dimBots, leaveTex) {
  const T = textures();
  const z0 = -D / 2 + WT, z1 = D / 2 - 0.08;
  // floors: reception (stone), coffee bar (wood), bot team (carpet)
  floorSurface(g, S, -W / 2 + WT, -6.5, z0, z1, T.tiles, "#FFFFFF", 1.6);
  floorSurface(g, S, -6.5, 0, z0, z1, T.planks, "#FFFFFF", 2.4);
  const SB = dimBots ? S.dimScope : S;
  const botFloor = floorSurface(g, SB, 0, W / 2 - WT, z0, z1, T.carpet, "#F3EEE6", 1.5);
  botFloor.userData.pick = "zone"; botFloor.userData.zone = "bots";
  // --- reception
  const logoWall = rbox(g, 5.6, 2.9, 0.16, S.get(C.accent, { rough: 0.6 }), -9.9, 0, -D / 2 + WT + 0.1, { r: 0.05 });
  signPlane(g, S, logoTex(1024, 300, { bg: null, sub: UI.company === "Agents Office" ? null : "Agents Office" }), 4.6, 1.35, -9.9, 1.75, -D / 2 + WT + 0.19);
  for (let i = 0; i < 3; i++) lamp(g, S, -11.6 + i * 1.7, WALL_H, -5.6, ACCENT.pale);
  const rd = new THREE.Group(); rd.position.set(-9.9, 0, -3.6); g.add(rd);
  rbox(rd, 3.6, 1.0, 0.9, S.get("#FFFFFF", { rough: 0.45 }), 0, 0, 0, { r: 0.12 });
  rbox(rd, 3.64, 0.62, 0.06, S.get(C.accent, { rough: 0.5 }), 0, 0.18, 0.44, { r: 0.03 });
  rbox(rd, 3.8, 0.06, 1.05, S.get(C.woodL, { rough: 0.5 }), 0, 1.0, 0, { r: 0.03 });
  signPlane(rd, S, logoTex(1024, 260, { bg: null }), 2.2, 0.56, 0, 0.5, 0.48);
  rbox(rd, 0.5, 0.34, 0.04, S.get("#1E293B"), 1.0, 1.06, -0.2, { r: 0.02 });
  plant(rd, S, -1.5, -0.1, 0.5, 2).position.y = 1.06;
  colliders.push([-11.8, -8.0, -4.1, -3.1]);
  // lounge
  rug(g, S, -12.2, 1.2, 4.2, 3.4, "#BDB4A6", true);
  sofa(g, S, -14.0, 1.1, Math.PI / 2, 2.6, C.accent);
  sofa(g, S, -12.1, -0.85, 0, 2.2, "#0F766E");
  const ct = new THREE.Group(); ct.position.set(-12.2, 0, 1.2); g.add(ct);
  mesh(ct, cylGeo(0.6, 0.6, 0.06, 32), S.get(C.woodL, { rough: 0.5 }), 0, 0.42, 0);
  cyl(ct, 0.08, 0.14, 0.42, S.get("#334155"), 0, 0, 0, { seg: 14 });
  rbox(ct, 0.36, 0.04, 0.26, S.get("#F8FAFC"), 0.1, 0.48, -0.05, { r: 0.01, ry: 0.4 });
  cyl(ct, 0.05, 0.045, 0.11, S.get(C.accent), -0.2, 0.48, 0.1, { seg: 12 });
  colliders.push([-14.6, -13.4, -0.3, 2.5], [-13.3, -10.9, -1.3, -0.4], [-12.8, -11.6, 0.6, 1.8]);
  // departure board: how many projects are on leave or on holiday (click opens the list)
  const lb = new THREE.Group(); lb.position.set(LEAVE_BOARD.x, 0, LEAVE_BOARD.z); lb.rotation.y = LEAVE_BOARD.ry; g.add(lb);
  for (const s of [-1, 1]) { cyl(lb, 0.04, 0.04, 0.8, S.get("#334155"), s * 1.2, 0, -0.04, { seg: 10 }); rbox(lb, 0.12, 0.05, 0.6, S.get("#334155"), s * 1.2, 0, -0.04, { r: 0.02 }); }
  rbox(lb, 3.2, 1.72, 0.12, S.get("#1E293B", { rough: 0.4 }), 0, 0.7, -0.07, { r: 0.05 });
  const face = signPlane(lb, S, leaveTex, 3.04, 1.56, 0, 1.56, 0.0);
  face.userData.pick = "leave";
  colliders.push([LEAVE_BOARD.x - 1.6, LEAVE_BOARD.x + 1.6, LEAVE_BOARD.z - 0.8, LEAVE_BOARD.z + 0.8]);
  tallPlant(g, S, -14.4, -2.6, 1); tallPlant(g, S, -7.2, -6.2, 4);
  plant(g, S, -7.3, 5.9, 1.2, 6, "terra");
  // --- coffee bar
  const cb = new THREE.Group(); cb.position.set(-3.25, 0, -D / 2 + WT + 0.45); g.add(cb);
  rbox(cb, 5.4, 1.0, 0.75, S.get("#FFFFFF", { rough: 0.5 }), 0, 0, 0, { r: 0.06 });
  rbox(cb, 5.5, 0.07, 0.85, S.get(C.wood, { rough: 0.45 }), 0, 1.0, 0.04, { r: 0.03 });
  rbox(cb, 5.4, 0.18, 0.06, S.get(C.accent), 0, 0.08, 0.36, { r: 0.02, cast: false });
  // espresso machine
  const em = new THREE.Group(); em.position.set(-1.2, 1.07, -0.05); cb.add(em);
  rbox(em, 0.9, 0.55, 0.5, S.get("#CBD5E1", { metal: 0.75, rough: 0.22 }), 0, 0, 0, { r: 0.08 });
  rbox(em, 0.92, 0.08, 0.52, S.get(C.accent, { rough: 0.4 }), 0, 0.55, 0, { r: 0.04 });
  for (const gx of [-0.22, 0.22]) { cyl(em, 0.06, 0.05, 0.1, S.get("#334155", { metal: 0.5 }), gx, 0.18, 0.27, { seg: 12 }); cyl(em, 0.04, 0.035, 0.07, S.get("#FFFFFF"), gx, 0.0, 0.3, { seg: 12 }); }
  for (let i = 0; i < 4; i++) cyl(em, 0.04, 0.035, 0.07, S.get(i % 2 ? "#FFFFFF" : C.accent), -0.3 + i * 0.2, 0.63, 0, { seg: 12 });
  const steam = [];
  for (let i = 0; i < 3; i++) { const s = sphere(em, 0.05, S.get("#FFFFFF", { opacity: 0.35 }), -0.22 + (i % 2) * 0.44, 0.15, 0.32, { cast: false, ws: 10, hs: 8 }); steam.push(s); }
  // grinder + menu
  const gr = new THREE.Group(); gr.position.set(0.1, 1.07, -0.1); cb.add(gr);
  rbox(gr, 0.26, 0.4, 0.3, S.get("#1E293B", { rough: 0.35 }), 0, 0, 0, { r: 0.05 });
  mesh(gr, cylGeo(0.12, 0.06, 0.22, 16), S.get("#F8FAFC", { opacity: 0.6, rough: 0.1 }), 0, 0.51, 0);
  for (let i = 0; i < 6; i++) cyl(cb, 0.045, 0.04, 0.09, S.get(i % 3 === 0 ? C.accent : "#FFFFFF", { rough: 0.4 }), 0.9 + i * 0.16, 1.07, 0.05, { seg: 12 });
  const menu = canvasTex(512, 300, (ctx) => {
    ctx.fillStyle = "#1E293B"; roundRect(ctx, 0, 0, 512, 300, 26); ctx.fill();
    ctx.fillStyle = C.accent; ctx.font = `800 54px ${FONT}`; ctx.fillText(t("Coffee bar"), 34, 74);
    ctx.fillStyle = "#E2E8F0"; ctx.font = `600 32px ${FONT}`;
    ["Espresso", "Cappuccino", "Flat white", t("Fresh mint tea")].forEach((s, i) => ctx.fillText(s, 34, 130 + i * 42));
    ctx.fillStyle = "#94A3B8"; ctx.font = `600 26px ${FONT}`; ctx.fillText(t("take a break ☕"), 300, 270);
  });
  signPlane(g, S, menu, 2.0, 1.17, -3.25, 2.1, -D / 2 + WT + 0.02);
  for (let i = 0; i < 3; i++) lamp(g, S, -5.0 + i * 1.75, WALL_H, -5.3, "#FDE68A");
  BAR_STOOLS.forEach(([x, z], i) => stool(g, S, x, z, i % 2 ? "#2B2F33" : "#9A5B36"));
  colliders.push([-6.0, -0.5, -D / 2, -5.9]);
  for (const [tx, tz] of HIGH_TABLES) {
    const ht = new THREE.Group(); ht.position.set(tx, 0, tz); g.add(ht);
    cyl(ht, 0.22, 0.26, 0.04, S.get("#334155"), 0, 0, 0);
    cyl(ht, 0.035, 0.035, 1.02, S.get("#94A3B8", { metal: 0.6, rough: 0.3 }), 0, 0.03, 0, { seg: 10 });
    mesh(ht, cylGeo(0.42, 0.42, 0.05, 28), S.get(C.woodL, { rough: 0.45 }), 0, 1.07, 0);
    cyl(ht, 0.04, 0.035, 0.09, S.get(C.accent), 0.12, 1.12, 0.05, { seg: 12 });
    stoolsAround([tx, tz], 0.85, 0.4).forEach((s, i) => stool(g, S, s.x, s.z, i % 2 ? "#9A5B36" : "#2B2F33"));
    colliders.push([tx - 0.5, tx + 0.5, tz - 0.5, tz + 0.5]);
  }
  // canteen table with benches
  { const { x, z, len, seats, off } = LONG_TABLE;
    rug(g, S, x, z, len + 1.2, 2.6, "#B9B1A4");
    rbox(g, len, 0.07, 0.85, S.get(C.woodL, { rough: 0.5 }), x, 0.72, z, { r: 0.03 });
    for (const s of [-1, 1]) {
      rbox(g, 0.1, 0.72, 0.6, S.get("#334155", { rough: 0.4 }), x + s * (len / 2 - 0.3), 0, z, { r: 0.03 });
      rbox(g, len, 0.07, 0.38, S.get(C.wood, { rough: 0.6 }), x, 0.38, z + s * off, { r: 0.03 });
      for (const k of [-1, 1]) rbox(g, 0.08, 0.38, 0.3, S.get("#334155", { rough: 0.4 }), x + k * (len / 2 - 0.3), 0, z + s * off, { r: 0.02 });
      seats.forEach((sx, i) => { cyl(g, 0.16, 0.13, 0.025, S.get("#FFFFFF", { rough: 0.3 }), sx, 0.79, z + s * 0.24, { seg: 20, cast: false }); sphere(g, 0.065, S.get(["#84CC16", "#F59E0B", "#EF4444"][(i + (s > 0 ? 1 : 0)) % 3], { rough: 0.7 }), sx, 0.84, z + s * 0.24, { ws: 12, hs: 8, cast: false }).scale.y = 0.6; });
    }
    lamp(g, S, x - 0.8, WALL_H, z, "#FDE68A"); lamp(g, S, x + 0.8, WALL_H, z, "#FDE68A");
    colliders.push([x - len / 2, x + len / 2, z - 1, z + 1]); }
  plant(g, S, -0.6, -1.2, 1.2, 8, "terra");
  // low planter separating coffee bar and bot team
  rbox(g, 0.5, 0.5, 3.0, S.get("#4A4D50", { rough: 0.7 }), -0.05, 0, -2.0, { r: 0.02 });
  for (let i = 0; i < 4; i++) shrubs(g, S, -0.05, 0.44, -3.05 + i * 0.7, 0.62, 0.44, 0.46, i + 1);
  colliders.push([-0.3, 0.2, -3.5, -0.5]);
  // --- bot team
  // With bots switched on, Muse, Dots and Grok Bot always have a desk; it stays empty until they report
  const own = bots.some((b) => b.place !== "cloud"), here = (n) => bots.some((b) => b.name === n);
  const specs = bots.filter((b) => b.role !== "director").concat(own ? [] : ["Muse", "Dots"].filter((n) => !here(n)).map((name) => ({ id: "empty-" + name, name, role: "specialist", empty: true })));
  const director = bots.find((b) => b.role === "director");
  const cols = Math.max(4, Math.min(7, Math.ceil(specs.length / 3)));
  const rows = Math.max(1, Math.min(4, Math.ceil(specs.length / cols)));
  const bx0 = 0.9, bx1 = W / 2 - WT - 0.5, colW = (bx1 - bx0) / cols;
  const rowZ = [-5.55, -3.15, -0.75, 1.65].slice(0, rows);
  const slots = [];
  specs.forEach((b, i) => {
    if (i >= cols * rows) return;
    const c = i % cols, r = Math.floor(i / cols);
    const dx = bx0 + colW * (c + 0.5), dz = rowZ[r];
    const hue = botHue(b);
    const res = desk(g, SB, dx, dz, 0, Math.min(1.6, colW - 0.35), 0.72, { glow: "#5EEAD4", seed: i, mug: i % 3 === 0 ? hue : null });
    chair(g, SB, dx - 0.05, dz + 0.9, Math.PI, hue);
    if (cols <= 4) signPlane(g, SB, deskPlate(b.name, b.empty), 1.2, 0.26, dx, 0.46, dz + 0.385, 0);
    if (!b.empty) slots.push({ bot: b, seat: { x: dx - 0.05, z: dz + 0.9, rot: Math.PI }, monitor: res.screens[0] });
    colliders.push([dx - colW / 2 + 0.2, dx + colW / 2 - 0.2, dz - 0.4, dz + 0.4]);
  });
  let dirSlot = null;
  {
    const dx = 7.6, dz = 4.4;
    const res = desk(g, SB, dx, dz, Math.PI, 2.5, 0.95, { director: true, dual: true, glow: C.accentL, mug: C.accent });
    chair(g, SB, dx, dz - 0.95, 0, C.accent);
    rug(g, SB, dx, dz - 0.4, 4.4, 2.6, "#B5A48F");
    const plate = canvasTex(512, 110, (ctx) => { ctx.fillStyle = "#0F172A"; roundRect(ctx, 0, 0, 512, 110, 22); ctx.fill(); ctx.fillStyle = C.accent; roundRect(ctx, 18, 22, 12, 66, 6); ctx.fill(); ctx.fillStyle = "#fff"; ctx.font = `800 46px ${FONT}`; ctx.fillText("Grok Bot", 48, 72); });
    signPlane(g, SB, plate, 1.5, 0.32, dx, 0.42, dz + 0.5, 0);
    if (director) dirSlot = { bot: director, seat: { x: dx, z: dz - 0.95, rot: 0 }, monitor: res.screens[0], monitors: res.screens };
    colliders.push([dx - 1.3, dx + 1.3, dz - 0.5, dz + 0.5]);
  }
  const tag = signTex(t("Bot team"), dimBots ? t("not in this recording") : bots.length ? tn(bots.length, "{n} bot", "{n} bots") : t("empty: bots are optional"), "#14B8A6");
  signPlane(g, S, tag, 2.9, 0.68, 7.5, 2.55, -D / 2 + WT + 0.02);
  tallPlant(g, SB, 2.4, 6.3, 2); tallPlant(g, SB, 1.0, 6.0, 7);
  // zones
  const zones = [
    { key: "reception", name: t("Reception"), x0: -W / 2, x1: -6.5, label: new THREE.Vector3(-9.9, 3.05, -D / 2 + 0.6) },
    { key: "coffee", name: t("Canteen"), x0: -6.5, x1: 0, label: new THREE.Vector3(-3.25, 3.05, -D / 2 + 0.6) },
    { key: "bots", name: t("Bot team"), x0: 0, x1: W / 2, label: new THREE.Vector3(7.5, 3.05, -D / 2 + 0.6) },
  ];
  out.ground = { slots, dirSlot, steam, zones };
}

function warRoomFloor(g, S, out, colliders, warTex) {
  const T = textures();
  const xT = 4.5;   // the terrace starts here
  floorSurface(g, S, -W / 2 + WT, xT, -D / 2 + WT, D / 2 - 0.08, T.planks, "#FFFFFF", 2.4);
  // War Room: glass room with an oval table and a big screen
  const x0 = -W / 2 + 2.6, x1 = xT - 0.2;
  glassPartition(g, S, -D / 2 + WT, CORR_Z, x0, "z");
  glassPartition(g, S, x0, x1, CORR_Z, "x", [(x0 + x1) / 2 - 0.7, (x0 + x1) / 2 + 0.7]);
  colliders.push([x0 - 0.06, x0 + 0.06, -D / 2, CORR_Z], [x0, (x0 + x1) / 2 - 0.7, CORR_Z - 0.06, CORR_Z + 0.06], [(x0 + x1) / 2 + 0.7, x1, CORR_Z - 0.06, CORR_Z + 0.06]);
  const cx = (x0 + x1) / 2;
  rug(g, S, cx, -2.8, 9.0, 5.6, "#A9A7AE", true);
  const tbl = new THREE.Group(); tbl.position.set(cx, 0, -2.9); g.add(tbl);
  const top = mesh(tbl, cylGeo(1, 1, 0.07, 48), S.get(C.woodL, { rough: 0.45 }), 0, 0.74, 0); top.scale.set(3.1, 1, 1.15);
  const base = cyl(tbl, 0.5, 0.6, 0.72, S.get("#334155", { rough: 0.4 }), 0, 0, 0, { seg: 24 }); base.scale.set(3.4, 1, 0.8);
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2;
    const px = Math.cos(a) * 3.75, pz = Math.sin(a) * 1.75;
    chair(g, S, cx + px, -2.9 + pz, -a - Math.PI / 2 + Math.PI, i % 2 ? C.accent : "#334155");
  }
  colliders.push([cx - 3.4, cx + 3.4, -4.2, -1.6]);
  const scr = new THREE.Mesh(planeGeo(5.2, 1.9), S.own(new THREE.MeshBasicMaterial({ map: warTex, color: S.dim ? "#888" : "#FFFFFF" })));
  rbox(g, 5.5, 2.15, 0.1, S.get("#1E293B", { rough: 0.3 }), cx, 0.85, -D / 2 + WT + 0.06, { r: 0.04 });
  scr.position.set(cx, 1.925, -D / 2 + WT + 0.115); g.add(scr);
  const sg = glowSprite("#60A5FA", 6, 0.25); sg.position.set(cx, 1.9, -D / 2 + 0.8); g.add(sg);
  tallPlant(g, S, x0 + 0.6, -6.1, 3); tallPlant(g, S, x1 - 0.6, -6.1, 6);
  signPlane(g, S, signTex("War Room", t("direction · overview · decisions"), C.accent), 2.3, 0.54, cx, 2.18, CORR_Z + 0.05);
  // lounge in the corridor
  sofa(g, S, -4.8, 5.6, Math.PI, 2.4, "#0F766E");
  plant(g, S, -7.0, 6.2, 1.1, 2, "terra");
  colliders.push([-6.0, -3.6, 5.1, 6.1]);
  terrace(g, S, out, colliders, xT);
  out.war = { screen: scr, label: new THREE.Vector3(cx, 2.95, CORR_Z) };
}

// Roof terrace: loungers, tables under a parasol, planters and string lights. Runs from xT to the right facade.
function terrace(g, S, out, colliders, xT) {
  const deck = floorSurface(g, S, xT, W / 2, -D / 2, D / 2, textures().deck, "#FFFFFF", 2.0);
  deck.userData.pick = "zone"; deck.userData.zone = "terrace";
  for (const [x, z] of LOUNGERS) { lounger(g, S, x, z); colliders.push([x - 0.45, x + 0.45, z - 1, z + 1]); }
  TERRACE_TABLES.forEach(([x, z], i) => {
    parasol(g, S, x, z, "#E3DACA");
    mesh(g, cylGeo(0.55, 0.55, 0.05, 28), S.get("#FFFFFF"), x, 0.72, z);
    for (const s of stoolsAround([x, z], 0.95)) { stool(g, S, s.x, s.z, "#F8FAFC").scale.set(1, 0.65, 1); cyl(g, 0.04, 0.034, 0.09, S.get(i ? "#5EEAD4" : C.accentL), x + (s.x - x) * 0.38, 0.75, z + (s.z - z) * 0.38, { seg: 12 }); }
    colliders.push([x - 0.6, x + 0.6, z - 0.6, z + 0.6]);
  });
  for (let x = xT + 1.2, i = 0; x < W / 2 - 0.6; x += 2, i++) {
    rbox(g, 1.2, 0.5, 0.5, S.get("#4A4D50", { rough: 0.7 }), x, 0, D / 2 - 0.5, { r: 0.02 });
    shrubs(g, S, x, 0.42, D / 2 - 0.5, 1.12, 0.46, 0.42, i);
  }
  if (xT < 2) { sofa(g, S, 3.4, -5.6, 0, 2.6, "#0F766E"); rug(g, S, 3.4, -4.2, 4.2, 2.6, "#D9CBB8"); rbox(g, 1.2, 0.34, 0.7, S.get(C.woodL, { rough: 0.5 }), 3.4, 0, -3.9, { r: 0.05 }); colliders.push([2, 4.8, -6.2, -5]); }
  tallPlant(g, S, xT + 0.6, -6.2, 3); tallPlant(g, S, W / 2 - 0.7, -6.2, 5);
  stringLights(g, S, xT + 0.3, W / 2 - 0.3, 2.9);
  out.terraceLabel = new THREE.Vector3((xT + W / 2) / 2, 2.4, -1);
}

export function lounger(g, S, x, z) {
  const l = new THREE.Group(); l.position.set(x, 0, z); g.add(l);
  const teak = S.get("#8A6242", { rough: 0.7 }), cloth = S.get("#DDD5C6", { rough: 0.95 });
  for (const sx of [-1, 1]) rbox(l, 0.05, 0.07, 1.9, teak, sx * 0.34, 0.22, 0, { r: 0.012 });
  for (let i = 0; i < 9; i++) rbox(l, 0.66, 0.02, 0.09, teak, 0, 0.27, -0.2 + i * 0.13, { r: 0.004 });
  for (const sx of [-0.33, 0.33]) for (const sz of [-0.8, 0.8]) rbox(l, 0.05, 0.24, 0.05, teak, sx, 0, sz, { r: 0.008 });
  rbox(l, 0.64, 0.09, 1.2, cloth, 0, 0.3, 0.3, { r: 0.04 });
  const back = rbox(l, 0.64, 0.09, 0.74, cloth, 0, 0.3, -0.62, { r: 0.04 }); back.rotation.x = 0.7; back.position.y += 0.18;
  const roll = mesh(l, cylGeo(0.07, 0.07, 0.5, 14), S.get(C.accentD, { rough: 0.95 }), 0, 0.75, -0.8); roll.rotation.z = Math.PI / 2;
}
export function parasol(g, S, x, z, col) {
  const p = new THREE.Group(); p.position.set(x, 0, z); g.add(p);
  cyl(p, 0.25, 0.3, 0.08, S.get("#334155"), 0, 0, 0);
  cyl(p, 0.03, 0.03, 2.35, S.get("#E2E8F0", { metal: 0.5, rough: 0.3 }), 0, 0.05, 0, { seg: 8 });
  const can = mesh(p, cylGeo(0.05, 1.35, 0.42, 8), S.get(col, { rough: 0.8 }), 0, 2.2, 0);
  can.rotation.y = 0.2;
  sphere(p, 0.05, S.get("#E2E8F0"), 0, 2.64, 0);
}
function stringLights(g, S, xa, xb, y) {
  const bulbM = S.dim ? S.get("#94A3B8") : S.get("#FDE68A", { emissive: "#FDE68A", ei: 1.8, rough: 1 });
  for (const z of [-3.0, 0.5, 4.0]) {
    const n = 16;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = xa + (xb - xa) * t, sag = Math.sin(t * Math.PI) * 0.35;
      sphere(g, 0.045, bulbM, x, y - sag, z, { cast: false, ws: 8, hs: 6 });
    }
  }
}

function roofTop(g, S) {
  rbox(g, W + 0.5, 0.4, D + 0.5, S.get("#F2ECE3", { rough: 0.8 }), 0, -0.4, 0, { r: 0.08 });
  rbox(g, W + 0.54, 0.06, D + 0.54, S.get(C.accent, { rough: 0.5 }), 0, -0.25, 0, { r: 0.02, cast: false });
  floorSurface(g, S, -W / 2 + 0.3, W / 2 - 0.3, -D / 2 + 0.3, D / 2 - 0.3, textures().tiles, "#E9E4DC", 1.8, 0.002);
  const deck = floorSurface(g, S, -3, W / 2 - 1.2, -D / 2 + 1.2, D / 2 - 1.2, textures().deck, "#FFFFFF", 2.0, 0.01);
  deck.receiveShadow = true;
  // parapet
  const pm = S.get("#F4EEE6", { rough: 0.8 });
  rbox(g, W + 0.5, 0.75, 0.25, pm, 0, 0, D / 2 + 0.12, { r: 0.08 });
  rbox(g, W + 0.5, 0.75, 0.25, pm, 0, 0, -D / 2 - 0.12, { r: 0.08 });
  rbox(g, 0.25, 0.75, D + 0.5, pm, -W / 2 - 0.12, 0, 0, { r: 0.08 });
  rbox(g, 0.25, 0.75, D + 0.5, pm, W / 2 + 0.12, 0, 0, { r: 0.08 });
  // installations
  for (const [x, z] of [[-11, -4], [-8, -4]]) { rbox(g, 2.0, 1.1, 1.6, S.get("#CBD5E1", { metal: 0.4, rough: 0.4 }), x, 0, z, { r: 0.1 }); cyl(g, 0.5, 0.5, 0.08, S.get("#475569"), x, 1.1, z, { seg: 24 }); }
  rbox(g, 2.4, 2.4, 2.2, S.get("#E7DED1", { rough: 0.8 }), -W / 2 + 1.4, 0, 5.2, { r: 0.1 });
  // terrace furniture
  lounger(g, S, 2.0, -3.6); lounger(g, S, 4.0, -3.6); lounger(g, S, 6.0, -3.6);
  parasol(g, S, 8.6, 0.6, "#E3DACA"); parasol(g, S, 12.0, -2.5, "#E3DACA");
  sofa(g, S, 11.8, 3.6, Math.PI, 2.6, "#F8FAFC");
  for (let i = 0; i < 6; i++) plant(g, S, -2.4 + i * 3.2, D / 2 - 0.65, 1.15, i, "terra");
  stringLights(g, S, -2.6, W / 2 - 1.4, 2.7);
  // the logo sign: a light box on the roof
  const sign = new THREE.Group(); sign.position.set(-5.5, 0, D / 2 - 1.4); g.add(sign);
  for (const sx of [-2.6, 2.6]) rbox(sign, 0.12, 1.4, 0.12, S.get("#334155", { metal: 0.5 }), sx, 0, -0.15, { r: 0.04 });
  rbox(sign, 6.6, 1.75, 0.3, S.get(C.accentD, { rough: 0.45 }), 0, 1.2, 0, { r: 0.18 });
  const lm = S.own(new THREE.MeshBasicMaterial({ map: logoTex(1024, 270), toneMapped: false }));
  const face = new THREE.Mesh(planeGeo(6.4, 1.6), lm); face.position.set(0, 2.075, 0.156); sign.add(face);
  const back = new THREE.Mesh(planeGeo(6.4, 1.6), lm); back.position.set(0, 2.075, -0.156); back.rotation.y = Math.PI; sign.add(back);
  const halo = glowSprite(C.accent, 9, 0.45); halo.position.set(0, 2.1, 0.6); halo.scale.set(10, 3.6, 1); sign.add(halo);
  return { sign };
}

// ------------------------------------------------------------------ outside (model base)
function grounds(g, S) {
  const BW = 82, BD = 50, OX = 8;
  rbox(g, BW, 1.05, BD, S.get("#1E293B", { rough: 0.9 }), OX, -1.5, 2, { r: 0.4, receive: false, cast: false });
  rbox(g, BW + 0.02, 0.06, BD + 0.02, S.get(C.orange, { rough: 0.5 }), OX, -0.55, 2, { r: 0.03, cast: false });
  const top = rbox(g, BW - 0.4, 0.25, BD - 0.4, S.get("#E9E3D8", { rough: 0.95 }), OX, -0.55, 2, { r: 0.15 });
  top.castShadow = false;
  floorSurface(g, S, OX - BW / 2 + 0.4, OX + BW / 2 - 0.4, 2 - BD / 2 + 0.4, 2 + BD / 2 - 0.4, textures().paving, "#FFFFFF", 3, -0.296);
  // lawns with a kerb
  const kerb = S.get("#F2ECE1", { rough: 0.9 });
  for (const [x, z, w, d] of [[-22, -9, 18, 22], [30, -16, 34, 10], [-21, 17, 20, 12], [21, 17, 22, 10], [41, 17, 14, 10], [0, -18, 26, 8], [43.5, -1, 9, 22]]) { rbox(g, w + 0.24, 0.07, d + 0.24, kerb, x, -0.3, z, { r: 0.03, cast: false }); floorSurface(g, S, x - w / 2, x + w / 2, z - d / 2, z + d / 2, textures().lawn, "#FFFFFF", 5, -0.225); }
  outdoors(g, S);
  // path to the entrance + street
  rbox(g, 5.4, 0.04, 10, S.get("#F6F1E9", { rough: 0.9 }), -9.8, -0.3, 12, { r: 0.2, cast: false });
  rbox(g, BW - 1.4, 0.04, 5, S.get("#4A4D51", { rough: 0.95 }), OX, -0.315, 23.5, { r: 0.02, cast: false });
  floorSurface(g, S, OX - (BW - 1.4) / 2, OX + (BW - 1.4) / 2, 21, 26, textures().asphalt, "#FFFFFF", 4, -0.272);
  for (let i = 0; i < 13; i++) rbox(g, 2.2, 0.01, 0.14, S.get("#DAD9D4", { rough: 0.9 }), -29 + i * 5.8, -0.275, 23.5, { r: 0.05, cast: false });
  // trees
  const trees = [[-24, -12], [-19, -4], [-26, 2], [24, -15], [32, -17], [41, -14], [44, -4], [43, 5], [-18, 14], [-25, 17], [41, 15], [45, 18], [-6, -19], [7, -19], [16, -18]];
  trees.forEach(([x, z], i) => tree(g, S, x, z, 0.85 + (i % 3) * 0.2, i));
  // benches + lamp posts along the path
  for (const z of [10, 15]) { lampPost(g, S, -13.4, z); lampPost(g, S, -6.2, z); }
  for (const x of [-3, 3, 9]) { const b = new THREE.Group(); b.position.set(x, -0.3, 9.6); g.add(b); rbox(b, 1.6, 0.1, 0.5, S.get(C.wood), 0, 0.42, 0, { r: 0.04 }); rbox(b, 1.6, 0.4, 0.08, S.get(C.wood), 0, 0.5, -0.24, { r: 0.03 }); for (const sx of [-0.65, 0.65]) rbox(b, 0.08, 0.42, 0.45, S.get("#334155"), sx, 0, 0, { r: 0.02 }); }
  // steps to the entrance
  rbox(g, 4.6, 0.15, 1.2, S.get("#F2ECE3"), -9.8, -0.3, D / 2 + 0.75, { r: 0.04 });
  rbox(g, 4.6, 0.15, 0.6, S.get("#F2ECE3"), -9.8, -0.15, D / 2 + 0.45, { r: 0.04 });
}
// Street life: flower beds, hedges, parked cars and a bike rack. Decoration only.
function outdoors(g, S) {
  const petals = ["#7D6BB0", "#8F7CC0", "#E9E4F0"].map((c) => S.get(c, { rough: 0.8 }));
  for (const [x, z, n] of [[-15.5, 8.2, 9], [-4.2, 8.2, 9], [11, 13.2, 14], [-14.4, 12, 7]]) {
    rbox(g, n * 0.42 + 0.4, 0.22, 1.0, S.get("#5A5148", { rough: 1 }), x, -0.3, z, { r: 0.06 });
    shrubs(g, S, x, -0.1, z, n * 0.42, 0.42, 0.9, n);
    for (let i = 0; i < n * 5; i++) { const fx = x + (i / (n * 5) - 0.5) * n * 0.42, fz = z + Math.sin(i * 2.4) * 0.34, h = 0.36 + (i * 7 % 5) * 0.04; mesh(g, cylGeo(0.012, 0.03, 0.2, 5), petals[i % 3], fx, h, fz, { cast: false }).rotation.set(Math.sin(i * 1.7) * 0.25, 0, Math.cos(i * 2.9) * 0.25); }
  }
  for (const [x, z, w, d] of [[-13.2, 18.5, 0.7, 4.5], [-6.4, 18.5, 0.7, 4.5], [0, -12.9, 26, 0.7], [-22, 2.6, 16, 0.7]]) hedge(g, S, x, -0.3, z, w, 0.8, d);
  g.add(buildCars([{ x: -20, z: 22.1, rot: Math.PI, col: C.accentD }, { x: 3.4, z: 22.1, rot: Math.PI, col: "#E9EDF1", high: true }, { x: 10.6, z: 22.1, rot: Math.PI, col: "#0E5A52" }, { x: 33, z: 24.9, col: "#2A3038" }].map((c) => ({ ...c, y: -0.27 }))));
  // bike rack
  const steel = S.get("#64748B", { metal: 0.6, rough: 0.35 });
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Group(); b.position.set(-1.5 + i * 0.8, -0.3, 13.6); b.rotation.y = Math.PI / 2; g.add(b);
    const fm = S.get(["#F97316", "#0EA5E9", "#0F172A", "#0F766E"][i], { rough: 0.35, metal: 0.2 });
    for (const sx of [-0.55, 0.55]) mesh(b, new THREE.TorusGeometry(0.34, 0.035, 8, 26), S.get("#111827", { rough: 0.8 }), sx, 0.37, 0);
    const bar = (x, y, len, a) => { const p = cyl(b, 0.028, 0.028, len, fm, x, 0, 0, { seg: 8 }); p.position.y = y; p.rotation.z = a; };
    bar(-0.05, 0.62, 0.62, -0.5); bar(0.12, 0.84, 0.72, 1.45); bar(-0.33, 0.6, 0.55, 0.7); bar(0.5, 0.68, 0.62, 0.16);
    rbox(b, 0.26, 0.06, 0.13, S.get("#1E293B"), -0.24, 0.93, 0, { r: 0.03 }); rbox(b, 0.05, 0.05, 0.5, steel, 0.42, 1.02, 0, { r: 0.02 });
  }
  rbox(g, 3.6, 0.06, 0.06, steel, -0.3, 0.1, 13.05, { r: 0.02 });
}
function lampPost(g, S, x, z) {
  cyl(g, 0.06, 0.08, 3.2, S.get("#334155", { metal: 0.4 }), x, -0.3, z, { seg: 10 });
  sphere(g, 0.2, S.dim ? S.get("#94A3B8") : S.get("#FEF3C7", { emissive: "#FDE68A", ei: 1.4, rough: 1 }), x, 3.05, z, { cast: false });
}

function canopy(g, S) {
  const cz = D / 2 + 1.55, cx = -9.8;
  rbox(g, 5.8, 0.26, 3.2, S.get("#F8FAFC", { rough: 0.6 }), cx, 2.95, cz, { r: 0.1 });
  rbox(g, 5.84, 0.18, 0.06, S.get(C.accent), cx, 3.0, cz + 1.6, { r: 0.02 });
  for (const sx of [-2.6, 2.6]) rbox(g, 0.14, 2.95, 0.14, S.get("#334155", { metal: 0.5, rough: 0.35 }), cx + sx, 0, cz + 1.35, { r: 0.05 });
  signPlane(g, S, logoTex(1024, 220, { bg: null }), 3.0, 0.64, cx, 3.62, cz + 1.0);
  for (let i = 0; i < 4; i++) { const b = sphere(g, 0.07, S.get("#FEF3C7", { emissive: "#FDE68A", ei: 2, rough: 1 }), cx - 1.8 + i * 1.2, 2.92, cz + 0.2, { cast: false }); b.scale.y = 0.5; }
  // glass sliding doors
  const dm = S.get("#CBEAF8", { opacity: 0.3, rough: 0.04 });
  for (const dx of [-0.62, 0.62]) { const p = new THREE.Mesh(planeGeo(1.2, 2.5), dm); p.position.set(cx + dx * 1.6, 1.25, D / 2 + 0.04); g.add(p); }
  rbox(g, 2.6, 0.02, 1.4, S.get("#475569", { rough: 1 }), cx, 0, D / 2 - 0.9, { r: 0.01, cast: false });
}

// ------------------------------------------------------------------ main assembly
// Which floors are needed? Four rooms per floor, always with the roof terrace at the top.
// Music studios get floors of their own above the offices; when the top row is full, the War Room goes on top.
export function floorPlan(offices, studios) {
  const plan = [{ key: "ground", kind: "ground" }], full = (list) => list.concat(Array((4 - list.length % 4) % 4).fill(null));
  const stack = (list, studio, base, last) => {
    for (let i = 0; i < list.length; i += 4) {
      const part = list.slice(i, i + 4), mixed = last && part.length < 4;
      plan.push({ key: (studio ? "studio-" : "office-") + i / 4, kind: mixed ? "mixed" : "projects", studio, list: part, start: base + i, base, xT: mixed ? -W / 2 + part.length * W / 4 : null });
    }
  };
  const music = studios.length > 0, low = music ? full(offices) : offices;
  stack(low, false, 0, !music);
  if (music) stack(studios, true, offices.length, true);
  if (plan[plan.length - 1].kind === "projects") plan.push({ key: "war", kind: "war", xT: 4.5 });
  return plan;
}

export function buildOffice({ rooms, studios = [], bots, minDesks = 1, dimBots = false, warTex, leaveTex }) {
  const root = new THREE.Group();
  const scopes = [];
  const mk = (name, plan = null) => { const s = new MatScope(name); s.dimScope = new MatScope(name + "-dim", { dim: true }); s.plan = s.dimScope.plan = plan; scopes.push(s, s.dimScope); return s; };
  const SG = mk("grounds");
  const outside = new THREE.Group(); root.add(outside);
  grounds(outside, SG); bakeStatic(outside);
  const floors = [];
  const allRooms = [];
  floorPlan(rooms, studios).forEach((F, i) => {
    const plan = new LightPlan(), S = mk("floor" + i, plan);
    const g = new THREE.Group(); g.name = floorName(i);
    const content = new THREE.Group(); g.add(content);
    const agents = new THREE.Group(); g.add(agents);
    const colliders = [];
    const out = {}, xT = F.xT ?? null;
    let walls;
    if (F.kind === "ground") {
      walls = shell(content, S, i, { door: [-11.15, -8.45], sideDoor: [2.9, 4.7] });
      canopy(content, S);
      groundFloor(content, S, bots, out, colliders, dimBots, leaveTex);
      out.garden = buildGarden(content, S, colliders);
      colliders.push([W / 2 - 0.3, W / 2 + 0.1, -D / 2, 2.9], [W / 2 - 0.3, W / 2 + 0.1, 4.7, D / 2 + 3]);
    } else if (F.kind === "war") {
      walls = shell(content, S, i, { terraceFrom: xT });
      warRoomFloor(content, S, out, colliders, warTex);
    } else {
      walls = shell(content, S, i, { terraceFrom: xT });
      projectRooms(content, S, i, F.list, F.start, minDesks, allRooms, colliders, F.list.length, F);
      if (xT != null) {
        floorSurface(content, S, -W / 2 + WT, xT, CORR_Z, D / 2 - 0.08, textures().planks, "#FFFFFF", 2.4, 0.004);
        terrace(content, S, out, colliders, xT);
      }
      corridorDecor(content, S, colliders, xT ?? undefined);
    }
    glassLift(content, S, colliders);
    liftCore(content, S, colliders, i);
    floors.push({
      index: i, key: F.key, name: floorName(i), kind: F.kind, studio: !!F.studio, xT, group: g, content, agents, scope: S, plan, walls, colliders, out,
      start: i === 0 ? { x: -9.8, z: 5.6, yaw: 0 } : { x: -8.2, z: 5.9, yaw: -0.35 },
      cur: { y: i * FH, z: 0, vis: 1, lift: 0 },
    });
    root.add(g);
  });
  const SR = mk("roof"), top = floors[floors.length - 1];
  for (const f of floors) {
    const hw = STAIR.w / 2 + 0.1;
    if (f.index > 0) { stairWell(f.content, f.scope); f.colliders.push([STAIR.x0 - 3.8, STAIR.x0, STAIR.zb - hw, STAIR.zb + hw]); }
    if (f !== top) f.colliders.push([STAIR.xl, STAIR.x0, STAIR.za - hw, STAIR.za + hw], [STAIR.xl, STAIR.x1 + 1.5, STAIR.zb - hw, STAIR.zb + hw]);
  }
  const connect = buildConnect(floors, mk("connect"));
  root.add(connect.group);
  const roofG = new THREE.Group(); roofG.name = "Roof";
  const roofOut = roofTop(roofG, SR);
  root.add(roofG);
  const pickables = [];
  for (const f of floors) {
    f.plan.contact(f.content);
    f.content.traverse((o) => { if (o.userData.pick) { o.userData.dyn = true; o.userData.floor = f.index; pickables.push(o); } });
    // merge everything that stands still per material: that saves most of the work when there are many floors
    for (const w of Object.values(f.walls)) { bakeStatic(w.upper); w.upper.userData.dyn = true; }
    for (const s of f.out.ground?.steam || []) s.userData.dyn = true;
    bakeStatic(f.content);
  }
  bakeStatic(roofG);
  for (const R of allRooms) for (const d of R.desks) d.monitor.scope = floors[R.floor].scope;
  for (const s of [...floors[0].out.ground.slots, ...(floors[0].out.ground.dirSlot ? [floors[0].out.ground.dirSlot] : [])]) for (const m of s.monitors || [s.monitor]) m.scope = floors[0].scope;
  return {
    root, floors, top, connect, rooms: allRooms, ground: floors[0].out.ground, war: top.out.war, garden: floors[0].out.garden, terraceLabel: top.out.terraceLabel, seats: [...floors[0].out.garden.seats, ...indoorSeats(floors)],
    roof: { group: roofG, scope: SR, sign: roofOut.sign, cur: { vis: 0, lift: 6 } }, pickables, scopes,
    dispose() {
      root.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); if (o.material?.map && !o.material.map.userData?.shared) { /* textures per build */ } });
      for (const s of scopes) s.dispose();
      for (const f of floors) f.plan.dispose();
    },
  };
}

export function warScreenTex() {
  return canvasTex(1024, 374, () => {});
}
export function drawWarScreen(tex, d) {
  const ctx = tex.userData.ctx, w = 1024, h = 374;
  const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#0F1B33"); g.addColorStop(1, "#0B1222");
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = C.accent; ctx.fillRect(0, 0, w, 8);
  ctx.fillStyle = "#F8FAFC"; ctx.font = `800 46px ${FONT}`; ctx.fillText("War Room", 40, 70);
  ctx.fillStyle = "#94A3B8"; ctx.font = `600 26px ${FONT}`; ctx.fillText(d.sub || "", 40, 108);
  const tiles = [[t("active"), d.active, "#10B981"], [t("waiting for you"), d.waiting, "#F59E0B"], [t("on a break"), d.idle, "#38BDF8"], [t("projects"), d.projects, C.accent]];
  tiles.forEach(([lab, n, col], i) => {
    const x = 40 + i * 240, y = 150;
    ctx.fillStyle = "rgba(148,163,184,.12)"; roundRect(ctx, x, y, 220, 170, 22); ctx.fill();
    ctx.fillStyle = col; roundRect(ctx, x + 20, y + 22, 14, 14, 7); ctx.fill();
    ctx.fillStyle = "#CBD5E1"; ctx.font = `600 26px ${FONT}`; ctx.fillText(lab, x + 46, y + 36);
    ctx.fillStyle = "#FFFFFF"; ctx.font = `800 86px ${FONT}`; ctx.fillText(n == null ? "—" : String(n), x + 20, y + 132);
  });
  tex.needsUpdate = true;
}

// Departure board in the reception. Only drawn again when a number changes.
export function leaveBoardTex() {
  return canvasTex(1024, 526, () => {});
}
export function drawLeaveBoard(tex, d) {
  const sig = JSON.stringify(d ?? null);
  if (tex.userData.sig === sig) return;
  tex.userData.sig = sig;
  const ctx = tex.userData.ctx, w = 1024, h = 526;
  ctx.fillStyle = "#0B1222"; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = C.accent; ctx.fillRect(0, 0, w, 96);
  ctx.fillStyle = "#FFFFFF"; ctx.font = `800 58px ${FONT}`; ctx.fillText(t("Departures"), 40, 68);
  ctx.font = `650 32px ${FONT}`; ctx.textAlign = "right"; ctx.fillText(t("click for the list"), w - 40, 62); ctx.textAlign = "left";
  [[t("on leave"), d?.leave, "#FBBF24"], [t("on holiday"), d?.holiday, "#38BDF8"]].forEach(([label, n, col], i) => {
    const y = 126 + i * 196;
    ctx.fillStyle = "rgba(148,163,184,.13)"; roundRect(ctx, 40, y, w - 80, 172, 22); ctx.fill();
    ctx.fillStyle = "#FFFFFF"; ctx.font = `800 128px ${FONT}`; ctx.textAlign = "right"; ctx.fillText(n == null ? "…" : String(n), 300, y + 131); ctx.textAlign = "left";
    ctx.fillStyle = col; ctx.font = `750 74px ${FONT}`; ctx.fillText(label, 350, y + 112);
  });
  tex.needsUpdate = true;
}

export { plant, tallPlant, tree };
