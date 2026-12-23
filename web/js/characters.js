// Agents Office · Cartoon characters (rounded shapes) with procedural animation.
import * as THREE from "three";
import { skiUp, WALL_T } from "./gym.js";
import { hash, capsuleGeo, sphereGeo, cylGeo, torusGeo, rboxGeo, canvasTex, blobShadow, damp, C } from "./kit.js";
import { ACCENT } from "./i18n.js";

const SKIN = ["#F1C7A3", "#E3AD86", "#C98B64", "#9B6544", "#F6D3B8", "#D9A07A"];
const HAIR = ["#5B3A29", "#2D1E17", "#8B5A2B", "#1F2937", "#A16207"];
const BOT_HUES = ["#14B8A6", "#8B5CF6", "#0EA5E9", "#F43F5E", "#6366F1", "#84CC16", "#06B6D4", "#A855F7", "#22C55E", "#3B82F6"];
const STATUS_COL = { active: C.emerald, waiting: C.amber, idle: "#94A3B8", pause: "#38BDF8" };

const matCache = new Map();
function M(color, o = {}) {
  const key = color + JSON.stringify(o);
  let m = matCache.get(key);
  if (!m) {
    m = o.physical ? new THREE.MeshPhysicalMaterial({ color, roughness: o.rough ?? 0.35, metalness: o.metal ?? 0, clearcoat: o.clearcoat ?? 0.8, clearcoatRoughness: 0.2 })
      : new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.6, metalness: o.metal ?? 0, emissive: o.emissive ? new THREE.Color(o.emissive) : new THREE.Color(0), emissiveIntensity: o.ei ?? 1 });
    matCache.set(key, m);
  }
  return m;
}
function part(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = false;
  parent.add(m);
  return m;
}

let badgeTex = null;
function waitBadge() {
  if (!badgeTex) badgeTex = canvasTex(128, 128, (ctx) => {
    ctx.fillStyle = "#F59E0B"; ctx.beginPath(); ctx.arc(64, 64, 56, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 8; ctx.stroke();
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(56, 28, 16, 46); ctx.beginPath(); ctx.arc(64, 92, 9, 0, Math.PI * 2); ctx.fill();
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTex, depthTest: false, transparent: true }));
  s.scale.set(0.34, 0.34, 1); s.renderOrder = 10;
  return s;
}

