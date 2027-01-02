/* Agents Office · 3D office (Three.js, bundled locally). Real data only. */
import * as THREE from "three";
import { OrbitControls } from "three/addons/OrbitControls.js";
import { C, damp, easeInOut, canvasTex, hash, sphereGeo, bakeStatic } from "./js/kit.js";
import { buildOffice, drawBoard, warScreenTex, drawWarScreen, leaveBoardTex, drawLeaveBoard, floorName, W, D, FH, WALL_H, CORR_Z, LIFT } from "./js/building.js";
import { GARDEN, BREAKS } from "./js/garden.js";
import { STAIR, Travel, seatOf } from "./js/connect.js";
import { createScoreboard } from "./js/scoreboard.js";
import { LOCALE, TZ, UI, esc, t as tt, tn, translatePage } from "./js/i18n.js";
import { createLeave } from "./js/leave.js";
import { createOverview, nameField, spaceField, projectChange } from "./js/overview.js";
import { mask, WORDS } from "./js/mask.js";
import { lampPower } from "./js/lightplan.js";
import { listAgents, listData, listHtml, matches, awayHtml } from "./js/list.js";
import { createTour, tourShots, fullShot, shotDist } from "./js/tour.js";
import { createSky } from "./js/sky.js";
import { createCharacter } from "./js/characters.js";
import { sportMove } from "./js/gym.js";
import { tickEq } from "./js/studio.js";

const $ = (id) => document.getElementById(id);
translatePage();
if (UI.sample) $("sampleTag").classList.remove("hidden");
document.title = `${UI.company} · Agents Office`;
for (const k in WORDS) WORDS[k] = tt(k);
const trunc = (s, n) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const STATUS = { active: "#10B981", waiting: "#F59E0B", idle: "#94A3B8", pause: "#38BDF8" };
const GAP = 4.6, STAG = 6.2;          // pulled-apart view: extra height and offset per floor

// ------------------------------------------------------------------ app state
const app = {
  mode: "live", live: null, serverSkew: 0, layoutKey: "", office: null,
  agents: new Map(), slots: { office: [], studio: [] }, list: [], selected: null, selectedRoom: null, travel: new Travel(),
  replay: { sessions: [], data: null, kind: null, multi: false, tracks: [], offs: [], gidx: -1, rooms: [], token: 0, playing: true, speed: 4, t: 0, total: 0 },
  tab: "agents", masked: false, pills: true,
  view: { floor: "all", roof: false, cam: "overview", prevFloor: "all" },
  lastFrame: performance.now(),
};
window.__office = app;

// ------------------------------------------------------------------ time (in the configured time zone)
const nowSec = () => Date.now() / 1000 + app.serverSkew;
function ago(t) {
  if (!t) return tt("unknown");
  const s = Math.max(0, nowSec() - t);
  if (s < 45) return tt("just now");
  if (s < 3600) return tt("{n} min ago", { n: Math.round(s / 60) });
  if (s < 86400) return tn(Math.floor(s / 3600), "{n} hour ago", "{n} hours ago");
  const d = Math.floor(s / 86400); return d === 1 ? tt("yesterday") : tt("{n} days ago", { n: d });
}
// short form without "ago", for places where the context already says it
function since(t) {
  const s = Math.max(0, nowSec() - (t || 0));
  if (!t || s < 45) return ago(t);
  return s < 3600 ? tt("{n} min", { n: Math.round(s / 60) }) : s < 86400 ? tn(Math.floor(s / 3600), "{n} hour", "{n} hours") : tn(Math.floor(s / 86400), "{n} day", "{n} days");
}
const fmtCache = new Map();
const fmt = (key, opts) => { if (!fmtCache.has(key)) fmtCache.set(key, new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, ...opts })); return fmtCache.get(key); };
const parts = (t, key, opts) => Object.fromEntries(fmt(key, opts).formatToParts(new Date(t * 1000)).map((p) => [p.type, p.value]));
const fmtTime = (t) => { const p = parts(t, "hms", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }); return `${p.hour}:${p.minute}:${p.second}`; };
const fmtHM = (t) => { const p = parts(t, "hm", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); return `${p.hour}:${p.minute}`; };
const fmtDate = (t, year = false) => { const p = parts(t, year ? "dmy" : "dm", year ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" }); return `${p.day} ${p.month.replace(".", "")}${year ? " " + p.year : ""}`; };
const fmtDT = (t) => `${fmtDate(t, true)} · ${fmtTime(t)}`;
const fmtDay = (t) => `${fmtDate(t)} ${fmtHM(t)}`;

// ------------------------------------------------------------------ renderer / scene
const stage = $("stage");
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false; // refresh shadows every third frame: invisible difference, much less work
renderer.setClearColor(0x000000, 0);
renderer.domElement.id = "office3d";
stage.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 400);
camera.position.set(30, 40, 60);

const hemi = new THREE.HemisphereLight("#EAF2FF", "#F3E2CC", 1.35);
scene.add(hemi);
const sun = new THREE.DirectionalLight("#FFF1DE", 2.6);
sun.position.set(-20, 42, 30);
sun.target.position.set(2, 4, -6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 38, bottom: -38, near: 5, far: 140 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 4;
scene.add(sun, sun.target);
const fill = new THREE.DirectionalLight("#DCE8FF", 0.55);
fill.position.set(30, 18, -10);
scene.add(fill);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.085;
controls.enableZoom = false;   // own, damped zoom (see the wheel handler)
controls.screenSpacePanning = true;
controls.maxPolarAngle = Math.PI / 2 - 0.04;
controls.minDistance = 3; controls.maxDistance = 140;
controls.rotateSpeed = 0.6; controls.panSpeed = 0.9;

const sky = createSky({ scene, stage, renderer, hemi, sun, fill });
const warTex = warScreenTex(), leaveTex = leaveBoardTex();
drawLeaveBoard(leaveTex, null);
const shown = (data) => app.masked ? mask(data) : data;
const post = (path, body) => fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null);
const score = createScoreboard(scene);
const overview = createOverview($("overview"), {
  save: (path, body) => app.masked ? Promise.resolve(null) : post(path, body).then((d) => d?.stats),
});
const leave = createLeave($("leave"), { call: post, shown, isMasked: () => app.masked, changed: () => { if (app.live) renderBoard(app.live); } });
const labelsEl = $("labels"), leadersEl = $("leaders");

const viewPad = () => document.body.classList.contains("board-open") && !document.body.classList.contains("walking") && $("board").offsetWidth ? $("board").offsetWidth + 18 : 0;
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = w + "px"; renderer.domElement.style.height = h + "px";
  camera.aspect = w / h;
  // the board covers the right side: shift the picture half as far to the left
  const pad = viewPad();
  if (pad) camera.setViewOffset(w, h, pad / 2, 0, w, h); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  leadersEl.setAttribute("viewBox", `0 0 ${w} ${h}`);
}
window.addEventListener("resize", resize);

// ------------------------------------------------------------------ build the layout
function renderLayout(rooms, bots, minDesks = 1, dimBots = false) {
  const pick = (studio) => { const list = rooms.filter((r) => !!r.studio === studio); return app.mode === "live" ? assignSlots(list, studio) : list.concat(Array(Math.max(0, minSize(list.length, studio) - list.length)).fill(null)); };
  const offices = pick(false), studios = pick(true);
  rooms = [...offices, ...studios];
  const key = app.mode + minDesks + dimBots + JSON.stringify([offices.length, rooms.map((r) => r && [r.id, r.name, r.branch, !!r._dim]), bots.map((b) => b.id + b.role)]);
  if (key === app.layoutKey && app.office) { refreshRoomData(rooms); return false; }
  app.layoutKey = key;
  const prev = app.office;
  for (const ag of app.agents.values()) ag.ch.root.removeFromParent();
  if (app.mode !== "live" || app.agentsMode !== "live") {
    app.agents.clear();
    for (const el of labelsEl.querySelectorAll(".p3")) el.remove();
    leadersEl.innerHTML = "";
  }
  app.agentsMode = app.mode;
  const off = buildOffice({ rooms: offices, studios, bots, minDesks, dimBots, warTex, leaveTex });
  if (prev) {
    // keep the animation state so a rebuild does not "jump"
    // (a new floor comes floating down from above, a floor that is gone disappears)
    const now = floorTargets(off), at = off.floors.map((f) => prev.floors.find((p) => p.key === f.key));
    off.floors.forEach((f, i) => { f.cur = at[i] ? { ...at[i].cur } : { ...now[i], y: now[i].y + 9, vis: 0 }; });
    moveHouse(prev, off);
    off.roof.cur = { ...prev.roof.cur };
    scene.remove(prev.root); prev.dispose();
  } else {
    off.floors.forEach((f) => { f.cur = { y: f.index * (FH + GAP) + 12, z: -f.index * STAG, vis: 0 }; });
  }
  off.root.traverse((o) => { if (o.isMesh && o.castShadow === undefined) o.castShadow = true; });
  for (const f of off.floors) f.ceiling = makeCeiling(f);
  scene.add(off.root);
  app.office = off;
  fitWorld(off);
  // live: everyone keeps their spot and route, even when the building changed
  for (const ag of app.agents.values()) (app.travel.moving(ag) ? off.connect.riders : off.floors[ag.floor].agents).add(ag.ch.root);
  buildRoomLabels();
  buildFloorBar();
  if (prev && prev.floors.length !== off.floors.length) { if (!app.tour && app.view.floor === "all") frameView(); }
  return true;
}

// Whoever or whatever was on a floor that now has another number (or is gone) moves along.
function moveHouse(prev, off) {
  const last = off.floors.length - 1;
  const map = (i) => { const n = off.floors.findIndex((f) => f.key === prev.floors[i]?.key); return n >= 0 ? n : prev.floors[i] === prev.top ? last : Math.min(i, last); };
  const same = prev.floors.length === off.floors.length && prev.floors.every((f, i) => f.key === off.floors[i].key);
  const V = app.view;
  if (V.floor !== "all") V.floor = map(V.floor);
  if (typeof V.prevFloor === "number") V.prevFloor = map(V.prevFloor);
  walk.floor = map(walk.floor);
  if (same) return;
  app.travel = Object.assign(new Travel(), { u: map(Math.round(app.travel.u)) });
  for (const ag of app.agents.values()) {
    const seat = ag.brk && !ag.path.length && off.seats.find((s) => s.key === ag.brk.seat.key);
    if (ag.trip) { ag.floor = map(ag.trip.to); ag.pos = { x: LIFT_LAND[0], z: LIFT_LAND[1] }; ag.trip = null; ag.reroute = false; } else ag.floor = seat ? seat.floor : map(ag.floor);
    // on the way: have a new route made from here
    if (ag.path.length) { ag.path = []; ag.spot = { ...ag.spot, key: "", lane: undefined, via: undefined }; } else ag.spot.floor = ag.floor;
  }
}

// The smallest number of rooms that fits: at least 4 offices, or 2 studios next to the roof terrace.
const minSize = (n, studio) => studio ? (n ? n % 4 === 1 ? n + 1 : n : 0) : n <= 4 ? 4 : n % 4 === 1 ? n + 1 : n;
// Every project keeps its own room as long as it takes part, so the office does not jump around.
// Someone only moves up when a whole floor can go.
function assignSlots(rooms, studio) {
  const kind = studio ? "studio" : "office", old = app.slots[kind], byId = new Map(rooms.map((r) => [r.id, r]));
  const least = minSize(rooms.length, studio), used = minSize(old.reduce((m, id, i) => byId.has(id) ? i + 1 : m, 0), studio);
  const size = rooms.length && Math.ceil(used / 4) === Math.ceil(least / 4) ? Math.max(used, least) : least;
  const out = Array.from({ length: size }, (_, i) => byId.has(old[i]) ? old[i] : null);
  for (const r of rooms) if (!out.includes(r.id)) out[out.indexOf(null)] = r.id;
  app.slots[kind] = out;
  return out.map((id) => byId.get(id) || null);
}
function refreshRoomData(rooms) {
  for (const R of app.office.rooms) { const r = rooms[R.i]; if (r && R.room) Object.assign(R.room, r); }
  for (const L of roomLabels) if (L.R) paintRoomLabel(L);
}

// ceiling with light panels: only visible while walking on the active floor
function makeCeiling(f) {
  const g = new THREE.Group(), ceilingMat = f.plan.light(new THREE.MeshStandardMaterial({ color: "#F7F2EA", roughness: 0.9, side: THREE.DoubleSide })), panelMat = f.plan.light(new THREE.MeshBasicMaterial({ color: "#FFF8E7" }));
  const m = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.3, D - 0.3), ceilingMat);
  m.rotation.x = Math.PI / 2; m.position.y = WALL_H - 0.02;
  g.add(m);
  const pg = new THREE.PlaneGeometry(1.6, 0.5);
  for (let x = -12; x <= 12; x += 3) for (const z of [-4.6, -1.0, 3.2]) {
    if (f.xT != null && x > f.xT) continue;
    const p = new THREE.Mesh(pg, panelMat); p.rotation.x = Math.PI / 2; p.position.set(x, WALL_H - 0.03, z); g.add(p);
  }
  if (f.xT != null) { m.scale.x = (W / 2 + f.xT) / W; m.position.x = (f.xT - W / 2) / 2; }
  g.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
  bakeStatic(g);
  g.visible = false;
  f.group.add(g);
  return g;
}

// ------------------------------------------------------------------ spots & walking routes (local coordinates per floor)
const roomGeom = (id) => app.office?.rooms.find((r) => r.room && r.room.id === id) || null;

const onBreak = (a) => app.mode === "live" && a.status === "idle";
// Pick a break spot: random, but mostly lunch around lunchtime and preferably with a playmate.
function pickBreak(id, prev) {
  const taken = new Set([...app.agents.values()].filter((x) => x.id !== id && x.brk).map((x) => x.brk.seat.key));
  const free = app.office.seats.filter((s) => !taken.has(s.key));
  if (!free.length) return null;
  const h = sky.hour();
  const weight = { lunch: h >= 11.5 && h < 14 ? 7 : h >= 17.5 && h < 19.5 ? 4 : 0.7, coffee: h < 11.5 ? 3 : 1.5, pingpong: 1.6, pool: 1.6, gaming: h >= 16 ? 2.4 : 1.4, lounge: h >= 17 ? 2.2 : 1, sun: h >= 8 && h < 19 ? 1.3 : 0.2, chat: 0.25, yoga: h < 10 || h >= 20 ? 2.4 : 1.4 };
  const sport = h >= 6.5 && h < 9.5 || h >= 16 && h < 21 ? 2.4 : 1.6;
  // spread out: a spot is less attractive where many agents already sit
  const crowd = {}, size = {};
  for (const q of app.office.seats) { size[q.area] = (size[q.area] || 0) + 1; if (taken.has(q.key)) crowd[q.area] = (crowd[q.area] || 0) + 1; }
  let best = null, score = -1;
  for (const s of free) {
    const mates = app.office.seats.filter((q) => q.kind === s.kind && taken.has(q.key)).length;
    let w = weight[s.kind] ?? sport;
    if (s.kind === "pingpong" || s.kind === "pool") w *= mates === 1 ? 6 : 1;
    w *= 6 / (4 + size[s.area]) / (1 + 0.8 * (crowd[s.area] || 0));
    if (s.kind === prev) w *= 0.1;
    const v = Math.pow(Math.random(), 1 / w);
    if (v > score) { score = v; best = s; }
  }
  return { seat: best, until: performance.now() + 70000 + Math.random() * 80000 };
}
function breakSpot(a, ag) {
  let brk = ag?.brk;
  if (brk) { const seat = app.office.seats.find((s) => s.key === brk.seat.key); brk = seat ? { ...brk, seat } : null; }   // the spot may be gone after a rebuild
  if (!brk || performance.now() > brk.until) brk = pickBreak(a.id, brk?.seat.kind) || brk;
  if (!brk) return null;
  // a playmate stays until the game is over
  const s = brk.seat;
  return { ...s, brk };
}

function spotFor(a, deskIdx, sameKindIdx, ag) {
  const O = app.office;
  if (onBreak(a)) { const b = breakSpot(a, ag); if (b) return b; }
  if (a.kind === "bot") {
    const G = O.ground;
    if (a.role === "director" && G.dirSlot && G.dirSlot.bot.id === a.id) return { key: "bot-dir", ...G.dirSlot.seat, pose: "sit", floor: 0, monitor: G.dirSlot.monitors, bot: true };
    const sl = G.slots.find((s) => s.bot.id === a.id);
    return sl ? { key: "bot-" + a.id, ...sl.seat, pose: "sit", floor: 0, monitor: [sl.monitor], bot: true } : null;
  }
  const R = roomGeom(a.project);
  if (!R) return null;
  const act = a.activity;
  if (act === "reading") {
    const s = R.read[sameKindIdx % R.read.length];
    return { key: `r${a.project}-read-${sameKindIdx % R.read.length}`, ...s, pose: "stand", floor: R.floor, room: R };
  }
  if (act === "testing") {
    const s = R.test[sameKindIdx % R.test.length];
    return { key: `r${a.project}-test-${sameKindIdx % R.test.length}`, ...s, pose: "stand", floor: R.floor, room: R };
  }
  const dk = R.desks[deskIdx % R.desks.length];
  return { key: `r${a.project}-desk-${deskIdx % R.desks.length}`, ...dk.seat, pose: "sit", floor: R.floor, room: R, monitor: [dk.monitor] };
}

