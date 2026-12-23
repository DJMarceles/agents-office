// Agents Office · Hours overview for a client. The document only contains the projects you ticked.
import { LOCALE, UI, esc, t, translatePage } from "./i18n.js";
import { cents, clock, costCsv, csv, modelTotals, money, parseRate, summary, tokens, tokensMissing } from "./hours-calc.js";
import { costPage } from "./costs.js";

translatePage();
const $ = (id) => document.getElementById(id), T = (s, v) => esc(t(s, v));
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const nice = (s, o = { day: "numeric", month: "long", year: "numeric" }) => new Date(s + "T12:00:00").toLocaleDateString(LOCALE, o);
const PRE = UI.sample ? "sample.hours." : "hours.";   // sample data never mixes with your own settings
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(PRE + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(PRE + k, JSON.stringify(v)); } catch { /* private window */ } } };

const now = new Date(), y = now.getFullYear(), m = now.getMonth();
const PRESETS = [["This month", new Date(y, m, 1), now], ["Last month", new Date(y, m - 1, 1), new Date(y, m, 0)], ["Last 7 days", new Date(y, m, now.getDate() - 6), now], ["This year", new Date(y, 0, 1), now], ["Last 12 months", new Date(y - 1, m, now.getDate() + 1), now]]
  .map(([l, a, b]) => [l, iso(a), iso(b)]);
const picked = new Set(), names = store.get("names", {});
let data = null, seq = 0, tab = store.get("tab", "client"), costs = null, prices = null, problem = "", busy = false;

const post = (path, body) => fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((x) => x.json()).catch(() => ({ error: t("The office does not respond. Is it still running?") }));
const settings = () => ({ rate: parseRate($("rate").value), own: $("own").checked, ownRate: parseRate($("ownRate").value), vat: UI.vat && $("vat").checked ? UI.vat : 0, cloud: $("cloud").checked });
const inside = () => ({ ...settings(), ownCost: parseRate($("ownCost").value), margin: Math.min(95, parseRate($("margin").value || $("margin").placeholder)), model: $("model").value });
const nameOf = (p) => names[p.id] || p.name;

async function load() {
  const from = $("from").value, to = $("to").value, mine = ++seq;
  for (const b of $("presets").children) b.classList.toggle("on", b.dataset.a === from && b.dataset.b === to);
  if (!from || !to || from > to) { busy = false; data = costs = null; problem = ""; $("warn").textContent = t("Pick a start date before the end date."); return draw(); }
  busy = true;                       // until everything has arrived the page keeps showing the previous overview, and nothing can be saved
  for (const id of ["pdf", "csv", "costCsv"]) $(id).disabled = true;
  const ask = { from, to, projects: [...picked] }, more = tab === "costs" || $("tokens").checked;
  const [r, k, p] = await Promise.all([post("/api/hours", ask), more && post("/api/costs", ask), tab === "costs" && !prices && post("/api/prices", {})]);
  if (mine !== seq) return;          // something else was picked in the meantime
  busy = false;
  data = r.error ? null : r;
  costs = !k || k.error ? null : k;
  problem = more ? r.error || k.error || "" : "";
  if (p && !p.error) prices = p;
  $("warn").textContent = r.error || "";
  if (data) { drawList(); warnings(); }
  draw();
}

function warnings() {
  const out = [], on = data.projects.filter((p) => picked.has(p.id)), cloud = on.reduce((s, p) => s + p.cloud, 0);
  if (UI.sample) out.push(t("This is sample data with invented projects."));
  if (!data.ready) out.push(t("The logs are still being counted. The hours can go up in the next few minutes."));
  const s = data.since;
  if (s.claude && data.from < s.claude) out.push(t("Claude hours from before {date} are incomplete: Claude Code deletes old logs itself. From now on the office keeps them.", { date: nice(s.claude) }));
  const seen = on.reduce((s, p) => s + p.seen, 0), c = data.cloud, loose = c.groups.filter((g) => !g.project).reduce((s, g) => s + g.minutes, 0);
  if (cloud) out.push(t("For these projects the cloud also reported {n} hours of work.", { n: clock(cloud) }) + " " + ($("cloud").checked ? t("It has a line of its own in the document.") : t("It is not in the document. Turn it on under Document if you want to include it.")));
  if (seen) out.push(t("For these projects the office also saw about {n} hours of cloud work. That cannot be measured precisely and is not included.", { n: clock(seen) }));
  if (c.since && data.from < c.since) out.push(t("Cloud work from before {date} was not kept and is missing.", { date: nice(c.since) }));
  if (loose) out.push(t("{n} hours of cloud work do not belong to a project yet. Link them below under Cloud work.", { n: clock(loose) }));
  $("warn").innerHTML = out.map((x) => `<span>${esc(x)}</span>`).join("");
}

