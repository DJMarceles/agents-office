// Agents Office · Electric cars, own design without a brand: a low sedan and a taller crossover (front = +x).
// All parked cars together are one draw call.
import * as THREE from "three";
import { Kit, M4, box, glowMaterial, loft, tube } from "./shapes.js";

const PI = Math.PI, ALONG = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0));   // cross-sections stand across the driving direction
export function buildCars(list) {
  const k = new Kit();
  for (const c of list) { k.base = M4(c.x, c.y ?? 0, c.z, 0, c.rot || 0); car(k, c.col, c.high ? 1.14 : 1); }
  k.base = null;
  const m = new THREE.Mesh(k.build(), glowMaterial("#DDF0FF", { value: 1.8 })); m.castShadow = m.receiveShadow = true; m.userData.dyn = true; m.name = "Cars";
  return m;
}
function car(k, col, H) {
  const paint = { r: 0.22, m: 0.55 }, glass = { r: 0.04, m: 0.35 }, trim = { r: 0.7, m: 0.2 }, chrome = { r: 0.25, m: 0.9 }, wheelR = 0.36, up = 1 + (H - 1) * 0.9;
  // body: [position along the length, half width, half height, height of the centre, squareness]
  const hull = [[-2.36, 0.66, 0.17, 0.66, 4], [-2.33, 0.76, 0.24, 0.64, 4.2], [-2.2, 0.86, 0.3, 0.62, 4.2], [-1.85, 0.945, 0.345, 0.6, 4], [-1.35, 0.975, 0.365, 0.59, 3.8], [-0.4, 0.95, 0.355, 0.565, 3.8], [0.6, 0.95, 0.335, 0.545, 3.8], [1.4, 0.97, 0.325, 0.54, 3.8], [1.85, 0.93, 0.285, 0.51, 3.8], [2.15, 0.84, 0.235, 0.475, 3.8], [2.31, 0.74, 0.185, 0.445, 3.6], [2.36, 0.66, 0.13, 0.43, 3.4]].map((q) => [q[0], q[1], q[2] * (1 + (H - 1) * 1.1), q[3] * up, q[4]]);
  const body = loft(hull, 32, 2), solid = new THREE.Mesh(body.clone().applyMatrix4(ALONG), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), rc = new THREE.Raycaster();
  k.add(body, col, { ...paint, mat: ALONG });
  const hit = (o, d, out = 0.002) => { rc.set(new THREE.Vector3(...o), new THREE.Vector3(...d)); const h = rc.intersectObject(solid)[0]; return h ? [h.point.x - d[0] * out, h.point.y - d[1] * out, h.point.z - d[2] * out] : null; };
  // glass canopy with roof arches in the paint colour
  const cab = [[-2.02, 0.5, 0.03, 0.86, 2.4], [-1.6, 0.66, 0.15, 0.885, 2.5], [-0.9, 0.735, 0.335, 0.92, 2.6], [-0.2, 0.75, 0.42, 0.92, 2.6], [0.35, 0.74, 0.37, 0.89, 2.6], [0.95, 0.69, 0.175, 0.84, 2.5], [1.4, 0.56, 0.03, 0.8, 2.4]].map((q) => [q[0], q[1], q[2] * (H > 1 ? 1.18 : 1), q[3] * up, q[4]]);
  k.add(loft(cab, 24, 3), "#0A0E13", { ...glass, mat: ALONG });
  for (const s of [-1, 1]) {
    const arch = (x) => { const i = Math.max(1, cab.findIndex((q) => q[0] > x)), a = cab[i - 1], b = cab[i], t = (x - a[0]) / (b[0] - a[0]), l = (n) => a[n] + (b[n] - a[n]) * t; return [x, l(3) + l(2) * Math.cos(0.86) ** 0.8 + 0.008, s * (l(1) * Math.sin(0.86) ** 0.8 + 0.008)]; };
    k.add(tube(Array.from({ length: 13 }, (_, i) => arch(-1.9 + i * 0.268)), 0.022, 18, 4), col, paint);
  }
  k.add(box(3.1, 0.09, 1.88, 0.02, 8), "#12161B", { ...trim, mat: M4(0, 0.235 * H, 0) });
  // wheels
  for (const x of [-1.42, 1.42]) for (const s of [-1, 1]) {
    const flat = s > 0 ? 0 : PI, at = (r, z, g, c, o) => k.add(g(r), c, { ...o, mat: M4(x, wheelR, s * z, 0, flat) }), disc = (r) => new THREE.CircleGeometry(r, 22);
    k.add(new THREE.CylinderGeometry(wheelR + 0.05, wheelR + 0.05, 0.2, 22), "#090B0E", { r: 0.95, mat: M4(x, wheelR + 0.055, s * 0.89, PI / 2) });
    k.add(new THREE.CylinderGeometry(wheelR, wheelR, 0.235, 22), "#15181C", { r: 0.85, mat: M4(x, wheelR, s * 0.878, PI / 2) });
    at(0.268, 0.998, disc, "#1D232A", { r: 0.3, m: 0.8 });
    for (let i = 0; i < 5; i++) { const a = i / 5 * PI * 2; k.add(new THREE.PlaneGeometry(0.088, 0.2), "#C9D2DB", { ...chrome, mat: M4(x + Math.sin(a) * 0.145, wheelR + Math.cos(a) * 0.145, s * 1.002, 0, flat, -a * s) }); }
    at(0.055, 1.005, disc, "#E8EDF2", chrome);
  }
  // full-width light bars, door seams and flush handles lie exactly on the body
  const line = (d, y, w) => { const p = []; for (let i = -9; i <= 9; i++) { const h = hit([-d * 4, y, i / 9 * w], [d, 0, 0]); if (h) p.push(h); } return tube(p, 0.016, 20, 4); };
  k.add(line(-1, 0.53 * H, 0.72), "#ffffff", { r: 0.2, g: 1 }); k.add(line(1, 0.75 * H, 0.74), "#ff1420", { r: 0.2, g: -1 });
  k.add(loft([[-0.52, 0.02, 0.05, 0, 4], [0.52, 0.02, 0.05, 0, 4]], 8, 1), "#0B0E12", { ...trim, mat: M4(2.345, 0.35 * H, 0, PI / 2) });
  for (const s of [-1, 1]) {
    for (const x of [-1.0, -0.12, 0.88]) { const p = []; for (let y = 0.28; y < 0.86; y += 0.08) { const h = hit([x + (x < -0.5 ? (0.86 - y) * 0.35 : 0), y * H, s * 3], [0, 0, -s], 0); if (h) p.push(h); } k.add(tube(p, 0.006, 8, 3), "#0B0E12", trim); }
    for (const x of [-0.72, 0.18]) k.add(box(0.2, 0.018, 0.012, 0.003, 6), "#C9D2DB", { ...chrome, mat: M4(...hit([x, 0.76 * H, s * 3], [0, 0, -s], 0.003)) });
    k.add(loft([[-0.05, 0.05, 0.02, 0, 3], [0.05, 0.085, 0.035, 0, 3]], 10, 1), col, { ...paint, mat: M4(0.8, 0.955 * H, s * 0.85, PI / 2) });
  }
  solid.geometry.dispose();
}