export function createCharacter(a) {
  const h = hash(a.id);
  const role = a.role || (a.kind === "claude" ? "reviewer" : a.kind === "codex" ? "builder" : "specialist");
  const isBot = role === "director" || role === "specialist";
  const skin = SKIN[h % SKIN.length];
  const hue = role === "director" ? C.accent : BOT_HUES[h % BOT_HUES.length];

  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const hips = new THREE.Group(); hips.position.y = 0.52; body.add(hips);
  const torso = new THREE.Group(); hips.add(torso);
  const head = new THREE.Group(); head.position.y = 0.6; torso.add(head);
  const legs = [], arms = [];

  // colours per role
  let shirt, sleeve, pants, shoe;
  if (role === "builder") { shirt = M("#3E5C8A", { rough: 0.75 }); sleeve = shirt; pants = M("#334155", { rough: 0.8 }); shoe = M("#7C4A23", { rough: 0.6 }); }
  else if (role === "reviewer") { shirt = M("#D97757", { rough: 0.9 }); sleeve = shirt; pants = M("#475569", { rough: 0.8 }); shoe = M("#1F2937", { rough: 0.5 }); }
  else if (role === "director") { shirt = M("#1E293B", { physical: true, rough: 0.3 }); sleeve = M("#334155", { physical: true, rough: 0.35 }); pants = sleeve; shoe = M("#0F172A", { rough: 0.4 }); }
  else { shirt = M("#F1F5F9", { physical: true, rough: 0.25 }); sleeve = M("#CBD5E1", { physical: true, rough: 0.3 }); pants = sleeve; shoe = M("#64748B", { rough: 0.4 }); }

  // legs
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(sx * 0.095, 0, 0); hips.add(leg);
    part(leg, capsuleGeo(0.078, 0.28), pants, 0, -0.23, 0);
    const sh = part(leg, rboxGeo(0.15, 0.09, 0.24, 0.045), shoe, 0, -0.455, 0.035);
    legs.push(leg); void sh;
  }
  // torso
  const torsoMesh = part(torso, capsuleGeo(0.215, 0.24, 8, 18), shirt, 0, 0.3, 0);
  torsoMesh.scale.set(1, 1, 0.86);
  // arms
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(sx * 0.27, 0.47, 0); arm.rotation.z = sx * 0.08; torso.add(arm);
    part(arm, capsuleGeo(0.064, 0.25), sleeve, 0, -0.17, 0);
    part(arm, sphereGeo(0.072, 14, 10), isBot ? M(role === "director" ? "#475569" : "#94A3B8", { physical: true }) : M(skin, { rough: 0.55 }), 0, -0.37, 0);
    arms.push(arm);
  }
  // head
  const headR = 0.25;
  if (!isBot) {
    part(head, cylGeo(0.075, 0.085, 0.12, 12), M(skin, { rough: 0.55 }), 0, 0.0, 0);
    const hm = part(head, sphereGeo(headR, 28, 20), M(skin, { rough: 0.55 }), 0, 0.27, 0);
    hm.scale.set(1, 0.97, 0.95);
    for (const sx of [-1, 1]) {
      part(head, sphereGeo(0.055, 12, 10), M(skin, { rough: 0.55 }), sx * 0.245, 0.26, 0).scale.set(0.6, 1, 0.9);
      const eye = part(head, sphereGeo(0.034, 12, 10), M("#111827", { rough: 0.2 }), sx * 0.088, 0.29, 0.222);
      eye.scale.set(1, 1.25, 0.6); eye.userData.eye = true;
      part(head, sphereGeo(0.011, 8, 6), M("#FFFFFF", { rough: 0.1 }), sx * 0.088 + 0.01, 0.305, 0.24).userData.eye = true;
      part(head, sphereGeo(0.04, 12, 8), M("#FB7185", { rough: 0.9 }), sx * 0.15, 0.22, 0.19).scale.set(1, 0.6, 0.4);
    }
    part(head, sphereGeo(0.03, 10, 8), M(new THREE.Color(skin).offsetHSL(0, 0, -0.06).getStyle(), { rough: 0.6 }), 0, 0.245, 0.245);
    const smile = part(head, torusGeo(0.05, 0.011, 6, 16, Math.PI), M("#7C2D12", { rough: 0.6 }), 0, 0.19, 0.228);
    smile.rotation.z = Math.PI; smile.scale.set(1, 0.8, 1); smile.rotation.x = -0.3;
  }
  if (role === "builder") {
    // hard hat + tool belt + reflective stripes
    const hat = part(head, new THREE.SphereGeometry(0.272, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), M(C.accent, { physical: true, rough: 0.25 }), 0, 0.33, -0.01);
    hat.scale.set(1, 0.92, 1.02);
    part(head, cylGeo(0.3, 0.31, 0.03, 32), M(C.accentD, { physical: true, rough: 0.3 }), 0.0, 0.33, 0.03).scale.set(1, 1, 1.08);
    part(head, rboxGeo(0.06, 0.07, 0.5, 0.03), M(C.accentL, { physical: true, rough: 0.3 }), 0, 0.58, -0.01);
    part(head, sphereGeo(0.05, 10, 8), M("#3F2A1D"), -0.2, 0.3, 0.12).scale.set(0.6, 1, 0.6);
    const belt = part(torso, torusGeo(0.205, 0.035, 8, 28), M("#7C4A23", { rough: 0.7 }), 0, 0.06, 0); belt.rotation.x = Math.PI / 2; belt.scale.set(1, 0.86, 1);
    for (const y of [0.22, 0.36]) { const s = part(torso, torusGeo(0.222, 0.016, 6, 28), M("#F8FAFC", { rough: 0.3, metal: 0.4 }), 0, y, 0); s.rotation.x = Math.PI / 2; s.scale.set(1, 0.86, 1); }
    part(torso, rboxGeo(0.1, 0.12, 0.06, 0.02), M(C.accent, { rough: 0.5 }), 0.15, 0.05, 0.16);
  } else if (role === "reviewer") {
    const hc = M(HAIR[h % HAIR.length], { rough: 0.8 });
    const hair = part(head, new THREE.SphereGeometry(0.262, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), hc, 0, 0.29, -0.02);
    hair.rotation.x = -0.35;
    part(head, sphereGeo(0.12, 14, 10), hc, 0.12, 0.46, 0.1).scale.set(1.2, 0.6, 0.9);
    // glasses
    const gm = M("#1E293B", { rough: 0.3, metal: 0.3 });
    for (const sx of [-1, 1]) {
      part(head, torusGeo(0.058, 0.011, 8, 24), gm, sx * 0.088, 0.29, 0.245);
      const temple = part(head, cylGeo(0.008, 0.008, 0.2, 6), gm, sx * 0.2, 0.3, 0.15); temple.rotation.x = Math.PI / 2; temple.rotation.y = sx * 0.4;
      const lens = part(head, new THREE.CircleGeometry(0.052, 20), new THREE.MeshPhysicalMaterial({ color: "#E0F2FE", transparent: true, opacity: 0.25, roughness: 0.05 }), sx * 0.088, 0.29, 0.247);
      lens.castShadow = false;
    }
    part(head, cylGeo(0.008, 0.008, 0.06, 6), gm, 0, 0.3, 0.25).rotation.z = Math.PI / 2;
    // cardigan with buttons + collar
    const coll = part(torso, sphereGeo(0.12, 16, 10), M("#FFF7ED", { rough: 0.8 }), 0, 0.5, 0.11); coll.scale.set(1, 0.7, 0.6);
    for (let i = 0; i < 3; i++) part(torso, sphereGeo(0.018, 8, 6), M("#FFF7ED"), 0, 0.36 - i * 0.1, 0.188);
    const hem = part(torso, torusGeo(0.212, 0.03, 8, 28), M("#C2643F", { rough: 0.9 }), 0, 0.0, 0); hem.rotation.x = Math.PI / 2; hem.scale.set(1, 0.86, 1);
    for (const arm of arms) { const cuff = part(arm, torusGeo(0.064, 0.02, 6, 16), M("#C2643F", { rough: 0.9 }), 0, -0.3, 0); cuff.rotation.x = Math.PI / 2; }
  } else if (isBot) {
    const shell = role === "director" ? M("#1E293B", { physical: true, rough: 0.28 }) : M("#F8FAFC", { physical: true, rough: 0.22 });
    const visorM = new THREE.MeshStandardMaterial({ color: hue, emissive: hue, emissiveIntensity: 2.0, roughness: 0.2 });
    part(head, cylGeo(0.07, 0.09, 0.1, 12), M("#64748B", { metal: 0.6, rough: 0.3 }), 0, 0.0, 0);
    const hm = part(head, sphereGeo(0.26, 28, 20), shell, 0, 0.28, 0); hm.scale.set(1.08, 0.92, 1);
    const band = part(head, rboxGeo(0.42, 0.12, 0.12, 0.055), M("#0B1220", { rough: 0.15 }), 0, 0.29, 0.19);
    band.scale.set(1, 1, 0.9);
    const visor = part(head, capsuleGeo(0.035, 0.24, 4, 10), visorM, 0, 0.29, 0.245); visor.rotation.z = Math.PI / 2; visor.userData.visor = true;
    for (const sx of [-1, 1]) { const ear = part(head, cylGeo(0.07, 0.07, 0.05, 18), M(hue, { physical: true, rough: 0.3 }), sx * 0.28, 0.28, 0); ear.rotation.z = Math.PI / 2; }
    part(head, cylGeo(0.01, 0.01, 0.14, 6), M("#94A3B8", { metal: 0.6 }), 0, 0.58, 0);
    const tip = part(head, sphereGeo(0.04, 12, 10), visorM, 0, 0.66, 0); tip.userData.antenna = true;
    const chest = part(torso, rboxGeo(0.2, 0.13, 0.05, 0.025), M("#0B1220", { rough: 0.2 }), 0, 0.33, 0.175);
    chest.rotation.x = -0.12;
    part(torso, sphereGeo(0.025, 10, 8), visorM, -0.05, 0.335, 0.2);
    part(torso, rboxGeo(0.06, 0.02, 0.02, 0.008), visorM, 0.04, 0.335, 0.2);
    const ring = part(torso, torusGeo(0.212, 0.022, 8, 28), M(hue, { physical: true, rough: 0.3 }), 0, 0.03, 0); ring.rotation.x = Math.PI / 2; ring.scale.set(1, 0.86, 1);
    if (role === "director") {
      const hs = part(head, torusGeo(0.29, 0.018, 8, 28, Math.PI), M("#0F172A", { rough: 0.3 }), 0, 0.3, 0); hs.rotation.y = Math.PI / 2;
      const mic = part(head, cylGeo(0.008, 0.008, 0.2, 6), M("#0F172A"), -0.22, 0.2, 0.13); mic.rotation.x = Math.PI / 2.4; mic.rotation.z = 0.3;
      part(head, sphereGeo(0.025, 8, 6), M(C.accent, { emissive: C.accent, ei: 1.5 }), -0.18, 0.17, 0.22);
      part(torso, rboxGeo(0.1, 0.06, 0.02, 0.01), M(C.accent, { emissive: C.accent, ei: 0.6 }), 0.12, 0.46, 0.17);
    }
  }
  // paper (reading)
  const paper = part(torso, rboxGeo(0.26, 0.2, 0.012, 0.005), M("#FFFFFF", { rough: 0.9 }), 0, 0.2, 0.36);
  paper.rotation.x = -0.9; paper.visible = false;
  // break props: only made when needed
  const props = {};
  const makeProp = {
    cup: () => { const p = new THREE.Group(); part(p, cylGeo(0.05, 0.042, 0.11, 14), M("#FFFFFF", { rough: 0.35 })); part(p, cylGeo(0.043, 0.043, 0.01, 14), M("#5B3620"), 0, 0.052, 0); p.position.set(0, -0.4, 0.07); return [arms[1], p]; },
    snack: () => { const p = new THREE.Group(); part(p, rboxGeo(0.16, 0.045, 0.12, 0.02), M("#E3B07F", { rough: 0.9 }), 0, 0.04, 0); part(p, rboxGeo(0.17, 0.025, 0.13, 0.01), M("#84CC16", { rough: 0.8 })); part(p, rboxGeo(0.16, 0.045, 0.12, 0.02), M("#E3B07F", { rough: 0.9 }), 0, -0.035, 0); p.position.set(0, -0.42, 0.06); return [arms[1], p]; },
    paddle: () => { const p = new THREE.Group(); const b = part(p, cylGeo(0.105, 0.105, 0.025, 20), M("#DC2626", { rough: 0.7 }), 0, -0.14, 0); b.rotation.x = Math.PI / 2; part(p, cylGeo(0.018, 0.018, 0.12, 8), M("#D9A066")); p.position.set(0, -0.42, 0.03); return [arms[1], p]; },
    cue: () => { const p = new THREE.Group(); part(p, cylGeo(0.012, 0.022, 1.5, 8), M("#D9A066", { rough: 0.5 })); return [torso, p]; },
    bells: () => { const p = new THREE.Group(); for (const sx of [-1, 1]) { part(p, sphereGeo(0.12, 14, 10), M("#DC2626", { rough: 0.45 }), sx * 0.31, -0.13, 0.02); part(p, torusGeo(0.07, 0.018, 8, 16), M("#334155", { metal: 0.5 }), sx * 0.31, 0.02, 0.02); } return [torso, p]; },
    bag: () => { const p = new THREE.Group(); const b = part(p, capsuleGeo(0.13, 0.5), M("#8B6B45", { rough: 0.95 })); b.rotation.z = Math.PI / 2; p.position.set(0, 0.55, -0.21); return [torso, p]; },
    pad: () => { const p = new THREE.Group(); part(p, rboxGeo(0.24, 0.05, 0.13, 0.025), M("#1E293B", { rough: 0.4 })); part(p, sphereGeo(0.02, 8, 6), M("#F97316"), 0.07, 0.035, 0); part(p, sphereGeo(0.02, 8, 6), M("#38BDF8"), -0.07, 0.035, 0); p.position.set(0, 0.2, 0.36); return [torso, p]; },
  };
  const ACT_PROP = { coffee: "cup", lunch: "snack", pingpong: "paddle", pool: "cue", gaming: "pad", lounge: "cup", carry: "bells", carryrest: "bells", lunge: "bag", lungerest: "bag" };
  function showProp(name) {
    if (name && !props[name]) { const [parent, p] = makeProp[name](); p.traverse((o) => { o.userData.agentId = root.userData.agentId; }); parent.add(p); props[name] = p; }
    for (const [k, p] of Object.entries(props)) p.visible = k === name;
  }
  // status ring + selection ring + shadow
  const ringMat = new THREE.MeshBasicMaterial({ color: STATUS_COL[a.status] || STATUS_COL.idle, transparent: true, opacity: 0.55, depthWrite: false });
  const statusRing = new THREE.Mesh(torusGeo(0.34, 0.022, 6, 40), ringMat);
  statusRing.rotation.x = -Math.PI / 2; statusRing.position.y = 0.02; root.add(statusRing);
  const selRing = new THREE.Mesh(torusGeo(0.46, 0.035, 6, 40), new THREE.MeshBasicMaterial({ color: C.accent, transparent: true, opacity: 0.95, depthWrite: false }));
  selRing.rotation.x = -Math.PI / 2; selRing.position.y = 0.025; selRing.visible = false; root.add(selRing);
  root.add(blobShadow(0.85, 0.3));
  const badge = waitBadge(); badge.position.set(0.28, 2.0, 0); badge.visible = false; root.add(badge);

  let beam = null;
  const eyes = []; head.traverse((o) => { if (o.userData.eye) eyes.push(o); });
  const glowParts = []; head.traverse((o) => { if (o.userData.visor || o.userData.antenna) glowParts.push(o); });
  root.userData.agentId = a.id;
  root.traverse((o) => { o.userData.agentId = a.id; });

  const st = { t: Math.random() * 10, phase: 0, legX: 0, armLz: -0.08, lie: 0, armL: 0, armR: 0, armRz: -0.08, crouch: 0, prone: 0, legLen: 1, splay: [0, 0], headX: 0, headY: 0, bob: 0, blink: 2 + Math.random() * 3, yawOff: 0 };
  const ch = {
    root, role, isBot, statusColor: null,
    setId(id) { root.traverse((o) => { o.userData.agentId = id; }); },
    setStatus(status) { const col = STATUS_COL[status] || STATUS_COL.idle; if (ch.statusColor !== col) { ringMat.color.set(col); ch.statusColor = col; } ringMat.opacity = status === "idle" ? 0.3 : 0.7; },
    // selected: a beam of light visible through walls and floors, and a pulsing ring
    setSelected(v) {
      selRing.visible = v;
      if (v && !beam) { beam = selectBeam(); root.add(beam); }
      if (beam) beam.visible = v;
    },
    // pose: { mode: walk|sit|stand, act: typing|reading|testing|waiting|idle }
    update(dt, pose) {
      st.t += dt;
      if (selRing.visible) { const p = 0.5 + 0.5 * Math.sin(st.t * 4); selRing.scale.setScalar(1 + p * 0.35); beam.children[0].material.opacity = 0.32 + p * 0.18; beam.children[1].position.y = 2.55 + p * 0.18; beam.children[1].rotation.y = st.t * 2; }
      const t = st.t, k = 10;
      let legX = 0, armL = 0.05, armR = 0.05, armRz = -0.08, headX = 0, headY = 0, bob = 0, yawOff = 0, lean = null;
      let crouch = 0, splay = [0, 0], armSide = null, step = null, prone = 0, legLen = 1;   // sports: bend the knees, spread the legs, arms sideways, own leg position
      const lie = pose.mode === "lie", clock = pose.clock ?? t;
      if (pose.mode === "walk") {
        st.phase += dt * 9.5 * (pose.speed || 1);
        const s = Math.sin(st.phase);
        legs[0].rotation.x = s * 0.6; legs[1].rotation.x = -s * 0.6;
        armL = -s * 0.5; armR = s * 0.5;
        bob = Math.abs(Math.cos(st.phase)) * 0.045;
        headX = 0.05;
      } else {
        const sit = pose.mode === "sit";
        if (lie) legX = -0.12;
        legX = sit ? -1.42 : 0;
        switch (pose.act) {
          case "typing":
            armL = -1.12 + Math.sin(t * 17) * 0.09; armR = -1.12 + Math.sin(t * 17 + 2.1) * 0.09;
            headX = 0.12 + Math.sin(t * 1.3) * 0.03; headY = Math.sin(t * 0.7) * 0.06;
            break;
          case "reading":
            armL = -0.95; armR = -0.95; headX = 0.32 + Math.sin(t * 1.1) * 0.05; headY = Math.sin(t * 0.45) * 0.12;
            break;
          case "testing":
            armL = 0.05; armR = -2.0 + Math.sin(t * 2.4) * 0.12; headX = -0.12; headY = Math.sin(t * 0.8) * 0.1;
            break;
          case "waiting":
            armL = sit ? -0.5 : 0.05; armR = -2.95; armRz = -0.25 + Math.sin(t * 5.5) * 0.28; headX = -0.08; headY = Math.sin(t * 1.6) * 0.15;
            break;
          case "thinking":
            armL = -0.75; armR = -2.05; armRz = 0.42; headX = -0.1 + Math.sin(t * 0.9) * 0.05; headY = Math.sin(t * 0.5) * 0.28;
            break;
          case "pingpong": { // same clock as the ball (period 2 / 1.1 s); side 0 hits at phase 0, side 1 at phase 1
            const p = (clock * 1.1 + (pose.side ? 1 : 0)) % 2, hit = Math.exp(-Math.pow(Math.min(p, 2 - p) / 0.16, 2));
            armL = -0.5; armR = -0.95 - hit * 0.9; armRz = -0.1 + hit * 0.5; headX = 0.12; headY = Math.sin(clock * 0.9) * 0.15; bob = Math.abs(Math.sin(clock * 6)) * 0.025; lean = 0.16;
            break;
          }
          case "pool": {
            const c = clock % 6;
            if (pose.side) { armL = -0.15; armR = -1.15; headX = 0.2; headY = Math.sin(t * 0.7) * 0.25; } else {
              const pull = c < 1 ? Math.sin(c * Math.PI * 2) * 0.1 : c < 1.25 ? -0.25 : 0;
              armL = -1.35; armR = -0.7 + pull * 1.5; headX = -0.25; lean = c < 2.2 ? 0.6 : 0.12;
            }
            break;
          }
          case "gaming":
            armL = -0.95 + Math.sin(t * 13) * 0.03; armR = -0.95 + Math.sin(t * 11) * 0.03; headX = 0.02; headY = Math.sin(t * 1.4) * 0.16; yawOff = Math.sin(t * 1.4) * 0.06;
            break;
          case "coffee": case "lounge": { // a sip now and then
            const c = (t * 0.22) % 1, sip = c > 0.62 && c < 0.85 ? 1 : 0;
            armL = sit ? -0.5 : 0.05; armR = sip ? -2.25 : -1.0; armRz = sip ? 0.3 : -0.05; headX = sip ? -0.18 : 0.02; headY = sip ? 0 : Math.sin(t * 0.45) * 0.5;
            break;
          }
          case "lunch": {
            const c = (t * 0.4) % 1, bite = c > 0.6 && c < 0.85;
            armL = -0.85; armR = bite ? -2.2 : -1.05; armRz = bite ? 0.32 : 0; headX = bite ? 0.12 : 0.02; headY = bite ? 0 : Math.sin(t * 0.6) * 0.4;
            break;
          }
          case "chat":
            armL = -0.35 + Math.sin(t * 1.7) * 0.2; armR = -0.6 + Math.sin(t * 2.1) * 0.35; headX = Math.sin(t * 1.5) * 0.06; headY = Math.sin(t * 0.5) * 0.25;
            break;
          case "sun":
            armL = -2.7; armR = -2.7; armRz = 0.35; headX = 0.18 + Math.sin(t * 0.5) * 0.03; headY = Math.sin(t * 0.15) * 0.2;
            break;
          case "mixing": // behind the turntables: one hand on the record, one on the knobs, head on the beat
            armL = -1.0 + Math.sin(t * 6.6) * 0.1; armR = -1.15 + Math.sin(t * 2.1) * 0.12; headX = 0.2 + Math.max(0, Math.sin(t * 6.6)) * 0.14; headY = Math.sin(t * 0.6) * 0.3; bob = Math.max(0, Math.sin(t * 6.6)) * 0.02;
            break;
          case "ski": {
            const u = skiUp(clock + (pose.side ? 0.8 : 0));
            armL = armR = -0.75 - 1.95 * u; lean = 0.55 * (1 - u); crouch = 0.22 * (1 - u); headX = -0.1;
            break;
          }
          case "row": {
            const u = 0.5 - 0.5 * Math.cos(clock * 2.9);   // 0 = at the front, 1 = pulled out
            armL = armR = -1.45 + 0.75 * u; lean = 0.3 - 0.55 * u; step = [-1.5, -1.5]; legLen = 0.72 + 0.28 * u;
            break;
          }
          case "wallball": {
            const c = (clock + (pose.side ? 1.1 : 0)) % WALL_T, down = c < 0.9 ? Math.sin(Math.PI * c / 0.9) : 0, up = c >= 0.8 && c < 1.7;
            armL = armR = up ? -2.7 : -1.35; crouch = 0.45 * down; lean = 0.22 * down; headX = up ? -0.35 : -0.1; bob = up && c < 1.1 ? 0.06 : 0;
            break;
          }
          case "burpee": {
            const c = clock % 4.2;
            if (c < 0.5) { crouch = 0.5; armL = armR = -0.9; lean = 0.5; } else if (c < 1.8) { prone = 1; armL = armR = -1.2 - 0.3 * Math.sin((c - 0.5) * 4.8); bob = 0.2; } else if (c < 2.5) { crouch = 0.45; armL = armR = 0.6; lean = 0.35; } else if (c < 3.1) { bob = Math.sin((c - 2.5) / 0.6 * Math.PI) * 0.42; armL = armR = -2.6; step = [-0.35, -0.35]; } else crouch = c < 3.4 ? 0.25 : 0;
            break;
          }
          case "push": { const s2 = Math.sin(clock * 7); armL = armR = -1.75; lean = 0.8; crouch = 0.14; step = [0.25 + s2 * 0.5, 0.25 - s2 * 0.5]; headX = -0.45; break; }
          case "pull": { const s2 = Math.sin(clock * 4.6); armL = -1.15 + s2 * 0.45; armR = -1.15 - s2 * 0.45; lean = -0.24; crouch = 0.2; step = [-0.3, -0.1]; break; }
          case "stride": case "carry": { const s2 = Math.sin(clock * 8.5); step = [s2 * 0.5, -s2 * 0.5]; armL = armR = 0; if (pose.act === "stride") { armL = -s2 * 0.45; armR = s2 * 0.45; } bob = Math.abs(Math.cos(clock * 8.5)) * 0.03; break; }
          case "carryrest": break;
          case "lunge": { const s2 = Math.sin(clock * 3.3), a = Math.abs(s2); step = [s2 * 0.85, -s2 * 0.85]; crouch = 0.3 * a; armL = armR = -2.5; armSide = 0.35; break; }
          case "lungerest": armL = armR = -2.5; armSide = 0.35; break;
          case "lotus": step = [-1.45, -1.3]; splay = [-1.1, -1.0]; legLen = 0.85; armL = armR = -0.72; armSide = 0.32; lean = 0; bob = Math.sin(t * 0.9) * 0.008; headX = 0.06; break;
          case "tree": step = [0, -0.45]; splay = [0, 0.75]; legLen = 1; armL = armR = -3.0; armSide = -0.22; yawOff = Math.sin(t * 0.6) * 0.03; break;
          case "warrior": splay = [0.72, 0.5]; crouch = 0.16; armL = armR = 0; armSide = 1.5; headY = 0; break;
          case "rest": armL = armR = 0.05; armSide = 0.5; splay = [0.16, 0.16]; headX = 0; break;
          default: // calm: arms in lap, breathing, looking around now and then
            armL = sit ? -0.55 : 0.04; armR = sit ? -0.55 : 0.04;
            headX = Math.sin(t * 0.35) * 0.04; headY = Math.sin(t * 0.23) * 0.35;
            yawOff = sit ? Math.sin(t * 0.11) * 0.25 + 0.35 : 0;
        }
        legs[0].rotation.x = damp(legs[0].rotation.x, step ? step[0] : legX, step ? 16 : k, dt);
        legs[1].rotation.x = damp(legs[1].rotation.x, step ? step[1] : legX + (sit ? 0.06 : 0), step ? 16 : k, dt);
      }
      st.armL = damp(st.armL, armL, pose.act === "typing" ? 22 : k, dt);
      st.armR = damp(st.armR, armR, pose.act === "typing" ? 22 : k, dt);
      st.armRz = damp(st.armRz, armRz, k, dt);
      st.headX = damp(st.headX, headX, 5, dt); st.headY = damp(st.headY, headY, 3, dt);
      st.bob = damp(st.bob, bob, 20, dt);
      st.yawOff = damp(st.yawOff, yawOff, 1.5, dt);
      arms[0].rotation.x = st.armL; arms[1].rotation.x = st.armR; arms[1].rotation.z = st.armRz;
      st.crouch = damp(st.crouch, crouch, 14, dt); st.prone = damp(st.prone, prone, 12, dt); st.legLen = damp(st.legLen, legLen, 14, dt);
      legs.forEach((leg, i) => { st.splay[i] = damp(st.splay[i], splay[i], 8, dt); leg.rotation.z = (i ? 1 : -1) * st.splay[i]; leg.scale.y = st.legLen * (1 - st.crouch); });
      const armLz = armSide != null ? -armSide : pose.act === "sun" && pose.mode !== "walk" ? -0.35 : pose.act === "typing" && pose.mode !== "walk" ? -0.28 : pose.act === "gaming" && pose.mode !== "walk" ? -0.22 : 0.08;
      arms[0].rotation.z = armLz;
      if (pose.act === "gaming" && pose.mode !== "walk") arms[1].rotation.z = 0.22;
      if (armSide != null) arms[1].rotation.z = armSide;
      const atRest = pose.mode !== "walk";
      showProp(atRest ? ACT_PROP[pose.act] : null);
      if (props.cue?.visible) {
        if (pose.side) { props.cue.position.set(0.32, 0.12, 0.28); props.cue.rotation.set(0, 0, 0); } else { props.cue.position.set(0.12, 0.2, 0.62); props.cue.rotation.set(1.5, 0, 0); }
      }
      st.lie = damp(st.lie, lie ? 1 : 0, 5, dt);
      body.rotation.x = Math.PI / 2 * (st.prone - st.lie);
      if (pose.act === "typing" && pose.mode !== "walk") arms[1].rotation.z = 0.28;
      head.rotation.x = st.headX; head.rotation.y = st.headY;
      body.position.y = st.bob - 0.5 * st.crouch;
      body.rotation.y = st.yawOff;
      torso.scale.y = 1 + Math.sin(t * 1.8) * 0.012;
      torso.rotation.x = lie ? (pose.act === "rest" ? 0 : 0.42) : lean != null ? lean : pose.mode === "sit" ? (pose.act === "typing" ? 0.1 : -0.05) : pose.act === "reading" ? 0.12 : 0;
      paper.visible = pose.act === "reading" && pose.mode !== "walk";
      // blinking
      st.blink -= dt;
      const closed = st.blink < 0.12;
      if (st.blink < 0) st.blink = 2.5 + Math.random() * 3.5;
      for (const e of eyes) e.scale.y = closed ? 0.15 : (e.geometry.parameters.radius > 0.02 ? 1.25 : 1);
      for (const g of glowParts) g.material.emissiveIntensity = 1.6 + Math.sin(t * 2.2) * 0.5;
      badge.visible = pose.act === "waiting";
      if (badge.visible) badge.position.y = 2.0 + Math.sin(t * 3) * 0.05;
      selRing.material.opacity = 0.7 + Math.sin(t * 4) * 0.25;
    },
    headHeight(pose) { return pose.mode === "lie" ? 0.95 : pose.mode === "sit" ? 1.55 : 1.72; },
  };
  ch.setStatus(a.status);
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
