// Agents Office · Scoreboard: the big LED board on the roof. Counted figures only, estimates are marked as such.
import * as THREE from "three";
import { C, MatScope, rbox, planeGeo, canvasTex, roundRect, fitText, glowSprite, FONT } from "./kit.js";
import { D, WALL_H } from "./building.js";
import { ACCENT, LOCALE, t, tn } from "./i18n.js";

// wider than the building: left what happens now, middle what got done, right rotating; one block per agent at the bottom
const BW = 42, BH = 11.6, CW = 3200, CH = Math.round(CW * (BH - 0.5) / (BW - 0.5));
const INK = "#F8FAFC", MUTED = "#A9B8CC", LINE = "rgba(148,163,184,.28)", BAR = ACCENT.base, HEAD = ACCENT.soft;
export const WIN = [["d1", "24 hours"], ["d7", "7 days"], ["d30", "30 days"]];
export const catName = (n) => n === "Other" ? t("Other") : n;
export const num = (n) => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 }).format(n);
export const hrs = (h) => h > 0 && h < 10 ? new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(h) : num(h);

export function createScoreboard(scene) {
  const S = new MatScope("score");
  const g = new THREE.Group(); g.name = "Scoreboard"; scene.add(g);
  rbox(g, BW, BH, 0.55, S.get("#0F172A", { rough: 0.5 }), 0, 0, 0, { r: 0.2 });
  rbox(g, BW + 0.2, 0.22, 0.7, S.get(C.accent, { rough: 0.45 }), 0, BH - 0.05, 0, { r: 0.08 });
  rbox(g, BW + 0.2, 0.22, 0.7, S.get(C.accent, { rough: 0.45 }), 0, -0.15, 0, { r: 0.08 });
  for (const x of [-17, -10.2, -3.4, 3.4, 10.2, 17]) { rbox(g, 0.28, 3.3, 0.28, S.get("#334155", { metal: 0.5, rough: 0.4 }), x, -3.2, -0.1, { r: 0.05 }); }
  const tex = canvasTex(CW, CH, () => {});
  tex.anisotropy = 8;
  const face = new THREE.Mesh(planeGeo(BW - 0.5, BH - 0.5), S.own(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })));
  face.position.set(0, BH / 2, 0.285); g.add(face);
  const glow = glowSprite(C.accent, 1, 1).material.map;
  const halo = new THREE.Mesh(planeGeo(BW * 1.4, BH * 2), S.own(new THREE.MeshBasicMaterial({ map: glow, color: C.accent, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false })));
  halo.position.set(0, BH / 2, -0.6); g.add(halo);
  g.rotation.set(-0.12, 0.2, 0, "YXZ");
  let sig = "", vis = 0;
  return {
    group: g, face, CW, CH, canvas: tex.image,
    place(top, show, dt) {
      vis += ((show ? 1 : 0) - vis) * Math.min(1, dt * 5);
      if (show && vis > 0.99) vis = 1;
      g.visible = vis > 0.02; S.setVis(vis); halo.visible = vis > 0.9;
      g.position.set(0, top.y + WALL_H + 3.2 + (1 - vis) * 4, top.z - D / 2 - 0.1);
    },
    // centre of the board once the top floor is in place
    center: (top) => new THREE.Vector3(0, top.y + WALL_H + 3.2 + BH / 2, top.z - D / 2 - 0.1),
    // Project labels look for a spot beside the board, so the figures stay readable.
    cover(project) {
      if (!g.visible) return [];
      const n = 12, at = (i, y) => project(g.localToWorld(new THREE.Vector3((i / n - 0.5) * BW, y, 0.3)));
      return Array.from({ length: n }, (_, i) => { const p = [at(i, 0), at(i + 1, 0), at(i, BH), at(i + 1, BH)], xs = p.map((q) => q.x), ys = p.map((q) => q.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 }; });
    },
    draw(d) { const s = JSON.stringify(d); if (s === sig) return; sig = s; paint(tex.userData.ctx, d); tex.needsUpdate = true; },
  };
}

