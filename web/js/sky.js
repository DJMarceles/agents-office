// Agents Office · Light and sky follow the real time in the configured time zone (?hour=21 forces a moment, handy for a demo).
import * as THREE from "three";
import { TZ } from "./i18n.js";
import { canvasTex } from "./kit.js";
import { lampPower } from "./lightplan.js";
import { figureFill } from "./characters.js";

// Morning, day, evening and night each have a colour of their own, made with light only (no filter over the picture).
const KEYS = [ // hour, sky top, sky bottom, sun, sun strength, hemi, dark (0..1), light from above, light from the ground, how much it is day
  [0, "#0B1230", "#24305C", "#8FA8FF", 0.45, 0.68, 1, "#8FA6E8", "#3A3F5C", 0], [5.5, "#1B2550", "#6E5A86", "#B9A8F0", 0.5, 0.55, 0.85, "#A79FDC", "#6A5570", 0],
  [7.5, "#7FB0E0", "#FFD9B0", "#FFC98C", 2.3, 0.85, 0.1, "#DDE8FF", "#FFD2B0", 0.4], [10, "#79B8EE", "#DDF0FB", "#FFF0D8", 3.1, 0.92, 0, "#EAF2FF", "#F3E2CC", 1],
  [16, "#79B8EE", "#E6F1F5", "#FFE6C2", 3.1, 0.9, 0, "#EAF2FF", "#F3E2CC", 1], [18.5, "#4A5FA5", "#FFB183", "#FFAC74", 1.5, 0.7, 0.55, "#B9B4E4", "#D6AE9C", 0.1],
  [20.5, "#1A2350", "#7A4F7E", "#93A0EA", 0.5, 0.72, 0.9, "#94A2DE", "#544E6C", 0], [24, "#0B1230", "#24305C", "#8FA8FF", 0.45, 0.68, 1, "#8FA6E8", "#3A3F5C", 0]];

// Soft reflections (home-made studio, no external files). They follow the sky, so glass shows no daylight at night.
// Made again only when the light has visibly changed, never per frame; the old one is thrown away.
function createReflections(renderer, scene) {
  const pm = new THREE.PMREMGenerator(renderer), env = new THREE.Scene(), day = ["#8FB6E0", "#E6EEF5", "#F3EDE2", "#8C857A", "#4A463F"].map((c) => new THREE.Color(c));
  const tex = canvasTex(64, 256, () => {}), panelMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide })));
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(30, 12), panelMat); panel.position.set(-20, 30, 20); panel.lookAt(0, 0, 0); env.add(panel);
  let made = null, target = null;
  return (top, low, sun, dark, isDay) => {
    const T = new THREE.Color(top), L = new THREE.Color(low), G = L.clone().multiplyScalar(0.35);
    const stops = day.map((c, i) => (i < 1 ? T : i < 3 ? L : G).clone().lerp(c, isDay));
    const light = new THREE.Color(sun).lerp(new THREE.Color("#FFFFFF"), isDay).multiplyScalar(1 - dark * 0.93);
    const now = [...stops, light].flatMap((c) => c.clone().convertLinearToSRGB().toArray());
    if (made && now.every((v, i) => Math.abs(v - made[i]) < 0.03)) return;
    made = now;
    const { ctx } = tex.userData, g = ctx.createLinearGradient(0, 0, 0, 256);
    [0, 0.42, 0.5, 0.56, 1].forEach((p, i) => g.addColorStop(p, stops[i].getStyle())); ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 256); tex.needsUpdate = true;
    panelMat.color.copy(light);
    const old = target; target = pm.fromScene(env, 0.04); scene.environment = target.texture; old?.dispose();
  };
}

