// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: teal; icon-glyph: robot;

// Agents Office · iPhone widget for the Scriptable app. One question: do I have to act, or can it wait?
// Reads only the status files (status-1.json and so on) that the office on your Mac puts in this iCloud folder. Nothing goes to the internet.
const FOLDER = "Agents Office", QUIET_MIN = 30;          // this long without news from the Mac: no verdict any more
const WHITE = new Color("#F8FAFC"), SOFT = new Color("#B6C2D4"), GREEN = new Color("#2EE6A6"), AMBER = new Color("#FF9F2E"), BLUE = new Color("#7CC8FF"), GREY = new Color("#94A3B8");

// ---------------------------------------------------------------- files: iCloud, with a copy on the iPhone for when iCloud does not answer
const local = FileManager.local(), here = local.joinPath(local.libraryDirectory(), "agents-office");
if (!local.fileExists(here)) local.createDirectory(here, true);
let cloud = null, folder = "";
try { cloud = FileManager.iCloud(); folder = cloud.joinPath(cloud.documentsDirectory(), FOLDER); } catch (e) { cloud = null; }
const clocks = [];                                   // kept, or iOS may clean up a timer before it fires
const timeout = (ms) => new Promise((r) => { clocks.push(Timer.schedule(ms, false, () => r(false))); });
const download = (source, ms) => Promise.race([cloud.downloadFileFromiCloud(source).then(() => true, () => false), timeout(ms)]);
// pictures do not change: fetched once, and read from the iPhone itself after that
async function fetchFile(name) {
  const copy = local.joinPath(here, name.replace("/", "-"));
  if (cloud && !local.fileExists(copy)) try {
    const source = cloud.joinPath(folder, name);
    if (await download(source, 4000) && !local.fileExists(copy)) cloud.copy(source, copy);
  } catch (e) { /* without this picture, then */ }
  return local.fileExists(copy) ? copy : null;
}
const image = async (name) => { const p = await fetchFile("images/" + name); try { return p ? local.readImage(p) : null; } catch (e) { return null; } };
// the status: straight from iCloud, and the newest of iCloud and our own copy counts. The copy is never removed first,
// because the small and the large widget can run at the same time and share that file.
function read(fm, path) { try { const x = JSON.parse(fm.readString(path)); return x && x.v === 1 ? x : null; } catch (e) { return null; } }
// The office goes on under another name when iCloud hangs on a file: so look at all status files.
function statusFiles() {
  let l = [];
  try { l = cloud.listContents(folder).map((n) => n.replace(/^\.(.+)\.icloud$/, "$1")).filter((n) => /^status(-\d)?\.json$/.test(n)); } catch (e) { /* the usual name, then */ }
  return [...new Set(["status-1.json", ...l])];
}
async function fetchStatus() {
  const copy = local.joinPath(here, "status.json"), old = read(local, copy);
  let s = null;
  if (cloud) await Promise.all(statusFiles().map(async (n) => {
    try { const source = cloud.joinPath(folder, n); await download(source, 6000); const x = read(cloud, source); if (x && (!s || x.t > s.t)) s = x; } catch (e) { /* another one, or the copy */ }
  }));
  if (!s || old && old.t > s.t) return old;
  try { local.writeString(copy, JSON.stringify(s)); } catch (e) { /* next time */ }
  return s;
}
// a small log per size: when iOS let this widget refresh. Only times and a possible error, no names; also in iCloud, so your Mac can check it
const logPath = (fm, dir, f) => fm.joinPath(dir, `refreshed-${f}.json`);
const readLog = (f) => { try { return JSON.parse(local.readString(logPath(local, here, f))); } catch (e) { return null; } };
function log(f, s, begin, error) {
  const times = ((readLog(f) || {}).times || []).concat(Math.round(Date.now() / 1000)).slice(-60);
  const text = JSON.stringify({ times, status: s ? s.t : null, ms: Date.now() - begin, error: error ? String(error).slice(0, 200) : null });
  try { local.writeString(logPath(local, here, f), text); } catch (e) { /* no harm */ }
  try { if (cloud) cloud.writeString(logPath(cloud, folder, f), text); } catch (e) { /* no harm */ }
}
const choicePath = local.joinPath(here, "choice.json");
const namesOn = () => { try { return JSON.parse(local.readString(choicePath)).names !== false; } catch (e) { return !local.fileExists(choicePath); } };
function setNames(on) {
  const text = JSON.stringify({ names: on });
  local.writeString(choicePath, text);
  // the Mac reads this choice too: when it is off, the office leaves the names out of the file
  if (cloud) { if (!cloud.fileExists(folder)) cloud.createDirectory(folder, true); cloud.writeString(cloud.joinPath(folder, "choice.json"), text); }
}

