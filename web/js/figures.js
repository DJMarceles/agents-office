// Agents Office · The androids: Claude (white with orange), Codex (steel with cobalt) and the bots (own colour and head shape).
// Each figure is one mesh with joints, in two versions: close by and far away.
import * as THREE from "three";
import { C } from "./kit.js";
import { Kit, M4, loft, patch, box, tube } from "./shapes.js";
import { DIM } from "./poses.js";

export const B = { hips: 0, spine: 1, head: 2, armL: 3, foreL: 4, armR: 5, foreR: 6, legL: 7, shinL: 8, legR: 9, shinR: 10, footL: 11, footR: 12, handL: 13, handR: 14 };
const { HIP, SH, UA, FA, TH, SN, SX, LX } = DIM, PI = Math.PI;

const LOOK = {
  claude: { shell: "#F3EEE6", shell2: "#DCD3C6", acc: "#DB6236", joint: "#30353C", S: [0.3, 0.05], A: [0.32, 0.1] },
  codex: { shell: "#7B8794", shell2: "#4A5563", acc: "#2C62D6", joint: "#14181D", S: [0.24, 0.35], A: [0.32, 0.25] },
  specialist: { shell: "#E4E9EF", shell2: "#A9B4C1", acc: "#14B8A6", joint: "#232A33", S: [0.22, 0.2], A: [0.28, 0.2] },
  director: { shell: "#232B36", shell2: "#3B4654", acc: C.accent, joint: "#0D1116", S: [0.22, 0.45], A: [0.3, 0.15] },
};
const cache = new Map();
export function figure(kind, far, hue, headShape = 0) {
  const key = `${kind}|${far}|${hue || ""}|${headShape}`;
  if (!cache.has(key)) cache.set(key, build(kind, far, hue, headShape));
  return cache.get(key);
}

