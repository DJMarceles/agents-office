// Agents Office · Every pose and movement of the androids. Only calculates, draws nothing: `poseTarget` gives the wanted stance and
// characters.js moves towards it smoothly. Imports nothing, so that a test can walk through all poses.
// Hands and feet are put in a place; elbows and knees follow by themselves.
export const DIM = { HIP: 0.9, SP: 0.08, SH: 0.52, UA: 0.29, FA: 0.26, TH: 0.42, SN: 0.41, SX: 0.205, LX: 0.095 };   // sizes in metres
export const WALL_T = 2.4;                            // length of one wall ball; 0 to 0.9 is the squat, then the throw
export const skiUp = (t) => { const c = (t * 0.52) % 1; return c < 0.4 ? 1 - ease(c / 0.4) : ease((c - 0.4) / 0.6); };   // height of the ski machine handles: 1 = top

const { HIP, SP, SH, UA, FA, TH, SN } = DIM, ARM_Y = SH - SP, ANKLE = HIP - TH - SN, PI = Math.PI, H = PI / 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, u) => a + (b - a) * u, ease = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };

// two bones to a target at (y, z) from the upper joint: [upper angle, bend, helper angle]
function reach(y, z, a, b) {
  const D = clamp(Math.hypot(y, z), Math.abs(a - b) + 0.02, a + b - 0.002);
  return [Math.atan2(-z, -y), PI - Math.acos(clamp((a * a + b * b - D * D) / (2 * a * b), -1, 1)), Math.acos(clamp((a * a + D * D - b * b) / (2 * a * D), -1, 1))];
}
// place a foot: ankle at height y and distance z in front of the body
export function foot(P, side, z = 0, y = ANKLE, pitch = 0) {
  const [f, k, b] = reach(y - P.hy, z - P.hz, TH, SN);
  P["t" + side] = f - b; P["k" + side] = k; P["f" + side] = pitch;
}
// place a hand: wrist at (y, z); `flat` is the angle of the hand itself (0 = hangs, -1.57 = points forward)
export function hand(P, side, y, z, flat = null) {
  const dy = y - P.hy - SP, dz = z - P.hz, c = Math.cos(P.lean), s = Math.sin(P.lean);
  const [f, e, b] = reach(dy * c + dz * s - ARM_Y, dz * c - dy * s, UA, FA);
  P["s" + side] = f + b; P["e" + side] = -e;
  if (flat != null) P["w" + side] = clamp(flat - P.lean - f - b + e, -1.5, 1.2);
}
// s, o, i, e, w, h: shoulder forward/back, sideways, turn inwards, elbow, wrist, palm (1.57 = down) · t, p, r, k, f: thigh, sideways, turn, knee, foot
const REST = { x: 0, by: 0, bz: 0, pitch: 0, yaw: 0, hy: HIP, hz: 0, hyaw: 0, lean: 0.02, twist: 0, hx: 0.04, hy2: 0, hr: 0,
  sL: 0.05, oL: 0.1, iL: 0.12, eL: -0.24, wL: 0, hL: 0.25, sR: 0.05, oR: 0.1, iR: 0.12, eR: -0.24, wR: 0, hR: 0.25, tL: -0.02, pL: 0.04, rL: 0, kL: 0.04, fL: 0, tR: -0.02, pR: 0.04, rR: 0, kR: 0.04, fR: 0 };
export const KEYS = Object.keys(REST);