// Where is someone now? Derived from floor and position only, so it also works halfway along a route.
function areaOf(p) {
  if (p.floor === 0) return p.x > GARDEN.gate.x - 0.6 ? { kind: "garden" } : { kind: "ground" };
  const R = p.z < CORR_Z ? app.office.rooms.find((r) => r.floor === p.floor && p.x >= r.x0 && p.x < r.x1) : null;
  return R ? { kind: "room", R } : { kind: "corridor" };
}
// The garden has three long paths: front, back and south (gym and yoga). First to your own path, then over the cross paths.
function toLane(p) {
  const lane = p.lane ?? (p.z > 9 ? GARDEN.south : Math.abs(p.z - GARDEN.front) < Math.abs(p.z - GARDEN.back) ? GARDEN.front : GARDEN.back);
  const pts = (p.via || []).slice().reverse();
  pts.push([pts.length ? pts[pts.length - 1][0] : p.x, lane]);
  return pts;
}
function laneTo(xa, a, xb, b) {
  if (a === b) return [];
  const { front, back, south, link, cross } = GARDEN, out = [];
  if (a === south) { out.push([link, south], [link, front]); return out.concat(laneTo(link, front, xb, b)); }
  if (b === south) return laneTo(xa, a, link, front).concat([[link, front], [link, south]]);
  const c = cross.reduce((m, x) => Math.abs(x - xa) + Math.abs(x - xb) < Math.abs(m - xa) + Math.abs(m - xb) ? x : m);
  return [[c, a], [c, a === back ? front : back]];
}
const HUB0 = [14.1, 3.8], AISLE0 = 2.95, HUBZ = 3.5;
// from a spot to the hub of that area (and back via 'reverse')
function toHub(p, area) {
  if (area.kind === "garden") {
    const pts = toLane(p), [x, lane] = pts[pts.length - 1];
    pts.push(...laneTo(x, lane, GARDEN.gate.x, GARDEN.front), [GARDEN.gate.x, GARDEN.gate.z]);
    return pts;
  }
  if (area.kind === "ground" && p.x < 0.4) { const pts = (p.via || []).slice().reverse(); pts.push([pts.length ? pts[pts.length - 1][0] : p.x, AISLE0], [13.2, AISLE0]); return pts; }
  if (area.kind === "ground") return p.x > 12.8 ? [] : [[p.x + 0.85, p.z], [p.x + 0.85, AISLE0], [13.2, AISLE0]];
  if (area.kind === "room") { const R = area.R, a = []; if (p.z < -2.2) a.push([p.x, R.lane.zAisle]); a.push([p.x, R.lane.zFront], [R.inner.x, R.inner.z], [R.door.x, HUBZ]); return a; }
  const pts = (p.via || []).slice().reverse();
  pts.push([pts.length ? pts[pts.length - 1][0] : p.x, HUBZ]);
  return pts;
}
const LIFT_LAND = [LIFT.x - 1.35, LIFT.z], STAIR_FOOT = [STAIR.x0 + 0.55, STAIR.za], STAIR_TOP = [STAIR.x0 + 0.55, STAIR.zb];
function route(from, to, id = "") {
  // from: {x, z, floor}; to: spot with {x, z, floor, room?, lane?, via?}
  const A = areaOf(from), B = to.room ? { kind: "room", R: to.room } : areaOf(to);
  let pts = [];
  if (A.kind === "room" && B.kind === "room" && A.R === B.R) {
    const lz = from.z > -2.2 && to.z > -2.2 ? B.R.lane.zFront : B.R.lane.zAisle;
    pts.push([from.x, lz], [to.x, lz]);
  } else if (A.kind === "ground" && B.kind === "ground") {
    pts = [...toHub(from, A).slice(0, -1), ...toHub(to, B).slice(0, -1).reverse()];
  } else if (A.kind === "garden" && B.kind === "garden") {
    const a = toLane(from), b = toLane(to), [xa, la] = a[a.length - 1], [xb, lb] = b[b.length - 1];
    pts = [...a, ...laneTo(xa, la, xb, lb), ...b.reverse()];
  } else {
    pts = toHub(from, A);
    const inn = toHub(to, B).reverse();
    if (from.floor !== to.floor) {
      // one floor: half of them take the stairs; otherwise always the lift
      const stairs = Math.abs(from.floor - to.floor) === 1 && (hash(id + from.floor) >>> 9) % 2 === 0;
      const at = (f, other) => {
        const p = !stairs ? LIFT_LAND : f < other ? STAIR_FOOT : STAIR_TOP;
        return [...(f === 0 ? [HUB0, [p[0], HUB0[1]]] : [[p[0], HUBZ]]), p];
      };
      const land = at(to.floor, from.floor);
      pts.push(...at(from.floor, to.floor), [...land[land.length - 1], to.floor, stairs ? "stairs" : "lift"], ...land.reverse());
    } else if (from.floor === 0) pts.push(HUB0);
    pts.push(...inn);
  }
  pts.push([to.x, to.z]);
  const out = [];
  let px = from.x, pz = from.z;
  for (const p of pts) if (p.length > 2 || Math.hypot(p[0] - px, p[1] - pz) > 0.05) { out.push(p); px = p[0]; pz = p[1]; }
  return out;
}

// ------------------------------------------------------------------ agents in the world
function syncAgents(list) {
  const O = app.office;
  if (!O) return;
  app.list = list;
  const seen = new Set();
  const byRoom = new Map();
  // New session in the same project while the previous one disappears: the same figure walks on (from break to desk).
  if (app.mode === "live") {
    const ids = new Set(list.map((a) => a.id));
    for (const a of list) {
      if (a.sub || app.agents.has(a.id)) continue;
      const old = [...app.agents.values()].find((g) => !ids.has(g.id) && !g.data.sub && g.data.kind === a.kind && g.data.place === a.place && g.data.project === a.project);
      if (!old) continue;
      app.agents.delete(old.id); if (app.selected === old.id) app.selected = a.id;
      old.id = a.id; old.ch.setId(a.id); app.agents.set(a.id, old);
    }
  }
  list.filter((a) => a.kind !== "bot" && !onBreak(a)).forEach((a) => { if (!byRoom.has(a.project)) byRoom.set(a.project, []); byRoom.get(a.project).push(a); });
  for (const a of list) {
    let ag = app.agents.get(a.id);
    const peers = byRoom.get(a.project) || [];
    let deskIdx = ag?.deskIdx;
    if (a.kind !== "bot" && !onBreak(a)) {
      const taken = new Set(peers.filter((p) => p.id !== a.id).map((p) => { const g = app.agents.get(p.id); return g && !g.brk ? g.deskIdx : null; }).filter((x) => x != null));
      if (deskIdx == null || taken.has(deskIdx)) { deskIdx = 0; while (taken.has(deskIdx)) deskIdx++; }
    }
    const sameKind = peers.filter((p) => p.activity === a.activity);
    const spot = spotFor(a, deskIdx ?? 0, Math.max(0, sameKind.findIndex((p) => p.id === a.id)), ag);
    if (!spot) continue;
    seen.add(a.id);
    if (!ag) {
      const ch = createCharacter(a);
      if (isCloud(a)) ch.root.add(cloudPuff());
      ag = { id: a.id, ch, deskIdx, data: a, spot, pos: { x: spot.x, z: spot.z }, rot: spot.rot, path: [], pill: null, floor: spot.floor, pop: 1, y: spot.y || 0, scale: a.sub ? 0.78 : 1 };
      if (a._enterFrom && spot.room) {
        ag.pos = { x: spot.room.door.x + (Math.random() - 0.5) * 0.6, z: spot.room.door.z + 0.6 };
        ag.path = route({ ...ag.pos, floor: spot.floor }, spot, a.id); ag.pop = 0;
      }
      ch.root.position.set(ag.pos.x, 0, ag.pos.z);
      ch.root.rotation.y = ag.rot;
      O.floors[spot.floor].agents.add(ch.root);
      makePill(ag);
      app.agents.set(a.id, ag);
    } else if (["key", "x", "z", "floor"].some((k) => ag.spot[k] !== spot[k])) {
      const here = ag.path.length ? {} : { lane: ag.spot.lane, via: ag.spot.via };
      if (app.travel.moving(ag)) ag.reroute = true;   // step out first, only then a new route
      else { ag.trip = null; ag.path = route({ ...ag.pos, floor: ag.floor, ...here }, spot, a.id); }
    }
    ag.deskIdx = deskIdx; ag.data = a; ag.spot = spot; ag.brk = spot.brk || null;
    ag.ch.setStatus(ag.brk ? "pause" : a.status);
  }
  for (const [id, ag] of app.agents) {
    if (!seen.has(id)) { ag.ch.root.removeFromParent(); ag.pill?.remove(); ag.leader?.remove(); app.agents.delete(id); }
  }
  refreshVisuals();
}

function poseOf(ag) {
  const a = ag.data;
  if (ag.trip?.kind === "lift" && (ag.trip.phase === "wait" || ag.trip.phase === "ride")) return { mode: "stand", act: "idle" };
  if (ag.path.length) return { mode: "walk", act: a.activity, speed: speedMul() * (hurry(ag) ? 1.7 : 1) };
  if (ag.brk) return { mode: ag.spot.pose, act: sportMove(ag.spot.act, app.clock)?.do || ag.spot.act, side: ag.spot.side, clock: app.clock };
  const act = a.activity === "reading" && ag.spot.room?.studio ? "mixing" : a.activity === "coding" || a.activity === "running" ? "typing" : a.activity === "reading" ? "reading" : a.activity === "testing" ? "testing" : a.activity === "waiting" ? "waiting" : a.activity === "thinking" ? "thinking" : "idle";
  return { mode: ag.spot.pose, act };
}
// work first: whoever gets a task runs to their desk
const hurry = (ag) => app.mode === "live" && ag.data.status !== "idle";
const speedMul = () => app.mode === "replay" ? Math.min(3.2, Math.max(1.2, app.replay.speed / 3)) : 1;

