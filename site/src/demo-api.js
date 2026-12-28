// Agents Office online demo · Answers the calls that server.py normally answers, from a recording of the sample office.
// There is no server and nothing you do here leaves this page. All projects are invented (office/demo.py).
(() => {
  const DATA = document.currentScript.dataset.data, SMALL = matchMedia("(max-width: 760px)").matches || matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 760;
  if (SMALL) document.documentElement.classList.add("small");
  const DAY = 86400, realFetch = window.fetch.bind(window), files = {};
  const file = (name) => (files[name] ??= realFetch(`${DATA}/${name}.json`).then((r) => { if (!r.ok) throw new Error(name); return r.json(); }));
  // on a phone the list, the balloons and the menu would cover the office: they start switched off
  try { if (SMALL) for (const k of ["office.list", "office.pills"]) if (localStorage.getItem(k) === null) localStorage.setItem(k, "0"); } catch { /* private window */ }

  try { for (const [k, v] of [["rate", "100"], ["ownRate", "195"]]) if (localStorage.getItem("sample.hours." + k) === null) localStorage.setItem("sample.hours." + k, JSON.stringify(v)); } catch { /* private window */ }

  // ---- time: the recording always looks like it is happening now
  const pad = (n) => String(n).padStart(2, "0"), iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const noon = (s) => new Date(s + "T12:00:00"), plus = (s, n) => { const d = noon(s); d.setDate(d.getDate() + n); return iso(d); };
  const daysFrom = (a, b) => Math.round((noon(b) - noon(a)) / (DAY * 1000));
  let days = 0;
  function shift(v, off) {
    if (typeof v === "number") return v > 1.6e9 && v < 2.2e9 ? v + off : v;
    if (typeof v === "string") {
      if (/^\d{4}-\d\d-\d\d$/.test(v)) return plus(v, days);
      return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(v) ? new Date(Date.parse(v) + off * 1000).toISOString() : v;
    }
    if (Array.isArray(v)) return v.map((x) => shift(x, off));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shift(x, off)]));
    return v;
  }
  const nowSec = () => Date.now() / 1000;

  // ---- live state: the first frame in full, after that only what changed
  const opened = nowSec(), mine = { factor: null, review: null, names: {}, done: {}, links: [] };
  let at = -1, top = {}, agents = new Map(), order = [], round = 0;
  const rename = (st) => {
    const N = mine.names;
    if (!Object.keys(N).length) return st;
    for (const x of [...st.rooms, ...st.board, ...(st.stats.projects || [])]) if (N[x.id]) { x.name = N[x.id]; x.own = true; }
    for (const a of st.agents) if (N[a.project]) { a.project_name = N[a.project]; a.name = a.name.replace(/ · .*/, " · " + N[a.project]); }
    return st;
  };
  async function state() {
    const rec = await file("live"), t = nowSec() - opened, r = Math.floor(t / rec.seconds), into = t - r * rec.seconds;
    days = daysFrom(rec.today, iso(new Date()));
    if (r !== round) { round = r; at = -1; agents = new Map(); }
    while (at + 1 < rec.frames.length && (at < 0 || rec.frames[at + 1].d <= into)) {
      const f = rec.frames[++at];
      Object.assign(top, f.s); for (const a of f.a) agents.set(a.id, a); order = f.o;
    }
    const st = shift({ ...top, agents: order.map((id) => agents.get(id)) }, opened + r * rec.seconds - rec.t);
    st.now = nowSec();
    if (st.stats?.compare) {
      st.stats.factor = mine.factor ?? st.stats.factor; st.stats.review = mine.review ?? st.stats.review;
      st.stats.compare = rec.options[`${st.stats.factor}/${st.stats.review}`] || st.stats.compare;
    }
    return rename(st);
  }

  window.demoPicked = async () => (await file("hours")).hours.projects.filter((p) => ["harbour-booking", "bakery-webshop", "invoice-robot"].includes(p.name)).map((p) => p.id);

  // ---- hours and costs: added up from the recorded days
  async function range(from, to) {
    await file("live").then((rec) => { days = daysFrom(rec.today, iso(new Date())); });
    const h = await file("hours"), last = h.hours.to, first = h.hours.from;
    return { h, first, from: plus(from, -days), to: plus(to, -days), index: (d) => daysFrom(first, d), last };
  }
  async function hours({ from, to, projects = [] }) {
    const { h, index, ...R } = await range(from, to), H = h.hours, picked = new Set(projects);
    const rows = H.rows.filter((r) => r.day >= R.from && r.day <= R.to), lo = index(R.from) * DAY, hi = (index(R.to) + 1) * DAY, union = [];
    const list = H.projects.map((p) => {
      const own = rows.filter((r) => r.id === p.id), logs = (h.spans[p.id] || []).map((l) => l.filter(([a, b]) => a < hi && b > lo)).filter((l) => l.length);
      if (picked.has(p.id)) union.push(...logs.flat());
      return { ...p, name: mine.names[p.id] || p.name, minutes: own.reduce((s, r) => s + r.minutes, 0), own: own.reduce((s, r) => s + r.own, 0), sessions: logs.length };
    });
    const t0 = noon(R.first).setHours(0, 0, 0, 0) / 1000;
    const groups = H.cloud.groups.filter((g) => g.last >= t0 + lo && g.from < t0 + hi);
    for (const p of list) p.cloud = groups.filter((g) => g.project === p.id).reduce((s, g) => s + g.minutes, 0);
    let elapsed = 0, end = -Infinity;
    for (const [a, b] of union.sort((x, y) => x[0] - y[0])) { const x = Math.max(a, lo, end), y = Math.min(b, hi); if (y > x) { elapsed += y - x; end = y; } }
    return shift({ ...H, from: R.from, to: R.to, rows: rows.filter((r) => picked.has(r.id)), elapsed: Math.round(elapsed / 60),
      projects: list.filter((p) => p.minutes || p.own || p.cloud).sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name)), cloud: { ...H.cloud, groups } }, days * DAY);
  }
  async function costs({ from, to, projects = [] }) {
    const { h, index, ...R } = await range(from, to), picked = new Set(projects), sum = new Map(), rest = { kind: "other", name: "", ids: new Set(), unpaid: false, models: new Map() };
    const add = (into, m) => { const x = into.get(m.model); if (!x) into.set(m.model, { ...m }); else for (const [k, v] of Object.entries(m)) if (typeof v === "number") x[k] += v; };
    h.costs.forEach((c, i) => {
      if (i < index(R.from) || i > index(R.to)) return;
      for (const p of c.projects) {
        if (!picked.has(p.id)) { rest.ids.add(p.id); for (const m of p.models) add(rest.models, { ...m, minutes: 0 }); continue; }
        const x = sum.get(p.id) || { id: p.id, name: mine.names[p.id] || p.name, minutes: 0, own: 0, untracked: 0, models: new Map() };
        for (const k of ["minutes", "own", "untracked"]) x[k] += p[k];
        for (const m of p.models) add(x.models, m);
        sum.set(p.id, x);
      }
    });
    const list = (m) => [...m.values()].sort((a, b) => b.api + b.paid - a.api - a.paid), one = h.costs[h.costs.length - 1];
    return { ...shift({ from: R.from, to: R.to, since: one.since }, 0), closed: false, gaps: [], undivided: [], unpaid: [], fast_unknown: [], rate_guessed: [], no_rate: false, running: to.slice(0, 7) >= iso(new Date()).slice(0, 7), old_prices: false,
      projects: [...sum.values()].map((p) => ({ ...p, models: list(p.models) })), rest: rest.ids.size ? [{ kind: "other", name: "", count: rest.ids.size, unpaid: false, models: list(rest.models) }] : [] };
  }

  // ---- on leave
  const HOSTS = /^https:\/\/([a-z0-9-]+\.)*(claude\.ai|chatgpt\.com|grok\.com|meta\.ai)(\/|$)/i;
  async function leave(body) {
    let ok = true;
    if (body.done) mine.done[body.done] = true; else if (body.undo) mine.done[body.undo] = false;
    else if ("url" in body) { ok = !!body.name && HOSTS.test(body.url); if (ok) mine.links.push({ id: "l-demo" + mine.links.length, name: String(body.name).slice(0, 60), link: body.url, status: "own", last: nowSec() }); }
    const d = structuredClone(await file("leave")), rec = await file("live");
    days = daysFrom(rec.today, iso(new Date()));
    const out = shift(d, opened - rec.t);
    for (const r of out.rows) if (r.id in mine.done) r.status = mine.done[r.id] ? "done" : r.status === "done" ? "leave" : r.status;
    out.links.push(...mine.links);
    for (const l of out.links) if (l.id in mine.done) l.status = mine.done[l.id] ? "done" : "own";
    return { ...out, now: nowSec(), ok };
  }

  // ---- recordings
  async function replay(q) {
    const r = await file("replay"), rec = await file("live"), id = q.get("session");
    days = daysFrom(rec.today, iso(new Date()));
    const data = q.get("mode") ? r[q.get("mode")] : r.single[id];
    return data && shift(data, opened - rec.t);
  }

  async function answer(url, init) {
    const { pathname, searchParams } = new URL(url, "https://demo.example"), path = pathname.replace(/^.*\/api\//, "");
    const body = init?.body ? JSON.parse(init.body) : {};
    switch (path) {
      case "ui": return { ...(await file("live")).ui, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "" };   // the clock of the visitor
      case "health": return { ok: true, widget: "off", blocked: [] };
      case "state": return state();
      case "replay/sessions": return replay(new URLSearchParams("mode=sessions"));
      case "replay": return replay(searchParams);
      case "hours": return hours(body);
      case "costs": return costs(body);
      case "prices": return Object.keys(body).length ? { ok: false, error: note() } : (await file("hours")).prices;
      case "leave": return leave(body);
      case "connections": return { bots: [] };
      case "open": return { ok: false, text: note() };
      case "option": mine[body.name] = body.value; return { ok: true, stats: (await state()).stats };
      case "project": if (typeof body.name !== "string") return { ok: false }; if (body.name.trim()) mine.names[body.project] = body.name.trim().slice(0, 60); else delete mine.names[body.project]; return { ok: true, stats: (await state()).stats };
      default: return { ok: false };
    }
  }
  const NL = document.documentElement.lang === "nl";
  const note = () => NL ? "Dit is de online demo. In je eigen kantoor werkt deze knop echt." : "This is the online demo. In your own office this button does the real thing.";

  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    if (!/^\/api\//.test(url)) return realFetch(input, init);
    return answer(url, init).then((d) => new Response(JSON.stringify(d ?? { error: "not found" }), { status: d ? 200 : 404, headers: { "Content-Type": "application/json" } }));
  };
  window.EventSource = class extends EventTarget {
    constructor() { super(); this.timer = setInterval(() => this.tick(), 2000); setTimeout(() => this.onopen?.(), 0); }
    async tick() { if (document.hidden) return; try { this.dispatchEvent(new MessageEvent("state", { data: JSON.stringify(await state()) })); } catch { /* recording not loaded yet */ } }
    close() { clearInterval(this.timer); }
  };

  // ---- curtain until the office is drawn
  if (document.currentScript.dataset.page === "index") addEventListener("DOMContentLoaded", () => {
    const c = document.createElement("div");
    c.id = "loading"; c.textContent = NL ? "Het kantoor gaat open… Alle projecten zijn verzonnen." : "Opening the office… All projects are invented.";
    c.append(document.createElement("progress")); document.body.append(c);
    const t0 = Date.now(), wait = setInterval(() => {
      if (window.__office?.office) { clearInterval(wait); c.classList.add("gone"); setTimeout(() => c.remove(), 600); }
      else if (Date.now() - t0 > 25000) { clearInterval(wait); c.textContent = NL ? "Dit apparaat kan het 3D-kantoor niet tonen. De beelden op de website laten hetzelfde zien." : "This device cannot show the 3D office. The pictures on the website show the same."; }
    }, 200);
  });

  // on a phone the list covers half the office: tap an agent and it makes room
  if (SMALL) document.addEventListener("click", (e) => { if (e.target.closest("#boardBody [data-id]")) setTimeout(() => document.getElementById("boardBtn").click(), 60); });

  // ---- two fingers zoom, the office itself only knows the wheel
  const touch = new Map(); let gap = 0;
  const dist = () => { const [a, b] = [...touch.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const drop = (e) => { touch.delete(e.pointerId); gap = 0; };
  addEventListener("pointerdown", (e) => { if (e.pointerType === "touch" && e.target.id === "office3d") touch.set(e.pointerId, { x: e.clientX, y: e.clientY }); }, true);
  addEventListener("pointermove", (e) => {
    if (!touch.has(e.pointerId)) return;
    touch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touch.size !== 2) return;
    const d = dist();
    if (gap) document.getElementById("office3d").dispatchEvent(new WheelEvent("wheel", { deltaY: Math.log(gap / d) / 0.0012, cancelable: true }));
    gap = d;
  }, true);
  for (const x of ["pointerup", "pointercancel"]) addEventListener(x, drop, true);
})();
