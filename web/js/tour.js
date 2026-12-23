// Agents Office · Directing the presentation: fixed, calm shots from the front of the building.
// Everything depends on time (not on frames per second), so every screen shows the same tour.
import * as THREE from "three";
import { GARDEN } from "./garden.js";
import { W, WALL_H } from "./building.js";

const ease = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * k * (k * (6 * k - 15) + 10); };
const mix = (a, b, k) => a + (b - a) * k;

// The whole building with garden and scoreboard, however many floors there are (seen from above at an angle).
export function fullShot(floors) {
  const c = Math.cos(0.96), s = Math.sin(0.96), top = floors[floors.length - 1], hi = (top.y + WALL_H + 15.4) * s - (top.z - 7) * c, lo = -GARDEN.z1 * c * 1.45, z = top.z / 2;
  return { p: new THREE.Vector3(8.5, ((hi + lo) / 2 + z * c) / s, z), w: 62, h: (hi - lo) * (1.14 + Math.max(0, floors.length - 3) * 0.015) };
}

// A shot (ms = how long it holds after the transition): what you look at (p), how wide and high that is, and a small arc (az) at the front.
// floors: final position per floor { y, z }; people: number of agents on a break per area; busy: rooms where someone works right now.
export function tourShots({ floors, top, busy, people, score, botsBusy, round = 0 }) {
  const at = (f, x, y, z) => new THREE.Vector3(x, floors[f].y + y, floors[f].z + z);
  const shots = [{ key: "all", ms: 8000, ...fullShot(floors), az: [0.22, 0.44], polar: 0.96 }];
  // with many projects at most eight rooms per round; the others get their turn in the next one
  const turns = Math.ceil(busy.length / 8) || 1;
  busy.filter((_, i) => i % turns === round % turns).forEach((r, i) => {
    const s = i % 2 ? -1 : 1;
    shots.push({ key: "room:" + r.id, ms: 6500, p: at(r.floor, r.cx, 1.0, -2.6), w: 11.5, h: 7.8, az: [0.12 * s, 0.34 * s], polar: 0.98 });
  });
  if (botsBusy) shots.push({ key: "bots", ms: 6500, p: at(0, 7.5, 1.0, -2.8), w: 15, h: 9, az: [0.3, 0.1], polar: 1.08 });
  if (people.terrace) shots.push({ key: "terrace", ms: 6500, p: at(top.index, Math.max(10.6, (top.xT + W / 2) / 2), 1.0, -1.2), w: 12.5, h: 8.4, az: [0.36, 0.12], polar: 1.08 });
  if (score) shots.push({ key: "score", ms: 16000, p: score, w: 46, h: 20, az: [0.1, 0.3], polar: 1.42 });
  if (people.garden) shots.push({ key: "garden", ms: 8000, p: new THREE.Vector3((GARDEN.x0 + GARDEN.x1) / 2, 0.5, 0.2), w: 26, h: 17, az: [0.12, 0.4], polar: 0.98 });
  if (people.gym) shots.push({ key: "gym", ms: 8000, p: new THREE.Vector3(22.6, 0.8, 15.2), w: 16, h: 9, az: [-0.1, 0.24], polar: 1.02 });
  if (people.yoga) shots.push({ key: "yoga", ms: 6500, p: new THREE.Vector3(33.9, 0.7, 15.2), w: 10.5, h: 8, az: [0.3, 0.05], polar: 1.05 });
  if (people.canteen) shots.push({ key: "canteen", ms: 6500, p: at(0, -3.2, 0.9, -0.2), w: 14, h: 9.5, az: [-0.3, -0.08], polar: 1.08 });
  return shots;
}

const TAN = Math.tan(17 * Math.PI / 180);
export const shotDist = (s, aspect) => Math.max(s.h / 2 / TAN, s.w / 2 / (TAN * aspect)) + 1.5;
function poseOf(s, age, aspect) {
  if (s.fixed) return s.fixed;
  // the arc continues as long as the shot is visible, also during the transitions to and from it
  const k = age / (s.ms + 4000);
  return { p: s.p, dist: shotDist(s, aspect), az: mix(s.az[0], s.az[1], k), polar: s.polar };
}

export function createTour(start) {
  let cur = null, prev = { fixed: start, p: start.p }, prevAge = 0, age = 0, idx = -1, dur = 1, round = 0;
  return {
    get round() { return round; },
    get key() { return cur?.key; },
    get moving() { return age < dur; },
    // returns the camera position for this moment; shots are passed in every frame, because the office is alive
    step(dt, shots, aspect) {
      age += dt * 1000; prevAge += dt * 1000;
      const same = cur && shots.find((s) => s.key === cur.key);
      if (same) cur = same;                               // room moved or screen resized: move along
      if (!cur || age >= dur + cur.ms) {
        const i = cur ? shots.findIndex((s) => s.key === cur.key) : -1;
        // if the shot has gone (project finished), continue from the same place in the list
        idx = i >= 0 ? (i + 1) % shots.length : idx < 0 ? 0 : idx % shots.length;
        if (cur && idx === 0) round++;
        const next = shots[idx];
        if (cur) { prev = cur; prevAge = age; }
        cur = next; age = 0;
        const gap = prev.p.distanceTo(cur.p) + Math.abs((prev.fixed?.dist ?? shotDist(prev, aspect)) - shotDist(cur, aspect)) / 2;
        dur = Math.min(5200, 2400 + gap * 45 + (prev.fixed ? Math.abs(start.az - cur.az[0]) * 700 : 0));
      }
      const b = poseOf(cur, age, aspect), e = ease(age / dur);
      if (e >= 1) return b;
      const a = poseOf(prev, prevAge, aspect), far = a.p.distanceTo(b.p);
      // between two places move back and up first, so the camera never passes through the building
      const lift = Math.sin(Math.PI * e) * Math.min(26, far * 0.9) * Math.min(1, 40 / Math.max(a.dist, b.dist));
      return { p: a.p.clone().lerp(b.p, e), dist: mix(a.dist, b.dist, e) + lift, az: mix(a.az, b.az, e), polar: mix(a.polar, b.polar, e) };
    },
  };
}