function build(kind, far, hue, headShape) {
  const k = new Kit(), L = LOOK[kind] || LOOK.specialist, acc = hue || L.acc, { shell, shell2, joint } = L, dark = "#0D1116", W = "#ffffff";
  const S = { r: L.S[0], m: L.S[1] }, A = { r: L.A[0], m: L.A[1] }, J = { r: 0.55, m: 0.5 }, G = { r: 0.2, m: 0.05, g: 1 }, GF = { ...G, g: far ? 1.25 : 1 };
  const n = (near, away) => far ? away : near, ball = (r, a = 7) => new THREE.SphereGeometry(r, n(a, 5), n(5, 4));
  const pl = (rings, y0, y1, off, half, seg, round) => patch(rings, y0, y1, n(off, off + 0.004), half, { seg: n(seg, 6), round, far });
  // pelvis, waist, chest
  k.add(loft([[HIP - 0.09, 0.05, 0.05, 0], [HIP - 0.05, 0.125, 0.09, 0, 2.6], [HIP + 0.03, 0.155, 0.105, 0, 2.6], [HIP + 0.075, 0.135, 0.092, 0, 2.6]], n(16, 8), n(2, 1)), shell, { ...S, bone: B.hips });
  if (far) k.add(loft([[HIP + 0.05, 0.118, 0.084, 0, 2.4], [HIP + 0.21, 0.118, 0.084, 0, 2.4]], 8, 1, 0, 2 * PI, false), joint, { ...J, bone: B.spine });
  else for (let i = 0; i < 4; i++) k.add(loft([[HIP + 0.068 + i * 0.034, 0.112, 0.078, 0, 2.4], [HIP + 0.085 + i * 0.034, 0.124 + i * 0.002, 0.088, 0, 2.4], [HIP + 0.102 + i * 0.034, 0.112, 0.078, 0, 2.4]], 12, 1, 0, 2 * PI, false), joint, { ...J, bone: B.spine });
  const chest = [[HIP + 0.19, 0.105, 0.08, 0.004, 2.6], [HIP + 0.225, 0.145, 0.105, 0.008, 2.8], [HIP + 0.34, 0.185, 0.128, 0.014, 2.8], [HIP + 0.44, 0.205, 0.13, 0.01, 2.7], [HIP + 0.525, 0.175, 0.105, -0.002, 2.5], [HIP + 0.565, 0.1, 0.075, -0.008, 2.2]];
  k.add(loft(chest, n(20, 10), n(2, 1)), shell, { ...S, bone: B.spine });
  k.add(pl(chest, HIP + 0.3, HIP + 0.515, 0.004, 0.95, 12), acc, { ...A, bone: B.spine });
  if (!far) {
    k.add(new THREE.CylinderGeometry(0.031, 0.035, 0.016, 18), dark, { r: 0.2, m: 0.6, bone: B.spine, mat: M4(0, HIP + 0.415, 0.15, PI / 2 - 0.05) });
    k.add(pl(chest, HIP + 0.24, HIP + 0.29, 0.003, 0.6, 10, 0.4), joint, { ...J, bone: B.spine });
    k.add(new THREE.TorusGeometry(0.022, 0.0058, 4, 16), W, { ...G, bone: B.spine, mat: M4(0, HIP + 0.415, 0.161, -0.05) });
  } else k.add(new THREE.CircleGeometry(0.03, 8), W, { ...GF, bone: B.spine, mat: M4(0, HIP + 0.415, 0.156, -0.05) });
  k.add(box(0.2, 0.2, 0.05, 0.02, n(12, 8)), shell2, { ...S, bone: B.spine, mat: M4(0, HIP + 0.4, -0.125, 0.06) });
  k.add(new THREE.PlaneGeometry(n(0.012, 0.02), 0.13), W, { ...GF, bone: B.spine, mat: M4(0, HIP + 0.4, -0.1525, 0.06, PI) });
  k.add(new THREE.PlaneGeometry(0.15, n(0.022, 0.03)), W, { ...GF, bone: B.spine, mat: M4(0, HIP + 0.525, -0.118, 0.35, PI) });
  k.add(new THREE.TorusGeometry(0.064, n(0.0085, 0.011), n(4, 3), n(14, 8)), W, { ...GF, bone: B.spine, mat: M4(0, HIP + 0.572, -0.006, PI / 2) });
  k.add(loft([[HIP + 0.54, 0.055, 0.055, -0.005], [HIP + 0.6, 0.044, 0.046, 0], [HIP + 0.66, 0.046, 0.05, 0.004]], n(12, 6), 1, 0, 2 * PI, false), joint, { ...J, bone: B.head });
  head(k, { kind, far, headShape, L, acc, S, A, G: GF, n, pl, W, dark });
  for (const s of [-1, 1]) {
    const a = s < 0 ? "L" : "R", ax = s * SX, ay = HIP + SH, ua = B["arm" + a], fa = B["fore" + a], lg = B["leg" + a], sn = B["shin" + a], ft = B["foot" + a], lx = s * LX, seg = n(10, 6), sub = n(2, 1);
    const tubeOpen = (rings, sg = seg, sb = sub) => loft(rings, sg, sb, 0, 2 * PI, false);
    // arms
    k.add(tubeOpen([[ay + 0.058, 0.003, 0.003, 0], [ay + 0.045, 0.054, 0.058, 0, 2.3], [ay - 0.01, 0.07, 0.072, 0, 2.4], [ay - 0.07, 0.054, 0.06, 0, 2.4]], n(11, 7)), acc, { ...A, bone: ua, mat: M4(ax + s * 0.008) });
    k.add(tubeOpen([[ay - 0.05, 0.042, 0.046, 0], [ay - 0.13, 0.047, 0.05, 0.002], [ay - UA + 0.03, 0.036, 0.04, 0]]), shell2, { ...S, bone: ua, mat: M4(ax) });
    k.add(ball(0.041), joint, { ...J, bone: ua, mat: M4(ax, ay - UA) });
    k.add(loft([[ay - UA - 0.02, 0.036, 0.04, 0, 2.3], [ay - UA - 0.08, 0.047, 0.051, 0.002, 2.5], [ay - UA - 0.17, 0.038, 0.042, 0, 2.5], [ay - UA - FA + 0.02, 0.03, 0.034, 0, 2.5]], seg, sub), shell, { ...S, bone: fa, mat: M4(ax) });
    if (!far) k.add(tubeOpen([[ay - UA - 0.16, 0.041, 0.045, 0, 2.5], [ay - UA - 0.185, 0.0395, 0.0435, 0, 2.5]], 12, 1), acc, { ...A, bone: fa, mat: M4(ax) });
    hand(k, s, joint, { r: 0.45, m: 0.4 }, B["hand" + a], far);
    // legs
    k.add(ball(0.068), joint, { ...J, bone: lg, mat: M4(lx, HIP - 0.01) });
    k.add(tubeOpen([[HIP - 0.02, 0.05, 0.06, 0, 2.3], [HIP - 0.05, 0.068, 0.08, 0.002, 2.3], [HIP - 0.13, 0.076, 0.088, 0.006, 2.4], [HIP - 0.27, 0.064, 0.074, 0.006, 2.4], [HIP - TH + 0.04, 0.05, 0.056, 0.002, 2.3]], n(12, 7)), shell, { ...S, bone: lg, mat: M4(lx) });
    if (!far) k.add(loft([[HIP - 0.1, 0.0778, 0.0905, 0.006, 2.4], [HIP - 0.2, 0.0725, 0.0835, 0.007, 2.4], [HIP - 0.3, 0.0635, 0.0725, 0.006, 2.4]], 5, 2, s * 1.57 - 0.42, s * 1.57 + 0.42), kind === "codex" ? shell2 : acc, { ...A, bone: lg, mat: M4(lx) });
    k.add(ball(0.05), joint, { ...J, bone: lg, mat: M4(lx, HIP - TH) });
    k.add(loft([[HIP - TH + 0.035, 0.03, 0.014, 0.05, 2.6], [HIP - TH, 0.04, 0.02, 0.048, 2.6], [HIP - TH - 0.045, 0.032, 0.016, 0.046, 2.6]], n(10, 6), 1), acc, { ...A, bone: sn, mat: M4(lx) });
    k.add(tubeOpen([[HIP - TH - 0.02, 0.04, 0.045, -0.002, 2.3], [HIP - TH - 0.12, 0.055, 0.066, -0.01, 2.4], [HIP - TH - 0.25, 0.043, 0.049, -0.004, 2.4], [HIP - TH - SN + 0.045, 0.035, 0.039, 0, 2.3]], n(12, 7)), shell, { ...S, bone: sn, mat: M4(lx) });
    if (!far) k.add(ball(0.037, 6), joint, { ...J, bone: sn, mat: M4(lx, 0.085) });
    k.add(loft([[0.1, 0.03, 0.04, -0.002, 2.6], [0.07, 0.044, 0.085, 0.028, 2.6], [0.03, 0.051, 0.131, 0.046, 2.8]], n(12, 7), sub), shell2, { ...S, bone: ft, mat: M4(lx) });
    k.add(loft([[0.032, 0.053, 0.135, 0.046, 2.8], [0.004, 0.051, 0.13, 0.046, 2.8]], n(12, 7), 1), dark, { r: 0.8, bone: ft, mat: M4(lx) });
  }
  return k.build({ skin: true });
}