// Screens with the same picture on the same floor share one material.
function screenMat(scope, activity) {
  const map = screenTex(activity), own = scope.screens ||= new Map();
  if (!own.has(map)) own.set(map, scope.own(new THREE.MeshBasicMaterial({ map, toneMapped: false })));
  return own.get(map);
}
// screens + QA boards
function refreshVisuals() {
  const O = app.office;
  if (!O) return;
  const on = new Map();
  const boardState = new Map();
  for (const ag of app.agents.values()) {
    const a = ag.data;
    if (ag.spot.monitor && !ag.path.length && a.status !== "idle") for (const m of ag.spot.monitor) on.set(m, a.kind === "bot" ? "bot" : ag.spot.room?.studio && ["coding", "running", "reading", "testing"].includes(a.activity) ? "daw" : a.activity);
    if (a.kind !== "bot" && a.project) {
      const R = roomGeom(a.project);
      if (R) {
        const cur = boardState.get(R.i);
        const t = a.test_t || 0;
        const st = { busy: a.activity === "testing" && !a.test_result_now, result: a.activity === "testing" ? a.test_result_now : a.test_result, t };
        if (!cur || st.busy || t > cur.t) boardState.set(R.i, { ...st, busy: st.busy || cur?.busy });
      }
    }
  }
  const allMonitors = [...O.rooms.flatMap((r) => r.desks.map((d) => d.monitor)), ...(O.ground?.slots || []).map((s) => s.monitor), ...(O.ground?.dirSlot?.monitors || [])];
  for (const m of allMonitors) {
    if (!m.offMat) m.offMat = m.screen.material;
    const lit = on.has(m);
    if (lit) m.onMat = screenMat(m.scope, on.get(m));
    m.screen.material = lit ? m.onMat : m.offMat;
    m.lit = lit;
  }
  for (const R of O.rooms) {
    const st = boardState.get(R.i);
    if (!R.room || R.room._dim) { drawBoard(R.board, { result: null, busy: false }); continue; }
    if (!st || (!st.result && !st.busy)) drawBoard(R.board, { result: null, busy: false });
    else if (st.busy) drawBoard(R.board, { result: null, busy: true });
    else drawBoard(R.board, { result: st.result === "pass" || st.result === "fail" ? st.result : null, busy: false, unknown: !(st.result === "pass" || st.result === "fail") });
  }
  for (const ag of app.agents.values()) renderPill(ag);
  updateWarScreen();
  paintRoomLight();
  if (app.mode === "replay") for (const L of roomLabels) if (L.R) paintRoomLabel(L);
}
// Room light in the evening: the same agents and status as the list on the right, at the desk where each one belongs.
function paintRoomLight() {
  const O = app.office, all = app.mode === "live" && app.live ? listAgents(app.live) : [...app.agents.values()].map((ag) => ag.data);
  const zone = (r, mine) => {
    const busy = mine.filter((a) => a.status === "active" || a.status === "waiting");
    const spots = busy.map((a) => ({ s: app.agents.get(a.id)?.spot, wait: a.status === "waiting" })).filter((x) => x.s).map((x) => ({ x: +x.s.x.toFixed(2), z: +x.s.z.toFixed(2), wait: x.wait }));
    return { ...r, work: busy.some((a) => a.status === "active"), wait: busy.some((a) => a.status === "waiting"), spots };
  };
  O.floors.forEach((f, i) => {
    const zones = O.rooms.filter((R) => R.floor === i && R.room && !R.room._dim).map((R) => zone({ x0: R.x0, x1: R.x1, z0: R.z0, z1: R.z1 }, all.filter((a) => a.kind !== "bot" && a.project === R.room.id)));
    if (i === 0) zones.push(zone({ x0: 0, x1: W / 2, z0: -D / 2, z1: D / 2 }, all.filter((a) => a.kind === "bot")));
    f.plan.paint(zones);
  });
}
// Living screens: the picture matches the kind of activity, not the real content (which is never shown).
const SCREENS = {};
function screenTex(act) {
  const k = ["coding", "running", "thinking", "waiting", "bot", "daw"].includes(act) ? act : "coding";
  if (!SCREENS[k]) { SCREENS[k] = canvasTex(256, 160, () => {}); drawScreen(k, SCREENS[k], 0); }
  return SCREENS[k];
}
function drawScreen(k, tex, t) {
  const ctx = tex.userData.ctx, w = 256, h = 160;
  const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#16243D"); g.addColorStop(1, "#0B1424"); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  if (k === "coding") {
    const cols = [C.accentL, "#6EE7B7", "#93C5FD", "#F9A8D4", "#FDE68A"], off = t * 1.6, base = Math.floor(off);
    for (let r = 0; r < 12; r++) { const i = base + r, ind = [0, 1, 2, 2, 1, 2, 3, 2, 1, 0][i % 10] * 14; let x = 16 + ind; const y = 10 + (r - (off - base)) * 14;
      for (let q = 0; q < 3; q++) { const len = 14 + ((i * 7 + q * 13) % 48); ctx.fillStyle = cols[(i + q) % 5]; if (r < 11) ctx.fillRect(x, y, len, 6); else if (q === 0) ctx.fillRect(x, y, len * (off - base), 6); x += len + 7; } }
    ctx.fillStyle = C.accent; ctx.fillRect(0, 0, 5, h);
  } else if (k === "running") {
    ctx.fillStyle = "#0B0F19"; ctx.fillRect(0, 0, w, h); const base = Math.floor(t * 2.5);
    for (let r = 0; r < 9; r++) { const i = base + r; ctx.fillStyle = i % 5 === 0 ? "#34D399" : "#94A3B8"; ctx.fillRect(14, 12 + r * 13, 30 + (i * 47) % 170, 5); }
    ctx.fillStyle = "#1E293B"; ctx.fillRect(14, 138, 228, 9); ctx.fillStyle = "#34D399"; const p = (t * 0.35) % 1; ctx.fillRect(14 + p * 170, 138, 58, 9);
  } else if (k === "daw") {
    // music program: tracks with waveforms and a playhead
    const cols = ["#F472B6", "#38BDF8", "#FACC15", "#A78BFA", "#34D399"], head = 40 + (t * 26) % 206;
    for (let r = 0; r < 5; r++) {
      ctx.fillStyle = "#1E293B"; ctx.fillRect(6, 10 + r * 29, 28, 24); ctx.fillStyle = cols[r]; ctx.fillRect(10, 14 + r * 29, 6, 16);
      for (let q = 0; q < 3; q++) { const x = 40 + q * 70 + (r * 23) % 40, len = 44 + (r * 17 + q * 11) % 22; if (x > w - 20) continue; ctx.globalAlpha = 0.28; ctx.fillRect(x, 10 + r * 29, Math.min(len, w - 8 - x), 24); ctx.globalAlpha = 1; for (let p = 0; p < len && x + p < w - 8; p += 4) { const v = 3 + 17 * Math.abs(Math.sin(p * 0.9 + r * 2 + q) * Math.sin(p * 0.23 + r)); ctx.fillRect(x + p, 22 + r * 29 - v / 2, 2.4, v); } }
    }
    ctx.fillStyle = "#F8FAFC"; ctx.fillRect(head, 6, 2.5, h - 12);
  } else if (k === "bot") {
    ctx.strokeStyle = "#2DD4BF"; ctx.lineWidth = 5; ctx.beginPath(); for (let x = 0; x <= w; x += 8) ctx.lineTo(x, 80 - Math.sin(x / 18 + t * 3) * 24 - Math.sin(x / 7 + t * 5) * 8); ctx.stroke();
  } else {
    const amber = k === "waiting";
    for (let i = 0; i < 3; i++) { const a = amber ? 0.5 + 0.5 * Math.sin(t * 3) : 0.35 + 0.65 * Math.max(0, Math.sin(t * 4 - i * 0.9)); ctx.globalAlpha = a; ctx.fillStyle = amber ? "#F59E0B" : "#93C5FD"; ctx.beginPath(); ctx.arc(88 + i * 40, 80, 12, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  tex.needsUpdate = true;
}

function updateWarScreen() {
  if (!app.office?.war) return;
  let d;
  if (app.mode === "live" && app.live) {
    const c = app.live.counts;
    d = { active: c.active, waiting: c.waiting, idle: c.idle, projects: c.projects, sub: `Live · ${fmtTime(app.live.now)} · ${UI.tz}` };
  } else if (app.mode === "replay" && app.replay.data) {
    const ags = [...app.agents.values()].map((x) => x.data);
    d = { active: ags.filter((a) => a.status === "active").length, waiting: ags.filter((a) => a.status === "waiting").length, idle: ags.filter((a) => a.status === "idle").length, projects: app.replay.data.rooms.length, sub: tt("Recording · real events") };
  } else d = { active: null, waiting: null, idle: null, projects: null, sub: tt("connecting…") };
  const sig = JSON.stringify(d);
  if (warTex.userData.sig === sig) return;
  warTex.userData.sig = sig;
  drawWarScreen(warTex, d);
}

// ------------------------------------------------------------------ pills (HTML, projected from 3D)
const isCloud = (a) => a.place === "cloud";
const puffMat = new THREE.MeshStandardMaterial({ color: "#FFFFFF", roughness: 1, emissive: "#BAE6FD", emissiveIntensity: 0.35 });
// cloud agents are recognisable by the little cloud they sit or stand on
function cloudPuff() {
  const g = new THREE.Group();
  for (const [x, z, r] of [[-0.34, 0.16, 0.2], [0.34, 0.16, 0.2], [-0.2, -0.26, 0.24], [0.22, -0.26, 0.22], [0, 0.34, 0.22], [-0.46, -0.08, 0.17], [0.47, -0.08, 0.17]]) {
    const m = new THREE.Mesh(sphereGeo(1, 14, 10), puffMat); m.scale.set(r, r * 0.72, r); m.position.set(x, 0.1, z); m.castShadow = true; g.add(m);
  }
  return g;
}
const SHELL = new Set(["Bash", "exec_command", "shell", "local_shell", "container.exec", "unified_exec"]);
const lasting = (a) => { const s = a.open_since ? nowSec() - a.open_since : 0; return s >= 60 ? (s >= 3600 ? tt("{h} h {m} min", { h: Math.floor(s / 3600), m: Math.floor(s % 3600 / 60) }) : tt("{n} min", { n: Math.floor(s / 60) })) : ""; };
function pillContent(a) {
  const name = a.kind === "bot" ? a.name : (isCloud(a) ? "☁️ " : "") + (a.kind === "claude" ? "Claude" : "Codex") + (a.sub ? " subagent" : "");
  const tgt = a.target ? trunc(a.target, app.replay.multi ? 24 : 30) : "";
  switch (a.activity) {
    case "reading": return { name, text: tt("Reading {what}", { what: tgt || tt("files") }), color: STATUS.active };
    case "coding": return { name, text: SHELL.has(a.tool) ? `Shell · ${tgt}` : tt("Editing {what}", { what: tgt || tt("code") }), extra: a.branch && !app.replay.multi ? `⎇ ${trunc(a.branch, 18)}` : "", color: STATUS.active };
    case "running": return { name, text: isCloud(a) && !tgt ? tt("Running something") : a.kind === "bot" ? tt("Active · {what}", { what: tgt }) : tt("Running · {what}", { what: tgt || a.tool || tt("command") }), extra: a.branch && !app.replay.multi ? `⎇ ${trunc(a.branch, 18)}` : "", color: STATUS.active };
    case "testing": { if (isCloud(a)) return { name, text: tt("Testing"), color: STATUS.active }; const r = a.test_result_now; return { name, text: tt("Testing · {what}", { what: trunc(tgt || tt("tests"), 26) }), result: r, color: r === "fail" ? "#EF4444" : STATUS.active }; }
    case "thinking": return { name, text: tt("Thinking"), color: STATUS.active };
    case "waiting": return { name, text: tt("Waiting for you"), color: STATUS.waiting, amber: true };
    default: return { name, text: a.replay_label || tt("Resting · {time}", { time: since(a.last_t) }), color: STATUS.idle };
  }
}
function makePill(ag) {
  const el = document.createElement("div");
  el.className = "p3";
  el.addEventListener("click", (e) => { e.stopPropagation(); openAgent(ag.id, true); });
  el.addEventListener("pointerdown", (e) => e.stopPropagation());
  labelsEl.appendChild(el);
  el._ag = ag; ag.pill = el;
  renderPill(ag);
}
function renderPill(ag) {
  const a = ag.data, el = ag.pill;
  if (!el) return;
  const sel = app.selected === a.id;
  let html, cls = "p3";
  if (ag.brk) {
    const b = BREAKS[ag.brk.seat.kind];
    cls += " pause";
    html = `<u>${ag.path.length ? "🚶" : b.ico}</u><b>${esc(a.kind === "bot" ? trunc(a.name, 16) : trunc(a.project_name || (a.kind === "claude" ? "Claude" : "Codex"), 18))}${isCloud(a) ? " ☁️" : ""}</b><span class="more">${esc(a.kind === "bot" ? "" : a.kind === "claude" ? "Claude " : "Codex ")}${ag.path.length ? tt("walking to the break spot") : b.text}</span>`;
  } else if (a.kind === "bot" && a.status === "idle") {
    cls += " tag";
    html = `<i style="background:${a.role === "director" ? C.accent : STATUS.idle}"></i><b>${esc(trunc(a.name, 18))}</b>`;
  } else {
    const c = pillContent(a);
    if (c.amber) cls += " amber";
    if (a.status === "idle") cls += " idle";
    const res = c.result === "pass" ? "✓ " + tt("passed") : c.result === "fail" ? "✗ " + tt("failed") : (a.activity === "testing" && !isCloud(a) ? tt("running…") : "");
    html = `<i class="${a.status !== "idle" ? "pulse" : ""}" style="background:${c.color};--c:${c.color}"></i><b>${esc(c.name)}</b><span>${esc(c.text)}</span>` +
      (lasting(a) ? `<em class="dur">${lasting(a)}</em>` : "") + (c.extra ? `<em>${esc(c.extra)}</em>` : "") + (res ? `<span class="res ${c.result || "busy"}">${res}</span>` : "");
  }
  if (sel) cls += " sel";
  const sig = cls + html;
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig; el.className = cls; el.innerHTML = html;
  ag.pillW = 0;
}
setInterval(() => { for (const ag of app.agents.values()) if (ag.data.status === "idle" && ag.data.kind !== "bot") renderPill(ag); }, 15000);
// whoever did the same thing long enough looks for something else
setInterval(() => { if (app.mode === "live" && app.office && [...app.agents.values()].some((ag) => ag.brk && !ag.path.length && performance.now() > ag.brk.until)) syncAgents(app.list); }, 4000);

// room and floor labels
const OUTSIDE = ["garden", "gym", "yoga"];
const kindName = (f) => f.studio ? tt("Music studios") : tt("Project rooms");
let roomLabels = [];
function buildRoomLabels() {
  for (const l of roomLabels) l.el.remove();
  roomLabels = [];
  const O = app.office;
  const add = (floor, pos, title, sub, accent, onClick, cls = "", R = null, key = "") => {
    const el = document.createElement("div");
    el.className = "rl " + cls;
    el.innerHTML = `<i style="background:${accent}"></i><div><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div>`;
    if (onClick) { el.classList.add("click"); el.addEventListener("click", (e) => { e.stopPropagation(); onClick(); }); el.addEventListener("pointerdown", (e) => e.stopPropagation()); }
    labelsEl.prepend(el);
    // in the full overview only what counts: projects, floors and the garden
    const L = { el, floor, pos, key, w: 0, h: 0, R, indoor: cls === "zone" && !OUTSIDE.includes(key), minor: R ? !R.room : cls === "zone" && ![...OUTSIDE, "coffee", "terrace"].includes(key) && !(key === "bots" && app.live?.bots?.length) };
    roomLabels.push(L); el._label = L;
    if (R) paintRoomLabel(L);
  };
  for (const R of O.rooms) {
    const r = R.room;
    add(R.floor, R.label, r ? trunc(r.name, 22) : R.studio ? tt("Free studio") : tt("Free room"), "", r && !r._dim ? R.accent : "#64748B", r ? () => openRoom(r.id, true) : null, r && !r._dim ? "" : "dim", R);
  }
  for (const z of O.ground.zones) add(0, z.label, z.name, z.key === "bots" ? (app.mode === "replay" ? tt("not in this recording") : O.ground.slots.length + (O.ground.dirSlot ? 1 : 0) ? tt("{n} reported", { n: O.ground.slots.length + (O.ground.dirSlot ? 1 : 0) }) : tt("empty: bots are optional")) : z.key === "reception" ? UI.company : tt("decoration, no data"), z.key === "bots" ? "#14B8A6" : z.key === "coffee" ? "#9A6640" : C.accent, null, "zone");
  add(0, O.garden.label, tt("Garden"), tt("decoration, no data"), STATUS.pause, () => flyGarden(), "zone", null, "garden");
  for (const [key, z, name] of [["gym", O.garden.gym, tt("Gym")], ["yoga", O.garden.yoga, tt("Yoga space")]]) add(0, z.label, name, tt("decoration, no data"), STATUS.pause, () => { if (app.view.cam !== "walk") flyTo(z.center.clone(), 21); }, "zone", null, key);
  if (O.war) { add(O.top.index, O.war.label, "War Room", tt("direction · overview"), C.accent, null, "zone"); }
  if (O.terraceLabel) add(O.top.index, O.terraceLabel, tt("Roof terrace"), tt("decoration, no data"), STATUS.pause, null, "zone", null, "terrace");
  O.floors.forEach((f) => add(f.index, new THREE.Vector3(-W / 2 - 0.6, 0.2, D / 2 + 0.6), f.name, f.kind === "ground" ? tt("Reception · Canteen · Bot team") : f.kind === "projects" ? kindName(f) : f.kind === "mixed" ? tt("{rooms} & roof terrace", { rooms: kindName(f) }) : tt("War Room & roof terrace"), "#F8FAFC", () => setFloor(f.index), "floor"));
}

// the number always stays visible; the words go away on a tall building
const count = (n, text) => text.split("{n}").map((s) => s ? `<span>${esc(s)}</span>` : "").join(String(n));
function paintRoomLabel(L) {
  const r = L.R.room;
  if (!r) return;
  const live = app.mode === "live" && !r._dim;
  const git = [r.branch ? `⎇ ${trunc(r.branch, 20)}` : null, r.dirty ? tt("{n} changed", { n: r.dirty }) : null].filter(Boolean).join(" · ");
  // in a recording the numbers come from the figures themselves
  const played = (status) => app.mode === "replay" ? [...app.agents.values()].filter((ag) => ag.data.project === r.id && ag.data.status === status).length : 0;
  const n = live ? r.active || 0 : played("active"), wt = live ? r.waiting || 0 : played("waiting");
  const state = [n ? `<em class="on">${count(n, tt("{n} at work"))}</em>` : null, wt ? `<em class="wait">${count(wt, tn(wt, "{n} waiting for you", "{n} waiting for you", { n: "{n}" }))}</em>` : null].filter(Boolean).join("");
  const sub = r._dim ? tt("not in this recording") : r.studio ? [tt("Music studio"), git].filter(Boolean).join(" · ") : git || (live && r.cloud_only ? tt("in the cloud") : "") || (live && !n && !wt && r.last_activity ? tt("quiet · {time}", { time: ago(r.last_activity) }) : "");
  const html = `<i style="background:${r._dim ? "#64748B" : L.R.accent}"></i><div><b>${esc(trunc(r.name, 22))}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div>${state}${live && r.overflow ? `<em class="on">+${r.overflow}</em>` : ""}`;
  if (L.html === html) return;
  L.html = html; L.el.innerHTML = html; L.w = 0;
  L.el.classList.toggle("busy", n > 0);
}

const _v = new THREE.Vector3();
// ask for the size once per round: measuring again after every moved card makes the browser lay out the whole page each time
let stageW = 0, stageH = 0;
function project(worldPos) {
  _v.copy(worldPos).project(camera);
  const w = stageW, h = stageH;
  return { x: (_v.x + 1) / 2 * w, y: (1 - _v.y) / 2 * h, ok: _v.z < 1 && _v.z > -1 && Math.abs(_v.x) < 1.15 && Math.abs(_v.y) < 1.15 };
}

// The overview stays calm: who waits for you is always written out, a room shows its name and numbers. The rest comes
// when you point at it (in the building, on a label, in the list or on a floor button), select it or zoom in.
const point = { agent: null, room: null, floor: null, zone: null, label: null, x: null, y: null };
const pointAt = (p) => Object.assign(point, { agent: null, room: null, floor: null, zone: null, label: null, x: null, y: null }, p);
const roomOf = (ag) => ag.brk || ag.data.kind === "bot" ? null : ag.data.project ?? null;
const pointAgent = (ag) => ag ? { agent: ag.id, room: roomOf(ag), floor: ag.floor } : {};
const LEGIBLE = 24;   // pixels per metre from which a figure, and so its label, is worth reading
let homeDist = Infinity;   // how far the camera is from the building in the overview
const over = (q, x, y, L, gap = 0) => Math.abs(q.x - (x + L.w / 2)) < (q.w + L.w) / 2 + gap && Math.abs(q.y - (y + L.h / 2)) < (q.h + L.h) / 2 + gap;
function layoutLabels(snap = false) {
  const O = app.office;
  if (!O) return;
  const w = stageW = stage.clientWidth, h = stageH = stage.clientHeight;
  const walk = app.view.cam === "walk";
  const placed = [], compact = app.view.floor === "all", board = score.cover(project), bx0 = Math.min(...board.map((q) => q.x - q.w / 2)), bx1 = Math.max(...board.map((q) => q.x + q.w / 2));
  if (labelsEl.classList.contains("compact") !== compact) { labelsEl.classList.toggle("compact", compact); for (const L of roomLabels) L.w = 0; }
  const panels = [...document.querySelectorAll("#floorBar, #board:not(.hidden), #recBadge:not(.hidden), #emptyBanner:not(.hidden), #askBanner:not(.hidden)")].map((el) => {
    const r = el.getBoundingClientRect(), sr = stage.getBoundingClientRect();
    return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2, w: r.width + 8, h: r.height + 8 };
  });
  const eye = camera.position, reach = Math.min(homeDist * 0.6, h / (2 * Math.tan(camera.fov * Math.PI / 360)) / LEGIBLE);
  const near = (o, at) => (o.near = at.distanceTo(eye) < reach * (o.near ? 1.08 : 1));   // a little slack, so nothing flickers on the edge
  // What you point at keeps its place and the others make room. Then who waits for you, then the rooms, then the rest.
  const isFloor = (L) => L.el.classList.contains("floor"), isPointed = (L) => compact && point.label === L && L.off;
  const layRoom = (L) => {
    const f = O.floors[L.floor], isFloorLbl = isFloor(L);
    let show = f.cur.vis > 0.6 && !walk && (app.view.floor === "all" || app.view.floor === L.floor) && !(isFloorLbl && app.view.floor !== "all") && !(isFloorLbl && app.view.roof) && !(app.view.floor === "all" && L.minor) && !(L.indoor && app.view.roof);
    const p = show ? project(f.group.localToWorld(_tmp.copy(L.pos))) : null;
    if (show && compact) {
      const close = near(L, _tmp);
      if (L.R) {
        const open = close || point.label === L || (L.R.room && (point.room === L.R.room.id || app.selectedRoom === L.R.room.id));
        if (L.open !== open) { L.open = open; L.el.classList.toggle("open", open); L.w = 0; }
      } else show = close || point.label === L || (isFloorLbl ? point.floor === L.floor : point.zone === L.key) || (point.x != null && Math.hypot(p.x - point.x, p.y - point.y) < 80);
    }
    if (!show || !p.ok) { L.el.style.display = "none"; return; }
    L.el.style.display = "";
    if (!L.w) { L.w = L.el.offsetWidth; L.h = L.el.offsetHeight; }
    const x0 = isFloorLbl ? p.x - 8 : p.x - L.w / 2;
    let x = x0, y = p.y - L.h / 2;
    if (isPointed(L)) {
      x += L.off.x; y += L.off.y;
      L.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      placed.push({ x: x + L.w / 2, y: y + L.h / 2, w: L.w, h: L.h, fixed: true });
      return;
    }
    const stack = (dir = -1) => {
      for (let g = 0; g < 6; g++) {
        const hit = placed.find((q) => over(q, x, y, L, 3));
        if (!hit) break;
        y = dir < 0 ? hit.y - hit.h / 2 - L.h - 4 : hit.y + hit.h / 2 + 4;
      }
    };
    stack();
    // never over the numbers on the scoreboard: next to it instead, on the side where the label already was, but not under a panel
    if (board.some((q) => over(q, x, y, L))) {
      const left = x + L.w / 2 < (bx0 + bx1) / 2, beside = left ? bx0 - L.w - 8 : bx1 + 8, y0 = p.y - L.h / 2;
      const edge = left ? Math.max(8, ...panels.filter((q) => q.x < w / 2 && Math.abs(q.y - p.y) < (q.h + L.h) / 2).map((q) => q.x + q.w / 2 + 4)) : beside;
      const fits = [[beside, -1], [edge, -1], [edge, 1]].some(([nx, dir]) => { x = nx; y = y0; stack(dir); return Math.abs(y - y0) < (isFloorLbl ? 40 : 70) && ![...board, ...panels, ...placed].some((q) => over(q, x, y, L)); });
      if (!fits) { L.el.style.display = "none"; return; }      // too crowded, or too far from its own floor: the floor buttons name it as well
    }
    L.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    L.off = { x: x - x0, y: y - (p.y - L.h / 2) };
    placed.push({ x: x + L.w / 2, y: y + L.h / 2, w: L.w, h: L.h, fixed: true });
  };
  const list = [];
  for (const ag of app.agents.values()) {
    const f = O.floors[ag.floor];
    const root = ag.ch.root;
    let show = root.visible && (root.parent === O.connect.riders ? O.connect.riders.visible : f.cur.vis > 0.6);
    if (walk && ag.floor !== app.walk.floor) show = false;   // walking: only who is on this floor, not who is behind the ceiling
    if (!walk && app.view.floor !== "all" && ag.floor !== app.view.floor && ag.id !== app.selected) show = false;   // looking at one floor: only who is there
    const wait = ag.data.status === "waiting", mine = roomOf(ag);
    const asked = ag.id === app.selected || ag.id === point.agent || (mine != null && (mine === point.room || mine === app.selectedRoom));
    if (show && compact) { const close = near(ag, root.getWorldPosition(_tmp)); if (!wait && !asked && !close) show = false; }
    if (show && walk && ag.brk) { root.getWorldPosition(_tmp); show = _tmp.distanceTo(eye) < 18; }
    if (show && !ag.brk && ag.data.kind === "bot" && ag.data.status === "idle") {
      root.getWorldPosition(_tmp);
      show = asked && compact || _tmp.distanceTo(eye) < (walk ? 14 : 30);
    }
    if (!show) { ag.pill.style.display = "none"; if (ag.leader) ag.leader.style.display = "none"; continue; }
    const pose = poseOf(ag);
    root.getWorldPosition(_tmp); _tmp.y += ag.ch.headHeight(pose) + (pose.act === "waiting" ? 0.45 : 0.18);
    const p = project(_tmp);
    if (!p.ok) { ag.pill.style.display = "none"; if (ag.leader) ag.leader.style.display = "none"; continue; }
    ag.pill.style.display = "";
    if (!ag.pillW) { ag.pillW = ag.pill.offsetWidth; ag.pillH = ag.pill.offsetHeight; }
    list.push({ ag, ax: p.x, ay: p.y, w: ag.pillW, h: ag.pillH, wait, asked });
  }
  // place the closest (low on screen) first; on a collision look for the nearest free spot
  // (a bit sideways or up first), never under the recording badge or the floor buttons
  list.sort((a, b) => b.asked - a.asked || b.ay - a.ay || a.ax - b.ax);
  const G = 4;
  const topMin = app.mode === "replay" ? 128 : 64;
  const blocked = [...panels, ...board];
  const free = (x, y, w, hh) => !placed.some((p) => Math.abs(p.x - x) < (p.w + w) / 2 + G && Math.abs(p.y - y) < (p.h + hh) / 2 + G)
    && !blocked.some((p) => Math.abs(p.x - x) < (p.w + w) / 2 && Math.abs(p.y - y) < (p.h + hh) / 2);
  const layPill = (it) => {
    const clampX = (x) => Math.min(w - it.w / 2 - 8, Math.max(it.w / 2 + 8, x));
    const y0 = it.ay - it.h / 2 - 9;
    let best = null;
    for (let k = 0; k < 18 && !best; k++) {
      const y = Math.max(topMin + it.h / 2, y0 - k * (it.h + G));
      const cands = [0, -0.55, 0.55, -1.05, 1.05, -1.5, 1.5].map((f) => ({ x: clampX(it.ax + f * (it.w + G)), y }));
      cands.sort((a, b) => Math.abs(a.x - it.ax) - Math.abs(b.x - it.ax));
      best = cands.find((c) => free(c.x, c.y, it.w, it.h)) || null;
    }
    // too crowded in the overview: the room label already counts them, so rather leave out than stack
    if (!best && compact && !it.wait && !it.asked) { it.ag.pill.style.display = "none"; if (it.ag.leader) it.ag.leader.style.display = "none"; it.ag.pp = null; return; }
    if (!best) best = { x: clampX(it.ax), y: Math.max(topMin + it.h / 2, y0) };
    const { x, y } = best;
    placed.push({ x, y, w: it.w, h: it.h });
    const ag = it.ag;
    if (!ag.pp || snap) ag.pp = { x, y };
    else { ag.pp.x += (x - ag.pp.x) * 0.3; ag.pp.y += (y - ag.pp.y) * 0.3; }
    ag.pill.style.transform = `translate(${(ag.pp.x - it.w / 2).toFixed(1)}px, ${(ag.pp.y - it.h / 2).toFixed(1)}px)`;
    ag.pill.style.zIndex = String(1000 + Math.round(it.ay));
    const shifted = Math.abs(ag.pp.y - (it.ay - it.h / 2 - 9)) > 4 || Math.abs(ag.pp.x - it.ax) > 4;
    ag.pill.classList.toggle("shifted", shifted);
    if (!ag.leader) { ag.leader = document.createElementNS("http://www.w3.org/2000/svg", "path"); ag.leader.setAttribute("class", "leader"); leadersEl.appendChild(ag.leader); }
    ag.leader.style.display = shifted ? "" : "none";
    if (shifted) ag.leader.setAttribute("d", `M${ag.pp.x.toFixed(1)} ${(ag.pp.y + it.h / 2).toFixed(1)}L${it.ax.toFixed(1)} ${(it.ay - 2).toFixed(1)}`);
  };
  if (compact) {
    roomLabels.filter(isPointed).forEach(layRoom);
    list.filter((it) => it.wait).forEach(layPill);
    roomLabels.filter((L) => L.R && !isPointed(L)).forEach(layRoom);
    roomLabels.filter((L) => !L.R && !isPointed(L)).forEach(layRoom);
    list.filter((it) => !it.wait).forEach(layPill);
  } else { roomLabels.forEach(layRoom); list.forEach(layPill); }
}
const _tmp = new THREE.Vector3();

// ------------------------------------------------------------------ floors, roof, cutaway
function floorTargets(O = app.office) {
  const V = app.view, walk = V.cam === "walk";
  const exploded = V.floor === "all" && !V.roof && !walk;
  return O.floors.map((_, i) => {
    const visible = V.floor === "all" ? true : i <= V.floor;
    const y = exploded ? i * (FH + GAP) : i * FH;
    return { y: visible ? y : y + 3.5, z: exploded ? -i * STAG : 0, vis: visible ? 1 : 0 };
  });
}
function animateFloors(dt) {
  const O = app.office; if (!O) return;
  const T = floorTargets();
  O.floors.forEach((f, i) => {
    const c = f.cur, t = T[i];
    c.y = damp(c.y, t.y, 4.2, dt); c.z = damp(c.z, t.z, 4.2, dt); c.vis = damp(c.vis, t.vis, 5, dt);
    if (Math.abs(c.vis - t.vis) < 0.002) c.vis = t.vis;
    f.group.position.set(0, c.y, c.z);
    f.group.visible = c.vis > 0.01;
    f.plan.update(dt, c); f.scope.setVis(c.vis); f.scope.dimScope.setVis(c.vis);
    f.agents.visible = c.vis > 0.55;
    if (f.ceiling) f.ceiling.visible = app.view.cam === "walk" && walk.floor === i && walk.ready;
  });
  const con = O.connect, cab = con.liftPoint(app.travel.u);
  con.update();
  // looking at a room up close: lift and stairs turn transparent so they cover nothing
  const near = app.view.cam !== "walk" && camera.position.distanceTo(controls.target) < 26;
  con.scope.setVis(damp(con.scope.vis, near ? 0.22 : 1, 5, dt) > 0.995 && !near ? 1 : damp(con.scope.vis, near ? 0.22 : 1, 5, dt));
  con.cabin.position.set(cab.x, cab.y, cab.z);
  con.cabin.visible = con.riders.visible = app.view.floor === "all" || app.travel.u <= app.view.floor + 0.05;
  score.place(O.top.cur, app.view.floor === "all" && app.view.cam !== "walk" && camera.position.distanceTo(score.group.position) > 24, dt);
  const roofOn = app.view.roof && app.view.floor === "all" && app.view.cam !== "walk";
  const R = O.roof, rc = R.cur;
  rc.vis = damp(rc.vis, roofOn ? 1 : 0, 4.5, dt); if (Math.abs(rc.vis - (roofOn ? 1 : 0)) < 0.002) rc.vis = roofOn ? 1 : 0;
  rc.lift = damp(rc.lift, roofOn ? 0 : 7, 4.0, dt);
  const top = O.top.cur;
  R.group.position.set(0, top.y + FH + rc.lift, top.z);
  R.group.visible = rc.vis > 0.01;
  R.scope.setVis(rc.vis); R.scope.dimScope.setVis(rc.vis);
  // cutaway: walls facing the camera fold away (only without the roof, not while walking)
  const cut = !app.view.roof && app.view.cam !== "walk";
  for (const f of O.floors) {
    for (const wall of Object.values(f.walls)) {
      const c = f.group.localToWorld(_tmp.copy(wall.c));
      const dir = camera.position.clone().sub(c).normalize();
      const facing = cut && wall.n.dot(dir) > 0.3;
      const target = facing ? 0.02 : 1;
      wall.upper.scale.y = damp(wall.upper.scale.y, target, 6, dt);
      wall.upper.visible = wall.upper.scale.y > 0.04;
    }
  }
}

function setFloor(fl) {
  const V = app.view;
  if (V.cam === "walk") {
    if (fl === "all") { exitWalk(); V.floor = "all"; frameView(); updateFloorUI(); return; }
    V.floor = fl; walkToFloor(fl); updateFloorUI(); return;
  }
  V.floor = fl;
  if (fl !== "all") V.roof = false;
  updateFloorUI();
  frameView();
}
function setRoof(on) {
  const V = app.view;
  if (V.cam === "walk") return;
  V.roof = on;
  if (on && V.floor !== "all") V.floor = "all";
  updateFloorUI();
  frameView();
}
// One button per floor; the list grows and shrinks with the building and scrolls when it gets too long.
const floorNote = (f) => f.kind === "ground" ? tt("Reception · Canteen · Bot team") + " · " + tt("Garden") : f.kind === "war" ? tt("War Room & roof terrace") : f.kind === "mixed" ? tt("{rooms} & roof terrace", { rooms: kindName(f) }) : kindName(f);
function buildFloorBar() {
  const F = app.office.floors, sig = F.map((f) => f.key).join();
  if ($("floorBtns").dataset.sig === sig) return;
  $("floorBtns").dataset.sig = sig;
  $("floorBtns").innerHTML = F.map((f) => `<button class="fb-btn" data-floor="${f.index}" title="${esc(floorNote(f))}">${esc(f.name)}${f.studio ? " ♫" : ""}</button>`).reverse().join("");
  document.body.classList.toggle("tall", F.length > 5);
  updateFloorUI();
}
function updateFloorUI() {
  const V = app.view;
  document.querySelectorAll("#floorBar [data-floor]").forEach((b) => b.classList.toggle("active", String(V.floor) === b.dataset.floor));
  const rb = $("roofBtn");
  rb.textContent = tt(V.roof ? "Roof off" : "Roof on");
  rb.classList.toggle("on", V.roof);
  rb.disabled = V.cam === "walk";
  document.querySelectorAll("#camMode [data-cam]").forEach((b) => b.classList.toggle("active", V.cam === b.dataset.cam));
  $("camPresets").classList.toggle("disabled", V.cam === "walk");
  $("walkHint").classList.toggle("hidden", V.cam !== "walk");
  const was = document.body.classList.contains("walking");
  document.body.classList.toggle("walking", V.cam === "walk");
  if (was !== (V.cam === "walk")) resize();
}

// ------------------------------------------------------------------ camera: presets, flying, damped zoom
const VIEW_AZ = 0.34, VIEW_POLAR = 0.96;
function framing() {
  const V = app.view, n = app.office?.floors.length || 3;
  if (V.floor === "all") {
    if (V.roof) return { target: new THREE.Vector3(8.5, 8.4 + (n - 3) * FH / 2, 1), dist: 92 + (n - 3) * 7 };
    const s = fullShot(floorTargets()), pad = viewPad();
    homeDist = shotDist(s, Math.max(0.6, (stage.clientWidth - pad) / stage.clientHeight));
    return { target: s.p, dist: homeDist };
  }
  if (V.floor === 0) return { target: new THREE.Vector3(10.5, 0.4, 5), dist: 66 };
  return { target: new THREE.Vector3(0, V.floor * FH + 0.6, 0.4), dist: 42 };
}
// The taller the building, the further the camera, the sun and the clouds have to move along.
function fitWorld(off) {
  const more = off.floors.length - 3;
  controls.maxDistance = 140 + more * 28; camera.far = 400 + more * 40; camera.updateProjectionMatrix();
  Object.assign(sun.shadow.camera, { left: -40 - more * 2, right: 40 + more * 2, top: 38 + more * 8.5, bottom: -38, far: 140 + more * 14 }); sun.shadow.camera.updateProjectionMatrix();
  sky.fit(more);
}
let camTween = null;
function tweenCamera(pos, target, dur = 1.1, after) {
  camTween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: target.clone(), k: 0, dur, after };
}
function sphericalPos(target, dist, az, polar) {
  return new THREE.Vector3(target.x + dist * Math.sin(polar) * Math.sin(az), target.y + dist * Math.cos(polar), target.z + dist * Math.sin(polar) * Math.cos(az));
}
function currentAngles() {
  const off = camera.position.clone().sub(controls.target);
  const s = new THREE.Spherical().setFromVector3(off);
  return { az: s.theta, polar: s.phi, dist: s.radius };
}
function frameView(preset = null) {
  if (app.view.cam === "walk") return;
  const f = framing();
  let { az, polar } = currentAngles();
  if (preset === "3d" || preset === "reset" || !app._framedOnce) { az = VIEW_AZ; polar = VIEW_POLAR; }
  if (preset === "top") { az = 0; polar = 0.06; }
  if (polar < 0.3 && preset !== "top") polar = Math.max(polar, 0.06);
  app._framedOnce = true;
  zoomTarget = f.dist;
  tweenCamera(sphericalPos(f.target, f.dist, az, polar), f.target, 1.2);
}
function flyTo(worldPos, dist = 11) {
  if (app.view.cam === "walk") return;
  let { az, polar } = currentAngles();
  polar = Math.min(Math.max(polar, 0.55), 1.15);
  zoomTarget = dist;
  tweenCamera(sphericalPos(worldPos, dist, az, polar), worldPos, 1.1);
}
function flyGarden() { if (app.view.cam === "walk") return; flyTo(app.office.garden.center.clone(), 44); }
let zoomTarget = null;
renderer.domElement.addEventListener("wheel", (e) => {
  e.preventDefault();
  if (app.tour) return;
  if (app.view.cam === "walk") { camera.fov = Math.min(75, Math.max(35, camera.fov + e.deltaY * 0.02)); camera.updateProjectionMatrix(); return; }
  const d = zoomTarget ?? camera.position.distanceTo(controls.target);
  zoomTarget = Math.min(controls.maxDistance, Math.max(controls.minDistance, d * Math.exp(e.deltaY * 0.0012)));
}, { passive: false });

