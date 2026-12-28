// Copy buttons, and the demo inside the page. Without JavaScript every button is still a normal link.
for (const b of document.querySelectorAll("[data-copy]")) {
  const label = b.textContent;
  b.addEventListener("click", async () => {
    const text = document.getElementById(b.dataset.copy);
    try { await navigator.clipboard.writeText(text.textContent); b.textContent = b.dataset.done; setTimeout(() => { b.textContent = label; }, 2500); }
    catch { getSelection().selectAllChildren(text); }   // not allowed to copy: select it, so Cmd+C works
  });
}
// The office needs room and catches the scroll wheel, so it only starts in the page after a click, and on a phone it opens on its own.
const start = document.getElementById("start");
start.addEventListener("click", (e) => {
  if (innerWidth < 900 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  const f = document.createElement("iframe");
  f.src = start.href; f.title = start.dataset.title; f.allow = "fullscreen";
  document.getElementById("screen").replaceChildren(f);
  f.focus();
});
