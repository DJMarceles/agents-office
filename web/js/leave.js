// Agents Office · On leave and on holiday: every project you have not touched for a while, in one place.
// Come back only opens the conversation; you give the instruction. The browser never sends a path, only an id.
import { t, tn, esc, LOCALE, TZ } from "./i18n.js";
import { awayLabel, matches } from "./list.js";

const PROV = { claude: "Claude", codex: "Codex" };
const how = (h) => h === "resume" ? t("Opens this conversation in the Terminal") : h === "codex" ? t("Opens this conversation in the Codex app") : h === "cloud" ? t("Opens the cloud session in your browser")
  : h === "new" ? t("The old conversation is gone. Prepares a new one in this folder, with the question where you left off") : "";
function silent(now, last) {
  const h = Math.max(1, Math.floor((now - last) / 3600)), d = Math.floor(h / 24);
  return d < 1 ? tn(h, "{n} hour quiet", "{n} hours quiet") : d < 14 ? tn(d, "{n} day quiet", "{n} days quiet") : d < 60 ? t("{n} weeks quiet", { n: Math.floor(d / 7) }) : t("{n} months quiet", { n: Math.floor(d / 30) });
}
const when = (s) => new Date(s * 1000).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
const who = (x) => x.cloud ? t("{app} in the cloud", { app: PROV[x.kind] }) : PROV[x.kind];
const whom = (r) => [...new Set((r.sessions || []).map(who))].join(", ");