// three head shapes: the smooth visor (Claude, Codex, Grok Bot), the wide screen with two eyes, and the helmet with one lens
function head(k, { kind, far, headShape, L, acc, S, A, G, n, pl, W, dark }) {
  const y = HIP + 0.63, H = { bone: B.head }, V = { r: 0.06, m: 0.3, ...H };
  if (headShape === 1) {
    const sk = [[y - 0.01, 0.05, 0.05, 0.01, 3], [y + 0.01, 0.105, 0.085, 0.01, 3.4], [y + 0.06, 0.126, 0.1, 0.006, 3.6], [y + 0.15, 0.126, 0.1, 0.002, 3.6], [y + 0.2, 0.106, 0.084, 0, 3.4], [y + 0.222, 0.05, 0.045, 0, 3]];
    k.add(loft(sk, n(24, 12), n(2, 1)), L.shell, { ...S, ...H }); k.add(pl(sk, y + 0.028, y + 0.182, 0.003, 1.0, 12, 0.22), "#05070A", V);
    for (const s of [-1, 1]) {
      k.add(new THREE.CircleGeometry(n(0.021, 0.025), n(16, 7)), W, { ...G, ...H, mat: M4(s * 0.043, y + 0.115, n(0.1085, 0.114)) });
      k.add(new THREE.CylinderGeometry(0.036, 0.04, 0.02, n(16, 7)), acc, { ...A, ...H, mat: M4(s * 0.13, y + 0.105, 0.004, 0, 0, PI / 2) });
    }
    k.add(new THREE.CylinderGeometry(0.005, 0.007, 0.07, 5), L.joint, { r: 0.4, m: 0.6, ...H, mat: M4(0.085, y + 0.245, -0.02) }); k.add(new THREE.SphereGeometry(0.014, n(8, 5), n(6, 4)), W, { ...G, ...H, mat: M4(0.085, y + 0.285, -0.02) });
    return;
  }
  const sk = [[y - 0.012, 0.03, 0.04, 0.026, 2.3], [y + 0.004, 0.056, 0.07, 0.02, 2.3], [y + 0.04, 0.076, 0.092, 0.014, 2.3], [y + 0.09, 0.09, 0.108, 0.004, 2.25], [y + 0.145, 0.095, 0.115, -0.004, 2.2], [y + 0.185, 0.0885, 0.108, -0.007, 2.15], [y + 0.215, 0.074, 0.091, -0.009, 2.1], [y + 0.238, 0.05, 0.063, -0.01, 2.05], [y + 0.2505, 0.001, 0.001, -0.01]];
  k.add(loft(sk, n(22, 10), n(2, 1)), L.shell, { ...S, ...H });
  const lens = headShape === 2;
  k.add(lens ? pl(sk, y + 0.075, y + 0.185, 0.004, 1.45, 12, 0.3) : pl(sk, y + 0.03, y + 0.205, 0.0035, 1.2, 12, 0.25), "#05070A", V);
  if (lens) {
    k.add(new THREE.CylinderGeometry(0.036, 0.042, 0.02, n(20, 8)), dark, { r: 0.2, m: 0.6, ...H, mat: M4(0, y + 0.13, 0.118, PI / 2) });
    k.add(new THREE.CircleGeometry(n(0.024, 0.03), n(18, 8)), W, { ...G, ...H, mat: M4(0, y + 0.13, 0.1292) });
    k.add(pl(sk, y + 0.19, y + 0.228, 0.004, 0.5, 8, 0.4), acc, { ...A, ...H });
  }
  for (const s of [-1, 1]) {
    if (!lens) { const e = []; for (let i = 0; i <= 4; i++) { const a = s * (0.16 + i * 0.1125); e.push([Math.sin(a) * n(0.0985, 0.104), y + 0.128, -0.002 + Math.cos(a) * n(0.119, 0.125)]); } k.add(tube(e, n(0.006, 0.009), n(7, 2), n(5, 3)), W, { ...G, ...H }); }
    k.add(new THREE.CylinderGeometry(0.03, 0.034, 0.018, n(16, 7)), acc, { ...A, ...H, mat: M4(s * 0.097, y + 0.125, -0.012, 0, 0, PI / 2) });
    if (!far) k.add(new THREE.TorusGeometry(0.022, 0.0032, 4, 16), W, { ...G, ...H, mat: M4(s * 0.107, y + 0.125, -0.012, 0, PI / 2) });
  }
  if (kind === "codex" || lens) k.add(loft([[y + 0.2, 0.016, 0.108, -0.008, 3], [y + 0.225, 0.015, 0.088, -0.01, 3], [y + 0.245, 0.013, 0.062, -0.01, 3], [y + 0.258, 0.009, 0.03, -0.01, 3]], n(10, 6), 1), acc, { ...A, ...H });
  if (kind === "director") for (const s of [-1, 1]) k.add(box(0.014, 0.12, 0.03, 0.005, n(8, 6)), acc, { ...A, ...H, mat: M4(s * 0.115, y + 0.19, -0.02, -0.25, 0, -s * 0.1) });
}
function hand(k, s, col, o, bone, far) {              // palm, fingers, thumb
  const y0 = HIP + SH - UA - FA, x = s * SX, q = { ...o, bone };
  if (far) return k.add(loft([[y0 + 0.01, 0.022, 0.03, 0, 2.5], [y0 - 0.06, 0.02, 0.045, 0.006, 3], [y0 - 0.15, 0.013, 0.034, 0.008, 3]], 6, 1), col, { ...q, mat: M4(x) });
  k.add(loft([[y0 + 0.01, 0.022, 0.03, 0, 2.5], [y0 - 0.03, 0.02, 0.042, 0.004, 3], [y0 - 0.095, 0.014, 0.039, 0.009, 3]], 10, 1), col, { ...q, mat: M4(x) });
  const finger = (r, l, mat) => k.add(new THREE.CylinderGeometry(r, r * 0.8, l, 5), col, { ...q, mat });
  for (let i = 0; i < 4; i++) finger(0.0102, 0.068, M4(x - s * 0.006, y0 - 0.12 + Math.abs(i - 1.3) * 0.006, 0.038 - i * 0.021, 0, 0, -s * 0.18));
  finger(0.0115, 0.065, M4(x - s * 0.012, y0 - 0.055, 0.054, -0.55, 0, -s * 0.2));
}

