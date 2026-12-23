// Relay for cloud agents (runs on Bun, for example as a Railway Function). You host it yourself; there is no shared one.
// Keeps only the last status per agent, in memory, for at most 24 hours.
//   POST /v1/report  one report             key REPORT_TOKEN  (cloud environment: may only report)
//   POST /mcp/<bot>/<key>  connector for Muse, Dots and Grok Bot: one tool, only its own status
//   GET  /v1/status  all agents of 24 hours key READ_TOKEN    (the office: may only read)
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const FIELDS: Record<string, number> = { id: 80, source: 16, project: 60, event: 24, doing: 12, ref: 72 };
const EVENTS = new Set(["start", "thinking", "tool", "waiting", "done", "gone"]);
const MAX_BODY = 4096, MAX_AGENTS = 300, KEEP_S = 86400;

const BOTS = ["muse", "dots", "grok"];
const STATUS: Record<string, string> = { busy: "tool", waiting: "waiting", done: "done" };
const KIND: Record<string, string> = { reading: "reading", writing: "coding", testing: "testing", running: "running" };
const TOOL = {
  name: "report_status", title: "Report status to the office",
  description: "Tell your user's office whether you are working. Call this as soon as you start a task (busy), at least every 20 minutes while you are working (busy), "
    + "when you wait for an answer from your user (waiting) and when you are finished (done). Only send a short project name. Never include content, names of people or files.",
  inputSchema: { type: "object", additionalProperties: false, required: ["status"], properties: {
    status: { type: "string", enum: Object.keys(STATUS) }, kind: { type: "string", enum: Object.keys(KIND), description: "Kind of work" },
    project: { type: "string", maxLength: 40, description: "Short project name, at most three words" } } },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

type Agent = Record<string, string> & { t?: any; since?: any };

export function createRelay(reportToken: string, readToken: string, clock = () => Date.now() / 1000) {
  if ((reportToken || "").length < 24 || (readToken || "").length < 24) throw new Error("REPORT_TOKEN or READ_TOKEN is missing or too short");
  const agents = new Map<string, any>();
  const json = (code: number, body: unknown) => new Response(JSON.stringify(body), { status: code, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  const hash = (s: string) => createHash("sha256").update(s).digest();
  const allowed = (req: Request, token: string) => timingSafeEqual(hash(req.headers.get("authorization") || ""), hash("Bearer " + token));

  function put(raw: any): boolean {
    if (!raw || typeof raw !== "object") return false;
    const now = clock(), ev: Agent = {};
    for (const [k, n] of Object.entries(FIELDS)) ev[k] = String(raw[k] ?? "").replace(/[\x00-\x1f<>]/g, "").slice(0, n);
    if (!ev.id || !EVENTS.has(ev.event)) return false;
    if (ev.event === "gone") {
      agents.delete(ev.id);
      // the end of the main session ("id:") also removes subagents that stayed behind ("id:sub")
      if (ev.id.endsWith(":")) for (const k of agents.keys()) if (k.startsWith(ev.id)) agents.delete(k);
      return true;
    }
    const prev = agents.get(ev.id);
    const same = prev && prev.event === ev.event && prev.doing === ev.doing;
    agents.set(ev.id, { ...ev, t: now, since: same ? prev.since : now });
    for (const [k, v] of agents) if (now - v.t > KEEP_S) agents.delete(k);
    while (agents.size > MAX_AGENTS) agents.delete([...agents.values()].reduce((a, b) => (a.t <= b.t ? a : b)).id);
    return true;
  }

  // A small piece of MCP (streamable HTTP without sessions): just enough for one tool.
  function mcp(bot: string, m: any): any {
    const reply = (result: unknown) => ({ jsonrpc: "2.0", id: m.id, result });
    if (m.method === "initialize") return reply({ protocolVersion: String(m.params?.protocolVersion || "2025-06-18"), capabilities: { tools: {} }, serverInfo: { name: "agents-office", version: "1.0.0" }, instructions: TOOL.description });
    if (m.method === "ping") return reply({});
    if (m.method === "tools/list") return reply({ tools: [TOOL] });
    if (m.method === "tools/call" && m.params?.name === TOOL.name) {
      const a = m.params.arguments || {}, event = Object.hasOwn(STATUS, a.status) ? STATUS[a.status] : "";
      const ok = put({ id: `${bot}:`, source: bot, project: String(a.project ?? "").slice(0, 40), event, doing: event === "tool" && Object.hasOwn(KIND, a.kind) ? KIND[a.kind] : "" });
      return reply({ content: [{ type: "text", text: ok ? "Reported." : "Unknown status. Choose busy, waiting or done." }], isError: !ok });
    }
    return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "unknown" } };
  }

  return async function handle(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (req.method === "GET" && path === "/health") return json(200, { ok: true });
    if (req.method === "GET" && path === "/v1/status") {
      if (!allowed(req, readToken)) return json(401, { error: "no access" });
      return json(200, { now: clock(), agents: [...agents.values()].sort((a, b) => b.t - a.t) });
    }
    if (req.method === "POST" && path === "/v1/report") {
      if (!allowed(req, reportToken)) return json(401, { error: "no access" });
      if (!(Number(req.headers.get("content-length")) <= MAX_BODY)) return json(413, { error: "too large" });
      const text = await req.text();
      let ok = false;
      try { ok = text.length <= MAX_BODY && put(JSON.parse(text)); } catch { /* not valid JSON */ }
      return json(ok ? 200 : 400, { ok });
    }
    const [, root, bot, key, rest] = path.split("/");
    if (root === "mcp" && BOTS.includes(bot) && rest === undefined) {
      const want = createHmac("sha256", readToken).update("bot:" + bot).digest("hex").slice(0, 40);
      if (!timingSafeEqual(hash(key || ""), hash(want))) return json(404, { error: "unknown" });
      if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
      const text = await req.text();
      if (text.length > MAX_BODY) return json(413, { error: "too large" });
      let m: any;
      try { m = JSON.parse(text); } catch { m = null; }
      if (!m || typeof m !== "object" || Array.isArray(m) || typeof m.method !== "string") return json(400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid request" } });
      return m.id === undefined ? new Response(null, { status: 202 }) : json(200, mcp(bot, m));
    }
    return json(404, { error: "unknown" });
  };
}

const bun = (globalThis as any).Bun;
if (bun) bun.serve({ port: Number(bun.env.PORT || 3000), maxRequestBodySize: 16384, fetch: createRelay(bun.env.REPORT_TOKEN, bun.env.READ_TOKEN) });