export function createLeave(root, { call, shown, isMasked, changed = () => {} }) {
  let raw = null, open = false, find = "", busy = false, asked = 0;
  const more = new Set(), wide = new Set(), said = new Map();      // unfolded projects, unfolded groups, answer per row
  root.innerHTML = `<div class="ov-panel lv-panel" role="dialog" aria-modal="true" aria-label="${esc(t("On leave and on holiday"))}"><header><div><b>${esc(t("On leave and on holiday"))}</b><span class="lv-sub"></span></div><input class="lv-find" type="search" placeholder="${esc(t("Find a project"))}" aria-label="${esc(t("Find a project"))}" autocomplete="off" spellcheck="false"><button class="icon-btn ov-close" aria-label="${esc(t("Close"))}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></header><div class="ov-body"></div></div>`;
  const body = root.querySelector(".ov-body"), sub = root.querySelector(".lv-sub"), input = root.querySelector(".lv-find");

  const back = (id, h, link, text, session) => isMasked() ? `<button class="lv-btn main" disabled>${esc(text)}</button>`
    : h === "gone" ? ""
    : link ? `<a class="lv-btn main" href="${esc(link)}" target="_blank" rel="noopener noreferrer" title="${esc(how("cloud"))}">${esc(text)}</a>`
    : `<button class="lv-btn main" data-back="${esc(id)}"${session ? ` data-session="${esc(session)}"` : ""} title="${esc(how(h))}">${esc(text)}</button>`;
  const mark = (id, done) => isMasked() ? "" : `<button class="lv-btn" data-${done ? "undo" : "done"}="${esc(id)}">${esc(done ? t("Put back") : t("Finished"))}</button>`;

  function row(r, now, twin) {
    const s = r.sessions[0], names = whom(r);
    const tags = [r.stopped && t("stopped in the middle of the work"), r.dirty && tn(r.dirty, "{n} change not committed yet", "{n} changes not committed yet")].filter(Boolean).map((x) => `<em>${esc(x)}</em>`).join("")
      + (r.missing && r.how !== "cloud" ? `<em class="gone">${esc(t("project folder is gone, coming back is not possible"))}</em>` : !r.missing && r.how === "new" && !isMasked() ? `<em class="gone">${esc(t("old conversation is gone, starts again"))}</em>` : "");
    const list = more.has(r.id) ? `<ul>${r.sessions.map((x) => `<li><span>${esc([t("{who}, last on {date}", { who: who(x), date: when(x.last) }), x.stopped && t("stopped in the middle of the work"), x.gone && t("conversation is gone")].filter(Boolean).join(", "))}</span>${x.gone || x === s ? "" : back(r.id, x.how, x.link, t("Open"), x.id)}</li>`).join("")}${r.sessions_total > r.sessions.length ? `<li class="rest">${esc(tn(r.sessions_total - r.sessions.length, "and {n} older conversation", "and {n} older conversations"))}</li>` : ""}${isMasked() ? "" : `<li class="rest">${esc(r.path)}</li>`}</ul>` : "";
    const line = [silent(now, r.last), names, r.sessions_total && tn(r.sessions_total, "{n} conversation", "{n} conversations"), twin && r.path].filter(Boolean).join(" · ");
    return `<article class="lv-row"><button class="lv-name" data-more="${esc(r.id)}" aria-expanded="${more.has(r.id)}"><b>${esc(r.name)}</b><span>${esc(line)}</span></button>
      <div class="lv-tags">${tags}</div><div class="lv-acts">${back(r.id, r.how, r.link, t("Come back"))}${mark(r.id, r.status === "done")}</div>${list}<p role="status">${esc(said.get(r.id) || "")}</p></article>`;
  }
  const own = (l) => `<article class="lv-row"><div class="lv-name"><b>${esc(l.name)}</b><span>${esc(t("added by you on {date}", { date: when(l.last) }))}</span></div><div class="lv-tags"></div><div class="lv-acts">${back(l.id, "cloud", l.link, t("Open"))}${mark(l.id, l.status === "done")}</div></article>`;
  const group = (title, note, items, make) => !items.length ? "" : `<section><h3>${esc(title)} <i>${items.length}</i></h3>${note ? `<p class="ov-note">${esc(note)}</p>` : ""}${items.map(make).join("")}</section>`;
  const fold = (key, title, note, items, make) => !items.length ? "" : `<details data-fold="${key}"${wide.has(key) || find ? " open" : ""}><summary>${esc(title)} <i>${items.length}</i></summary><p class="ov-note">${esc(note)}</p>${items.map(make).join("")}</details>`;

  function render() {
    if (!open) return;
    const d = raw && shown(raw);
    if (!d) { body.innerHTML = `<p class="ov-load">${esc(busy ? t("Fetching the list…") : t("Fetching failed. Is the office still running?"))}</p>`; sub.textContent = ""; return; }
    const y = body.scrollTop, hit = (x) => !find || matches(find, x.name, whom(x), awayLabel(x.status)), R = d.rows.filter(hit), L = d.links.filter(hit);
    const of = (s) => R.filter((r) => r.status === s), names = d.rows.map((r) => r.name.toLowerCase()), item = (r) => row(r, d.now, names.filter((n) => n === r.name.toLowerCase()).length > 1), all = (s) => d.rows.filter((r) => r.status === s).length;
    sub.textContent = t("{leave} on leave, {holiday} on holiday, {here} in the office now", { leave: all("leave"), holiday: all("holiday"), here: d.present });
    const done = [...of("done").map((r) => [r, item]), ...L.filter((l) => l.status === "done").map((l) => [l, own])];
    const missing = [d.cloud_since ? t("Cloud sessions of Claude from before {date}, and from cloud environments that do not report to your relay", { date: when(d.cloud_since) }) : t("Cloud sessions of Claude: the cloud is not connected"),
      t("Cowork and ordinary chats"), t("Cloud tasks of Codex"), t("Bots that never reported")];
    body.innerHTML = (d.ready ? "" : `<p class="ov-load">${esc(t("The first count is still running. The list will be complete in a moment."))}</p>`)
      + group(t("Just finished"), t("Quiet for less than a day, but no longer visible in the office. Usually this is cloud work."), of("just"), item)
      + group(t("On leave"), t("Not touched for 1 to 7 days. Whatever was left lying around comes first."), of("leave"), item)
      + group(t("On holiday"), t("Not touched for 7 days or longer."), of("holiday"), item)
      + group(t("Added by you"), "", L.filter((l) => l.status === "own"), own)
      + (find && !R.length && !L.length ? `<p class="ov-load">${esc(t("No project found. Projects of the last 24 hours are in the office itself."))}</p>` : "")
      + fold("auto", t("Without an instruction from you"), t("You never typed anything here. Usually these are scripts and helper programs."), of("auto"), item)
      + fold("done", t("Finished"), t("You ticked these off yourself. If work comes in again, the project returns to the list above by itself. Nothing was deleted."), done, ([x, make]) => make(x))
      + (d.bots.length && !find ? `<section><h3>${esc(t("Bots"))}</h3>${d.bots.map((b) => `<p class="lv-bot">${esc(t("{name}: last report on {date}. You call this bot back in its own app.", { name: b.name, date: when(b.last) }))}</p>`).join("")}</section>` : "")
      + (find ? "" : `<section class="lv-gaps"><h3>${esc(t("What is not in this list"))}</h3><ul>${missing.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        ${isMasked() ? "" : `<form class="lv-add"><span>${esc(t("Want to see such a project here anyway? Add it with a link to claude.ai, chatgpt.com, grok.com or meta.ai."))}</span><input name="name" placeholder="${esc(t("Name"))}" maxlength="60" required aria-label="${esc(t("Name"))}"><input name="url" type="url" placeholder="https://" maxlength="400" required aria-label="${esc(t("Link"))}"><button class="lv-btn">${esc(t("Add"))}</button><p role="status">${esc(said.get("add") || "")}</p></form>`}</section>`);
    body.scrollTop = y;
  }
  async function load(change = {}) {
    busy = true; asked = Date.now();
    const d = await call("/api/leave", change);
    busy = false;
    if (d?.rows) raw = d; else if (!raw || !Object.keys(change).length) raw = null;
    render(); changed();
    return d;
  }
  // for the search field of the list with active agents: what is not in the office, fetched again at most once a minute
  const look = () => { if (!busy && Date.now() - asked > 60000) load(); };
  const ORDER = ["just", "leave", "holiday", "own", "done", "auto"];
  function away() {
    const d = raw && shown(raw);
    if (!d) return { state: busy ? "busy" : asked ? "failed" : "", rows: [] };
    return { state: d.ready ? "ok" : "counting", rows: [...d.rows.map((r) => ({ id: r.id, name: r.name, who: whom(r), status: r.status, quiet: silent(d.now, r.last), last: r.last })),
      ...d.links.map((l) => ({ id: l.id, name: l.name, who: "", status: l.status, quiet: "", last: l.last }))].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || b.last - a.last) };
  }
  const show = (on, text = "") => { open = on; root.classList.toggle("hidden", !on); if (on) { said.clear(); input.value = text; find = text.trim().toLowerCase(); render(); body.scrollTop = 0; load(); input.focus(); } else { find = input.value = ""; } };

  root.addEventListener("click", async (e) => {
    if (e.target === root || e.target.closest(".ov-close")) return show(false);
    const b = e.target.closest("[data-more],[data-back],[data-done],[data-undo]"); if (!b) return;
    const { more: m, back: id, session, done, undo } = b.dataset;
    if (m) { if (!more.delete(m)) more.add(m); render(); body.querySelector(`[data-more="${m}"]`)?.focus(); return; }
    if (isMasked()) return;
    if (id) {
      said.set(id, t("Opening…")); render();
      const d = await call("/api/open", session ? { back: id, session } : { back: id });
      said.set(id, d?.text || t("Opening failed. Is the office still running?")); render();
    } else { b.disabled = true; await load(done ? { done } : { undo }); }
  });
  root.addEventListener("toggle", (e) => { const k = e.target.dataset?.fold; if (k && !find) wide[e.target.open ? "add" : "delete"](k); }, true);
  root.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isMasked()) return;
    const f = new FormData(e.target), d = await load({ name: f.get("name"), url: f.get("url").trim() });
    said.set("add", d?.ok ? t("Added.") : t("That did not work. Use an https link to claude.ai, chatgpt.com, grok.com or meta.ai.")); render();
  });
  input.addEventListener("input", () => { find = input.value.trim().toLowerCase(); render(); });
  window.addEventListener("focus", () => { if (open && !root.querySelector(".lv-add input:not(:placeholder-shown)")) load(); });
  return { look, away, show, isOpen: () => open, render };
}