// ------------------------------------------------------------------ props
const props = new Map();
const PROP = {
  tablet: (k) => { k.add(box(0.27, 0.19, 0.012, 0.004, 12), "#1B222B", { r: 0.3, m: 0.6 }); k.add(new THREE.PlaneGeometry(0.245, 0.165), "#123A5C", { r: 0.2, g: -0.7, mat: M4(0, 0, 0.0068) }); for (let i = 0; i < 5; i++) k.add(new THREE.PlaneGeometry([0.17, 0.2, 0.12, 0.19, 0.09][i], 0.011), i ? "#9FD4F5" : "#FFB27A", { r: 0.2, g: -0.8, mat: M4([-0.02, -0.005, -0.045, -0.01, -0.06][i], 0.055 - i * 0.027, 0.0075) }); },
  cup: (k) => { k.add(new THREE.CylinderGeometry(0.04, 0.032, 0.1, 14), "#F4F1EC", { r: 0.35 }); k.add(new THREE.CylinderGeometry(0.0425, 0.0425, 0.012, 14), "#20262E", { r: 0.5, mat: M4(0, 0.052) }); k.add(new THREE.CylinderGeometry(0.0385, 0.036, 0.042, 14, 1, true), "#DB6236", { r: 0.8, mat: M4(0, 0.002) }); },
  snack: (k) => { for (const [y, c, w, h] of [[0.032, "#D9A878", 0.13, 0.036], [0.008, "#7FB53A", 0.14, 0.014], [-0.006, "#D6523C", 0.132, 0.014], [-0.03, "#D9A878", 0.13, 0.036]]) k.add(box(w, h, w * 0.75, 0.008, 10), c, { r: 0.9, mat: M4(0, y) }); },
  paddle: (k) => { k.add(new THREE.CylinderGeometry(0.082, 0.082, 0.012, 20), "#C4262B", { r: 0.75, mat: M4(0, -0.13, 0, PI / 2) }); k.add(new THREE.CylinderGeometry(0.0835, 0.0835, 0.006, 20), "#C99A62", { r: 0.6, mat: M4(0, -0.13, 0, PI / 2) }); k.add(new THREE.CylinderGeometry(0.014, 0.016, 0.1, 8), "#C99A62", { r: 0.6, mat: M4(0, -0.02) }); },
  cue: (k) => { k.add(new THREE.CylinderGeometry(0.0065, 0.011, 0.95, 8), "#D9B07A", { r: 0.35, mat: M4(0, 0.25) }); k.add(new THREE.CylinderGeometry(0.011, 0.015, 0.5, 8), "#20262E", { r: 0.3, m: 0.2, mat: M4(0, -0.475) }); },
  bell: (k) => { k.add(new THREE.SphereGeometry(0.105, 14, 10), "#20262E", { r: 0.5, m: 0.4, mat: M4(0, -0.21) }); k.add(new THREE.TorusGeometry(0.058, 0.014, 6, 14), "#3A434E", { r: 0.4, m: 0.7, mat: M4(0, -0.1, 0, 0, PI / 2) }); k.add(new THREE.CylinderGeometry(0.106, 0.106, 0.03, 16, 1, true), "#FACC15", { r: 0.5, mat: M4(0, -0.21) }); },
  bag: (k) => { k.add(new THREE.CapsuleGeometry(0.105, 0.5, 4, 12), "#2B323B", { r: 0.9, mat: M4(0, 0, 0, 0, 0, PI / 2) }); for (const s of [-1, 1]) k.add(new THREE.CylinderGeometry(0.108, 0.108, 0.04, 12, 1, true), "#FACC15", { r: 0.7, mat: M4(s * 0.17, 0, 0, 0, 0, PI / 2) }); },
  pad: (k) => { k.add(box(0.15, 0.035, 0.075, 0.012, 14), "#1B222B", { r: 0.35 }); for (const s of [-1, 1]) { k.add(new THREE.CapsuleGeometry(0.021, 0.045, 3, 8), "#1B222B", { r: 0.35, mat: M4(s * 0.07, -0.006, 0.035, PI / 2 - 0.3) }); k.add(new THREE.CylinderGeometry(0.011, 0.011, 0.02, 8), s < 0 ? "#38BDF8" : "#F97316", { r: 0.3, g: -0.6, mat: M4(s * 0.04, 0.024, -0.006) }); } },
};
export function propGeo(name) { if (!props.has(name)) { const k = new Kit(); PROP[name](k); props.set(name, k.build()); } return props.get(name); }
