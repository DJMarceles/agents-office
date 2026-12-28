// Pictures for the website, taken from the built demo: node site/shots.cjs http://localhost:8801 <out folder>
// Needs Playwright. The office floats on a transparent background, so the page can put its own sky behind it.
const { chromium } = require("playwright");
(async () => {
  const [, , base, out, only = "office,en,nl,hours"] = process.argv, want = only.split(",");   // without a graphics card run them one by one: shaders take half a minute
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const office = async () => {
    const c = await b.newContext({ viewport: { width: 1700, height: 1500 }, timezoneId: "Europe/Amsterdam" }), p = await c.newPage();
    await p.route("**/app.js", async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace("if (smooth.scale !== old)", "if (false)") }); });   // always the full resolution
    await p.goto(base + "/demo/index.html");
    await p.waitForFunction(() => window.__office?.office, null, { timeout: 60000 });
    await p.addStyleTag({ content: "html,body,.stage{background:transparent!important}.stage::before,.stage::after,.topbar,.labels,.leaders,.board,.floorbar,.legend,.camdock,.cam-presets,#loading,#sky,.clouds{display:none!important}.stage{top:0!important}" });
    await p.evaluate(() => { document.body.classList.remove("board-open"); dispatchEvent(new Event("resize")); });
    for (let i = 0; i < 5; i++) await p.evaluate(() => document.getElementById("office3d").dispatchEvent(new WheelEvent("wheel", { deltaY: 60, cancelable: true })));
    await p.waitForTimeout(35000);
    await p.screenshot({ path: out + "/office-cutout.png", omitBackground: true });
  };
  const hours = async (lang, tab) => {
    const c = await b.newContext({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: 1.25, timezoneId: "Europe/Amsterdam", locale: lang === "nl" ? "nl-NL" : "en-GB" }), p = await c.newPage();
    await p.goto(`${base}/demo/${lang === "nl" ? "nl/" : ""}hours.html`); await p.waitForTimeout(1500);
    const tabs = await p.$$(".tabs button"); if (tab === "costs") await tabs[1].click();
    await p.click(`.seg button:nth-child(3)`);
    await p.waitForTimeout(1200);
    await p.screenshot({ path: `${out}/${tab}-${lang}.jpg`, type: "jpeg", quality: 84 });
  };
  const poster = async (lang) => {
    const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, timezoneId: "Europe/Amsterdam" }), p = await c.newPage();
    await p.route("**/app.js", async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace("if (smooth.scale !== old)", "if (false)") }); });
    await p.goto(`${base}/demo/${lang === "nl" ? "nl/" : ""}index.html`); await p.waitForFunction(() => window.__office?.office, null, { timeout: 60000 }); await p.waitForTimeout(40000);
    await p.screenshot({ path: `${out}/office-${lang}.jpg`, type: "jpeg", quality: 84 });
  };
  const all = [...(want.includes("office") ? [office()] : []), ...["en", "nl"].filter((l) => want.includes(l)).map(poster),
    ...(want.includes("hours") ? ["en", "nl"].flatMap((l) => [hours(l, "client"), hours(l, "costs")]) : [])];
  await Promise.all(all);
  await b.close();
})();