function drawList() {
  const q = $("find").value.trim().toLowerCase();
  drawCloud();
  const rows = data.projects.filter((p) => !q || nameOf(p).toLowerCase().includes(q) || p.name.toLowerCase().includes(q));
  $("list").innerHTML = rows.map((p) => `<label title="${esc(p.path)}"><input type="checkbox" data-id="${esc(p.id)}"${picked.has(p.id) ? " checked" : ""}><span>${esc(p.name)}</span><b>${p.minutes || !p.cloud ? clock(p.minutes) : ""}${p.cloud ? `<small>${T("cloud {n}", { n: clock(p.cloud) })}</small>` : ""}</b></label>`).join("") || `<p>${T(q ? "No project with that name." : "No agent hours in this period.")}</p>`;
}

const cloudState = (s) => s === "old" ? t("Your relay does not keep times of cloud work yet. Update cloud/relay.ts there.") : s === "error" ? t("The relay cannot be reached right now. New cloud hours follow by themselves.")
  : s === "memory" ? t("Your relay cannot store anything permanently. If it restarts, cloud hours that were not fetched yet are lost.") : "";
const when = (g) => new Date(g.from * 1000).toLocaleString(LOCALE, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + (g.sessions > 1 ? ", " + t("{n} sessions", { n: g.sessions }) : "");
function drawCloud() {
  const { groups, targets, state } = data.cloud, on = state !== "off" || groups.length > 0;     // without a relay this whole part stays out of sight
  $("cloudBox").hidden = $("cloudRow").hidden = !on;
  if (!on) return;
  const all = [...targets, ...data.projects.filter((p) => !targets.some((x) => x.id === p.id)).map((p) => ({ id: p.id, name: t("{name} (cloud only)", { name: p.name }) }))];
  $("cloudList").innerHTML = groups.map((g) => `<div><span title="${esc(g.name)}">${g.link ? `<a href="${esc(g.link)}" target="_blank" rel="noopener">${esc(g.name)}</a>` : esc(g.name)}<small>${esc(when(g))}</small></span><b>${clock(g.minutes)}</b>
    <select data-group="${esc(g.id)}" aria-label="${T("Project for {name}", { name: g.name })}"><option value="">${g.chosen ? T("Automatic") : T("Choose a project")}</option>${all.map((x) => `<option value="${esc(x.id)}"${x.id === g.project ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>`).join("") || `<p>${T("No cloud work was reported in this period.")}</p>`;
  $("cloudState").textContent = cloudState(state);
}

function draw() {
  if (busy) return;                  // the new projects are ticked already, but their hours and models are still on their way
  document.body.dataset.tab = tab; $("doc").classList.toggle("wide", tab === "costs");
  for (const b of document.querySelectorAll("[role=tab]")) b.setAttribute("aria-selected", b.dataset.tab === tab);
  $("intro").textContent = t(tab === "costs" ? "Tick the projects you want to calculate. This never ends up in the document for your client." : "Tick the projects. Only those end up in the document.");
  if (tab === "costs") return drawCosts();
  const on = data ? data.projects.filter((p) => picked.has(p.id)) : [], o = settings(), client = $("client").value.trim();
  $("ownRow").classList.toggle("off", !o.own); $("ownRow").style.display = o.own ? "" : "none";
  $("csv").disabled = !on.length;
  $("pdf").disabled = !on.length || $("tokens").checked && (!costs || costs.closed);   // never a document in which the models are missing without a word
  document.title = [t("Hours overview"), client, data ? t("{a} to {b}", { a: data.from, b: data.to }) : ""].filter(Boolean).join(" ");
  if (!on.length) { $("doc").innerHTML = `<p class="empty">${T("Tick one or more projects on the left to make the overview.")}</p>`; return; }
  const sum = summary(on, o), pay = o.rate > 0 || o.own && o.ownRate > 0, days = new Set(data.rows.filter((r) => r.minutes).map((r) => r.day)).size;
  const cols = 2 + (o.own ? 1 : 0) + (pay ? 1 : 0);
  const cell = (v) => `<td>${v}</td>`, foot = (l, v, cls = "") => `<tr class="${cls}"><td colspan="${cols - 1}">${l}</td>${cell(v)}</tr>`;
  const byId = new Map(on.map((p) => [p.id, p])), th = (s, cls = "") => `<th${cls ? ` class="${cls}"` : ""}>${T(s)}</th>`, some = sum.clouds.length > 0;
  const label = (id) => `<input class="name" data-name="${esc(id)}" value="${esc(nameOf(byId.get(id)))}" aria-label="${T("Name in the document")}">`;
  const taxes = (line) => line(T("VAT {n}%", { n: o.vat }), money(sum.vat)) + line(T("Total including VAT"), money(sum.total), "grand");
  $("doc").innerHTML = `
    <header><div>${UI.logo ? `<img class="logo" src="/api/logo" alt="">` : ""}<h1>${T("Hours overview")}</h1><p>${T("{a} up to and including {b}", { a: nice(data.from), b: nice(data.to) })}</p></div>
      <dl>${client ? `<dt>${T("For")}</dt><dd>${esc(client)}</dd>` : ""}<dt>${T("By")}</dt><dd>${esc($("sender").value.trim())}</dd><dt>${T("Made on")}</dt><dd>${esc(nice(iso(new Date())))}</dd></dl></header>
    <div class="sum"><div><b>${clock(sum.minutes)}</b><span>${some ? T("agent hours measured (hours:minutes)") : T("agent hours in total (hours:minutes)")}</span></div>${some ? `<div><b>${clock(sum.cloudMinutes)}</b><span>${T("reported by the cloud")}</span></div>` : ""}${pay ? `<div><b>${money(sum.total)}</b><span>${T(o.vat ? "including VAT" : UI.vat ? "excluding VAT" : "in total")}</span></div>` : ""}<div><b>${days}</b><span>${T(days === 1 ? "day with work" : "days with work")}</span></div></div>
    <h2>${T("Per project")}</h2>
    <table><thead><tr>${th("Project")}${th("Agent hours")}${o.own ? th("Guidance") : ""}${pay ? th("Amount") : ""}</tr></thead>
      <tbody>${sum.lines.filter((l) => !some || l.minutes || l.own || !byId.get(l.id).cloud).map((l) => `<tr><td>${label(l.id)}</td>${cell(clock(l.minutes))}${o.own ? cell(clock(l.own)) : ""}${pay ? cell(money(l.amount)) : ""}</tr>`).join("")}</tbody>
      <tfoot><tr><td>${T(pay && o.vat ? "Total excluding VAT" : "Total")}</td>${cell(clock(sum.minutes))}${o.own ? cell(clock(sum.own)) : ""}${pay ? cell(money(sum.amount)) : ""}</tr>${pay && o.vat && !some ? taxes(foot) : ""}</tfoot></table>
    ${some ? `<h2>${T("Cloud work, reported and not measured")}</h2>
    <table><thead><tr>${th("Project")}${th("Agent hours")}${pay ? th("Amount") : ""}</tr></thead><tbody>${sum.clouds.map((l) => `<tr><td>${label(l.id)}</td>${cell(clock(l.minutes))}${pay ? cell(money(l.amount)) : ""}</tr>`).join("")}</tbody>
      <tfoot><tr><td>${T("Total cloud work")}</td>${cell(clock(sum.cloudMinutes))}${pay ? cell(money(sum.cloudAmount)) : ""}</tr>${pay ? `<tr><td colspan="2">${o.vat ? T("Together with the measured hours, excluding VAT") : T("Together with the measured hours")}</td>${cell(money(sum.net))}</tr>${o.vat ? taxes((l, v, cls = "") => `<tr class="${cls}"><td colspan="2">${l}</td>${cell(v)}</tr>`) : ""}` : ""}</tfoot></table>` : ""}
    ${pay ? `<p class="hint">${o.own ? T("Rate: {a} per agent hour, {b} per hour of guidance, charged per minute.", { a: money(cents(o.rate)), b: money(cents(o.ownRate)) }) : T("Rate: {a} per agent hour, charged per minute.", { a: money(cents(o.rate)) })}</p>` : ""}
    ${$("daily").checked ? `<h2>${T("Per day")}</h2><table class="day"><thead><tr>${th("Date")}${th("Project", "l")}${th("Agent hours")}${o.own ? th("Guidance") : ""}</tr></thead><tbody>${data.rows.filter((r) => r.minutes || o.own && r.own).map((r) => `<tr><td>${esc(nice(r.day, { weekday: "short", day: "numeric", month: "short", year: "numeric" }))}</td><td class="l" data-label="${esc(r.id)}">${esc(nameOf(byId.get(r.id)))}</td>${cell(clock(r.minutes))}${o.own ? cell(clock(r.own)) : ""}</tr>`).join("")}</tbody></table>` : ""}
    ${!$("tokens").checked ? "" : costs && !costs.closed ? usedModels() : `<h2>${T("AI models used")}</h2><p class="hint"><b>${T("The models could not be loaded. Refresh this page before you use this document.")}</b></p>`}
    <section class="how"><p><b>${T("How was this measured?")}</b> ${T("Agent hours are the time in which AI agents worked on the project, taken from the timestamps in their own logs. Silences longer than 5 minutes do not count, or longer than 30 minutes if a command was still running. Time in which an agent waited for an answer does not count.")}</p>
      <p>${T("If several agents worked at the same time, their hours are added up. Elapsed time, with at least one agent busy, is {n} hours.", { n: clock(data.elapsed) })}</p>
      ${o.own ? `<p>${T("Guidance is the time spent steering the agents (per block of 10 minutes) and reviewing their answers in the chat.")}</p>` : ""}
      <p>${some ? T("Cloud work stands apart. The cloud sessions reported those times themselves and there is no log to check them with.") + (data.cloud.since && data.from < data.cloud.since ? " " + T("Cloud work from before {date} was not kept and is missing.", { date: nice(data.cloud.since) }) : "") : T("Work by agents in the cloud is not included.")}${data.since.claude && data.from < data.since.claude ? " " + T("Measurements from before {date} are incomplete.", { date: nice(data.since.claude) }) : ""}${UI.sample ? ` <b>${T("This is sample data with invented projects.")}</b>` : ""}</p></section>`;
}

// for the client: only the name of the model and counts, deliberately without any amount
const usedModels = () => `<h2>${T("AI models used")}</h2><table><thead><tr><th>${T("Model")}</th><th>${T("Input")}</th><th>${T("Output")}</th><th>${T("From the cache")}</th></tr></thead><tbody>${modelTotals(costs.projects)
  .map((m) => `<tr><td>${esc(m.model)}</td><td>${tokens(m.in + m.write)}</td><td>${tokens(m.out)}</td><td>${tokens(m.read)}</td></tr>`).join("")}</tbody></table><p class="hint">${T("Numbers of tokens: the small pieces of text that a model reads and writes.")}${tokensMissing(costs) ? ` <b>${T("They are not complete for this period.")}</b>` : ""}</p>`;

function drawCosts() {
  $("ownRow").style.display = $("ownCostRow").style.display = $("own").checked ? "" : "none";
  document.title = [t("Costs and profit (internal)"), data ? t("{a} to {b}", { a: data.from, b: data.to }) : ""].filter(Boolean).join(" ");
  $("costCsv").disabled = !costs || !costs.projects.length;
  const was = $("model").value, all = costs ? modelTotals(costs.projects).map((m) => m.model) : [];
  $("model").innerHTML = `<option value="">${T("All models")}</option>` + all.map((m) => `<option${m === was ? " selected" : ""}>${esc(m)}</option>`).join("");
  costPage($("doc"), { costs, prices, o: inside(), problem, async save(change) {
    const now = await post("/api/prices", {});          // another tab may have saved something in the meantime
    if (!now.own) return now.error || t("The office does not respond. Is it still running?");
    const r = await post("/api/prices", change(now.own));
    if (!r.ok) return r.error || t("Not saved. Check whether all amounts and dates are right.");
    prices = r; await load(); return "";
  } });
}

function saveCsv() {
  const on = data.projects.filter((p) => picked.has(p.id)).map((p) => ({ ...p, name: nameOf(p) }));
  download(csv(on, data.rows, settings(), data));
}
function download(content) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + content], { type: "text/csv;charset=utf-8" }));
  a.download = document.title.replace(/[^\p{L}\p{N} -]/gu, "").replace(/ +/g, "-").toLowerCase() + ".csv";
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// switched on in the office while this page is open: hide this page too
addEventListener("storage", (e) => { if (e.key === "office.mask" || e.key === null) location.reload(); });
if (localStorage.getItem("office.mask") === "1") {
  // privacy mode promises that no real project name is shown anywhere
  $("side").remove(); document.body.style.display = "block";
  $("doc").innerHTML = `<p class="empty">${T("Privacy mode is on. Turn it off in the office and refresh this page to make an hours overview.")}</p>`;
} else {
  $("vatRow").style.display = UI.vat ? "" : "none"; $("vatText").textContent = t("Show {n}% VAT", { n: UI.vat });
  for (const el of document.querySelectorAll(".cur")) el.textContent = new Intl.NumberFormat(LOCALE, { style: "currency", currency: UI.currency }).formatToParts(0).find((p) => p.type === "currency").value;
  $("presets").innerHTML = PRESETS.map(([l, a, b]) => `<button data-a="${a}" data-b="${b}">${T(l)}</button>`).join("");
  [$("from").value, $("to").value] = PRESETS[now.getDate() < 5 ? 2 : 0].slice(1);
  for (const [id, d] of [["rate", ""], ["ownRate", ""], ["ownCost", ""], ["margin", $("margin").placeholder], ["sender", UI.company]]) $(id).value = store.get(id, d);
  for (const [id, d] of [["own", false], ["vat", false], ["daily", true], ["tokens", false], ["cloud", false]]) $(id).checked = store.get(id, d);
  $("presets").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { $("from").value = b.dataset.a; $("to").value = b.dataset.b; load(); } });
  for (const id of ["from", "to"]) $(id).addEventListener("change", load);
  $("find").addEventListener("input", () => data && drawList());
  $("list").addEventListener("change", (e) => { const { id } = e.target.dataset; if (e.target.checked) picked.add(id); else picked.delete(id); load(); });
  $("none").addEventListener("click", () => { picked.clear(); load(); });
  for (const id of ["rate", "ownRate", "ownCost", "margin", "sender", "client"]) $(id).addEventListener("input", () => { if (id !== "client") store.set(id, $(id).value); draw(); });
  for (const id of ["own", "vat", "daily", "cloud"]) $(id).addEventListener("change", () => { store.set(id, $(id).checked); if (id === "cloud" && data) warnings(); draw(); });
  $("cloudList").addEventListener("change", async (e) => { const { group } = e.target.dataset; if (!group) return; const r = await post("/api/cloud-link", { group, project: e.target.value }); await load(); if (!r.ok) $("warn").textContent = t("The link was not saved. Please try again."); });
  $("tokens").addEventListener("change", () => { store.set("tokens", $("tokens").checked); load(); });
  $("model").addEventListener("change", draw);
  document.querySelector(".tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { tab = b.dataset.tab; store.set("tab", tab); load(); } });
  $("costCsv").addEventListener("click", () => download(costCsv(costs.projects, inside(), costs, !costs.unpaid.length)));
  $("doc").addEventListener("change", (e) => { const id = e.target.dataset.name; if (!id) return; const v = e.target.value.trim(); if (v) names[id] = v; else delete names[id]; store.set("names", names); draw(); });
  $("pdf").addEventListener("click", () => print());
  $("csv").addEventListener("click", saveCsv);
  load();
}
