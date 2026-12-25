// Developer help: starts the office with sample data and takes the pictures for the README. Not needed to run the app.
// Usage: node tools/screenshots.mjs [output folder] [language] [names, comma separated]      (needs Playwright with Chromium)
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const [out = "docs/images", lang = "en", only = ""] = process.argv.slice(2);
const want = (n) => !only || only.split(",").includes(n), port = 8890 + Math.floor(Math.random() * 100), base = `http://127.0.0.1:${port}`;
mkdirSync(out, { recursive: true });
const server = spawn("python3", [new URL("../server.py", import.meta.url).pathname, "--demo", "--port", port], { stdio: "inherit", env: { ...process.env, OFFICE_LANG: lang } });
let problems = 0;
const fail = (...a) => { problems++; console.log("PROBLEM", ...a); };
try {
  for (let i = 0; i < 60 && !(await fetch(base + "/api/state").then(async (r) => (await r.json()).stats?.total, () => 0)); i++) await new Promise((r) => setTimeout(r, 500));
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const open = async (path, scale = 2) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale });
    page.setDefaultTimeout(90000);
    page.on("pageerror", (e) => fail(e.message));
    page.on("console", (m) => m.type() === "error" && fail(m.text()));
    page.on("response", (r) => r.status() >= 400 && fail(r.status(), r.url()));
    await page.goto(base + path, { waitUntil: "domcontentloaded" });
    return page;
  };
  const shot = async (page, name) => { if (want(name)) { await page.screenshot({ path: `${out}/${name}.png` }); console.log(name); } };
  const settle = async (page, ms = 1200) => { await page.waitForFunction(() => !window.__office.busy); await page.waitForTimeout(ms); };

  const flat = async () => {
    if (!want("hours") && !want("costs")) return;
    const page = await open("/hours.html");
    await page.waitForSelector("#list input");
    await page.evaluate(() => [...document.querySelectorAll("#presets button")].at(2).click());
    await page.waitForTimeout(700);
    for (const i of [0, 1, 2]) { await page.locator("#list input").nth(i).check(); await page.waitForTimeout(400); }
    await page.fill("#rate", "40"); await page.fill("#client", "Harbour & Co");
    await page.waitForTimeout(500);
    await shot(page, "hours");
    if (want("costs")) {
      await page.click("[data-tab=costs]");
      await page.waitForSelector(".wide tfoot");
      await page.waitForTimeout(500);
      await shot(page, "costs");
    }
  };
  const office = async () => {
    if (["hours", "costs"].includes(only)) return;
    const page = await open("/?hour=14");
    await page.waitForFunction(() => window.__office?.office && window.__office.agents.size > 0);
    await page.waitForFunction(() => window.__office.office.floors.every((f) => Math.abs(f.cur.vis - 1) < 0.01));
    await settle(page, 2500);
    const canvas = await page.evaluate(() => window.__office.sampleCanvas());
    if (!(canvas.painted > 0.25 && canvas.colors >= 25)) fail("empty canvas", JSON.stringify(canvas));
    await shot(page, "office");
    if (want("scoreboard")) { await page.click("#scoreBtn"); await page.waitForTimeout(700); await shot(page, "scoreboard"); await page.keyboard.press("Escape"); }
    if (want("leave")) { await page.click("#leaveBtn"); await page.waitForSelector(".lv-row"); await page.waitForTimeout(1200); await shot(page, "leave"); await page.keyboard.press("Escape"); }
    if (want("departures")) {      // the board in the reception, seen from the front
      await page.click('[data-floor="0"]'); await settle(page, 2500);
      const css = await page.addStyleTag({ content: "#board, #floorBar, #legend, #camMode, #camPresets, header { visibility: hidden !important }" });
      await page.evaluate(async () => {
        const o = window.__office, { LEAVE_BOARD: B } = await import("/js/building.js"), y = o.office.floors[0].cur.y + 1.6, d = 5.2, a = B.ry - 0.25;
        o.held = setInterval(() => { o.controls.minDistance = 0; o.controls.target.set(B.x, y, B.z); o.camera.position.set(B.x + Math.sin(a) * d, y + 1, B.z + Math.cos(a) * d); }, 30);
      });
      await settle(page, 2000); await shot(page, "departures");
      await css.evaluate((e) => e.remove());
      await page.evaluate(() => clearInterval(window.__office.held)); await page.click('[data-floor="all"]'); await page.click("[data-preset=reset]"); await settle(page, 2500);
    }
    if (want("evidence")) {
      await page.evaluate(() => [...window.__office.agents.values()].find((a) => a.data.kind === "claude" && a.data.status === "active" && a.data.place === "local").pill.click());
      await settle(page); await shot(page, "evidence"); await page.keyboard.press("Escape");
    }
    if (want("privacy")) { await page.click("#maskBtn"); await page.click("[data-preset=reset]"); await settle(page, 2500); await shot(page, "privacy"); await page.click("#maskBtn"); }
    if (want("walk")) { await page.click("[data-cam=walk]"); await page.waitForFunction(() => window.__office.walk.ready); await page.waitForTimeout(1500); await shot(page, "walk"); await page.click("[data-cam=overview]"); await settle(page); }
    if (want("replay")) { await page.click("#btnReplay"); await page.waitForFunction(() => window.__office.replay.kind === "parallel" && window.__office.agents.size > 1); await settle(page, 5000); await shot(page, "replay"); }
  };
  await Promise.all([flat(), office()]);
  await browser.close();
} finally { server.kill("SIGTERM"); }
if (problems) process.exit(1);
