// Runs the real relay in Node for the tests (in production it runs on Bun).
import http from "node:http";
import { createRelay } from "../cloud/relay.ts";
const handle = createRelay(process.env.REPORT_TOKEN, process.env.READ_TOKEN, undefined, process.env.HOURS_DIR || "");
process.on("SIGTERM", () => { handle.save(); process.exit(0); });
http.createServer(async (q, r) => {
  const chunks = []; for await (const c of q) chunks.push(c);
  const res = await handle(new Request("http://x" + q.url, { method: q.method, headers: q.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
  r.writeHead(res.status, Object.fromEntries(res.headers)); r.end(await res.text());
}).listen(0, "127.0.0.1", function () { console.log(this.address().port); });
