// Agents Office · Connection between the floors: a glass lift with a moving cabin, and stairs.
// In the pulled-apart view floors sit higher and further back; the lift shaft moves along because
// its fixed geometry (height 0..1) is stretched with a skewed matrix; the stairs have a landing.
import * as THREE from "three";
import { C, rbox, mesh, planeGeo, bakeStatic } from "./kit.js";
import { FH, WALL_H, SLAB, LIFT } from "./building.js";

// Stairs: up from the right front to the left, across the landing, and back up to the right behind it.
// In the pulled-apart view only the landing stretches backwards, so the steps stay straight.
export const STAIR = { x0: 11.3, x1: 4.2, xl: 3.1, za: 5.75, zb: 4.5, w: 1.0 };
const LIFT_SPEED = 3.4, DOOR = 0.8, SEATS = [[-0.3, -0.3], [0.3, 0.3], [-0.3, 0.35], [0.35, -0.3]];

export function buildConnect(floors, S) {
  const group = new THREE.Group(); group.name = "Connection";
  const riders = new THREE.Group(); group.add(riders);
  const frame = S.get("#475569", { rough: 0.35, metal: 0.4 }), glass = S.get("#BFE3F5", { opacity: 0.2, rough: 0.04, side: THREE.DoubleSide });
  const segs = floors.slice(1).map(() => {
    const shaft = new THREE.Group(), stair = new THREE.Group();
    for (const g of [shaft, stair]) { g.matrixAutoUpdate = false; group.add(g); }
    for (const sx of [-0.8, 0.8]) for (const sz of [-0.8, 0.8]) rbox(shaft, 0.09, 1, 0.09, frame, sx, 0, sz, { r: 0.002 });
    for (let k = 1; k < 4; k++) for (const s of [-0.8, 0.8]) { rbox(shaft, 1.6, 0.014, 0.07, frame, 0, k / 4, s, { r: 0.002, cast: false }); rbox(shaft, 0.07, 0.014, 1.6, frame, s, k / 4, 0, { r: 0.002, cast: false }); }
    for (const s of [-1, 1]) { mesh(shaft, planeGeo(1.6, 1), glass, 0, 0.5, s * 0.8, { cast: false }); mesh(shaft, planeGeo(1.6, 1), glass, s * 0.8, 0.5, 0, { cast: false, ry: Math.PI / 2 }); }
    // stairs: per flight a group of treads (height 0..1, stretches) and a group of sides and rail (slanted, fixed size)
    const N = 13, run = STAIR.x0 - STAIR.x1, hw = STAIR.w / 2 + 0.03, tread = S.get(C.woodL, { rough: 0.55 }), rail = S.get(C.accent, { rough: 0.5 });
    const part = () => { const g = new THREE.Group(); g.matrixAutoUpdate = false; stair.add(g); return g; };
    const flights = [-1, 1].map((dir) => {
      const steps = part(), sides = part(), at = (k) => dir < 0 ? STAIR.x0 - run * k : STAIR.x1 + run * k;
      for (let n = 0; n < N; n++) rbox(steps, run / N + 0.06, 0.022, STAIR.w, tread, at((n + 0.5) / N), (n + 1) / N - 0.022, 0, { r: 0.002 });
      for (const q of [-1, 1]) {
        rbox(sides, run, 0.3, 0.07, frame, (STAIR.x0 + STAIR.x1) / 2, -0.17, q * hw, { r: 0.01 });
        rbox(sides, run, 0.07, 0.08, rail, (STAIR.x0 + STAIR.x1) / 2, 0.98, q * hw, { r: 0.02 });
        for (let n = 0; n <= 8; n++) rbox(sides, 0.045, 0.9, 0.045, frame, at(n / 8), 0.1, q * hw, { r: 0.002, cast: false });
      }
      bakeStatic(steps); bakeStatic(sides);
      return { dir, steps, sides };
    });
    // landing: slab and side rails stretch in depth, the end rails do not
    const cx = (STAIR.xl + STAIR.x1) / 2, cw = STAIR.x1 - STAIR.xl;
    const deck = part(), inner = part(), front = part(), back = part();
    rbox(deck, cw, 0.14, 1, tread, cx, -0.14, 0.5, { r: 0.002 });
    const side = (g, x) => { rbox(g, 0.08, 0.07, 1, rail, x, 0.98, 0.5, { r: 0.002 }); rbox(g, 0.05, 0.05, 1, frame, x, 0.5, 0.5, { r: 0.002, cast: false }); rbox(g, 0.08, 0.3, 1, frame, x, -0.2, 0.5, { r: 0.002 }); };
    side(deck, STAIR.xl); side(inner, STAIR.x1);
    for (const g of [front, back]) {
      rbox(g, cw, 0.07, 0.08, rail, cx, 0.98, 0, { r: 0.02 }); rbox(g, cw, 0.05, 0.05, frame, cx, 0.5, 0, { r: 0.01, cast: false }); rbox(g, cw, 0.3, 0.08, frame, cx, -0.2, 0, { r: 0.01 });
      for (const x of [STAIR.xl, STAIR.x1]) rbox(g, 0.06, 1, 0.06, frame, x, 0, 0, { r: 0.01, cast: false });
    }
    // posts under the front of the landing
    const legs = part();
    for (const x of [STAIR.xl + 0.06, STAIR.x1 - 0.06]) rbox(legs, 0.12, 1, 0.12, frame, x, 0, 0, { r: 0.002 });
    for (const g of [deck, inner, front, back, legs]) bakeStatic(g);
    const mt = new THREE.Matrix4(), hz = STAIR.w / 2;
    const layout = (h, dz) => {
      const H = h / 2, za = STAIR.za, zb = STAIR.zb + dz, zf = za + hz, zr = zb - hz;
      for (const f of flights) {
        const y0 = f.dir < 0 ? 0 : H, z = f.dir < 0 ? za : zb, k = f.dir * H / run, x = f.dir < 0 ? STAIR.x0 : STAIR.x1;
        f.steps.matrix.set(1, 0, 0, 0, 0, H, 0, y0, 0, 0, 1, z, 0, 0, 0, 1);
        f.sides.matrix.set(1, 0, 0, 0, k, 1, 0, y0 - k * x, 0, 0, 1, z, 0, 0, 0, 1);
      }
      deck.matrix.copy(mt.makeScale(1, 1, zf - zr).setPosition(0, H, zr));
      inner.matrix.copy(mt.makeScale(1, 1, Math.max(0.01, za - hz - zb - hz)).setPosition(0, H, zb + hz));
      front.matrix.copy(mt.makeTranslation(0, H, zf)); back.matrix.copy(mt.makeTranslation(0, H, zr));
      legs.matrix.copy(mt.makeScale(1, H - 0.14, 1).setPosition(0, 0, zf - 0.08));
      for (const g of stair.children) g.matrixWorldNeedsUpdate = true;
    };
    bakeStatic(shaft);
    return { shaft, stair, layout };
  });
  // cabin
  const cabin = new THREE.Group(); group.add(cabin);
  rbox(cabin, 1.46, 0.1, 1.46, S.get(C.accent, { rough: 0.5 }), 0, 0, 0, { r: 0.03 });
  rbox(cabin, 1.46, 0.12, 1.46, S.get(C.accent, { rough: 0.5 }), 0, 2.36, 0, { r: 0.03 });
  rbox(cabin, 1.1, 0.03, 1.1, S.get("#FFF8E7", { emissive: "#FDE68A", ei: 1.6 }), 0, 2.33, 0, { r: 0.01, cast: false });
  for (const sx of [-0.68, 0.68]) for (const sz of [-0.68, 0.68]) rbox(cabin, 0.06, 2.3, 0.06, S.get("#F8FAFC", { rough: 0.4 }), sx, 0.08, sz, { r: 0.01 });
  bakeStatic(cabin);

  const m = new THREE.Matrix4();
  const gapOf = (i) => {
    const a = floors[i].cur, b = floors[i + 1].cur, v = b.vis;
    return { a, h: THREE.MathUtils.lerp(FH, b.y - a.y, v), dz: (b.z - a.z) * v, vis: a.vis };
  };
  // Height (metres above floor i) → world position; straight up inside the cage, slanted in between.
  function liftPoint(u) {
    const i = Math.min(floors.length - 2, Math.floor(u)), g = gapOf(i), y = (u - i) * g.h, len = g.h - SLAB - WALL_H;
    const k = len > 0.2 ? THREE.MathUtils.clamp((y + 1.2 - WALL_H) / len, 0, 1) : u - i;
    return { x: LIFT.x, y: g.a.y + y, z: LIFT.z + g.a.z + g.dz * k, vis: g.vis, h: g.h };
  }
  // Walking line over the stairs: flight one, landing, flight two. k runs from 0 (bottom) to 1 (top).
  function stairPoint(i, k) {
    const g = gapOf(i), xm = (STAIR.xl + STAIR.x1) / 2, H = g.h / 2, zb = STAIR.zb + g.dz;
    const P = [[STAIR.x0, 0, STAIR.za], [STAIR.x1, H, STAIR.za], [xm, H, STAIR.za], [xm, H, zb], [STAIR.x1, H, zb], [STAIR.x0, g.h, zb]];
    const L = P.slice(1).map((p, n) => Math.hypot(p[0] - P[n][0], p[1] - P[n][1], p[2] - P[n][2])), len = L.reduce((a, b) => a + b, 0);
    let n = 0, d = k * len;
    while (n < 4 && d > L[n]) d -= L[n++];
    const a = P[n], b = P[n + 1], t = Math.min(1, d / L[n]);
    return { x: a[0] + (b[0] - a[0]) * t, y: g.a.y + a[1] + (b[1] - a[1]) * t, z: g.a.z + a[2] + (b[2] - a[2]) * t, dx: b[0] - a[0], dz: b[2] - a[2], len };
  }
  return {
    group, riders, cabin, scope: S, liftPoint, stairPoint,
    update() {
      segs.forEach((s, i) => {
        const g = gapOf(i), len = g.h - SLAB - WALL_H;
        s.shaft.visible = len > 0.2 && g.vis > 0.5 && floors[i + 1].cur.vis > 0.5;
        s.shaft.matrix.copy(m.set(1, 0, 0, LIFT.x, 0, len, 0, g.a.y + WALL_H, 0, g.dz, 1, LIFT.z + g.a.z, 0, 0, 0, 1));
        s.stair.visible = g.vis > 0.5;
        s.stair.matrix.copy(m.makeTranslation(0, g.a.y, g.a.z)); s.layout(g.h, g.dz);
        s.shaft.matrixWorldNeedsUpdate = s.stair.matrixWorldNeedsUpdate = true;
      });
    },
  };
}

