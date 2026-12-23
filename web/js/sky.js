// Agents Office · Light and sky follow the real time in the configured time zone (?hour=21 forces a moment, handy for a demo).
import * as THREE from "three";
import { TZ } from "./i18n.js";

const KEYS = [ // hour, sky top, sky bottom, sun, sun strength, hemi, dark (0..1)
  [0, "#0B1230", "#24305C", "#9DB4FF", 0.75, 0.75, 1], [5.5, "#1B2550", "#6E5A86", "#C9B8FF", 0.8, 0.8, 0.85], [7.5, "#7FB0E0", "#FFD9B0", "#FFD2A0", 2.4, 0.85, 0.2],
  [10, "#79B8EE", "#DDF0FB", "#FFF0D8", 3.1, 0.92, 0], [16, "#79B8EE", "#E6F1F5", "#FFE6C2", 3.1, 0.9, 0], [18.5, "#4A5FA5", "#FFB183", "#FFB070", 2.3, 0.85, 0.35],
  [20.5, "#1A2350", "#7A4F7E", "#B9A8FF", 0.9, 0.8, 0.85], [24, "#0B1230", "#24305C", "#9DB4FF", 0.75, 0.75, 1]];

export function createSky({ scene, stage, renderer, hemi, sun, fill }) {
  const force = parseFloat(new URLSearchParams(location.search).get("hour"));
  const hour = () => {
    if (Number.isFinite(force)) return ((force % 24) + 24) % 24;
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    return +p.hour + p.minute / 60;
  };
  let h = hour(), dark = 0, next = 0;
  const a = new THREE.Color(), b = new THREE.Color();
  const mix = (x, y, k) => a.set(x).lerp(b.set(y), k).getStyle();
  function apply() {
    h = hour();
    const i = Math.max(0, KEYS.findIndex((k, n) => h >= k[0] && h < (KEYS[n + 1]?.[0] ?? 25)));
    const A = KEYS[i], B = KEYS[Math.min(i + 1, KEYS.length - 1)], k = B[0] > A[0] ? (h - A[0]) / (B[0] - A[0]) : 0;
    dark = A[6] + (B[6] - A[6]) * k;
    stage.style.setProperty("--sky-top", mix(A[1], B[1], k)); stage.style.setProperty("--sky-low", mix(A[2], B[2], k)); stage.style.setProperty("--stars", dark.toFixed(2));
    sun.color.set(A[3]).lerp(b.set(B[3]), k); sun.intensity = A[4] + (B[4] - A[4]) * k;
    hemi.intensity = A[5] + (B[5] - A[5]) * k; fill.intensity = 0.55 - dark * 0.2;
    scene.environmentIntensity = 0.45 - dark * 0.2;
    renderer.toneMappingExposure = 1.04 - dark * 0.02;
    const day = Math.min(1, Math.max(0, (h - 7) / 12)); // the sun moves from left to right
    sun.position.set(-26 + day * 40, 40 - Math.abs(day - 0.5) * 16, 30);
    for (const m of clouds.userData.mats) { m.color.set(dark > 0.6 ? "#5B6794" : "#FFFFFF"); m.opacity = 0.9 - dark * 0.45; }
  }
  // clouds behind and beside the model
  const clouds = new THREE.Group(); clouds.userData.mats = [];
  const geo = new THREE.SphereGeometry(1, 16, 12);
  for (let i = 0; i < 6; i++) {
    const m = new THREE.MeshStandardMaterial({ color: "#FFFFFF", roughness: 1, transparent: true, opacity: 0.9 }); clouds.userData.mats.push(m);
    const c = new THREE.Group();
    [[0, 0, 0, 1.6], [1.7, -0.2, 0.2, 1.2], [-1.7, -0.25, 0, 1.15], [0.7, 0.7, -0.2, 1.1], [2.8, -0.45, 0, 0.75]].forEach(([x, y, z, s]) => { const p = new THREE.Mesh(geo, m); p.position.set(x, y, z); p.scale.set(s * 1.25, s * 0.8, s); c.add(p); });
    c.position.set(-40 + i * 17, 13 + (i * 5) % 9, -34 - (i % 3) * 5); c.scale.setScalar(0.9 + (i % 3) * 0.35); c.userData.v = 0.22 + (i % 3) * 0.1; clouds.add(c);
  }
  scene.add(clouds);
  apply();
  return {
    hour, dark: () => dark, fit: (more) => clouds.position.set(0, more * 4.5, -more * 7),
    update(t, dt) { for (const c of clouds.children) { c.position.x += c.userData.v * dt; if (c.position.x > 62) c.position.x = -48; } if (t > next) { next = t + 30; apply(); } },
  };
}