// ------------------------------------------------------------------ walking inside (eye level)
const walk = { floor: 1, x: 0, z: 4, yaw: 0, pitch: -0.05, keys: new Set(), goal: null, ready: false };
const EYE = 1.62, RADIUS = 0.32;
function walkEye() {
  const f = app.office.floors[walk.floor];
  return new THREE.Vector3(walk.x, f.cur.y + EYE, walk.z + f.cur.z);
}
function walkLook(eye) {
  const cp = Math.cos(walk.pitch);
  return eye.clone().add(new THREE.Vector3(-Math.sin(walk.yaw) * cp, Math.sin(walk.pitch), -Math.cos(walk.yaw) * cp));
}
function enterWalk() {
  const V = app.view;
  if (V.cam === "walk" || !app.office) return;
  V.prevFloor = V.floor;
  const fl = V.floor === "all" ? 1 : V.floor;
  V.cam = "walk"; V.floor = fl; V.roof = false;
  walk.floor = fl;
  const st = app.office.floors[fl].start;
  walk.x = st.x; walk.z = st.z; walk.yaw = st.yaw; walk.pitch = -0.08; walk.goal = null; walk.ready = false;
  controls.enabled = false;
  camera.near = 0.05; camera.updateProjectionMatrix();
  fovTarget = 62;
  // after the flight the camera is at eye level in the stacked view
  const eye = new THREE.Vector3(walk.x, fl * FH + EYE, walk.z);
  tweenCamera(eye, walkLook(eye), 1.5, () => { walk.ready = true; });
  updateFloorUI();
}
function exitWalk() {
  const V = app.view;
  if (V.cam !== "walk") return;
  V.cam = "overview";
  V.floor = V.prevFloor ?? "all";
  walk.keys.clear(); walk.goal = null; walk.ready = false;
  controls.enabled = true;
  camera.near = 0.5; camera.updateProjectionMatrix();
  fovTarget = 34;
  // put the target back around the building, then fly back
  const f = framing();
  controls.target.copy(walkEye());
  zoomTarget = f.dist;
  tweenCamera(sphericalPos(f.target, f.dist, VIEW_AZ, VIEW_POLAR), f.target, 1.4);
  updateFloorUI();
}
function walkToFloor(fl) {
  walk.floor = fl; walk.ready = false; walk.goal = null;
  const st = app.office.floors[fl].start;
  walk.x = st.x; walk.z = st.z; walk.yaw = st.yaw; walk.pitch = -0.08;
  const eye = new THREE.Vector3(walk.x, fl * FH + EYE, walk.z);
  tweenCamera(eye, walkLook(eye), 1.2, () => { walk.ready = true; });
}
function collide(nx, nz) {
  const cols = app.office.floors[walk.floor].colliders;
  const garden = walk.floor === 0, south = garden && walk.z > D / 2, out = garden && (south || nx > W / 2);
  if (south) nx = Math.max(GARDEN.x0 + 0.9, nx);   // next to the building the hedge keeps you in the garden
  nx = Math.min(garden ? GARDEN.x1 - 0.8 : W / 2 - 0.25 - RADIUS, Math.max(-W / 2 + 0.25 + RADIUS, nx));
  nz = Math.min((out ? GARDEN.z1 - 0.6 : D / 2 - 0.2) - RADIUS, Math.max((out ? GARDEN.z0 + 0.7 : -D / 2 + 0.25) + RADIUS, nz));
  for (let it = 0; it < 3; it++) {
    for (const [x0, x1, z0, z1] of cols) {
      const cx = Math.min(x1, Math.max(x0, nx)), cz = Math.min(z1, Math.max(z0, nz));
      const dx = nx - cx, dz = nz - cz, d2 = dx * dx + dz * dz;
      if (d2 < RADIUS * RADIUS) {
        if (d2 > 1e-8) { const d = Math.sqrt(d2), push = (RADIUS - d) / d; nx += dx * push; nz += dz * push; }
        else { // inside an obstacle: shortest way out
          const opts = [[x0 - RADIUS - nx, 0], [x1 + RADIUS - nx, 0], [0, z0 - RADIUS - nz], [0, z1 + RADIUS - nz]].sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
          nx += opts[0][0]; nz += opts[0][1];
        }
      }
    }
  }
  return [nx, nz];
}
function walkUpdate(dt) {
  if (!walk.ready || camTween) return;
  const k = walk.keys;
  let fx = 0, fz = 0;
  if (k.has("w") || k.has("arrowup")) fz += 1;
  if (k.has("s") || k.has("arrowdown")) fz -= 1;
  if (k.has("a") || k.has("arrowleft")) fx -= 1;
  if (k.has("d") || k.has("arrowright")) fx += 1;
  const speed = (k.has("shift") ? 4.2 : 2.4) * dt;
  let mx = 0, mz = 0;
  if (fx || fz) {
    walk.goal = null;
    const l = Math.hypot(fx, fz); fx /= l; fz /= l;
    const sy = Math.sin(walk.yaw), cy = Math.cos(walk.yaw);
    mx = (-sy * fz + cy * fx) * speed; mz = (-cy * fz - sy * fx) * speed;
  } else if (walk.goal) {
    const dx = walk.goal.x - walk.x, dz = walk.goal.z - walk.z, dist = Math.hypot(dx, dz);
    if (dist < 0.08) walk.goal = null;
    else {
      const s = Math.min(dist, 2.2 * dt);
      mx = dx / dist * s; mz = dz / dist * s;
      // gently turn along with the walking direction
      const want = Math.atan2(-dx, -dz);
      let dy = want - walk.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      walk.yaw += dy * Math.min(1, dt * 2.5);
    }
  }
  if (mx || mz) {
    const [nx, nz] = collide(walk.x + mx, walk.z + mz);
    const moved = Math.hypot(nx - walk.x, nz - walk.z);
    if (walk.goal && moved < Math.hypot(mx, mz) * 0.2) walk.goal = null;   // stuck against an obstacle
    walk.x = nx; walk.z = nz;
  }
  const eye = walkEye();
  camera.position.copy(eye);
  camera.lookAt(walkLook(eye));
}
let fovTarget = 34;

