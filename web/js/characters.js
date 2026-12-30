// Agents Office · The androids in the office. One figure is one draw call; status shows as light in the body.
// Shapes are in figures.js, movements in poses.js.
import * as THREE from "three";
import { ACCENT } from "./i18n.js";
import { hash, torusGeo, planeGeo, canvasTex, damp, C } from "./kit.js";
import { glowMaterial } from "./shapes.js";
import { B, figure, propGeo } from "./figures.js";
import { DIM, KEYS, headTop, poseTarget } from "./poses.js";

const BOT_HUES = ["#14B8A6", "#8B5CF6", "#0EA5E9", "#F43F5E", "#84CC16", "#D946EF"];
const BOT_LOOK = { muse: ["#8B5CF6", 1], dots: ["#14B8A6", 2] };
const STATUS_COL = { active: C.emerald, waiting: C.amber, idle: "#94A3B8", pause: "#38BDF8" };
const GLOW = { active: "#10E39A", waiting: "#FFA51F", idle: "#8FA3BD", pause: "#38BDF8" };

// one material per status, shared by everybody; the light breathes with one clock
const amp = { value: 1.15 }, mats = new Map(), rings = new Map();
export const figureFill = { value: 0 };
const bodyMat = (s) => { if (!mats.has(s)) mats.set(s, glowMaterial(GLOW[s], amp, figureFill)); return mats.get(s); };
// soft shadow and status ring on the floor in one plane
function groundMat(s) {
  if (!rings.has(s)) rings.set(s, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: canvasTex(192, 192, (ctx) => {
    const g = ctx.createRadialGradient(96, 96, 0, 96, 96, 92); g.addColorStop(0, "rgba(15,23,42,.36)"); g.addColorStop(0.55, "rgba(15,23,42,.2)"); g.addColorStop(1, "rgba(15,23,42,0)"); ctx.fillStyle = g; ctx.fillRect(0, 0, 192, 192);
    ctx.globalAlpha = s === "idle" ? 0.45 : 0.9; ctx.strokeStyle = STATUS_COL[s]; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(96, 96, 72, 0, Math.PI * 2); ctx.stroke();
  }) }));
  return rings.get(s);
}
let badgeMat = null;
function waitBadge() {
  badgeMat ||= new THREE.SpriteMaterial({ depthTest: false, transparent: true, map: canvasTex(128, 128, (ctx) => {
    ctx.fillStyle = "#F59E0B"; ctx.beginPath(); ctx.arc(64, 64, 56, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 8; ctx.stroke();
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(56, 28, 16, 46); ctx.beginPath(); ctx.arc(64, 92, 9, 0, Math.PI * 2); ctx.fill();
  }) });
  const s = new THREE.Sprite(badgeMat);
  s.scale.set(0.34, 0.34, 1); s.renderOrder = 10; s.visible = false; s.position.set(0.28, 2.05, 0);
  return s;
}
// pointing tests a simple box around the figure, not every triangle
const HIT = new THREE.Box3(new THREE.Vector3(-0.32, 0, -0.3), new THREE.Vector3(0.32, 1.84, 0.45)), SPHERE = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0.05), 1.45);
const _inv = new THREE.Matrix4(), _ray = new THREE.Ray(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
function hitTest(caster, hits) {
  _ray.copy(caster.ray).applyMatrix4(_inv.copy(this.matrixWorld).invert());
  if (!_ray.intersectBox(HIT, _p)) return;
  const point = _p.clone().applyMatrix4(this.matrixWorld), distance = caster.ray.origin.distanceTo(point);
  if (distance >= caster.near && distance <= caster.far) hits.push({ distance, point, object: this });
}
const { HIP, SP, SH, UA, FA, TH, SN, SX, LX } = DIM;
function skeleton() {
  const b = [], bone = (i, p, x, y, z) => { const q = b[i] = new THREE.Bone(); q.position.set(x, y, z); if (p != null) b[p].add(q); return q; };
  bone(B.hips, null, 0, HIP, 0); bone(B.spine, B.hips, 0, SP, 0); bone(B.head, B.spine, 0, 0.61 - SP, 0);
  for (const [q, s] of [["L", -1], ["R", 1]]) {
    bone(B["arm" + q], B.spine, s * SX, SH - SP, 0); bone(B["fore" + q], B["arm" + q], 0, -UA, 0); bone(B["hand" + q], B["fore" + q], 0, -FA, 0);
    bone(B["leg" + q], B.hips, s * LX, 0, 0).rotation.order = "XZY"; bone(B["shin" + q], B["leg" + q], 0, -TH, 0); bone(B["foot" + q], B["shin" + q], 0, -SN, 0);
  }
  return b;
}

export function createCharacter(a) {
  const h = hash(a.id);
  const role = a.role || (a.kind === "claude" ? "reviewer" : a.kind === "codex" ? "builder" : "specialist");
  const isBot = role === "director" || role === "specialist";
  const named = isBot && Object.keys(BOT_LOOK).find((n) => `${a.id} ${a.name || ""}`.toLowerCase().includes(n));
  const [hue, shape] = role === "specialist" ? BOT_LOOK[named] || [BOT_HUES[h % BOT_HUES.length], h % 3] : [null, 0];
  const kind = role === "builder" ? "codex" : role === "reviewer" ? "claude" : role;

  const root = new THREE.Group(), bones = skeleton(), hips = bones[B.hips], spine = bones[B.spine], head = bones[B.head];
  let status = STATUS_COL[a.status] ? a.status : "idle", far = true;
  const body = new THREE.SkinnedMesh(figure(kind, far, hue, shape), bodyMat(status));
  body.castShadow = body.receiveShadow = true; body.boundingSphere = SPHERE; body.raycast = hitTest;
  body.add(hips); root.add(body); body.updateMatrixWorld(true); body.bind(new THREE.Skeleton(bones));
  const ground = new THREE.Mesh(planeGeo(0.94, 0.94), groundMat(status)); ground.rotation.x = -Math.PI / 2; ground.position.y = 0.02; root.add(ground);
  const badge = waitBadge(); root.add(badge);
  const tag = (o) => o.traverse((q) => { q.userData.agentId = root.userData.agentId; });
  root.userData.agentId = a.id; tag(root);

  // props: made only when needed. Cup, sandwich, paddle and kettlebells are held in the hand, the rest hangs on the body.
  const props = {};
  const HOLD = { cup: [["handR", -0.045, -0.075, 0.01]], snack: [["handR", -0.03, -0.1, 0.01]], paddle: [["handR", 0, -0.06, 0.02]], bell: [["handL", 0, 0, 0], ["handR", 0, 0, 0]], bag: [["spine", 0, 0.5, -0.17]] };
  function showProp(name) {
    if (name && !props[name]) props[name] = (HOLD[name] || [[null, 0, 0, 0]]).map(([bone, x, y, z]) => {
      const m = new THREE.Mesh(propGeo(name), bodyMat("active")); m.castShadow = true; m.position.set(x, y, z); m.raycast = () => {}; (bone ? bones[B[bone]] : body).add(m); m.userData.agentId = root.userData.agentId; return m;
    });
    for (const n in props) for (const m of props[n]) m.visible = n === name;
  }
  let selRing = null, beam = null;
  const st = { t: (h % 997) / 40, phase: h % 7, v: ((h >>> 9) % 100) / 100, cur: null, dt: 0 };
  const cur = {};
  const ch = {
    root, role, isBot, statusColor: null,
    setId(id) { root.userData.agentId = id; tag(root); },
    setStatus(s) { s = STATUS_COL[s] ? s : "idle"; ch.statusColor = STATUS_COL[s]; if (s === status) return; status = s; body.material = bodyMat(s); ground.material = groundMat(s); },
    // shadow and ring stay on the floor, also when the figure sits or lies higher
    setGround(y, lie) { ground.position.set(0, 0.02 - y, lie ? -0.8 : 0); },
    // far away a lighter version of the same figure
    setDetail(near) { if (near !== far) return; far = !near; body.geometry = figure(kind, far, hue, shape); },
    // selected: a beam of light that also shows through walls and floors, and a pulsing ring
    setSelected(v) {
      if (v && !beam) {
        beam = selectBeam(); root.add(beam);
        selRing = new THREE.Mesh(torusGeo(0.46, 0.035, 6, 40), new THREE.MeshBasicMaterial({ color: C.accent, transparent: true, opacity: 0.95, depthWrite: false })); selRing.rotation.x = -Math.PI / 2; selRing.position.y = 0.025; root.add(selRing); tag(root);
      }
      if (beam) beam.visible = selRing.visible = v;
    },
    // pose: { mode: walk|sit|stand|lie, act, side, clock }
    update(dt, pose) {
      const t = st.t += dt;
      amp.value = 1.1 + Math.sin(performance.now() / 900) * 0.16;
      const { P, k, prop, pp } = poseTarget(pose, t, st, dt), u = 1 - Math.exp(-k * dt), v = cur;
      for (const q of KEYS) v[q] = v[q] == null ? P[q] : v[q] + (P[q] - v[q]) * u;
      const breath = Math.sin(t * 1.6) * 0.01;
      body.position.set(v.x, v.by, v.bz); body.rotation.set(v.pitch, v.yaw, 0);
      hips.position.set(0, v.hy, v.hz); hips.rotation.y = v.hyaw;
      spine.rotation.set(v.lean + breath, v.twist, 0); head.rotation.set(v.hx - (pose.mode === "lie" ? 0 : v.lean) * 0.8 - breath, v.hy2, v.hr);
      side("L", -1, v); side("R", 1, v);
      showProp(prop);
      if (pp) { const m = props[prop][0]; if (m.userData.set) { for (let i = 0; i < 3; i++) m.position.setComponent(i, damp(m.position.getComponent(i), pp[i], k, dt)); m.rotation.set(damp(m.rotation.x, pp[3], k, dt), pp[4], pp[5] || 0); } else { m.position.set(pp[0], pp[1], pp[2]); m.rotation.set(pp[3], pp[4], pp[5] || 0); m.userData.set = true; } }
      if (prop === "cup" || prop === "snack") props[prop][0].rotation.x = -(v.lean + v.sR + v.eR + v.wR);   // stays upright
      if (prop === "paddle") props[prop][0].rotation.set(0, 1.2, 0);
      badge.visible = pose.act === "waiting";
      if (badge.visible) badge.position.y = (pose.mode === "sit" ? 1.92 : 2.1) + Math.sin(t * 3) * 0.05;
      if (beam?.visible) { const p = 0.5 + 0.5 * Math.sin(t * 4); selRing.scale.setScalar(1 + p * 0.35); selRing.material.opacity = 0.7 + Math.sin(t * 4) * 0.25; beam.children[0].material.opacity = 0.32 + p * 0.18; beam.children[1].position.y = 2.55 + p * 0.18; beam.children[1].rotation.y = t * 2; }
    },
    headHeight: (pose) => headTop(pose.mode),
  };
  function side(q, s, v) {
    bones[B["arm" + q]].rotation.set(v["s" + q], -s * v["i" + q], s * v["o" + q]); bones[B["fore" + q]].rotation.x = v["e" + q]; bones[B["hand" + q]].rotation.set(v["w" + q], -s * v["h" + q], 0);
    const leg = bones[B["leg" + q]], shin = bones[B["shin" + q]], r = v["r" + q];
    leg.rotation.set(v["t" + q], s * r, s * v["p" + q]); shin.rotation.x = v["k" + q];
    // foot: flat relative to the body, with its own tilt and turn
    bones[B["foot" + q]].quaternion.copy(leg.quaternion).multiply(shin.quaternion).invert().multiply(_q.setFromEuler(_e.set(v["f" + q], s * r * 0.9, 0)));
  }
  ch.setStatus(a.status);
  ch.statusColor = STATUS_COL[status];
  return ch;
}

let beamTex = null;
function selectBeam() {
  beamTex ||= canvasTex(8, 128, (ctx) => { const g = ctx.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, `rgba(${ACCENT.rgb},0)`); g.addColorStop(0.55, `rgba(${ACCENT.rgb},.35)`); g.addColorStop(1, `rgba(${ACCENT.rgb},.75)`); ctx.fillStyle = g; ctx.fillRect(0, 0, 8, 128); });
  const g = new THREE.Group();
  const light = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.5, 5, 32, 1, true), new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, depthTest: false, toneMapped: false }));
  light.position.y = 2.5; light.renderOrder = 30; g.add(light);
  const mark = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.32, 4), new THREE.MeshBasicMaterial({ color: C.accent, depthTest: false, transparent: true, toneMapped: false }));
  mark.rotation.x = Math.PI; mark.position.y = 2.6; mark.renderOrder = 31; g.add(mark);
  return g;
}