export function createSky({ scene, stage, renderer, hemi, sun, fill }) {
  const force = parseFloat(new URLSearchParams(location.search).get("hour"));
  const hour = () => {
    if (Number.isFinite(force)) return ((force % 24) + 24) % 24;
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    return +p.hour + p.minute / 60;
  };
  let h = hour(), dark = 0, next = 0;
  const reflect = createReflections(renderer, scene);
  const a = new THREE.Color(), b = new THREE.Color();
  const mix = (x, y, k) => a.set(x).lerp(b.set(y), k).getStyle();
  function apply() {
    h = hour();
    const i = Math.max(0, KEYS.findIndex((k, n) => h >= k[0] && h < (KEYS[n + 1]?.[0] ?? 25)));
    const A = KEYS[i], B = KEYS[Math.min(i + 1, KEYS.length - 1)], k = B[0] > A[0] ? (h - A[0]) / (B[0] - A[0]) : 0;
    dark = A[6] + (B[6] - A[6]) * k;
    stage.style.setProperty("--sky-top", mix(A[1], B[1], k)); stage.style.setProperty("--sky-low", mix(A[2], B[2], k)); stage.style.setProperty("--stars", Math.max(0, dark * 2 - 1).toFixed(2));
    sun.color.set(A[3]).lerp(b.set(B[3]), k); sun.intensity = (A[4] + (B[4] - A[4]) * k) * (1.18 - dark * 0.18);
    hemi.intensity = (A[5] + (B[5] - A[5]) * k) * 0.5; hemi.color.set(A[7]).lerp(b.set(B[7]), k); hemi.groundColor.set(A[8]).lerp(b.set(B[8]), k); fill.intensity = 0.55 * (1 - dark * 0.8);
    scene.environmentIntensity = 0.62;
    reflect(mix(A[1], B[1], k), mix(A[2], B[2], k), mix(A[3], B[3], k), dark, A[9] + (B[9] - A[9]) * k);
    lampPower.value = Math.min(1, Math.max(0, (dark - 0.12) / 0.45)); figureFill.value = lampPower.value * 0.5;
    document.body.classList.toggle("lamps-on", lampPower.value > 0.05);
    renderer.toneMappingExposure = 1.04 - dark * 0.02;
    const day = Math.min(1, Math.max(0, (h - 7) / 12)); // the sun moves from left to right
    sun.position.set(-26 + day * 40, 40 - Math.abs(day - 0.5) * 16, 30);
    for (const m of clouds.userData.mats) { m.color.set(dark > 0.6 ? "#5B6794" : "#FFFFFF"); m.opacity = 0.9 - dark * 0.45; }
  }
  // clouds behind and beside the model
  const clouds = new THREE.Group(); clouds.userData.mats = [];
  const puff = canvasTex(512, 256, (ctx, w, h) => {
    let q = 5; const R = () => (q = (q * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 230; i++) {
      const u = R() * 2 - 1, hump = 0.35 + 0.65 * Math.abs(Math.sin(u * 4.1 + 1)), top = (1 - u * u) * h * 0.46 * hump, x = w / 2 + u * w * 0.36, k = R(), y = h * 0.7 - k * top, r = 14 + R() * 30 * (1.15 - Math.abs(u));
      const l = 214 + k * 41 | 0, g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${l},${Math.min(255, l + 5)},${Math.min(255, l + 12)},.3)`); g.addColorStop(1, `rgba(${l},${Math.min(255, l + 5)},${Math.min(255, l + 12)},0)`); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
  for (let i = 0; i < 6; i++) {
    const m = new THREE.SpriteMaterial({ map: puff, transparent: true, opacity: 0.9, depthWrite: false }); clouds.userData.mats.push(m);
    const c = new THREE.Sprite(m); c.scale.set(13 + (i % 3) * 5, 6 + (i % 3) * 2, 1);
    c.position.set(-40 + i * 17, 13 + (i * 5) % 9, -34 - (i % 3) * 5); c.userData.v = 0.22 + (i % 3) * 0.1; clouds.add(c);
  }
  scene.add(clouds);
  apply();
  return {
    hour, dark: () => dark, fit: (more) => clouds.position.set(0, more * 4.5, -more * 7),
    update(t, dt) { for (const c of clouds.children) { c.position.x += c.userData.v * dt; if (c.position.x > 62) c.position.x = -48; } if (t > next) { next = t + 30; apply(); } },
  };
}