// ------------------------------------------------------------------ pointing & clicking (raycasting)
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function pickAt(cx, cy) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const O = app.office; if (!O) return null;
  const roots = [...app.agents.values()].filter((ag) => ag.ch.root.visible && (ag.ch.root.parent === O.connect.riders || O.floors[ag.floor].cur.vis > 0.6)).map((ag) => ag.ch.root);
  const hitsA = ray.intersectObjects(roots, true);
  const pick = O.pickables.filter((p) => { const f = O.floors.find((fl) => { let q = p.parent; while (q && q !== fl.content) q = q.parent; return !!q; }); return !f || f.cur.vis > 0.6; });
  const hitsR = ray.intersectObjects(pick, false);
  const hitS = score.group.visible ? ray.intersectObject(score.face)[0] : null;
  if (hitS && !(hitsA[0]?.distance < hitS.distance) && !(hitsR[0]?.distance < hitS.distance)) return { type: "score", point: hitS.point };
  if (hitsA.length && (!hitsR.length || hitsA[0].distance < hitsR[0].distance + 0.6)) return { type: "agent", id: hitsA[0].object.userData.agentId, point: hitsA[0].point };
  if (hitsR.length) {
    const o = hitsR[0].object;
    return { type: o.userData.pick, id: o.userData.roomId, zone: o.userData.zone, floor: o.userData.floor, point: hitsR[0].point, object: o };
  }
  return null;
}
function floorPointAt(cx, cy) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const f = app.office.floors[walk.floor];
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -f.cur.y);
  const p = new THREE.Vector3();
  if (!ray.ray.intersectPlane(plane, p)) return null;
  if (p.distanceTo(camera.position) > 30) return null;
  return { x: p.x, z: p.z - f.cur.z };
}
let down = null;
const cv = renderer.domElement;
cv.addEventListener("pointerdown", (e) => {
  down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, button: e.button };
  if (app.view.cam === "walk") cv.setPointerCapture(e.pointerId);
  if (camTween && app.view.cam !== "walk") camTween = null;   // the user takes over
  if (app.view.cam !== "walk") zoomTarget = null;
});
cv.addEventListener("pointermove", (e) => {
  if (down) {
    const dx = e.clientX - (down.lx ?? down.x), dy = e.clientY - (down.ly ?? down.y);
    down.lx = e.clientX; down.ly = e.clientY;
    down.moved += Math.abs(dx) + Math.abs(dy);
    if (app.view.cam === "walk" && walk.ready) {
      walk.yaw += dx * 0.0042;
      walk.pitch = Math.max(-1.2, Math.min(1.2, walk.pitch + dy * 0.0042));
      walk.goal = null;
    }
    return;
  }
  hoverAt(e.clientX, e.clientY);
});
cv.addEventListener("pointerup", (e) => {
  const d = down; down = null;
  if (app.tour || !d || d.moved > 6 || d.button !== 0) return;
  const hit = pickAt(e.clientX, e.clientY);
  if (app.view.cam === "walk") {
    if (hit?.type === "agent") { openAgent(hit.id, false); return; }
    if (hit?.type === "leave") { leave.show(true); return; }
    const p = floorPointAt(e.clientX, e.clientY);
    if (p) walk.goal = p;
    return;
  }
  if (hit?.type === "score") { overview.show(true); return; }
  if (hit?.type === "leave") { leave.show(true); return; }
  if (!hit) { closeDrawer(); return; }
  if (hit.type === "agent") openAgent(hit.id, true);
  else if (hit.type === "room" && hit.id) openRoom(hit.id, true);
  else closeDrawer();
});
let hoverT = 0;
function hoverAt(x, y) {
  const now = performance.now();
  if (now - hoverT < 60) return;
  hoverT = now;
  if (app.tour) { cv.style.cursor = "default"; pointAt({}); return; }
  const hit = pickAt(x, y);
  const clickable = hit && (hit.type === "agent" || hit.type === "score" || hit.type === "leave" || (hit.type === "room" && hit.id));
  cv.style.cursor = clickable ? "pointer" : app.view.cam === "walk" ? (hit ? "crosshair" : "grab") : "grab";
  for (const ag of app.agents.values()) ag.pill?.classList.toggle("hover", hit?.type === "agent" && hit.id === ag.id);
  const r = cv.getBoundingClientRect();
  pointAt({ x: x - r.left, y: y - r.top, ...(hit?.type === "agent" ? pointAgent(app.agents.get(hit.id)) : hit ? { room: hit.id ?? null, floor: hit.floor ?? null, zone: hit.zone ?? null } : {}) });
}
// pointing at a label, a row of the list or a floor button counts as well; anywhere else outside the picture points at nothing
for (const type of ["pointerover", "focusin"]) document.addEventListener(type, (e) => {
  if (e.target === cv || down) return;
  const el = e.target.closest?.(".p3, .rl, [data-agent], [data-room], #floorBar [data-floor]"), L = el?._label, d = el?.dataset;
  pointAt(app.tour || !el ? {} : el._ag ? pointAgent(el._ag) : L ? { label: L, room: L.R?.room?.id ?? null, floor: L.R ? L.floor : null }
    : d.agent ? pointAgent(app.agents.get(d.agent)) : d.room ? { room: d.room, floor: roomGeom(d.room)?.floor ?? null } : d.floor && d.floor !== "all" ? { floor: +d.floor } : {});
});
document.documentElement.addEventListener("pointerleave", () => pointAt({}));

// ------------------------------------------------------------------ main loop
// On the way between floors: step in, ride and step out, or take the stairs.
function travelTick(ag, step) {
  const O = app.office, C3 = O.connect, t = ag.trip, end = ag.path[0];
  const turn = (dx, dz) => { if (Math.hypot(dx, dz) > 1e-4) ag.rotTarget = Math.atan2(dx, dz); };
  if (t.phase === "wait") { turn(1, 0); return; }
  if (ag.ch.root.parent !== C3.riders) C3.riders.add(ag.ch.root);
  t.world ||= new THREE.Vector3();
  const leave = () => {
    ag.floor = t.to; ag.pos = { x: end[0], z: end[1] }; ag.path.shift(); ag.trip = null; ag.y = 0;
    O.floors[ag.floor].agents.add(ag.ch.root);
    if (ag.reroute) { ag.reroute = false; ag.path = route({ ...ag.pos, floor: ag.floor }, ag.spot, ag.id); }
  };
  if (t.kind === "stairs") {
    const up = t.to > t.from, lo = Math.min(t.from, t.to), p0 = C3.stairPoint(lo, 0);
    t.k = Math.min(1, t.k + step * 1.2 / p0.len);
    const p = C3.stairPoint(lo, up ? t.k : 1 - t.k);
    t.world.set(p.x, p.y, p.z); turn(up ? p.dx : -p.dx, up ? p.dz : -p.dz);
    if (t.k >= 1) leave();
    return;
  }
  const c = C3.liftPoint(app.travel.u), [sx, sz] = seatOf(t);
  if (t.phase === "ride") { t.world.set(c.x + sx, c.y + 0.1, c.z + sz); turn(-1, 0); return; }
  // stepping in and out between corridor and cabin
  const from = t.phase === "board" ? [LIFT_LAND[0], LIFT_LAND[1]] : [LIFT.x + sx, LIFT.z + sz], to = t.phase === "board" ? [LIFT.x + sx, LIFT.z + sz] : [end[0], end[1]];
  t.k = Math.min(1, t.k + step / Math.hypot(to[0] - from[0], to[1] - from[1]));
  const fz = c.z - LIFT.z;
  t.world.set(from[0] + (to[0] - from[0]) * t.k, c.y + 0.05, fz + from[1] + (to[1] - from[1]) * t.k); turn(to[0] - from[0], to[1] - from[1]);
  if (t.k >= 1) { t.k = 0; if (t.phase === "board") t.phase = "ride"; else leave(); }
}

function tick(now) {
  const dt = Math.min(0.1, Math.max(0, (now - app.lastFrame) / 1000));
  app.lastFrame = now;
  if (app.mode === "replay") replayTick(dt);
  let arrived = false;
  const O_ = app.office;
  app.clock = now / 1000;
  const sm = speedMul();
  if (O_) app.travel.update(dt, app.agents.values(), sm, [...app.agents.values()].some((x) => x.trip?.kind === "lift" && hurry(x)));
  const tall = 1.8 * renderer.domElement.clientHeight / (2 * Math.tan(camera.fov * Math.PI / 360));
  for (const ag of app.agents.values()) {
    if (ag.trip) travelTick(ag, (hurry(ag) ? 4.6 : 1.7) * sm * dt);
    else if (ag.path.length) {
      let step = (hurry(ag) ? 4.6 : 1.7) * sm * dt;
      while (step > 0 && ag.path.length) {
        const [tx, tz, to, kind] = ag.path[0];
        if (to != null) { app.travel.start(ag, kind, to); break; }
        const dx = tx - ag.pos.x, dz = tz - ag.pos.z, dist = Math.hypot(dx, dz);
        if (dist > 1e-4) ag.rotTarget = Math.atan2(dx, dz);
        if (dist <= step) { ag.pos = { x: tx, z: tz }; ag.path.shift(); step -= dist; }
        else { ag.pos = { x: ag.pos.x + dx / dist * step, z: ag.pos.z + dz / dist * step }; step = 0; }
      }
      if (!ag.path.length) arrived = true;
    } else if (sportMove(ag.brk && ag.spot.act, 0)?.rot == null) ag.rotTarget = ag.spot.rot;
    let dr = (ag.rotTarget ?? ag.rot) - ag.rot;
    while (dr > Math.PI) dr -= 2 * Math.PI; while (dr < -Math.PI) dr += 2 * Math.PI;
    ag.rot += dr * Math.min(1, dt * 9);
    ag.pop = Math.min(1, ag.pop + dt * 2.5);
    const r = ag.ch.root;
    ag.y = damp(ag.y, ag.path.length ? 0 : ag.spot.y || 0, 9, dt);
    if (ag.trip?.world) r.position.copy(ag.trip.world); else r.position.set(ag.pos.x, ag.y, ag.pos.z);
    // athletes move back and forth a little on their spot
    const mv = ag.brk && !ag.path.length && !ag.trip ? sportMove(ag.spot.act, app.clock) : null;
    ag.mv = damp(ag.mv || 0, mv ? 1 : 0, 6, dt);
    if (mv) { r.position.x += (mv.x || 0) * ag.mv; r.position.z += (mv.z || 0) * ag.mv; if (mv.rot != null) ag.rotTarget = mv.rot; }
    r.rotation.y = ag.rot;
    r.scale.setScalar((easeInOut(ag.pop) * 0.999 + 0.001) * ag.scale);
    ag.ch.setSelected(app.selected === ag.id);
    ag.ch.setGround(ag.trip ? 0 : ag.y / ag.scale, ag.brk && !ag.path.length && ag.spot.pose === "lie");
    // far away (smaller than about 120 pixels) the lighter version is enough
    const px = r.scale.y * tall / Math.max(0.5, camera.position.distanceTo(r.getWorldPosition(_tmp)));
    if (px > 130) ag.ch.setDetail(true); else if (px < 110) ag.ch.setDetail(false);
    ag.ch.update(dt, poseOf(ag));
  }
  if (arrived) refreshVisuals();
  animateFloors(dt);
  ambient(now / 1000, dt);
  sky.update(now / 1000, dt);
  // camera
  if (app.tour) tourTick(dt);
  else if (camTween) {
    camTween.k = Math.min(1, camTween.k + dt / camTween.dur);
    const e = easeInOut(camTween.k);
    camera.position.lerpVectors(camTween.p0, camTween.p1, e);
    const tgt = new THREE.Vector3().lerpVectors(camTween.t0, camTween.t1, e);
    if (app.view.cam !== "walk") controls.target.copy(tgt);
    camera.lookAt(tgt);
    if (camTween.k >= 1) { const after = camTween.after; camTween = null; after && after(); }
  } else if (app.view.cam === "walk") {
    walkUpdate(dt);
  } else {
    if (zoomTarget != null) {
      const off = camera.position.clone().sub(controls.target);
      const d = off.length(), nd = damp(d, zoomTarget, 7, dt);
      camera.position.copy(controls.target).add(off.multiplyScalar(nd / d));
      if (Math.abs(nd - zoomTarget) < 0.01) zoomTarget = null;
    }
    controls.update();
  }
  if (Math.abs(camera.fov - fovTarget) > 0.05) { camera.fov = damp(camera.fov, fovTarget, 4, dt); camera.updateProjectionMatrix(); }
  watchView(now);
  if (!app.manual) keepSmooth(now);
  if (frameNr++ % (smooth.scale < 0.7 ? 12 : 3) === 0 || app.manual) renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  layoutLabels();
}
// Full speed while someone operates the picture, while the camera moves and during the presentation. Otherwise at most
// 30 frames per second: the office stays alive with about half the work.
const CALM_MS = 1000 / 30, pace = { busyUntil: 0, calm: false, x: 0, y: 0, z: 0, qx: 0, qy: 0, fov: 0 };
const stayBusy = (ms = 1500) => { pace.busyUntil = Math.max(pace.busyUntil, performance.now() + ms); };
for (const type of ["pointerdown", "pointermove", "wheel", "keydown", "keyup", "touchmove", "resize"]) window.addEventListener(type, () => stayBusy(), { capture: true, passive: true });
function watchView(now) {
  const p = camera.position, q = camera.quaternion;
  if (Math.abs(p.x - pace.x) + Math.abs(p.y - pace.y) + Math.abs(p.z - pace.z) + Math.abs(q.x - pace.qx) + Math.abs(q.y - pace.qy) + Math.abs(camera.fov - pace.fov) > 1e-3) pace.busyUntil = Math.max(pace.busyUntil, now + 300);
  Object.assign(pace, { x: p.x, y: p.y, z: p.z, qx: q.x, qy: q.y, fov: camera.fov });
}
function loop(now) {
  if (app.manual) return;
  requestAnimationFrame(loop);
  const calm = !(now < pace.busyUntil || app.tour || camTween || zoomTarget != null || walk.keys.size || walk.goal);
  if (calm !== pace.calm) { pace.calm = calm; smooth.t = now; smooth.n = 0; }
  if (calm && now - app.lastFrame < CALM_MS - 3) return;   // 3 ms of slack: screens do not tick exactly on time
  tick(now);
}
// If the computer cannot keep up (more than 30 ms per frame on average), draw a little less sharp; with room to spare, sharper again.
// At the calm pace 33 ms per frame is normal, so only frames that come clearly too late count there.
const smooth = { t: 0, n: 0, scale: 1, good: 0 };
function keepSmooth(now) {
  if (document.hidden || now - smooth.t > 4000) { smooth.t = now; smooth.n = 0; return; }
  if (++smooth.n < 60 && now - smooth.t < 2000) return;
  const ms = (now - smooth.t) / smooth.n, old = smooth.scale;
  smooth.t = now; smooth.n = 0; smooth.good = ms < (pace.calm ? CALM_MS + 2 : 18) ? smooth.good + 1 : 0;
  if (ms > (pace.calm ? 45 : 30)) smooth.scale = Math.max(0.55, old * 0.85); else if (smooth.good >= 20 && old < 1) { smooth.scale = Math.min(1, old / 0.85); smooth.good = 0; }
  if (smooth.scale !== old) { renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1) * smooth.scale); resize(); }
}
let screenT = 0, eqT = 0, frameNr = 0;
function drawScore(t) {
  const st = app.live; if (!st) return;
  const c = st.counts, stats = st.stats?.total ? st.stats : null, live = {};
  if (stats) { const part = new Map(stats.projects.map((p) => [p.id, p.part])); for (const b of st.board) if (b.active) { const p = part.get(b.id) || "Other"; live[p] = (live[p] || 0) + b.active; } }
  score.draw({ active: c.active, projects: c.projects_active, cloud: c.cloud_active || 0, idle: c.idle, waiting: c.waiting, clock: fmtHM(nowSec()), page: Math.floor(t / 14) % 2, stats: stats && { total: stats.total, parts: stats.parts, compare: stats.compare, factor: stats.factor }, live });
}
function ambient(t, dt) {
  drawScore(t);
  const O = app.office; if (!O) return;
  const present = new Set();
  for (const ag of app.agents.values()) if (ag.brk && !ag.path.length) present.add(ag.spot.key);
  O.garden.update(t, dt, present);
  if (t - screenT > 0.14) { screenT = t; const used = new Set(); for (const ag of app.agents.values()) for (const m of ag.spot.monitor || []) if (m.lit) used.add(m.onMat.map); for (const [k, tex] of Object.entries(SCREENS)) if (used.has(tex)) drawScreen(k, tex, t); }
  // busy rooms glow; amber when someone is waiting for you
  let music = false;
  for (const R of O.rooms) {
    let act = 0, wait = 0;
    if (R.room && !R.room._dim) for (const ag of app.agents.values()) if (ag.data.project === R.room.id) { if (ag.data.status === "active") act++; else if (ag.data.status === "waiting") wait++; }
    if (!act && app.mode === "live" && R.room?.active) act = 1;
    R.glow = damp(R.glow, act ? 1 : wait ? 0.7 : 0, 3, dt);
    const vis = O.floors[R.floor].cur.vis;
    R.edgeM.color.set(act ? "#34D399" : wait ? "#F59E0B" : R.accent);
    R.edgeM.opacity = vis * R.glow * (0.72 + Math.sin(t * 2.6 + R.i) * 0.28);
    if (R.studio) { R.studio.update(!!act, dt); if (act) music = true; }
    R.halo.material.opacity = vis * R.glow * 0.14 * (1 - lampPower.value);   // in the evening only the room light has a colour
  }
  if (music && t - eqT > 0.08) { eqT = t; tickEq(t); }
  for (const m of [...O.rooms.flatMap((r) => r.desks.map((d) => d.monitor)), ...(O.ground?.slots || []).map((s) => s.monitor), ...(O.ground?.dirSlot?.monitors || [])]) {
    const target = m.lit ? 0.55 + Math.sin(t * 2 + m.screen.id) * 0.12 : 0;
    m.glow.material.opacity += (target - m.glow.material.opacity) * 0.1;
  }
  O.ground?.steam.forEach((s, i) => { const k = (t * 0.5 + i / 3) % 1; s.position.y = 0.15 + k * 0.5; s.scale.setScalar(0.6 + k); s.material.opacity = 0.35 * (1 - k); });
  for (const R of O.rooms) for (const l of Object.values(R.board.lamps)) if (l.lit) l.halo.material.opacity = 0.7 + Math.sin(t * (R.board.state.includes("fail") ? 7 : 3)) * 0.25;
  if (O.roof.sign) O.roof.sign.children.forEach((c) => { if (c.isSprite) c.material.opacity = O.roof.cur.vis * (0.38 + Math.sin(t * 1.3) * 0.08); });
}

