// Agents Office · List of all agents: who works, who waits for you and who is on a break.
// Used in the panel inside the office and in the separate window (agents.html).
import { esc, t } from "./i18n.js";

const trunc = (s, n) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
// searching: every word must occur, in any order ("codex webshop")
export const matches = (find, ...texts) => { const s = texts.join(" ").toLowerCase(); return find.toLowerCase().split(/\s+/).every((w) => s.includes(w)); };
const DOING = { reading: "is reading", coding: "is editing", testing: "is testing", running: "is running", thinking: "is thinking", waiting: "is done and waits for you" };
const span = (s) => { s = Math.max(0, s); return s < 60 ? t("now") : s < 5400 ? t("{n} min", { n: Math.round(s / 60) }) : s < 129600 ? t("{n} h", { n: Math.round(s / 3600) }) : t("{n} d", { n: Math.round(s / 86400) }); };

// everyone on the list; the room light in the evening uses the same agents and the same status
export const listAgents = (st) => [...st.agents, ...(st.offstage || []).map((a) => ({ ...a, off: a.project })), ...st.bots];
// only what the list needs; this also goes to the separate window
export const listData = (st, places, away) => ({
  away: away && { state: away.state, rows: away.rows.filter((r) => !(st.board || []).some((b) => b.id === r.id)) },
  now: st.now, masked: !!st.masked, hidden: st.counts.hidden || 0,
  agents: listAgents(st).map((a) => ({ id: a.id, off: a.off, kind: a.kind, sub: a.sub, cloud: a.place === "cloud", status: a.status, activity: a.activity,
    title: a.kind === "bot" ? a.name : a.project_name || a.name, target: ["thinking", "waiting", "idle"].includes(a.activity) ? "" : a.target || "", since: a.open_since, last: a.last_t, spot: places[a.id] || "" })),
});

// while searching: also what is not in the office. Apart from the active agents, because nobody works on it now.
export const awayLabel = (s) => s === "just" ? t("just finished") : s === "leave" ? t("on leave") : s === "holiday" ? t("on holiday") : s === "own" ? t("added by you") : s === "done" ? t("finished") : t("without an instruction from you");
const MAX = 12;
export function awayHtml(d, find, any) {
  if (!find || !d.away) return "";
  const list = d.away.rows.filter((r) => matches(find, r.name, r.who, awayLabel(r.status))), { state } = d.away, more = list.length - MAX;
  const line = (text) => `<p class="ag-more" role="status">${esc(text)}</p>`;
  if (!list.length) return state === "busy" ? line(t("Searching leave and holiday…")) : state === "failed" ? line(t("Fetching leave and holiday failed.")) : state === "counting" ? line(t("Leave and holiday are still being counted."))
    : any ? "" : line(t("Nothing found, not on leave or on holiday either."));
  return `<section class="ag away"><h4><i class="dot"></i>${esc(t("On leave and on holiday"))}<span>${list.length}</span></h4>${list.slice(0, MAX).map((r) =>
    `<button class="ar idle" data-leave="${esc(r.name)}" title="${esc(t("Opens this project under On leave, where you can call it back"))}"><i class="dot"></i><span class="an"><b>${esc(trunc(r.name, 30))}</b><small>${[awayLabel(r.status), r.quiet, r.who].filter(Boolean).map(esc).join(" · ")}</small></span></button>`).join("")}${more > 0 ? `<button class="ar idle more" data-leave="${esc(find)}">${esc(t("See {n} more under On leave", { n: more }))}</button>` : ""}</section>`;
}

export function listHtml(d, selected, find = "") {
  const maker = (a) => a.kind === "bot" ? t("reports itself") : (a.kind === "claude" ? "Claude" : "Codex") + (a.sub ? " subagent" : "");
  const row = (a) => {
    const who = maker(a);
    const what = a.status === "idle" ? (a.spot ? `${who} ${a.spot}` : who) : `${who} ${a.kind === "bot" ? "· " : ""}${t(DOING[a.activity] || "is busy")}`;
    const time = span(d.now - (a.status === "active" ? a.since || a.last : a.last) || 0);
    return `<button class="ar ${a.status}${a.id === selected ? " sel" : ""}" data-agent="${esc(a.id)}"${a.off ? ` title="${esc(t("Room full: this agent is working, but has no figure in view"))}"` : ""} aria-pressed="${a.id === selected}"><i class="dot s-${a.status === "idle" ? "pause" : a.status}"></i><span class="an"><b>${esc(trunc(a.title, 30))}${a.cloud ? " ☁️" : ""}</b><small>${a.off ? esc(t("room full")) + " · " : ""}${esc(what)}${a.target ? ` <code>${esc(trunc(a.target, 26))}</code>` : ""}</small></span><time>${esc(time)}</time></button>`;
  };
  const found = find ? d.agents.filter((a) => matches(find, a.title, maker(a), a.cloud ? "cloud" : "")) : d.agents;
  const by = (s) => found.filter((a) => a.status === s).sort((a, b) => (b.last || 0) - (a.last || 0));
  const sec = (title, cls, list, empty) => find && !list.length ? "" : `<section class="ag ${cls}"><h4><i class="dot s-${cls}"></i>${title}<span>${list.length}</span></h4>${list.map(row).join("") || `<p>${esc(t(empty))}</p>`}</section>`;
  return sec(esc(t("At work")), "active", by("active"), "Nothing is running right now.") + sec(esc(t("Waiting for you")), "waiting", by("waiting"), "Nobody is waiting for you.")
    + sec(`${esc(t("On a break"))} <small>${esc(t("spot is decoration"))}</small>`, "pause", by("idle"), "Nobody is on a break.")
    + awayHtml(d, find, found.length)
    + (d.hidden ? `<p class="ag-more">${esc(t("Plus {n} older sessions from the past 24 hours, not in view.", { n: d.hidden }))}</p>` : "");
}
