// Agents Office · Company overview: the numbers behind the scoreboard, with a breakdown per category.
import { LOCALE, UI, esc, t } from "./i18n.js";
import { WIN, catName, num, hrs } from "./scoreboard.js";

const day = (s, o = { day: "numeric", month: "short" }) => new Date(s + "T12:00:00").toLocaleDateString(LOCALE, o);
const T = (s, v) => esc(t(s, v));

// Name and kind of space of a project; also used in the room panel. Empty = the name from Codex or of the folder.
export const nameField = (p) => `<input class="pj-name" data-name="${esc(p.id)}" value="${esc(p.name)}" maxlength="60" spellcheck="false" autocomplete="off" title="${T("Folder: {name}", { name: p.folder })}" data-folder="${esc(p.folder)}" aria-label="${T("Name of {name}", { name: p.name })}">`;
export const spaceField = (p) => `<select data-space="${esc(p.id)}" aria-label="${T("Space of {name}", { name: p.name })}">${[["", t("Automatic")], ["office", t("Office")], ["studio", t("Music studio")]].map(([k, l]) => `<option value="${k}"${k === (p.space || "") ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
export function projectChange(el) {
  const { name, space } = el.dataset;
  return name ? { project: name, name: el.value.trim() === el.dataset.folder ? "" : el.value } : space ? { project: space, space: el.value } : null;
}

export function createOverview(root, { save }) {
  let win = "d7", data = null, open = false, sig = "", metric = "hours";
  const M = { hours: [t("Agent hours"), hrs], commits: [t("Commits"), num] };
  const seg = (list, cur, attr) => `<div class="ov-seg">${list.map(([k, l]) => `<button data-${attr}="${k}" class="${k === cur ? "on" : ""}" aria-pressed="${k === cur}">${l}</button>`).join("")}</div>`;
  const hr = (n) => t("{n} hours", { n: hrs(n) });
  function chart(days) {
    const max = Math.max(1, ...days.map((d) => d[metric])), top = max <= 5 ? Math.ceil(max) : Math.ceil(max / 5) * 5;
    const best = days.reduce((a, b) => b[metric] > a[metric] ? b : a, days[0]);
    return `<div class="ov-chart" role="img" aria-label="${T("{what} per day, last 30 days", { what: M[metric][0] })}"><i class="grid" style="bottom:100%"><span>${num(top)}</span></i><i class="grid" style="bottom:50%"><span>${hrs(top / 2)}</span></i><i class="grid base" style="bottom:0"><span>0</span></i>
      ${days.map((d) => `<div class="col" tabindex="0" data-tip="${esc(day(d.day, { weekday: "long", day: "numeric", month: "long" }))}: ${T("{h} agent hours, {c} commits", { h: hrs(d.hours), c: num(d.commits) })}">${d === best && d[metric] ? `<em>${M[metric][1](d[metric])}</em>` : ""}<b style="height:${d[metric] / top * 100}%"></b></div>`).join("")}</div>
      <div class="ov-axis">${days.map((d, i) => `<span>${i % 7 === 1 ? day(d.day) : ""}</span>`).join("")}</div>`;
  }
  const M_SRC = "https://metr.org/notes/2026-02-17-exploratory-transcript-analysis-for-estimating-time-savings-from-coding-agents/";
  const link = (url, l) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${esc(l)}</a>`;
  function compare(s) {
    const c = s.compare[win], top = Math.max(1, c.by_hand, c.mine);
    const bar = (l, sub, v, parts) => `<div class="ov-vs"><b>${T(l)}<small>${T(sub)}</small></b><div class="ov-bar">${parts.map(([n, cls]) => n ? `<i class="${cls}" style="width:${n / top * 84}%"></i>` : "").join("")}<span>${esc(hr(v))}</span></div></div>`;
    const tile = (n, l, sub, cls = "") => `<div class="ov-tile ${cls}"><b>${n}</b><span>${T(l)}<small>${T(sub)}</small></span></div>`;
    const res = c.times === null ? `<p class="ov-note">${T("In this period you have not asked an agent anything on this computer yet.")}</p>`
      : `<div class="ov-tiles">${tile(`${hrs(c.times)}x`, "as productive", "work per hour of your own", "go")}${tile(`${hrs(c.faster)}x`, "as fast", "in hours that work was going on")}${c.saved > 0 ? tile(`${c.saved}%`, "less of your own time", "than doing it all by hand") : ""}${tile(hrs(c.people), c.people === 1 ? "full-timer" : "full-timers", "needed for the same work")}</div>`;
    return `<section><h3>${T("If I had done it myself")} <em class="ov-tag">${T("estimate")}</em></h3>${res}
      ${bar("By hand", "estimate", c.by_hand, [[c.by_hand, ""]])}${bar("My time now", "review included", c.mine, [[c.steer, "me"], [c.check, "me2"], [c.outside, "me3"]])}
      <ul class="ov-key"><li><i class="me"></i>${T("Steering {n} hours, measured", { n: hrs(c.steer) })}</li><li><i class="me2"></i>${T("Reviewing in the chat {n} hours, measured", { n: hrs(c.check) })}</li>${c.outside ? `<li><i class="me3"></i>${T("Reviewing elsewhere {n} hours, filled in by you", { n: hrs(c.outside) })}</li>` : ""}</ul>
      <div class="ov-picks"><div class="ov-pick"><span>${T("Extra review outside the chat, minutes per working day")}</span>${seg(s.reviews.map((f) => [f, f]), s.review, "review")}</div><div class="ov-pick"><span>${T("Hours by hand per agent hour (assumption)")}</span>${seg(s.factors.map((f) => [f, f]), s.factor, "factor")}</div></div>
      <p class="ov-note">${c.times > 13 ? T("This is more than the 1.5 to 13 times METR found, so do not count yourself rich here.") + " " : ""}${T("Steering is every block of 10 minutes in which you typed or dictated something. Reviewing in the chat is the time between the agent's answer and your next message, if that came within 15 minutes. What you check elsewhere, such as testing an app or reading code, is invisible to this office; you can add it above.")}</p>
      <p class="ov-note">${T("The number of hours by hand per agent hour is an assumption you choose, not a measurement. 2 is the cautious default.")} ${T("Our own calculation from {metr} comes to 2 to 4 hours; METR does not publish that number itself. 8 is the speed in a {trial}, only for tasks the agent finished successfully.")
        .replace("{metr}", link(M_SRC, t("METR's data on real work"))).replace("{trial}", link("https://arxiv.org/abs/2510.22780", t("Carnegie Mellon and Stanford trial")))} ${T("Cloud work is not included, because your own time on it cannot be measured.")}</p></section>`;
  }
  function render() {
    if (!open || !data) return;
    const s = data.stats, c = data.counts;
    const key = JSON.stringify([s?.t, c, win, metric, data.masked]);
    if (key === sig || root.contains(document.activeElement) && /^(SELECT|INPUT)$/.test(document.activeElement.tagName)) return;
    sig = key;
    const box = root.querySelector(".ov-body"), y = box.scrollTop;
    if (!s?.total) { box.innerHTML = `<p class="ov-load">${T("Counting the past 30 days. The first time this can take a while.")}</p>`; return; }
    const p7 = s.total[win], max = Math.max(1, ...s.parts.map((p) => p[win].hours));
    const tile = (n, l, cls = "") => `<div class="ov-tile ${cls}"><b>${n}</b><span>${T(l)}</span></div>`;
    const head = (...cols) => `<thead><tr>${cols.map(([l, cls]) => `<th${cls ? ` class="${cls}"` : ""}>${T(l)}</th>`).join("")}</tr></thead>`;
    box.innerHTML = `
      <section><h3>${T("Live now")}</h3><div class="ov-tiles">${tile(num(c.active), "agents at work", "go")}${tile(num(c.projects_active), "projects busy")}${tile(num(c.cloud_active || 0), "in the cloud")}${tile(num(c.idle), "on a break")}${tile(num(c.waiting), "waiting for you")}</div></section>
      <section><div class="ov-row"><h3>${T("Done")}</h3>${seg(WIN.map(([k, l]) => [k, T(l)]), win, "win")}</div><div class="ov-tiles">${tile(hrs(p7.hours), "agent hours", "go")}${tile(num(p7.sessions), "sessions")}${tile(num(p7.projects), "projects")}${tile(num(p7.commits), "commits")}</div></section>
      ${compare(s)}
      <section><div class="ov-row"><h3>${T("{what} per day", { what: M[metric][0] })}</h3>${seg([["hours", T("Agent hours")], ["commits", T("Commits")]], metric, "metric")}</div>${chart(s.days)}</section>
      <section><h3>${T("Per category")}</h3><table class="ov-table">${head(["Category"], ["Agent hours", "wide"], ["Projects"], ["Sessions"], ["Commits"])}<tbody>${s.parts.map((p) => `<tr><td><b>${esc(catName(p.name))}</b></td><td class="wide"><div class="ov-bar"><i style="width:${p[win].hours / max * 78}%"></i><span>${hrs(p[win].hours)}</span></div></td><td>${num(p[win].projects)}</td><td>${num(p[win].sessions)}</td><td>${num(p[win].commits)}</td></tr>`).join("")}</tbody></table>${s.parts.length === 1 ? `<p class="ov-note">${T("Add your own categories, such as clients or internal work, in office.local.json.")}</p>` : ""}</section>
      <section><h3>${T("Per project")}</h3><p class="ov-note">${T("A name from the Codex app appears here by itself. If you renamed a project in Claude, type that name here: Claude does not keep it on your computer. Your hours belong to the folder, so the figures stay the same. Empty a name to go back to the automatic one.")}${s.parts.length > 1 ? " " + T("Wrong category? Pick another one here; your office remembers it.") : ""}</p><table class="ov-table">${head(["Project"], ["Category", "l"], ["Space", "l"], ["Agent hours"], ["Sessions"], ["Commits"])}<tbody>${s.projects.filter((p) => p[win].hours || p[win].commits).map((p) => `<tr><td>${data.masked ? `<b>${esc(p.name)}</b>` : nameField(p) + (p.folder && p.folder !== p.name ? `<small class="pj-folder">${T("folder: {name}", { name: p.folder })}</small>` : "")}</td><td><select data-project="${esc(p.id)}" aria-label="${T("Category of {name}", { name: p.name })}">${s.part_names.map((n) => `<option value="${esc(n)}"${n === p.part ? " selected" : ""}>${esc(catName(n))}</option>`).join("")}</select></td><td>${data.masked ? "" : spaceField(p)}</td><td>${hrs(p[win].hours)}</td><td>${num(p[win].sessions)}</td><td>${num(p[win].commits)}</td></tr>`).join("") || `<tr><td colspan="6">${T("Nothing in this period.")}</td></tr>`}</tbody></table></section>
      <p class="ov-note">${T("Agent hours: blocks of 5 minutes per agent in which the log shows activity. Three agents working in parallel for one hour count as three hours. Commits are your own commits on this computer. Cloud work counts while this office is running.")}</p>`;
    box.scrollTop = y;
  }
  const show = (on) => { open = on; root.classList.toggle("hidden", !on); if (on) { sig = ""; render(); root.querySelector(".ov-close").focus(); } };
  root.innerHTML = `<div class="ov-panel" role="dialog" aria-modal="true" aria-label="${T("Company overview")}"><header><div><b>${T("Company overview")}</b><span>${T("{company}, counted from real logs and commits", { company: UI.company })}${UI.sample ? " · " + T("sample data") : ""}</span></div><button class="icon-btn ov-close" aria-label="${T("Close")}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></header><div class="ov-body"></div><div class="ov-tip hidden"></div></div>`;
  const tip = root.querySelector(".ov-tip");
  root.addEventListener("click", (e) => {
    if (e.target === root || e.target.closest(".ov-close")) return show(false);
    const f = e.target.closest("[data-factor],[data-review]"), name = f?.dataset.review ? "review" : "factor";
    if (f) return void save("/api/option", { name, value: +f.dataset[name] }).then((st) => { if (st) { data = { ...data, stats: st }; sig = ""; render(); } });
    const b = e.target.closest("[data-win],[data-metric]");
    if (b) { if (b.dataset.win) win = b.dataset.win; else metric = b.dataset.metric; render(); }
  });
  const done = (st) => { if (st) data = { ...data, stats: st }; sig = ""; render(); };
  root.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset.name) e.target.blur(); });
  root.addEventListener("change", (e) => { const body = projectChange(e.target); if (body) { e.target.blur(); save("/api/project", body).then(done); } });
  root.addEventListener("change", (e) => { if (e.target.dataset.project) { const { project } = e.target.dataset, part = e.target.value; e.target.blur(); save("/api/category", { project, category: part }).then((st) => { if (st) { data = { ...data, stats: st }; sig = ""; render(); } }); } });
  const over = (e) => { const c = e.target.closest?.(".col"); tip.classList.toggle("hidden", !c); if (c) { tip.textContent = c.dataset.tip; const r = c.getBoundingClientRect(), p = tip.parentElement.getBoundingClientRect(); tip.style.left = Math.min(p.width - 130, Math.max(130, r.left - p.left + r.width / 2)) + "px"; tip.style.top = r.top - p.top - 34 + "px"; } };
  root.addEventListener("mouseover", over); root.addEventListener("focusin", over);
  return { show, isOpen: () => open, update(st) { data = st; render(); } };
}