// ------------------------------------------------------------------ live
function applyLive(raw) {
  app.raw = raw;
  const st = app.masked ? { ...mask(raw), masked: true } : raw;
  app.live = st;
  app.serverSkew = st.now - Date.now() / 1000;
  if (app.mode !== "live") { updateSources(st); return; }
  const firstSync = app.agentsMode !== "live";
  renderLayout(st.rooms, st.bots, 4);
  const list = st.agents.map((a) => ({ ...a, test_result_now: a.activity === "testing" ? (a.test_t && a.tool_t && a.test_t >= a.tool_t - 1 ? a.test_result : null) : null })).concat(st.bots);
  if (!firstSync) for (const a of list) if (a.status !== "idle" && !app.agents.has(a.id)) a._enterFrom = true;   // new work comes in through the door
  syncAgents(list);
  renderBoard(st);
  updateCounters(st);
  drawLeaveBoard(leaveTex, st.leave);
  $("leaveBtn").querySelector("b").textContent = st.leave ? st.leave.leave + st.leave.holiday || "" : "";
  overview.update(st);
  updateSources(st);
  const asks = st.blocked || [];      // macOS asks you something; until you answer these folders stay closed to the office
  $("askBanner").classList.toggle("hidden", !asks.length);
  if (asks.length) $("askSub").textContent = tt("Look for the macOS window with the button Allow. It may be behind this one. Until then branches, changes and commits from {places} are missing; the rest of the office keeps running.", { places: asks.filter(Boolean).join(", ") || tt("a protected folder") });
  const quiet = st.counts.active + st.counts.waiting === 0;
  $("emptyBanner").classList.toggle("hidden", !quiet);
  if (quiet) {
    const last = st.agents.reduce((m, a) => (a.last_t || 0) > (m?.last_t || 0) ? a : m, null);
    const room = last && st.rooms.find((r) => r.id === last.project);
    $("emptySub").textContent = last ? room ? tt("Last activity {time} in {room}", { time: ago(last.last_t), room: room.name }) : tt("Last activity {time}", { time: ago(last.last_t) }) : (st.leave?.leave || 0) + (st.leave?.holiday || 0) ? tt("No work in the past day. Your quiet projects are under On leave.") : tt("No sessions found yet in the configured sources.");
  }
  if (app.selected || app.selectedRoom) refreshDrawer();
}
const chip = (ico, n, label, cls = "") => `<span class="chip ${cls}">${ico}<b>${n}</b>${label}</span>`;
function updateCounters(st) {
  const c = st.counts;
  $("counters").innerHTML =
    chip(`<i class="dot s-active"></i>`, c.active, tt("active"), c.active ? "hot" : "") +
    chip(`<i class="dot s-waiting"></i>`, c.waiting, tt("waiting for you"), c.waiting ? "warn" : "") +
    chip(`<i class="dot s-pause"></i>`, c.idle, tt("on a break")) +
    chip(`<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21V8l9-5 9 5v13"/><path d="M9 21v-6h6v6"/></svg>`, c.projects_active, tn(c.projects_active, "project", "projects")) +
    (c.cloud_active ? chip("☁️ ", c.cloud_active, "cloud", "hot") : "") +
    (c.bots ? "" : "<!--") + chip(`<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="8" width="14" height="11" rx="4"/><path d="M12 4v4M9 13h.01M15 13h.01"/></svg>`, c.bots, tn(c.bots, "bot", "bots")) + (c.bots ? "" : "-->");
  if (c.projects_without_room) $("counters").innerHTML += `<span class="chip warn" title="${esc(tt("The building shows at most {n} projects at once. These projects do work and count in all figures.", { n: st.rooms.length }))}"><b>${c.projects_without_room}</b>${esc(tn(c.projects_without_room, "project does not fit in view", "projects do not fit in view"))}</span>`;
  $("counters").dataset.sig = "";
  $("subline").textContent = [UI.sample && !app.masked ? "" : app.masked ? tt("Privacy mode") : "Live", tt("updated {time}", { time: fmtTime(st.now) }), tn(c.processes, "{n} live process", "{n} live processes"), app.widgetQuiet ? tt("note: the iPhone widget gets no new status") : ""].filter(Boolean).join(" · ");
}
function updateSources(st) {
  const s = st.sources || {};
  $("legendSrc").textContent = [tt("Sources: {a} Claude sessions", { a: s.claude?.files ?? 0 }), tt("{n} Codex sessions", { n: s.codex?.files ?? 0 }), tn(st.counts.processes, "{n} live process", "{n} live processes"),
    s.cloud?.configured ? tt(s.cloud.ok ? "cloud connected" : "cloud unreachable right now") : tt("cloud off"), s.cloud?.codex_ok && tt("Codex cloud connected"), st.counts.hidden && tt("{n} older sessions not shown", { n: st.counts.hidden })].filter(Boolean).join(" · ");
}
// Project board: every project with a recent session, even when no room is free.
const DOING = { reading: "is reading", coding: "is editing", testing: "is testing", running: "is running", thinking: "is thinking", waiting: "is waiting for you" };
function renderBoard(st) {
  const row = (b) => {
    const lines = b.doing.map((d) => {
      const tgt = d.activity === "thinking" || d.activity === "waiting" ? "" : trunc(d.target || d.tool, 30);
      return `<div class="bl ${d.status}"><span>${d.place === "cloud" ? "☁️ " : ""}${d.kind === "claude" ? "Claude" : "Codex"}${d.sub ? " subagent" : ""} ${esc(tt(DOING[d.activity] || d.activity))}</span>${tgt ? `<code>${esc(tgt)}</code>` : ""}${lasting(d) ? `<em>${lasting(d)}</em>` : ""}</div>`;
    }).join("");
    return `<button class="br ${b.active ? "active" : b.waiting ? "waiting" : "idle"}" data-room="${b.room ? esc(b.id) : ""}"><i class="dot s-${b.active ? "active" : b.waiting ? "waiting" : "idle"}"></i><div class="bn"><b>${esc(trunc(b.name, 28))}</b>${lines || ""}${b.room || !(b.active + b.waiting) ? "" : `<small>${esc(tt("no free room, but working"))}</small>`}</div>${b.active + b.waiting ? "" : `<time>${esc(since(b.last_activity))}</time>`}</button>`;
  };
  const sec = (title, list, empty = "") => list.length || empty ? `<div class="bt">${title}<span>${list.length}</span></div>${list.map(row).join("") || `<div class="be">${empty}</div>`}` : "";
  const find = $("boardFind").value.trim();
  const B = (st.board || []).filter((b) => !find || matches(find, b.name, ...b.doing.map((d) => `${d.kind}${d.sub ? " subagent" : ""}${d.place === "cloud" ? " cloud" : ""}`)));
  const html = sec(tt("At work now"), B.filter((b) => b.active), find ? "" : tt("Nothing is running now. Everyone is on a break.")) + sec(tt("Waiting for you"), B.filter((b) => !b.active && b.waiting)) + sec(tt("Last 24 hours"), B.filter((b) => !b.active && !b.waiting).slice(0, find ? 99 : 12));
  const data = listData(st, Object.fromEntries([...app.agents.values()].filter((ag) => ag.brk).map((ag) => [ag.id, `${BREAKS[ag.brk.seat.kind].ico} ${tt(PLACES[ag.brk.seat.area])}`])), leave.away());
  app.list_ = data; sendList();
  const shownHtml = app.tab === "agents" ? listHtml(data, app.selected, find) + (find ? "" : botLinks(st)) : html + awayHtml(data, find, B.length);
  if (app.boardHtml === shownHtml) return;
  app.boardHtml = shownHtml; $("boardBody").innerHTML = shownHtml;
}
const PLACES = { gym: "in the gym", yoga: "in the yoga space", garden: "in the garden", canteen: "in the canteen", terrace: "on the roof terrace", lounge: "in the lounge" };
// Separate window: gets the same list (without names in privacy mode) and only sends back who was clicked.
const wire = new BroadcastChannel("agents-office");
const sendList = () => { if (app.list_ && app.mode === "live") wire.postMessage({ list: app.list_, selected: app.selected }); };
wire.onmessage = ({ data }) => { if (data.hello) sendList(); else if (data.focus) focusAgent(data.focus); else if (data.look) leave.look(); else if (data.leave) leave.show(true, data.leave); };
$("popBtn").addEventListener("click", () => window.open("agents.html", "agents-office-list", "width=400,height=780"));
$("boardTabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]"); if (!b) return;
  app.tab = b.dataset.tab;
  for (const x of $("boardTabs").children) { x.classList.toggle("active", x === b); x.setAttribute("aria-selected", x === b); }
  if (app.live) renderBoard(app.live);
  $("boardBody").scrollTop = 0;
});
// The search field is outside the list itself: that is refreshed every two seconds, what you type stays.
const findBoard = (text) => { if (text != null) $("boardFind").value = text; if ($("boardFind").value.trim()) leave.look(); if (app.live) renderBoard(app.live); $("boardBody").scrollTop = 0; };
$("boardFind").addEventListener("input", () => findBoard());
$("boardFind").addEventListener("keydown", (e) => { if (e.key === "Escape" && e.target.value) { e.preventDefault(); e.stopPropagation(); findBoard(""); } });
// Muse, Dots and Grok Bot run in their maker's cloud and report through a secret link of their own.
const BOT_ASK = "Use the Agents Office connector. Call the tool report_status with status busy as soon as you start a task, and again at least every 20 minutes while you are working. Use status waiting when you are waiting for my answer and status done when you are finished. Only send a short project name and the kind of work, never content, file names or names of people.";
function botLinks(st) {
  if (app.masked || UI.sample || !st.sources?.cloud?.configured) return "";
  const rows = [["muse", "Muse"], ["dots", "Dots"], ["grok", "Grok Bot"]].map(([id, name]) => {
    const b = st.bots.find((x) => x.id === "bot-" + id);
    return `<div class="bk"><b>${name}</b><small>${b ? esc(tt("reported {time}", { time: ago(b.last_t) })) : esc(tt("nothing reported yet"))}</small><button data-bot="${id}">${esc(tt("Copy link"))}</button></div>`;
  }).join("");
  return `<details class="ag bots"${app.botsOpen ? " open" : ""}><summary>${esc(tt("Connect Muse, Dots and Grok Bot"))}</summary>${rows}<p>${esc(tt("Add the link to the bot as its own connector (MCP) and then give it the instruction. Treat the link like a password."))}</p><button class="bk-ask" data-ask="1">${esc(tt("Copy instruction"))}</button></details>`;
}
$("boardBody").addEventListener("toggle", (e) => { if (e.target.matches?.("details.bots")) app.botsOpen = e.target.open; }, true);
$("boardBody").addEventListener("click", async (e) => {
  const gone = e.target.closest("[data-leave]"); if (gone) return leave.show(true, gone.dataset.leave);
  const row = e.target.closest("[data-agent]");
  if (row) { if (app.selected === row.dataset.agent) openAgent(row.dataset.agent, true); else focusAgent(row.dataset.agent); return; }
  const b = e.target.closest("[data-bot],[data-ask]"); if (!b) return;
  const old = b.textContent;
  let text = BOT_ASK;
  if (b.dataset.bot) text = (await post("/api/connections", {}))?.bots?.find((x) => x.id === b.dataset.bot)?.url;
  const ok = text && await navigator.clipboard.writeText(text).then(() => true, () => false);
  b.textContent = tt(ok ? "Copied" : "That did not work"); setTimeout(() => { b.textContent = old; }, 1800);
});
$("boardBody").addEventListener("click", (e) => { const b = e.target.closest("[data-room]"); if (b?.dataset.room) openRoom(b.dataset.room, true); });
function setBoard(open) { if (!open) findBoard(""); document.body.classList.toggle("board-open", open); $("boardBtn").classList.toggle("active", open); try { localStorage.setItem("office.list", open ? "1" : "0"); } catch { /* private window */ } resize(); }
$("boardBtn").addEventListener("click", () => setBoard(!document.body.classList.contains("board-open")));

// Presentation: a calm camera tour past what is really happening now (directed in js/tour.js).
function tourPlan() {
  const O = app.office, floors = floorTargets(), people = {}, status = new Set();
  for (const ag of app.agents.values()) {
    if (ag.brk) people[ag.brk.seat.area] = (people[ag.brk.seat.area] || 0) + 1;
    else if (ag.data.status !== "idle") status.add(ag.data.kind === "bot" ? "bots" : ag.data.project);
  }
  const top = floors[floors.length - 1], score_ = app.live?.stats?.total ? score.center(top) : null;
  const busy = O.rooms.filter((R) => R.room && !R.room._dim && status.has(R.room.id)).map((R) => ({ id: R.room.id, floor: R.floor, cx: R.cx }));
  return tourShots({ floors, top: O.top, busy, people, score: score_, botsBusy: status.has("bots"), round: app.tour?.round || 0 });
}
function tourTick(dt) {
  if (!app.office) return;
  const free = viewPad();
  const s = app.tour.step(dt, tourPlan(), (stage.clientWidth - free) / stage.clientHeight);
  controls.target.copy(s.p); camera.position.copy(sphericalPos(s.p, s.dist, s.az, s.polar)); camera.lookAt(s.p);
}
function setTour(on) {
  if (on === !!app.tour) return;
  if (on && app.view.cam === "walk") exitWalk();
  closeDrawer();
  if (on) { app.view.floor = "all"; app.view.roof = false; updateFloorUI(); }
  if (on) {
    const c = currentAngles();
    app.tour = createTour({ p: controls.target.clone(), dist: c.dist, az: c.az, polar: c.polar });
    camTween = null; zoomTarget = null;
  } else app.tour = null;
  controls.enabled = !on;
  document.body.classList.toggle("present", on); wakeUi();
  if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else { if (document.fullscreenElement) document.exitFullscreen?.(); frameView("reset"); }
  setTimeout(resize, 60);
}
$("presentBtn").addEventListener("click", () => setTour(true));
$("presentStop").addEventListener("click", () => setTour(false));
// Mouse still: pointer and stop button disappear, so a screen recording stays clean. Esc always works.
let stillT = 0;
const wakeUi = () => { document.body.classList.remove("still"); clearTimeout(stillT); stillT = setTimeout(() => document.body.classList.toggle("still", !!app.tour), 2500); };
document.addEventListener("pointermove", wakeUi);
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && app.tour) setTour(false); });