// The cabin only moves when someone needs it. Riders: ag.trip = { kind, from, to, phase }.
export class Travel {
  constructor() { this.u = 0; this.door = 0; this.target = null; }
  start(ag, kind, to) { ag.trip = { kind, from: ag.floor, to, phase: kind === "lift" ? "wait" : "ride", k: 0 }; }
  moving(ag) { return !!ag.trip && ag.trip.phase !== "wait"; }
  update(dt, agents, speed, busy) {
    const lift = [...agents].filter((a) => a.trip?.kind === "lift");
    const riding = lift.filter((a) => a.trip.phase !== "wait");
    const here = Math.abs(this.u - Math.round(this.u)) < 1e-3 ? Math.round(this.u) : null;
    if (here != null) {
      for (const a of riding) if (a.trip.phase === "ride" && a.trip.to === here) { a.trip.phase = "out"; this.door = DOOR; }
      for (const a of lift) if (a.trip.phase === "wait" && a.trip.from === here && lift.filter((x) => x.trip.phase !== "wait").length < SEATS.length) {
        const used = new Set(lift.map((x) => x.trip.seat)); a.trip.seat = SEATS.findIndex((_, i) => !used.has(i)); a.trip.phase = "board"; this.door = DOOR;
      }
      if (lift.some((a) => a.trip.phase === "board" || a.trip.phase === "out")) return;
      this.door -= dt;
      if (this.door > 0) return;
      const next = lift.find((a) => a.trip.phase === "ride")?.trip.to ?? lift.find((a) => a.trip.phase === "wait")?.trip.from;
      if (next == null || next === here) return;
      this.target = next;
    }
    const d = this.target - this.u, v = LIFT_SPEED / 8.2 * speed * (busy ? 1.6 : 1) * dt;
    this.u = Math.abs(d) <= v ? this.target : this.u + Math.sign(d) * v;
  }
}
export const seatOf = (t) => SEATS[t.seat] || SEATS[0];
