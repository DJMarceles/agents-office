// Agents Office · Separate window with the list of agents. It requests no data itself: the office sends it
// exactly what may be shown there (so without names in privacy mode).
import { t, translatePage } from "./i18n.js";
import { listHtml } from "./list.js";

translatePage();
const ch = new BroadcastChannel("agents-office"), list = document.getElementById("list"), sub = document.getElementById("sub"), find = document.getElementById("find");
let heard = 0, html = "", last = null;
const draw = () => { const next = listHtml(last.list, last.selected, find.value.trim()); if (next !== html) { html = next; list.innerHTML = next; } };
ch.onmessage = ({ data }) => {
  if (!data.list) return;
  heard = Date.now();
  if (data.list.masked && !last?.list.masked) find.value = "";      // a real project name must not stay behind in privacy mode
  last = data; draw();
  sub.textContent = t("Click an agent and it lights up in the office.");
};
find.addEventListener("input", () => { if (find.value.trim()) ch.postMessage({ look: true }); if (last) draw(); list.scrollTop = 0; });
list.addEventListener("click", (e) => {
  const b = e.target.closest("[data-agent]"), gone = e.target.closest("[data-leave]");
  if (b) ch.postMessage({ focus: b.dataset.agent });
  if (gone) { ch.postMessage({ leave: gone.dataset.leave }); sub.textContent = t("Opened under On leave, in the window of the office."); }
});
const hello = () => { ch.postMessage({ hello: true }); if (Date.now() - heard > 8000) { sub.textContent = t("The office is not open. Open it in another window."); list.innerHTML = html = ""; last = null; } };
hello(); setInterval(hello, 3000);