// When the iPhone widget gets no fresh status any more, the header says so.
async function checkWidget() {
  try { app.widgetQuiet = !["ok", "off", "waiting for Scriptable"].includes((await (await fetch("/api/health")).json()).widget || "off"); } catch { /* server gone: the header says that itself */ }
}
checkWidget(); setInterval(checkWidget, 60000);

let es = null, pollTimer = null;
function connectLive() {
  if (es) es.close();
  try {
    es = new EventSource("/api/events");
    es.addEventListener("state", (e) => { try { applyLive(JSON.parse(e.data)); } catch (err) { console.error(err); } });
    es.onerror = () => { $("subline").textContent = tt("Connection lost, reconnecting…"); if (!pollTimer) pollTimer = setInterval(pollOnce, 4000); };
    es.onopen = () => { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } };
  } catch { pollTimer = setInterval(pollOnce, 2000); }
  return pollOnce();
}
async function pollOnce() {
  try { const r = await fetch("/api/state"); if (r.ok) applyLive(await r.json()); } catch { /* server gone */ }
}

// ------------------------------------------------------------------ replay
const KIND_ACT = { reading: "reading", coding: "coding", testing: "testing", running: "running", waiting: "waiting" };
const IDLE_LABEL = { prompt: "New task received", message: "Answer given", start: "Task started", done: "Task finished · resting" };
const MAX_GAP = 5;
const OPT_PARALLEL = "__parallel", OPT_TIMELINE = "__timeline";
const PROV = { claude: "Claude", codex: "Codex" };