function sitDown(P, v) {                             // seat at 0.49 m: hips at 0.565
  P.hy = 0.565; P.lean = -0.06; P.pL = P.pR = 0.1; foot(P, "L", 0.4 + v * 0.05); foot(P, "R", 0.36 - v * 0.08);
}
export function poseTarget(pose, t, st, dt) {
  const P = { ...REST }, act = pose.act, clock = pose.clock ?? t, v = st.v, both = (f) => { f("L", -1); f("R", 1); };
  let k = 9, prop = null, pp = null;
  if (pose.mode === "walk") {
    const sp = pose.speed || 1, run = sp > 2.2; st.phase += dt * 6.6 * Math.min(sp, 3.2);
    const s = Math.sin(st.phase), c = Math.cos(st.phase), A = run ? 0.72 : 0.5;
    P.tL = -s * A - (run ? 0.12 : 0); P.tR = s * A - (run ? 0.12 : 0); P.kL = 0.1 + Math.max(0, c) * (run ? 1.45 : 0.85); P.kR = 0.1 + Math.max(0, -c) * (run ? 1.45 : 0.85);
    P.fL = -s * 0.25 + Math.max(0, c) * 0.45; P.fR = s * 0.25 + Math.max(0, -c) * 0.45;
    P.sL = s * (A - 0.05); P.sR = -s * (A - 0.05); P.eL = P.eR = run ? -1.35 : -0.5; P.hy = HIP - 0.025 + Math.abs(c) * 0.022; P.lean = run ? 0.2 : 0.06; P.twist = s * 0.09; P.hyaw = -s * 0.05; P.hy2 = -s * 0.04;
    return { P, k: 18, prop, pp };
  }
  const sit = pose.mode === "sit", lie = pose.mode === "lie";
  P.hy2 = Math.sin(t * 0.31) * 0.25; if (sit) sitDown(P, v);
  switch (act) {
    case "typing":
      P.lean = 0.16; P.bz = 0.16; P.hx = 0.1 + Math.sin(t * 1.3) * 0.03; P.hy2 = Math.sin(t * 0.7) * 0.08; k = 24;
      both((q, s) => { hand(P, q, P.hy + 0.24 + Math.max(0, Math.sin(t * (s > 0 ? 17 : 15) + s)) * 0.012, 0.51 + Math.sin(t * 2.3 + s) * 0.012, -1.56 + Math.sin(t * 19 + s * 2) * 0.09); P["i" + q] = 0.32; P["o" + q] = 0.1; P["h" + q] = 1.5; });
      break;
    case "reading":
      P.hx = 0.34 + Math.sin(t * 1.1) * 0.04; P.hy2 = Math.sin(t * 0.45) * 0.1; both((q) => { hand(P, q, P.hy + 0.24, 0.3, -1.9); P["i" + q] = 0.2; P["o" + q] = 0.06; });
      if (Math.sin(t * 0.8) > 0.93) P.wR += 0.25; prop = "tablet"; pp = [0, P.hy + 0.3, 0.41, 0.95, PI];
      break;
    case "testing": {
      const g = t % 7; P.sR = -1.5 + Math.sin(t * 1.9) * 0.1; P.eR = -0.35 + Math.sin(t * 2.7) * 0.12; P.oR = 0.05; P.wR = Math.sin(t * 5) * 0.15; P.iR = Math.sin(t * 1.3) * 0.25; P.hx = -0.06; P.hy2 = Math.sin(t * 0.8) * 0.12;
      if (!sit) { hand(P, "L", HIP + 0.18, g > 5 ? 0.3 : 0.24, -1.4); P.iL = 0.7; }
      break;
    }
    case "waiting":
      P.sR = -2.85; P.eR = -0.32 + Math.sin(t * 4.6) * 0.1; P.oR = 0.08 + Math.sin(t * 4.6) * 0.16; P.iR = 0; P.wR = -0.1; P.hx = -0.1; P.hy2 = Math.sin(t * 1.6) * 0.14; P.twist = 0.06;
      if (sit) { hand(P, "L", 0.7, 0.3, -1.5); P.hL = 1.4; }
      break;
    case "thinking":
      P.lean = sit ? 0.04 : 0.02; P.sR = -0.92; P.eR = -2.12; P.iR = 0.42; P.oR = 0; P.wR = -0.25; P.sL = -0.55; P.eL = -1.5; P.iL = 1.0; P.hx = 0.02 + Math.sin(t * 0.9) * 0.05; P.hy2 = Math.sin(t * 0.5) * 0.24; P.hr = 0.07;
      break;
    case "pingpong": {                               // same clock as the ball; side 0 hits at phase 0, side 1 at phase 1
      const p = (clock * 1.1 + (pose.side ? 1 : 0)) % 2, d = Math.min(p, 2 - p), hit = Math.exp(-((d / 0.17) ** 2)), prep = p > 1.45 && p < 1.85 ? 1 : 0;
      P.hy = 0.78; P.hz = -0.08; P.lean = 0.34; P.bz = Math.sin(clock * 0.9) * 0.03; P.pL = P.pR = 0.2; foot(P, "L", 0.14, ANKLE + Math.max(0, Math.sin(clock * 6)) * 0.02); foot(P, "R", -0.1, ANKLE + Math.max(0, -Math.sin(clock * 6)) * 0.02);
      hand(P, "L", 1.02, 0.34); P.iL = 0.4; hand(P, "R", 1.0 + hit * 0.16, mix(0.3 - prep * 0.12, 0.52, hit), -1.3); P.iR = mix(-0.5 - prep * 0.4, 0.55, hit); P.twist = mix(-0.2 - prep * 0.15, 0.22, hit); P.hx = -0.18; P.hy2 = Math.sin(clock * 0.9) * 0.14 - P.twist; k = 18; prop = "paddle";
      break;
    }
    case "pool": {
      const c = clock % 6; prop = "cue";
      if (pose.side) { hand(P, "R", 1.12, 0.26, -1.2); P.iR = 0.05; P.hx = 0.18; P.hy2 = 0.2 + Math.sin(t * 0.7) * 0.25; P.pL = 0.1; pp = [0.17, 0.735, 0.31, 0.02, 0]; } else {
        const down = c < 2.2 ? 1 : 0, pull = c < 1 ? Math.sin(c * PI * 2) * 0.07 : c < 1.3 ? 0.16 : 0;
        if (down) {
          P.hy = 0.82; P.hz = -0.16; P.lean = 1.0; P.hx = -0.75; P.hy2 = 0; P.twist = 0.12; P.pL = P.pR = 0.14; foot(P, "L", 0.2); foot(P, "R", -0.34); hand(P, "L", 0.9, 0.78, -1.7); P.oL = -0.25; P.iL = 0.2; P.hL = 1.4; hand(P, "R", 0.97, -0.02 + pull, -0.5); P.oR = 0.1; pp = [0.1, 0.93, 0.52 + pull, H + 0.05, 0];
        } else { hand(P, "R", 1.05, 0.28, -1.2); P.iR = 0.2; hand(P, "L", 1.2, 0.3, -1.2); P.iL = 0.45; P.hx = 0.16; pp = [0.08, 0.93, 0.35, 0.18, 0]; }
      }
      k = 13; break;
    }
    case "gaming":
      P.hy = 0.61; P.lean = -0.12 + Math.sin(t * 1.4) * 0.03; P.pL = P.pR = 0.16; foot(P, "L", 0.5, 0.21); foot(P, "R", 0.42, 0.21); P.twist = Math.sin(t * 1.4) * 0.1; P.hx = 0.06; P.hy2 = Math.sin(t * 1.4) * 0.1;
      both((q, s) => { hand(P, q, 0.93 + Math.sin(t * 1.4) * s * 0.02, 0.27, -1.5); P["i" + q] = 0.55; P["o" + q] = 0.1; }); k = 14; prop = "pad"; pp = [0, 0.945, 0.345, 0.5, 0, Math.sin(t * 1.4) * 0.12];
      break;
    case "coffee": case "lounge": {                  // a sip now and then
      const c = (t * 0.16 + v * 0.3) % 1, sip = c > 0.72 && c < 0.9; prop = "cup";
      if (act === "lounge") { P.lean = -0.22; P.hy = 0.585; foot(P, "L", 0.42); P.tR = -1.72; P.kR = 1.05; P.pR = -0.16; P.fR = -0.35; }
      if (sip) { hand(P, "R", P.hy + 0.62, 0.25, -1.75); P.iR = 0.6; P.oR = 0.16; P.hx = -0.14; P.hy2 = 0; } else { hand(P, "R", P.hy + (sit ? 0.3 : 0.24), 0.28, -1.5); P.iR = 0.25; P.hy2 = Math.sin(t * 0.45) * 0.5; }
      if (sit) { hand(P, "L", P.hy + 0.13, 0.28, -1.45); P.iL = 0.2; P.hL = 1.4; } else if (v > 0.5) { P.sL = 0.35; P.eL = -1.3; P.oL = 0.55; P.iL = 0.9; }
      k = 6; break;
    }
    case "lunch": {
      const c = (t * 0.3 + v) % 1, bite = c > 0.66 && c < 0.86; prop = "snack"; P.lean = 0.1;
      if (bite) { hand(P, "R", P.hy + 0.6, 0.26, -1.75); P.iR = 0.6; P.oR = 0.12; P.hx = 0.1; P.hy2 = 0; } else { hand(P, "R", P.hy + 0.32, 0.34, -1.5); P.iR = 0.3; P.hx = 0.08; P.hy2 = Math.sin(t * 0.6) * 0.4; }
      hand(P, "L", P.hy + 0.27, 0.34, -1.55); P.iL = 0.4; P.hL = 1.4; k = 6; break;
    }
    case "chat":
      hand(P, "L", HIP + 0.2 + Math.sin(t * 1.7) * 0.05, 0.27, -1.3); P.iL = 0.1 + Math.sin(t * 1.9) * 0.25; hand(P, "R", HIP + 0.28 + Math.sin(t * 2.1) * 0.09, 0.27, -1.6); P.iR = -0.1 + Math.sin(t * 2.4) * 0.3; P.hx = Math.sin(t * 1.5) * 0.06; P.hy2 = Math.sin(t * 0.5) * 0.22; P.twist = Math.sin(t * 0.8) * 0.06;
      break;
    case "sun":
      P.lean = 0.5; P.by = 0.09; P.hx = -0.12; P.hy2 = Math.sin(t * 0.15) * 0.25; both((q) => { P["s" + q] = -2.75; P["e" + q] = -2.0; P["o" + q] = 0.62; P["i" + q] = 0.95; P["f" + q] = 0.35; }); P.tL = -0.5; P.kL = 0.95; P.fL = 0.2;
      break;
    case "hammock":
      P.lean = 0.42; P.by = 0.08; P.hx = -0.1; P.hy2 = Math.sin(t * 0.15) * 0.2; P.x = Math.sin(t * 0.9) * 0.02; P.tL = -0.3; P.tR = -0.26; P.kL = 0.12; P.pL = P.pR = 0.02; P.fL = P.fR = 0.1; both((q) => { P["s" + q] = -0.5; P["o" + q] = 0.05; P["e" + q] = -1.35; P["i" + q] = 1.0; }); break;
    case "mixing": {                                 // behind the decks: one hand on the record, one on the knobs, head on the beat
      const m = Math.max(0, Math.sin(t * 6.6)); P.lean = 0.18; P.hx = 0.16 + m * 0.14; P.hy2 = Math.sin(t * 0.6) * 0.3; P.hy = HIP - 0.03 - m * 0.02; foot(P, "L", 0.02); foot(P, "R", 0.02); P.pL = P.pR = 0.1; P.twist = Math.sin(t * 0.6) * 0.1;
      hand(P, "L", 1.06, 0.4 + Math.sin(t * 6.6) * 0.05, -1.5); P.oL = 0.35; hand(P, "R", 1.08, 0.38, -1.6); P.iR = 0.35 + Math.sin(t * 2.1) * 0.2; P.hL = P.hR = 1.4; k = 14; break;
    }
    case "ski": {
      const u = skiUp(clock + (pose.side ? 0.8 : 0)), y = 1.0 + 0.85 * u;
      P.bz = 0.1; P.hy = mix(0.76, 0.9, u); P.hz = -0.14 * (1 - u); P.lean = mix(0.62, 0.12, u); P.hx = mix(-0.35, -0.15, u); P.hy2 = 0; foot(P, "L", 0.02); foot(P, "R", 0.02); both((q) => { hand(P, q, y, 0.53 - 0.35 * (1.85 - y), mix(-1.1, -2.7, u)); P["h" + q] = 1.5; P["o" + q] = 0.05; P["i" + q] = 0; }); k = 22; break;
    }
    case "row": {
      const c = Math.cos(clock * 2.9), u = 0.5 - 0.5 * c;   // 0 = in front, 1 = pulled out
      P.hy = 0.58; P.lean = mix(0.42, -0.28, u); P.hx = -P.lean * 0.5; P.hy2 = 0; both((q) => { foot(P, q, mix(0.42, 0.8, u), 0.38, -0.5); P["p" + q] = 0.07; hand(P, q, 0.9, 0.35 + 0.15 * c, -1.45); P["h" + q] = 1.5; P["o" + q] = 0.1 + 0.15 * u; P["i" + q] = 0.05; }); k = 22; break;
    }
    case "wallball": {
      const c = (clock + (pose.side ? 1.1 : 0)) % WALL_T, down = c < 0.9 ? Math.sin(PI * c / 0.9) : 0, u = clamp((c - 0.88) / 0.22, 0, 1) * (1 - ease((c - 1.15) / 0.6));
      P.hy = mix(HIP - 0.02, 0.52, down); P.hz = -0.16 * down; P.lean = 0.5 * down + 0.04; P.hx = -0.15 - 0.3 * u - 0.2 * down; P.hy2 = 0; P.by = u > 0.5 && c < 1.2 ? 0.05 : 0; P.pL = P.pR = 0.16; foot(P, "L", 0.02); foot(P, "R", 0.02);
      both((q) => { hand(P, q, mix(1.02 - 0.3 * down, 1.85, u), mix(0.3, 0.26, u), mix(-1.9, -2.8, u)); P["o" + q] = 0.04; P["i" + q] = 0.05; }); k = 20; break;
    }
    case "burpee": {
      const c = clock % 4.2; k = 14; P.hy2 = 0;
      const squat = (d) => { P.hy = mix(HIP, 0.42, d); P.hz = -0.18 * d; P.lean = 1.05 * d; P.pL = P.pR = 0.12; foot(P, "L", 0); foot(P, "R", 0); both((q) => hand(P, q, mix(0.9, 0.14, d), mix(0.05, 0.42, d), mix(0, -1.2, d))); };
      if (c < 0.5) squat(1);
      else if (c < 1.8) { const up = 0.5 + 0.5 * Math.cos((c - 0.5) * 4.83); P.pitch = H - 0.27 * up - 0.02; P.by = 0.16; P.lean = 0; P.hx = -0.3; both((q) => { hand(P, q, HIP + SH - 0.02, 0.14 + 0.36 * up, -0.3); P["w" + q] = -1.2; P["h" + q] = 1.5; P["o" + q] = 0.12 + 0.35 * (1 - up); P["f" + q] = 0.1; }); } else if (c < 2.5) squat(0.8);
      else if (c < 3.1) { P.by = Math.sin((c - 2.5) / 0.6 * PI) * 0.4; both((q) => { P["s" + q] = -2.9; P["e" + q] = -0.15; P["t" + q] = 0.1; P["k" + q] = 0.25; P["f" + q] = 0.5; }); } else if (c < 3.4) { P.hy = 0.78; P.lean = 0.25; P.hz = -0.06; foot(P, "L", 0); foot(P, "R", 0); }
      break;
    }
    case "push": {
      const s2 = Math.sin(clock * 7), c2 = Math.cos(clock * 7); P.hy = 0.74; P.hz = -0.24; P.lean = 0.92; P.hx = -0.6; P.hy2 = 0; k = 20;
      foot(P, "L", -0.34 + s2 * 0.3, ANKLE + Math.max(0, c2) * 0.1, 0.45); foot(P, "R", -0.34 - s2 * 0.3, ANKLE + Math.max(0, -c2) * 0.1, 0.45); both((q) => { hand(P, q, 0.86, 0.5, -1.5); P["o" + q] = 0.06; P["i" + q] = 0; }); break;
    }
    case "pull": {
      const s2 = Math.sin(clock * 4.6); P.hy = 0.7; P.hz = -0.12; P.lean = -0.2; P.hx = 0.1; P.hy2 = 0; k = 18; foot(P, "L", 0.3); foot(P, "R", 0.1); P.twist = s2 * 0.16;
      hand(P, "L", 0.92, 0.34 + s2 * 0.13, -1.5); hand(P, "R", 0.92, 0.34 - s2 * 0.13, -1.5); P.iL = P.iR = 0.5; break;
    }
    case "stride": case "carry": {
      const w = clock * 7.5, s2 = Math.sin(w), c2 = Math.cos(w), A = act === "carry" ? 0.36 : 0.48; k = 20; P.hy2 = 0; P.lean = 0.06; P.hy = HIP - 0.02 + Math.abs(c2) * 0.02;
      P.tL = -s2 * A; P.tR = s2 * A; P.kL = 0.1 + Math.max(0, c2) * 0.7; P.kR = 0.1 + Math.max(0, -c2) * 0.7;
      if (act === "carry") { P.sL = P.sR = -0.04; P.eL = P.eR = -0.08; P.oL = P.oR = 0.22; P.iL = P.iR = 0; prop = "bell"; } else { P.sL = s2 * 0.42; P.sR = -s2 * 0.42; P.eL = P.eR = -0.6; }
      break;
    }
    case "carryrest": P.sL = P.sR = -0.04; P.eL = P.eR = -0.08; P.oL = P.oR = 0.22; P.iL = P.iR = 0; P.hy2 = 0; prop = "bell"; break;
    case "lunge": case "lungerest": {
      const s2 = act === "lunge" ? Math.sin(clock * 3.3) : 0, a = Math.abs(s2); k = 18; P.hy2 = 0; P.lean = 0.05; P.hx = 0; P.hy = HIP - 0.01 - 0.34 * a; prop = "bag";
      foot(P, "L", s2 * 0.4, s2 < 0 ? ANKLE + 0.07 * a : ANKLE, s2 < 0 ? 0.9 * a : 0); foot(P, "R", -s2 * 0.4, s2 > 0 ? ANKLE + 0.07 * a : ANKLE, s2 > 0 ? 0.9 * a : 0);
      both((q) => { P["s" + q] = -1.35; P["o" + q] = 0.3; P["e" + q] = -2.25; P["i" + q] = -0.1; P["w" + q] = -0.4; }); break;
    }
    case "lotus":
      P.hy = 0.49; P.lean = 0; P.hx = 0.08; P.hy2 = 0; P.tL = P.tR = -1.5; P.pL = P.pR = 0.92; P.rL = P.rR = H; P.kL = 2.15; P.kR = 2.32; P.fL = P.fR = 0.9; P.by = Math.sin(t * 0.9) * 0.004;
      both((q) => { P["s" + q] = -0.72; P["o" + q] = 0.38; P["e" + q] = -0.62; P["i" + q] = -0.1; P["w" + q] = -0.2; P["h" + q] = -1.4; }); break;
    case "tree":
      P.hy2 = 0; P.hx = 0; P.x = 0.05; P.pL = -0.03; P.tR = -0.35; P.pR = 0.95; P.rR = H - 0.1; P.kR = 2.25; P.fR = 1.0; P.yaw = Math.sin(t * 0.6) * 0.02; both((q) => { P["s" + q] = -3.05; P["o" + q] = -0.36; P["e" + q] = -0.12; P["i" + q] = 0; }); break;
    case "warrior":
      P.hy = 0.71; P.lean = 0; P.hx = 0; P.hy2 = 1.25; P.tL = P.tR = 0; P.kL = 0.02; P.pL = 0.69; P.pR = 1.0; P.rR = H; P.kR = 1.0; both((q) => { P["s" + q] = 0; P["o" + q] = 1.52; P["e" + q] = -0.03; P["i" + q] = 0; }); break;
    case "rest":
      P.lean = 0; P.by = -0.13; P.hx = 0; P.hy2 = 0; both((q) => { P["s" + q] = 0.02; P["o" + q] = 0.48; P["e" + q] = -0.12; P["p" + q] = 0.16; P["r" + q] = 0.4; P["f" + q] = 0.3; }); break;
    default:                                         // calm: breathing, looking around; everybody stands a little differently
      P.hx = 0.03 + Math.sin(t * 0.35) * 0.04; P.hy2 = Math.sin(t * 0.23 + v * 6) * 0.38;
      if (sit) { both((q) => { hand(P, q, 0.7, 0.27, -1.5); P["i" + q] = 0.2; P["h" + q] = 1.4; }); P.yaw = Math.sin(t * 0.11) * 0.2 + 0.25; } else if (v < 0.34) { both((q) => { P["s" + q] = -0.62; P["o" + q] = 0.22; }); P.eL = -1.5; P.eR = -1.62; P.iL = 1.05; P.iR = 0.95; P.pR = 0.09; } else if (v < 0.6) { P.sR = 0.35; P.eR = -1.35; P.oR = 0.6; P.iR = 0.95; P.wR = -0.4; P.pL = 0.1; P.tL = -0.1; P.kL = 0.18; } else { P.twist = Math.sin(t * 0.2) * 0.08; P.pL = 0.07; P.tR = -0.08; P.kR = 0.14; }
  }
  if (lie) P.pitch = -H;
  return { P, k, prop, pp };
}
export const headTop = (mode) => mode === "lie" ? 0.75 : mode === "sit" ? 1.5 : 1.84;