// ---------------------------------------------------------------- status and verdict
const begin = Date.now(), status = await fetchStatus();
const texts = (status && status.texts) || {}, lang = (status && status.lang) || "en";     // your office sends its own language along
const T = (text, values = {}) => (texts[text] || text).replace(/\{(\w+)\}/g, (m, k) => k in values ? String(values[k]) : m);
const clock = (t) => { const d = new Date(t * 1000); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
const sameDay = (t) => new Date(t * 1000).toDateString() === new Date().toDateString();
const weekday = (d) => d.toLocaleDateString(lang, { weekday: "short" }).replace(".", "");
const when = (t) => sameDay(t) ? clock(t) : weekday(new Date(t * 1000)) + " " + clock(t);
const hours = (h) => (h > 0 && h < 10 ? Math.round(h * 10) / 10 : Math.round(h || 0)).toLocaleString(lang);
function verdict(s) {
  if (!s) return { color: GREY, label: T("NO STATUS YET"), head: T("Waiting for your Mac"), short: T("No status"), sub: T("Start the office on your Mac") };
  const old = Date.now() / 1000 - s.t > QUIET_MIN * 60;
  if (old) return { old, color: GREY, label: T("LAST STATUS"), head: T("Quiet since {time}", { time: when(s.t) }), short: T("Mac quiet"), sub: s.waiting === 1 ? T("1 was waiting for you") : s.waiting ? T("{n} were waiting for you", { n: s.waiting }) : T("Nobody was waiting") };
  if (s.waiting) return { act: true, color: AMBER, label: T("YOUR TURN"), head: s.waiting === 1 ? T("1 waits for you") : T("{n} wait for you", { n: s.waiting }), short: String(s.waiting), sub: s.oldest ? T("The first since {time}", { time: when(s.oldest) }) : "" };
  if (s.working) return { color: GREEN, label: T("IT CAN WAIT"), head: T("All running"), short: T("All running"), sub: T("Nobody waits for you") };
  return { color: BLUE, label: T("IT CAN WAIT"), head: T("All quiet"), short: T("All quiet"), sub: T("Nobody waits for you") };
}

// ---------------------------------------------------------------- drawing
const narrow = Math.min(Device.screenSize().width, Device.screenSize().height), tall = Math.max(Device.screenSize().width, Device.screenSize().height);
// [small, medium width, large height] per screen height (Apple); an unknown screen goes by proportion
const SIZE = { 956: [170, 372, 388], 932: [170, 364, 382], 926: [170, 364, 382], 896: [169, 360, 379], 874: [162, 347, 365], 852: [158, 338, 354], 844: [158, 338, 354], 812: [155, 329, 345], 736: [157, 348, 357], 667: [148, 321, 324] }[tall] || [narrow * 0.4, narrow * 0.853, narrow * 0.895];
const daypart = () => { const h = new Date().getHours() + new Date().getMinutes() / 60; return h >= 7.5 && h < 17 ? "day" : h >= 17 && h < 21 || h >= 6 && h < 7.5 ? "evening" : "night"; };
// who is in the picture: first who waits for you, then in turns who is working
function line(s, n) {
  const out = [], kinds = ["claude", "codex", "muse", "dots", "grok"], who = (s && s.who) || {};
  for (const [i, state] of [[0, "waiting"], [1, "active"], [2, "pause"]]) {
    const left = kinds.map((k) => (who[k] || [0, 0, 0])[i]);
    while (left.some((x) => x > 0)) kinds.forEach((k, j) => { if (left[j]-- > 0) out.push(`${k}-${state}.png`); });
    if (i === 1 && out.length) break;                 // agents on a break only show when there is nobody else
  }
  return out.slice(0, n);
}
async function background(size, W, H, s, o) {
  const c = new DrawContext(); c.size = new Size(W, H); c.respectScreenScale = true; c.opaque = true;
  c.setFillColor(new Color("#0A1020")); c.fillRect(new Rect(0, 0, W, H));
  const b = await image(`${size}-${daypart()}.jpg`);
  if (b) c.drawImageInRect(b, new Rect(0, 0, W, H));
  if (o.old) { c.setFillColor(new Color("#0A1020", 0.45)); c.fillRect(new Rect(0, 0, W, H)); }
  const P = { small: { n: 1, h: H * 0.62, x: W * 0.985, y: H * 0.985, step: 0 }, medium: { n: 3, h: H * 0.84, x: W * 0.99, y: H * 0.985, step: 0.3 }, large: { n: 6, h: H * 0.37, x: W * 0.975, y: H * 0.505, step: 0.37 } }[size];
  const figures = line(s, P.n);
  if (size !== "small" || !o.old) for (let i = figures.length - 1; i >= 0; i--) {
    const im = await image(figures[i]), bw = P.h / 2;
    if (im) c.drawImageInRect(im, new Rect(P.x - bw * 0.93 - (figures.length - 1 - i) * P.h * P.step, P.y - P.h, bw, P.h));
  }
  if (size === "large" && s) week(c, s, W, H);
  return c.getImage();
}
function week(c, s, W, H) {
  const d = s.hours.days, top = Math.max(1, ...d.map((x) => x.h)), x0 = W * 0.5, bw = (W - 18 - x0) / d.length, y0 = H - 32, h = H * 0.13;
  d.forEach((x, i) => {
    const today = i === d.length - 1, bh = Math.max(3, h * x.h / top), p = new Path();
    p.addRoundedRect(new Rect(x0 + i * bw + 4, y0 - bh, bw - 8, bh), 4, 4); c.addPath(p);
    c.setFillColor(today ? new Color(s.accent || "#0D9488") : new Color("#94A3B8", 0.38)); c.fillPath();
    c.setTextAlignedCenter(); c.setFont(Font.semiboldSystemFont(9)); c.setTextColor(today ? WHITE : SOFT);
    c.drawTextInRect(weekday(new Date(x.d + "T12:00:00")).slice(0, 2), new Rect(x0 + i * bw, y0 + 4, bw, 14));
  });
}

// ---------------------------------------------------------------- text
function put(to, text, font, color, lines = 1) { const x = to.addText(String(text)); x.font = font; x.textColor = color; x.lineLimit = lines; x.minimumScaleFactor = 0.6; return x; }
function row(to, gap = 5) { const r = to.addStack(); r.centerAlignContent(); r.spacing = gap; return r; }
function label(to, o, size = 11) { const r = row(to); put(r, "●", Font.systemFont(size - 2), o.color); put(r, o.label, Font.heavySystemFont(size), o.color); return r; }
const cut = (text, n) => text.length > n ? text.slice(0, n - 1).trim() + "…" : text;
function names(to, s, n, size, long) {
  const all = s.waiting_for || [], l = all.slice(0, all.length > n ? n - 1 : n);   // the line "and 3 more" takes a place too
  for (const p of l) { const r = row(to, 6); put(r, cut(p.name, long ? 28 : 18), Font.semiboldSystemFont(size), WHITE); put(r, long ? T("since {time}", { time: when(p.since) }) : when(p.since), Font.mediumSystemFont(size - 2), AMBER); to.addSpacer(3); }
  const left = all.length - l.length;
  if (left > 0) put(to, T("and {n} more projects", { n: left }), Font.mediumSystemFont(size - 2), SOFT);
}
const showNames = (s, o) => o.act && namesOn() && (s.waiting_for || []).length;
const counts = (s) => T("{n} working", { n: s.working }) + " · " + T("{n} on a break", { n: s.paused });
const today = (s) => sameDay(s.t) ? T("{h} agent hours today", { h: hours(s.hours.today) }) : T("{h} agent hours on {day}", { h: hours(s.hours.today), day: weekday(new Date(s.t * 1000)) });

async function small(s, o) {
  const w = new ListWidget(), [W] = SIZE; w.backgroundImage = await background("small", W, W, s, o); w.setPadding(14, 14, 13, 12);
  label(w, o, 10); w.addSpacer(4);
  if (o.act) { put(w, o.short, Font.heavySystemFont(46), WHITE); put(w, s.waiting === 1 ? T("waits for you") : T("wait for you"), Font.semiboldSystemFont(12), WHITE); }
  else put(w, o.head, Font.heavySystemFont(o.old || !s ? 17 : 21), WHITE, 2);
  w.addSpacer();
  if (s) { put(w, T("{n} working", { n: s.working }), Font.semiboldSystemFont(12), WHITE); put(w, T("at {time}", { time: when(s.t) }), Font.mediumSystemFont(11), SOFT); }
  return w;
}
async function medium(s, o) {
  const w = new ListWidget(), [H, W] = SIZE; w.backgroundImage = await background("medium", W, H, s, o); w.setPadding(15, 16, 13, W * 0.44);
  label(w, o); w.addSpacer(3);
  put(w, o.head, Font.heavySystemFont(o.head.length > 17 ? 17 : o.head.length > 15 || H < 150 ? 19 : 22), WHITE);   // stays left of the figures
  w.addSpacer(5);
  if (showNames(s, o)) names(w, s, 2, 13, false); else put(w, o.sub, Font.mediumSystemFont(13), SOFT);
  w.addSpacer();
  if (s) { put(w, counts(s), Font.semiboldSystemFont(12), WHITE); w.addSpacer(2); put(w, T("Status of {time}", { time: when(s.t) }) + " · " + T("{h} agent hours", { h: hours(s.hours.today) }), Font.mediumSystemFont(10.5), SOFT); }
  return w;
}
async function large(s, o) {
  const w = new ListWidget(), [, W, H] = SIZE; w.backgroundImage = await background("large", W, H, s, o); w.setPadding(H * 0.515, 18, 16, 18);
  label(w, o); w.addSpacer(2);
  put(w, o.head, Font.heavySystemFont(28), WHITE); w.addSpacer(3);
  if (showNames(s, o)) names(w, s, 2, 14, true); else put(w, o.sub, Font.mediumSystemFont(14), SOFT);
  w.addSpacer();
  if (s) {
    put(w, counts(s), Font.semiboldSystemFont(13), WHITE); w.addSpacer(3);
    put(w, today(s), Font.semiboldSystemFont(12), WHITE); put(w, T("Status of {time}", { time: when(s.t) }), Font.mediumSystemFont(10.5), SOFT);
  }
  return w;
}
// lock screen: only numbers, never names
function lock(s, o, size) {
  const w = new ListWidget();
  if (size === "accessoryInline") { put(w, o.act ? `${o.head} · ${when(s.t)}` : s ? `${o.short} · ${when(s.t)}` : o.short, Font.systemFont(14), WHITE); return w; }
  if (size === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true; w.addSpacer();
    const a = w.addStack(); a.addSpacer(); put(a, o.old || !s ? "–" : o.act ? s.waiting : "✓", Font.heavySystemFont(24), WHITE); a.addSpacer();
    const b = w.addStack(); b.addSpacer(); put(b, o.old || !s ? T("quiet") : o.act ? T("your turn") : T("{n} busy", { n: s.working }), Font.semiboldSystemFont(10), WHITE); b.addSpacer();
    w.addSpacer(); return w;
  }
  put(w, o.label, Font.heavySystemFont(11), WHITE); put(w, o.head, Font.boldSystemFont(17), WHITE);
  put(w, !s || o.old ? o.sub : T("{n} working", { n: s.working }) + " · " + when(s.t), Font.mediumSystemFont(12), SOFT);
  return w;
}

// by day it asks for a new turn every 20 minutes, at night every hour: iOS gives each widget a limited number of turns a day
const next = () => new Date(Date.now() + (new Date().getHours() < 6 ? 60 : 20) * 60000);
async function build(family) {
  const o = verdict(status), draw = { small, large }[family] || medium;
  let w, error = null;
  try { w = family.startsWith("accessory") ? lock(status, o, family) : await draw(status, o); }
  catch (e) { error = e; w = lock(status, o, "accessoryRectangular"); w.backgroundColor = new Color("#0A1020"); }   // rather no picture than an old status
  w.url = URLScheme.forRunningScript();
  w.refreshAfterDate = next();
  if (config.runsInWidget) log(family, status, begin, error);
  return w;
}

if (config.runsInWidget) Script.setWidget(await build(config.widgetFamily || "medium"));
else {
  const a = new Alert(), on = namesOn();
  a.title = "Agents Office"; a.message = on ? T("Project names are on.") : T("Project names are off.");
  const sizes = { small: T("small"), medium: T("medium"), large: T("large"), accessoryCircular: T("lock screen circle"), accessoryRectangular: T("lock screen block"), accessoryInline: T("lock screen line") };
  const last = Object.keys(sizes).map((f) => [f, readLog(f)]).filter(([, g]) => g && g.times && g.times.length).map(([f, g]) => `${sizes[f]} ${when(g.times[g.times.length - 1])}`);
  if (last.length) a.message += "\n" + T("Last refreshed: {list}.", { list: last.join(", ") });
  for (const k of [T("Show large"), T("Show medium"), T("Show small"), on ? T("Hide project names") : T("Show project names")]) a.addAction(k);
  a.addCancelAction(T("Close"));
  const k = await a.presentSheet();
  if (k === 3) { setNames(!on); await (await build("medium")).presentMedium(); }
  if (k === 0) await (await build("large")).presentLarge();
  if (k === 1) await (await build("medium")).presentMedium();
  if (k === 2) await (await build("small")).presentSmall();
}
Script.complete();