async function enterReplay() {
  app.mode = "replay";
  document.body.classList.add("replay");
  $("btnReplay").classList.add("active"); $("btnLive").classList.remove("active");
  $("btnReplay").setAttribute("aria-selected", "true"); $("btnLive").setAttribute("aria-selected", "false");
  $("replayBar").classList.remove("hidden"); $("recBadge").classList.remove("hidden"); $("emptyBanner").classList.add("hidden"); $("askBanner").classList.add("hidden");
  closeDrawer();
  const sel = $("sessionSelect");
  if (!app.replay.sessions.length) {
    setBadge(rec("loading…"));
    try {
      const r = await fetch("/api/replay/sessions");
      const data = shown(await r.json());
      app.replay.sessions = data.sessions || [];
      app.replay.recommended = data.recommended;
    } catch { app.replay.sessions = []; }
    const groups = new Map();
    for (const s of app.replay.sessions) { if (!groups.has(s.project)) groups.set(s.project, []); groups.get(s.project).push(s); }
    sel.innerHTML = `<option value="${OPT_PARALLEL}">${esc(tt("All recent sessions at once (parallel)"))}</option><option value="${OPT_TIMELINE}">${esc(tt("Real timeline (last 7 days)"))}</option>` +
      [...groups].map(([proj, list]) => `<optgroup label="${esc(proj)} · ${esc(tn(list.length, "{n} session", "{n} sessions"))}">` +
        list.map((s) => `<option value="${esc(s.id)}">${PROV[s.source] || s.source} · ${esc(s.project)} · ${fmtDay(s.end_t)} · ${esc(tn(s.tool_events, "{n} action", "{n} actions"))}${s.id === app.replay.recommended ? " ★" : ""}</option>`).join("") + `</optgroup>`).join("");
  }
  sel.value = OPT_PARALLEL;
  if (app.replay.sessions.length) await loadReplay(OPT_PARALLEL);
  else setBadge(rec("no sessions found"));
}
function exitReplay() {
  app.mode = "live";
  app.replay.multi = false; app.replay.tracks = []; app.replay.token++;
  document.body.classList.remove("replay");
  $("btnLive").classList.add("active"); $("btnReplay").classList.remove("active");
  $("btnLive").setAttribute("aria-selected", "true"); $("btnReplay").setAttribute("aria-selected", "false");
  $("replayBar").classList.add("hidden"); $("recBadge").classList.add("hidden");
  closeDrawer();
  app.layoutKey = "";
  if (app.raw) applyLive(app.raw); else pollOnce();
}
const rec = (text) => `${tt("RECORDING")} · ${tt(text)}`;
function setBadge(text, sub = "", title = "") {
  $("recText").textContent = text;
  $("recSub").textContent = sub;
  $("recSub").classList.toggle("hidden", !sub);
  $("recBadge").title = title || sub || "";
}
function singleAsMulti(d) {
  const room = (() => {
    const m = (app.live?.rooms || []).find((x) => x.name === d.project);
    const r = m ? { ...m } : { id: "replay-room", name: d.project, branch: d.branch, dirty: null, path: "" };
    r.branch = d.branch || r.branch; return r;
  })();
  const p = { agent_id: "replay-" + d.id, agent_name: `${PROV[d.source]} · ${d.project}`, provider: d.source, role: d.source === "claude" ? "reviewer" : "builder",
    role_name: d.source === "claude" ? "Claude Reviewer" : "Codex Builder", project: d.project, room: room.id, branch: d.branch,
    session_id: d.session_id, source_file: d.file, truncated: d.truncated, real_start: d.start, real_end: d.end };
  let acc = 0;
  const events = d.events.map((e, i) => {
    if (i > 0) acc += Math.min(MAX_GAP, Math.max(0.35, e.t - d.events[i - 1].t));
    return { ...e, agent_id: p.agent_id, real_timestamp: e.ts, replay_offset_s: acc };
  });
  return { mode: "single", participants: [p], rooms: [room], events, duration_s: acc + 2 };
}
async function loadReplay(id) {
  const R = app.replay;
  const token = ++R.token;
  setBadge(rec("loading…"));
  const url = id === OPT_PARALLEL ? "/api/replay?mode=parallel" : id === OPT_TIMELINE ? "/api/replay?mode=timeline&hours=168" : "/api/replay?session=" + encodeURIComponent(id);
  let data;
  try {
    const r = await fetch(url);
    if (!r.ok) { setBadge(rec("not found")); return; }
    data = shown(await r.json());
  } catch { setBadge(rec("server unreachable")); return; }
  if (token !== R.token || app.mode !== "replay") return;
  if (!data.mode) data = singleAsMulti(data);
  if (!data.events.length) setBadge(rec(data.mode === "timeline" ? "no events in the last 7 days" : "no events"));
  R.kind = data.mode; R.multi = data.mode !== "single"; R.data = data;
  const byAgent = new Map(data.participants.map((p) => [p.agent_id, { p, events: [], offs: [], idx: -1 }]));
  for (const e of data.events) { const tr = byAgent.get(e.agent_id); if (tr) { tr.events.push(e); tr.offs.push(e.replay_offset_s); } }
  R.tracks = [...byAgent.values()].filter((tr) => tr.events.length);
  R.offs = data.events.map((e) => e.replay_offset_s);
  R.gidx = -1; R.total = data.duration_s || 1; R.t = 0; R.playing = true;
  setPlayIcon();
  const recRooms = data.rooms.map((r) => ({ ...r }));
  const recNames = new Set(recRooms.map((r) => r.project || r.name));
  const others = (app.live?.rooms || []).filter((x) => !recRooms.some((r) => r.id === x.id) && !recNames.has(x.name)).map((x) => ({ ...x, _dim: true }));
  // the 1st floor is always full (4 rooms); free places get dimmed live rooms that do not take part
  const rooms = recRooms.concat(others).slice(0, Math.max(4, recRooms.length));
  R.rooms = rooms; R.room = recRooms[0];
  const perRoom = {};
  for (const p of data.participants) perRoom[p.room] = (perRoom[p.room] || 0) + 1;
  app.layoutKey = "";
  // bots are not in recordings: their desks stay, dimmed and empty
  renderLayout(rooms, app.live?.bots || [], Math.max(1, ...Object.values(perRoom)), true);
  updateReplayCounters();
  replayApply(true);
  layoutLabels(true);
}
function trackAgent(tr, idx) {
  const p = tr.p, evs = tr.events, e = evs[idx];
  const activity = KIND_ACT[e.kind] || "idle";
  let lastTool = null, lastTest = null;
  for (let i = idx; i >= 0 && (!lastTool || !lastTest); i--) {
    if (!lastTool && KIND_ACT[evs[i].kind]) lastTool = evs[i];
    if (!lastTest && evs[i].kind === "testing" && evs[i].result) lastTest = evs[i];
  }
  const ended = idx === evs.length - 1 && app.replay.t > tr.offs[idx] + 3;
  return {
    id: p.agent_id, kind: p.provider, role: p.role, role_name: p.role_name || (p.role === "reviewer" ? "Claude Reviewer" : "Codex Builder"),
    name: p.agent_name, project: p.room,
    status: activity === "waiting" ? "waiting" : activity === "idle" ? "idle" : "active",
    activity, replay_label: activity === "idle" ? (ended && e.kind !== "done" ? tt("End of this recording") : tt(IDLE_LABEL[e.kind] || "Resting")) : null,
    tool: lastTool?.tool || "", target: KIND_ACT[e.kind] ? e.target : (lastTool?.target || ""),
    branch: p.branch, last_t: e.t, last_ts: e.real_timestamp, real_timestamp: e.real_timestamp,
    test_result: lastTest?.result || null, test_t: lastTest?.t || 0,
    test_result_now: e.kind === "testing" ? (e.result || null) : null,
    pid: null, session_id: p.session_id, source_file: p.source_file, truncated: p.truncated,
    real_start: p.real_start, real_end: p.real_end,
    events: evs.slice(Math.max(0, idx - 14), idx + 1), replay: true, replay_kind: app.replay.kind,
  };
}
const seek = (offs, i, t) => {
  i = Math.min(i, offs.length - 1);
  while (i + 1 < offs.length && offs[i + 1] <= t) i++;
  while (i >= 0 && offs[i] > t) i--;
  return i;
};
function replayApply(force = false) {
  const R = app.replay;
  if (!R.tracks?.length) return;
  let changed = force;
  for (const tr of R.tracks) {
    const ni = seek(tr.offs, tr.idx < 0 ? 0 : tr.idx, R.t);
    const endedNow = ni === tr.events.length - 1 && R.t > tr.offs[ni] + 3;
    if (ni !== tr.idx || endedNow !== tr.ended) { tr.idx = ni; tr.ended = endedNow; changed = true; }
  }
  R.gidx = seek(R.offs, Math.max(0, R.gidx), R.t);
  if (!changed) return;
  const list = [];
  for (const tr of R.tracks) {
    if (tr.idx < 0) continue;
    const a = trackAgent(tr, tr.idx);
    if (!app.agents.has(a.id) && !force && R.t > 0.5) a._enterFrom = true;   // walks in through the door
    list.push(a);
  }
  syncAgents(list);
  updateBadge();
  updateReplayCounters();
  if (app.selected) refreshDrawer();
}
function updateBadge() {
  const R = app.replay, d = R.data;
  if (!d || !d.events.length) return;
  const cur = d.events[Math.max(0, R.gidx)];
  if (R.kind === "parallel") {
    const n = d.participants.length;
    const ts = d.participants.map((p) => p.start_t).filter(Boolean), te = d.participants.map((p) => p.end_t).filter(Boolean);
    setBadge(`${tt("RECORDING")} · ${tt("PARALLEL")} · ${tn(n, "{n} session", "{n} sessions")}`, tt("Every agent replays its own real log at the same time"),
      tt("Every agent replays its own real log at the same time (pauses > 12 s shortened). Recordings from {from} to {to} ({tz}).", { from: fmtDT(Math.min(...ts)), to: fmtDT(Math.max(...te)), tz: UI.tz }));
  } else if (R.kind === "timeline") {
    setBadge(`${tt("RECORDING")} · ${tt("TIMELINE")} · ${fmtDT(cur.t)}`, tt("Real order across all sessions · last 7 days"),
      tt("Real chronological order across {n} sessions (pauses > 15 s shortened). Time in {tz}.", { n: d.participants.length, tz: UI.tz }));
  } else {
    const tr = R.tracks[0];
    setBadge(`${tt("RECORDING")} · ${fmtDT(tr.events[Math.max(0, tr.idx)].t)}`, "", tt("Recorded session · time in {tz}", { tz: UI.tz }));
  }
}
function updateReplayCounters() {
  const R = app.replay, d = R.data;
  if (!d) return;
  const agents = [...app.agents.values()].map((ag) => ag.data);
  const active = agents.filter((a) => a.status === "active").length, waiting = agents.filter((a) => a.status === "waiting").length;
  const sig = [R.kind, d.events.length, active, waiting, agents.length].join("|");
  if ($("counters").dataset.sig === sig) return;
  $("counters").dataset.sig = sig;
  if (R.kind === "single") {
    const p = d.participants[0];
    $("counters").innerHTML = chip(`<i class="dot" style="background:#F59E0B"></i>`, d.events.length, tt("events in recording"), "rec") +
      chip(`<i class="dot" style="background:${p.provider === "claude" ? "#DB6236" : "#2C62D6"}"></i>`, PROV[p.provider], p.provider === "claude" ? "Reviewer" : "Builder") +
      chip(`<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21V8l9-5 9 5v13"/></svg>`, esc(p.project), p.branch ? `⎇ ${esc(p.branch)}` : "");
    $("subline").textContent = tt("Real replay · recorded session from local log files");
    return;
  }
  const nc = d.participants.filter((p) => p.provider === "claude").length, nx = d.participants.length - nc;
  $("counters").innerHTML = chip(`<i class="dot" style="background:#F59E0B"></i>`, d.participants.length, tt("sessions in recording"), "rec") +
    chip(`<i class="dot s-active"></i>`, active, tt("active now"), active ? "hot" : "") +
    chip(`<i class="dot s-waiting"></i>`, waiting, tt("waiting"), waiting ? "warn" : "") +
    chip(`<i class="dot" style="background:#DB6236"></i>`, nc, "Claude") +
    chip(`<i class="dot" style="background:#2C62D6"></i>`, nx, "Codex") +
    chip(`<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21V8l9-5 9 5v13"/></svg>`, d.rooms.length, tn(d.rooms.length, "room", "rooms"));
  $("subline").textContent = tt(R.kind === "parallel" ? "Real replay · all sessions at once" : "Real replay · 7-day timeline");
}
const fmtDur = (s) => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, "0")}`; };
function replayTick(dt) {
  const R = app.replay;
  if (!R.tracks?.length) return;
  if (R.playing) {
    R.t += dt * R.speed;
    if (R.t >= R.total) { R.t = R.total; R.playing = false; setPlayIcon(); }
  }
  replayApply();
  const pct = R.total ? R.t / R.total : 0;
  const sc = $("scrubber");
  if (!sc.matches(":active")) sc.value = Math.round(pct * 1000);
  sc.style.setProperty("--pct", (pct * 100).toFixed(1) + "%");
  const ev = R.data.events;
  const cur = ev[Math.max(0, R.gidx)];
  if (R.kind === "parallel") {
    const starts = R.data.participants.map((p) => p.start_t), ends = R.data.participants.map((p) => p.end_t);
    $("scrubLeft").textContent = `${fmtDur(R.t)} / ${fmtDur(R.total)}`;
    $("scrubRight").textContent = `${fmtDate(Math.min(...starts))} – ${fmtDate(Math.max(...ends))}`;
  } else if (R.kind === "timeline") {
    $("scrubLeft").textContent = fmtDay(cur.t);
    $("scrubRight").textContent = `${R.gidx + 1} / ${ev.length}`;
  } else {
    $("scrubLeft").textContent = `${R.gidx + 1} / ${ev.length} · ${fmtTime(cur.t)}`;
    $("scrubRight").textContent = `${fmtTime(ev[0].t)} – ${fmtTime(ev[ev.length - 1].t)}`;
  }
}
function setPlayIcon() { $("playIcon").setAttribute("d", app.replay.playing ? "M7 5h4v14H7zM13 5h4v14h-4z" : "M8 5v14l11-7z"); }

// ------------------------------------------------------------------ Real evidence (drawer)
// Point at an agent from the list: camera goes there, light beam on, the rest dimmed. The detail panel stays closed.
function focusAgent(id) {
  if (!app.agents.has(id)) {  // no figure: open the project's room instead, if there is one
    const off = app.live?.offstage?.find((a) => a.id === id);
    if (off && app.live.rooms.some((r) => r.id === off.project)) openRoom(off.project, true);
    return;
  }
  if (app.tour) setTour(false);
  if (overview.isOpen()) overview.show(false);
  closeDrawer();
  app.selected = id; app.selectedRoom = null;
  markSelected(); flyToAgent(id);
}
function flyToAgent(id) {
  const ag = app.agents.get(id);
  if (!ag || app.view.cam === "walk") return;
  if (app.view.roof) setRoof(false);
  if (app.view.floor !== "all" && ag.floor !== app.view.floor) setFloor(ag.floor);
  const T = floorTargets()[ag.floor], p = ag.trip?.world?.clone() || new THREE.Vector3(ag.pos.x, T.y, ag.pos.z + T.z);
  p.y += 1; flyTo(p, 11);
}
function markSelected() {
  labelsEl.classList.toggle("focus", !!app.selected);
  for (const ag of app.agents.values()) renderPill(ag);
  if (app.live && app.mode === "live") renderBoard(app.live);
}
function openAgent(id, fly = false) {
  if (app.tour) setTour(false);
  app.selected = id; app.selectedRoom = null;
  refreshDrawer();
  $("drawer").classList.add("open"); $("drawer").setAttribute("aria-hidden", "false");
  markSelected();
  if (fly) flyToAgent(id);
}
function openRoom(id, fly = false) {
  if (app.tour) setTour(false);
  app.selected = null; app.selectedRoom = id;
  refreshDrawer();
  $("drawer").classList.add("open"); $("drawer").setAttribute("aria-hidden", "false");
  markSelected();
  const R = roomGeom(id);
  if (fly && R && app.view.cam !== "walk") {
    const f = app.office.floors[R.floor];
    const p = f.group.localToWorld(new THREE.Vector3(R.cx, 0.8, (R.z0 + R.z1) / 2));
    flyTo(p, 17);
  }
}
function closeDrawer() {
  if (!app.selected && !app.selectedRoom && !$("drawer").classList.contains("open")) return;
  app.selected = null; app.selectedRoom = null;
  $("drawer").classList.remove("open"); $("drawer").setAttribute("aria-hidden", "true");
  markSelected();
}
$("drawer").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset.name) e.target.blur(); });
$("drawer").addEventListener("change", (e) => {
  const body = projectChange(e.target);
  if (!body || app.masked) return;
  e.target.blur();
  post("/api/project", body).then((d) => { if (d?.stats && app.live) { app.live.stats = d.stats; overview.update(app.live); refreshDrawer(); } });
});
$("drawerClose").addEventListener("click", closeDrawer);

const STATUS_TEXT = { active: "At work", waiting: "Waiting for you", idle: "On a break" };
const ACT_TEXT = { reading: "Reading", coding: "Editing code", testing: "Testing", running: "Running", waiting: "Waiting for you", thinking: "Thinking", idle: "No work" };
// Buttons that go straight to the real work. The server looks up which window or folder belongs to it.
const OPEN_TEXT = { window: "Go to this window", app: "Go to the app", codex: "Open in Codex", resume: "Resume in Terminal" };
function agentActions(a) {
  if (a.replay || a.kind === "bot" || app.masked) return "";
  const main = isCloud(a) ? `<a class="act-btn main" href="${esc(a.link)}" target="_blank" rel="noopener noreferrer">${esc(tt(a.link_exact ? "Open this cloud session" : "Open your cloud sessions"))}</a>`
    : `<button class="act-btn main" data-open='${esc(JSON.stringify({ agent: a.id }))}'>${esc(tt(OPEN_TEXT[a.open] || "Open"))}</button>`;
  return `<div class="acts">${main}${a.project && !isCloud(a) ? projectButton(a.project) : ""}</div><p class="act-msg" role="status">${esc(app.openMsg?.id === a.id ? app.openMsg.text : "")}</p>`;
}
const projectButton = (id) => `<button class="act-btn" data-open='${esc(JSON.stringify({ project: id, action: "folder" }))}'>${esc(tt("Project folder"))}</button>`;
$("drawerBody").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-open]"); if (!b) return;
  const id = app.selected || app.selectedRoom, say = (text) => { app.openMsg = { id, text }; const m = $("drawerBody").querySelector(".act-msg"); if (m && id === (app.selected || app.selectedRoom)) m.textContent = text; };
  say(tt("Opening…"));
  const d = await post("/api/open", JSON.parse(b.dataset.open));
  say(d?.text || tt("Opening did not work. Is the office still running?"));
});
function refreshDrawer() {
  const body = $("drawerBody");
  if (app.selected) {
    const ag = app.agents.get(app.selected);
    if (!ag) return;
    const a = ag.data;
    $("drawerTitle").textContent = a.name;
    $("drawerSub").innerHTML = `<span class="status-pill ${a.status}"><i class="dot s-${a.status}" style="width:6px;height:6px;box-shadow:none"></i>${esc(tt(STATUS_TEXT[a.status]))}</span><span>${esc(a.role_name || "")}</span>${a.replay ? `<span class="status-pill waiting">${esc(tt("RECORDING"))}</span>` : ""}`;
    const rows = [];
    const pauseNote = ag.brk ? `<div class="note pause">${BREAKS[ag.brk.seat.kind].ico} <b>${esc(tt("The break is decoration."))}</b> ${esc(tt("The log shows that no work is running here now (last activity {time}). What the agent does during the break is made up; everything below is real.", { time: ago(a.last_t) }))}</div>` : "";
    if (a.reason) rows.push([tt("Why"), esc(a.reason)]);
    if (a.kind === "bot") {
      rows.push([tt("Source folder"), `<code>${esc(a.source_file)}</code>`], [tt("Title"), esc(a.title || "—")], [tt("Evidence"), esc(a.evidence || "—")], [tt("Last change"), a.last_t ? `${fmtDT(a.last_t)} <span style="color:#64748B">(${ago(a.last_t)})</span>` : "—"]);
      body.innerHTML = `${pauseNote}<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
        <div class="note">${esc(tt("Bots only show activity when there is real evidence: a file in their folder that changed in the last 2 minutes, or their own report. Without evidence they are on a break."))}</div>`;
      return;
    }
    rows.push([tt("Source"), `<code>${esc(a.source_file)}</code>`], [tt("Session ID"), `<code>${esc(a.session_id || "—")}</code>`],
      [tt("Place"), isCloud(a) ? "☁️ " + tt("In the cloud") : tt("This computer")], ["PID", isCloud(a) ? tt("— (cloud, no process on this computer)") : a.pid ? `<code>${a.pid}</code> <span style="color:#047857">· ${esc(tt("process is alive"))}</span>` : tt(a.replay ? "— (recording)" : "no live process found")],
      [tt("Time"), a.last_t ? `${fmtDT(a.last_t)} <span style="color:#64748B">(${a.replay ? esc(tt("real time, {tz}", { tz: UI.tz })) : ago(a.last_t)})</span>` : "—"],
      ...(a.replay ? [["real_timestamp", `<code>${esc(a.real_timestamp || a.last_ts || "—")}</code>`],
        [tt("Recording"), a.real_start ? `${fmtDT(Date.parse(a.real_start) / 1000)} – ${fmtTime(Date.parse(a.real_end) / 1000)}` : "—"]] : []),
      [tt("Activity"), `${esc(tt(ACT_TEXT[a.activity] || a.activity))}${a.target && !["idle", "thinking"].includes(a.activity) ? ` · <code>${esc(a.target)}</code>` : ""}`]);
    const room = app.mode === "replay" ? (app.replay.rooms.find((r) => r.id === a.project) || app.replay.room) : app.live?.rooms.find((r) => r.id === a.project);
    if (room) rows.push([tt("Project"), `${esc(room.name)}${a.branch ? ` · ⎇ <code>${esc(a.branch)}</code>` : ""}`]);
    if (a.model) rows.push(["Model", esc(a.model)]);
    if (a.test_result) rows.push([tt("Last test"), `<span class="res ${a.test_result}">${esc(tt(a.test_result === "pass" ? "passed" : "failed"))}</span>${a.test_t ? ` <span style="color:#64748B">${fmtTime(a.test_t)}</span>` : ""}`]);
    const evs = (a.events || []).slice(-15).reverse();
    body.innerHTML = `${agentActions(a)}${pauseNote}<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
      <div class="section-title"><span>${esc(tt(a.replay ? "Last {n} events up to the playback position" : "Last {n} events", { n: evs.length }))}</span><span>${esc(tt("normalised"))}</span></div>
      <ul class="events">${evs.map((e, i) => `<li class="ev ${a.replay && i === 0 ? "current" : ""}"><time>${fmtTime(e.t)}</time><i class="k k-${e.kind}"></i><div class="what"><b>${esc(e.label)}</b>${e.target ? ` <code>${esc(e.target)}</code>` : ""}${e.result ? `<span class="res ${e.result}">${esc(tt(e.result === "pass" ? "passed" : "failed"))}</span>` : ""}${e.tool ? `<div class="tool">${esc(e.tool)}</div>` : ""}</div></li>`).join("") || `<li class="ev"><time></time><i></i><div class="what">${esc(tt("No events yet"))}</div></li>`}</ul>
      <div class="note" style="margin-top:16px">${esc([isCloud(a) && tt("Cloud agents only report the project, the session number and the kind of work, no files or commands."), tt("Only tool names, relative paths, short redacted commands and times. Prompts, messages and tool output are never shown."), a.truncated && tt("Large log file: only the last part was read.")].filter(Boolean).join(" "))}</div>`;
  } else if (app.selectedRoom) {
    const rooms = app.mode === "replay" ? [...app.replay.rooms, ...(app.live?.rooms || [])] : (app.live?.rooms || []);
    const r = rooms.find((x) => x && x.id === app.selectedRoom);
    if (!r) return;
    $("drawerTitle").textContent = r.name;
    $("drawerSub").innerHTML = `<span>${esc(r.studio ? tt("Music studio") : tt("Project room"))} · ${esc(floorName(roomGeom(r.id)?.floor ?? 1))}</span>${r.branch ? `<span>⎇ ${esc(r.branch)}</span>` : ""}${r._dim ? `<span class="status-pill idle">${esc(tt("not in this recording"))}</span>` : ""}`;
    const inRoom = [...app.agents.values()].filter((ag) => ag.data.project === r.id);
    const rows = [[tt("Folder"), `<code>${esc(r.path || "—")}</code>`], [tt("Branch"), r.branch ? `<code>${esc(r.branch)}</code>` : tt("— (no git)")],
      [tt("Changed"), r.dirty == null ? "—" : tn(r.dirty, "{n} file", "{n} files")],
      [tt("Last commit"), r.last_commit ? `${esc(r.last_commit.subject)}<br><span style="color:#64748B">${fmtDT(r.last_commit.t)} · ${ago(r.last_commit.t)}</span>` : "—"],
      [tt("Activity"), r.last_activity ? `${fmtDT(r.last_activity)} <span style="color:#64748B">(${ago(r.last_activity)})</span>` : "—"]];
    const acts = r.path && !app.masked && !r.cloud_only && app.mode !== "replay" ? `<div class="acts"><button class="act-btn main" data-open='${esc(JSON.stringify({ project: r.id, action: "new" }))}'>${esc(tt("New Claude session"))}</button>${projectButton(r.id)}</div><p class="act-msg" role="status">${esc(app.openMsg?.id === r.id ? app.openMsg.text : "")}</p>` : "";
    const known = !app.masked && app.mode === "live" && app.live?.stats?.projects?.find((p) => p.id === r.id);
    if (known && body.contains(document.activeElement) && document.activeElement.matches(".pj-name, [data-space]")) return;   // do not refresh under your fingers
    if (known) rows.unshift([tt("Name"), nameField(known)], [tt("Space"), spaceField(known)]);
    body.innerHTML = `${acts}<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
      <div class="section-title"><span>${esc(tt("Agents in this room"))}</span><span>${inRoom.length}</span></div>
      ${inRoom.map((ag) => `<div class="mini-agent" data-id="${esc(ag.id)}"><i class="dot s-${ag.data.status}"></i><div><div class="nm">${esc(ag.data.name)}</div><div class="ds">${esc(tt(ACT_TEXT[ag.data.activity] || ""))}${ag.data.target && !["idle", "thinking"].includes(ag.data.activity) ? " · " + esc(trunc(ag.data.target, 40)) : ""} · ${ag.data.replay ? esc(tt("recording")) : ago(ag.data.last_t)}</div></div></div>`).join("") || `<div class="note">${esc(tt("No recent sessions in this room."))}</div>`}`;
    body.querySelectorAll(".mini-agent").forEach((el) => el.addEventListener("click", () => openAgent(el.dataset.id, true)));
  }
}

// ------------------------------------------------------------------ controls
$("btnLive").addEventListener("click", () => { if (app.mode !== "live") exitReplay(); });
$("btnReplay").addEventListener("click", () => { if (app.mode !== "replay") enterReplay(); });
$("sessionSelect").addEventListener("change", (e) => { closeDrawer(); loadReplay(e.target.value); });
$("playBtn").addEventListener("click", () => {
  const R = app.replay;
  if (!R.data) return;
  if (!R.playing && R.t >= R.total) R.t = 0;
  R.playing = !R.playing; setPlayIcon();
});
$("speedSeg").addEventListener("click", (e) => {
  const b = e.target.closest("[data-speed]"); if (!b) return;
  app.replay.speed = +b.dataset.speed;
  $("speedSeg").querySelectorAll(".seg-btn").forEach((x) => x.classList.toggle("active", x === b));
});
$("scrubber").addEventListener("input", (e) => { const R = app.replay; if (!R.data) return; R.t = (+e.target.value / 1000) * R.total; });
$("floorBar").addEventListener("click", (e) => {
  const b = e.target.closest("[data-floor]");
  if (b) setFloor(b.dataset.floor === "all" ? "all" : +b.dataset.floor);
});
$("roofBtn").addEventListener("click", () => setRoof(!app.view.roof));
const remember = (k, v) => { try { localStorage.setItem(k, v ? "1" : "0"); } catch { /* private window */ } };
function setPills(on) { app.pills = on; labelsEl.classList.toggle("nopills", !on); leadersEl.classList.toggle("nopills", !on); $("pillBtn").setAttribute("aria-pressed", on); remember("office.pills", on); }
function setMask(on) {
  app.masked = on; $("maskBtn").setAttribute("aria-pressed", on); document.body.classList.toggle("masked", on); remember("office.mask", on);
  $("boardFind").value = "";     // a real project name must not stay behind in privacy mode
  app.openMsg = null; app.replay.sessions = []; app.replay.data = null; $("sessionSelect").innerHTML = "";
  leave.render();
  if (!app.raw) return;
  closeDrawer();
  if (app.mode === "replay") exitReplay(); else applyLive(app.raw);
}
$("pillBtn").addEventListener("click", () => setPills(!app.pills));
$("maskBtn").addEventListener("click", () => setMask(!app.masked));
$("scoreBtn").addEventListener("click", () => overview.show(true));
$("leaveBtn").addEventListener("click", () => leave.show(true));
$("hoursBtn").addEventListener("click", () => window.open("hours.html", "agents-office-hours"));
$("camPresets").addEventListener("click", (e) => {
  const b = e.target.closest("[data-preset]"); if (!b || app.view.cam === "walk") return;
  frameView(b.dataset.preset);
});
$("camMode").addEventListener("click", (e) => {
  const b = e.target.closest("[data-cam]"); if (!b) return;
  if (b.dataset.cam === "walk") enterWalk(); else exitWalk();
});
const WALK_KEYS = new Set(["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"]);
document.addEventListener("keydown", (e) => {
  const tag = e.target.tagName;
  if (e.key === "Escape") { if (leave.isOpen()) { leave.show(false); return; } if (overview.isOpen()) { overview.show(false); return; } if (app.tour) { setTour(false); return; } if (app.view.cam === "walk") { exitWalk(); closeDrawer(); } else closeDrawer(); return; }
  if (tag === "SELECT" || tag === "INPUT") return;
  if (e.key === " " && app.mode === "replay") { e.preventDefault(); $("playBtn").click(); return; }
  const k = e.key.toLowerCase();
  if (k === "b" && !e.metaKey && !e.ctrlKey && !e.altKey) setPills(!app.pills);
  if (app.view.cam === "walk" && WALK_KEYS.has(k)) { walk.keys.add(k); e.preventDefault(); }
});
document.addEventListener("keyup", (e) => walk.keys.delete(e.key.toLowerCase()));
window.addEventListener("blur", () => walk.keys.clear());

// test/debug help: sample real pixels of the canvas (not empty?) and turn the camera
app.sampleCanvas = () => {
  renderer.render(scene, camera);
  const gl = renderer.getContext();
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, n = 24;
  const px = new Uint8Array(4);
  const colors = new Set(); let painted = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    gl.readPixels(Math.floor((i + 0.5) / n * w), Math.floor((j + 0.5) / n * h), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (px[3] > 10) painted++;
    colors.add(`${px[0] >> 3},${px[1] >> 3},${px[2] >> 3}`);
  }
  return { painted: painted / (n * n), colors: colors.size, w, h };
};
app.orbit = (azDeg, polarDeg, dist) => {
  const f = framing();
  tweenCamera(sphericalPos(controls.target.clone(), dist ?? currentAngles().dist, azDeg * Math.PI / 180, polarDeg * Math.PI / 180), controls.target.clone(), 0.8);
};
app.walk = walk; app.camera = camera; app.controls = controls; app.enterWalk = enterWalk; app.exitWalk = exitWalk; app.setFloor = setFloor; app.setRoof = setRoof;
Object.defineProperty(app, "busy", { get: () => !!camTween });

// ------------------------------------------------------------------ start
{ const was = (k, d) => { try { return (localStorage.getItem(k) ?? d) === "1"; } catch { return d === "1"; } }; setPills(was("office.pills", "1")); setMask(was("office.mask", "0")); }
{ let open = "1"; try { open = localStorage.getItem("office.list") ?? "1"; } catch { /* private window */ } setBoard(open === "1"); }
app.tick = tick; app.renderer = renderer; app.sky = sky; app.flyGarden = flyGarden; app.setTour = setTour;
updateFloorUI();
requestAnimationFrame(loop);
(async () => {
  await connectLive();
  frameView("reset");
  const q = new URLSearchParams(location.search);
  if (q.get("mode") === "replay") enterReplay();
})();