const MAIN = 688;                                    // height of the three panels; below them the bar with agents
function paint(ctx, d) {
  const h = MAIN;
  ctx.fillStyle = "#0B1222"; ctx.fillRect(0, 0, CW, CH);
  const text = (s, x, y, size, col = INK, wt = 700, align = "left") => { ctx.font = `${wt} ${size}px ${FONT}`; ctx.fillStyle = col; ctx.textAlign = align; ctx.fillText(s, x, y); ctx.textAlign = "left"; };
  // left: now
  text(t("LIVE NOW"), 56, 84, 46, HEAD, 800);
  ctx.fillStyle = "#10B981"; ctx.beginPath(); ctx.arc(56 + ctx.measureText(t("LIVE NOW")).width + 34, 68, 13, 0, 7); ctx.fill();
  text(d.clock, 838, 84, 46, MUTED, 650, "right");
  const tile = (x, y, tw, th, n, label, col, big) => {
    ctx.fillStyle = "rgba(148,163,184,.12)"; roundRect(ctx, x, y, tw, th, 26); ctx.fill();
    ctx.fillStyle = col; roundRect(ctx, x, y + 24, 10, th - 48, 5); ctx.fill();
    text(n == null ? "–" : num(n), x + 40, y + th - (big ? 84 : 66), big ? 190 : 104, INK, 800);
    text(label, x + 40, y + th - 26, fitText(ctx, label, tw - 60, big ? 42 : 36, 650), MUTED, 650);
  };
  tile(56, 116, 400, 290, d.active, tn(d.active, "agent at work", "agents at work"), "#10B981", true);
  tile(476, 116, 362, 290, d.projects, tn(d.projects, "active project", "active projects"), BAR, true);
  const y2 = 426, th = h - y2 - 40, tw = 247;
  tile(56, y2, tw, th, d.cloud, t("in the cloud"), "#A78BFA"); tile(56 + tw + 20, y2, tw, th, d.idle, t("on a break"), "#38BDF8"); tile(56 + 2 * (tw + 20), y2, tw, th, d.waiting, t("waiting for you"), "#F59E0B");
  ctx.fillStyle = LINE; ctx.fillRect(884, 48, 3, h - 96);
  agentBar(ctx, d);
  if (!d.stats) { text(t("Counting the past 30 days …"), 936, h / 2, 46, MUTED, 650); return; }
  // middle, always: what got done
  {
    const x0 = 936, x1 = 1990;
    text(t("DONE"), x0, 84, 46, HEAD, 800);
    const cols = WIN.map((_, i) => 1440 + i * 274);
    WIN.forEach(([, l], i) => text(t(l), cols[i], 84, 42, MUTED, 650, "right"));
    [[t("Work hours"), "hours", hrs], [t("Sessions"), "sessions", num], [t("Projects"), "projects", num], [t("Commits"), "commits", num]].forEach(([l, k, f], r) => {
      const y = 206 + r * 132;
      ctx.fillStyle = LINE; ctx.fillRect(x0, y - 100, x1 - x0, 2);
      text(l, x0, y - 12, fitText(ctx, l, 330, 46, 700), INK, 700);
      WIN.forEach(([w_], i) => text(f(d.stats.total[w_][k]), cols[i], y, 92, i ? INK : HEAD, 800, "right"));
    });
  }
  ctx.fillStyle = LINE; ctx.fillRect(2038, 48, 3, h - 96);
  // right: rotates between the comparison and the categories
  const x0 = 2090, x1 = CW - 60;
  if (d.page === 0) {
    const c = d.stats.compare.d7, max = Math.max(1, c.by_hand, c.mine), one = c.people === 1;
    text(t("IF I DID IT MYSELF"), x0, 84, 46, HEAD, 800);
    text(t("past 7 days"), x1, 84, 40, MUTED, 650, "right");
    const head = c.times === null ? hrs(c.people) : `${hrs(c.times)}x`;
    text(head, x0, 300, 210, INK, 800);
    const nx = x0 + ctx.measureText(head).width + 36, ppl = `${hrs(c.people)} ${t(one ? "full-timer" : "full-timers")}`;
    text(c.times === null ? t(one ? "full-timer needed" : "full-timers needed") : t("as productive"), nx, 232, 62, INK, 750);
    const subline = c.times === null ? t("for the same work (estimate)") : t("work of {ppl} (estimate)", { ppl });
    text(subline, nx, 290, fitText(ctx, subline, x1 - nx, 40, 650), MUTED, 650);
    [[t("By hand"), c.by_hand, BAR], [t("My time now"), c.mine, "#38BDF8"]].forEach(([l, v, col], r) => {
      const y = 366 + r * 104, bx = x0 + 330, bw = (x1 - 250 - bx) * v / max;
      text(l, x0, y + 44, 48, INK, 750);
      if (v) { ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(bx, y + 6, Math.max(8, bw), 48, [0, 8, 8, 0]); ctx.fill(); }
      text(t("{n} hours", { n: hrs(v) }), bx + bw + 22, y + 50, 56, INK, 800);
    });
    text(t("My time includes reviewing. 1 agent hour counts as {n} hours by hand.", { n: d.stats.factor }), x0, h - 62, 34, MUTED, 600);
  } else {
    text(t("PER CATEGORY"), x0, 84, 46, HEAD, 800);
    text(t("work hours, 30 days"), x1, 84, 40, MUTED, 650, "right");
    const P = d.stats.parts.slice(0, 5), max = Math.max(1, ...P.map((p) => p.d30.hours)), step = Math.min(142, (h - 150) / P.length);
    P.forEach((p, r) => {
      const y = 128 + r * step, bx = x0 + 250, bw = (x1 - 190 - bx) * p.d30.hours / max;
      text(catName(p.name), x0, y + 64, fitText(ctx, catName(p.name), 236, 50, 750), INK, 750);
      if (bw > 2) { ctx.fillStyle = BAR; ctx.beginPath(); ctx.roundRect(bx, y + 32, Math.max(8, bw), 40, [0, 8, 8, 0]); ctx.fill(); }
      text(hrs(p.d30.hours), bx + bw + 22, y + 69, 54, INK, 800);
      const now = d.live[p.name] || 0;
      text([tn(p.d30.projects, "{n} project", "{n} projects", { n: num(p.d30.projects) }), tn(p.d30.commits, "{n} commit", "{n} commits", { n: num(p.d30.commits) }), now && t("{n} active now", { n: now })].filter(Boolean).join(" · "), bx, y + 112, 32, MUTED, 600);
    });
  }
}
// one block per agent: green works, amber waits for you, blue is on a break
function agentBar(ctx, d) {
  const all = [["#10B981", d.active], ["#F59E0B", d.waiting], ["#38BDF8", d.idle]], n = all.reduce((q, a) => q + (a[1] || 0), 0);
  if (!n) return;
  const W = CW - 112, gap = n > 60 ? 5 : 10, bw = Math.min(150, (W - gap * (n - 1)) / n), y = MAIN + 12, bh = CH - y - 44;
  let i = 0;
  for (const [c, k] of all) for (let j = 0; j < (k || 0); j++, i++) { ctx.fillStyle = c; roundRect(ctx, 56 + i * (bw + gap), y, bw, bh, Math.min(14, bw / 3)); ctx.fill(); }
}
