// Agents Office · Separate window with the list of agents. It requests no data itself: the office sends it
// exactly what may be shown there (so without names in privacy mode).
import { t, translatePage } from "./i18n.js";
import { listHtml } from "./list.js";

translatePage();
const ch = new BroadcastChannel("agents-office"), list = document.getElementById("list"), sub = document.getElementById("sub");
let heard = 0, html = "";
ch.onmessage = ({ data }) => {
  if (!data.list) return;
  heard = Date.now();
  const next = listHtml(data.list, data.selected);
  if (next !== html) { html = next; list.innerHTML = next; }
  sub.textContent = t("Click an agent and it lights up in the office.");
};
list.addEventListener("click", (e) => { const b = e.target.closest("[data-agent]"); if (b) ch.postMessage({ focus: b.dataset.agent }); });
const hello = () => { ch.postMessage({ hello: true }); if (Date.now() - heard > 8000) { sub.textContent = t("The office is not open. Open it in another window."); list.innerHTML = html = ""; } };
hello(); setInterval(hello, 3000);
