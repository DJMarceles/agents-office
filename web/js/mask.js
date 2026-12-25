// Agents Office · Privacy mode: everything recognisable is replaced before it reaches the screen.
// Works with a list of fields that ARE allowed; every other text field becomes empty. A new field therefore never leaks by accident.
const KEEP = new Set(["mode", "generated_at", "kind", "role", "status", "activity", "place", "ts", "last_ts", "label", "test_result", "result", "day", "source", "provider", "state",
  "start", "end", "real_start", "real_end", "real_timestamp", "id", "agent_id", "session_uid", "room", "project_id", "recommended", "note", "how"]);
const PROV = { claude: "Claude", codex: "Codex" }, BOTS = new Set(["Muse", "Dots", "Grok Bot"]);
export const WORDS = { Project: "Project", Category: "Category", Bot: "Bot" };   // the page puts its own language in here
const seen = { Project: new Map(), Category: new Map(), Bot: new Map() };
function alias(sort, name) {
  if (!name) return name;
  const m = seen[sort];
  if (!m.has(name)) m.set(name, `${WORDS[sort]} ${m.size + 1}`);
  return m.get(name);
}
const part = (n) => n === "Other" ? n : alias("Category", n);
const owned = (kind, project) => [PROV[kind] || "Agent", alias("Project", project)].filter(Boolean).join(" · ");

export function mask(v, key = "", o = null, parent = "") {
  if (Array.isArray(v)) return v.map((x) => mask(x, key, o, parent));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mask(x, k, v, key)]));
  if (typeof v !== "string" || KEEP.has(key)) return v;
  if (key === "name") {
    if (parent === "parts") return part(v);
    if (o.kind === "bot") return BOTS.has(v) ? v : alias("Bot", v);
    return o.kind ? owned(o.kind, o.project_name) : alias("Project", v);
  }
  if (key === "part" || key === "part_names") return part(v);
  if (key === "agent_name") return owned(o.provider, o.project);
  if (key === "project_name") return alias("Project", v);
  if (key === "project") return /^p-[0-9a-f]+$/.test(v) ? v : alias("Project", v);
  if (key === "role_name") return o.kind === "bot" && o.place !== "cloud" ? "Bot" : v;
  return "";
}
