// Agents Office · Language, company name and formats. English text is the key; locales/<lang>.json holds the translations.
const FALLBACK = { lang: "en", locale: "en-GB", tz: "", currency: "EUR", vat: 0, company: "Agents Office", accent: "#0D9488", logo: false, sample: false, messages: {} };
export const UI = { ...FALLBACK, ...(typeof document === "undefined" ? {} : await fetch("/api/ui").then((r) => r.ok ? r.json() : {}).catch(() => ({}))) };
export const LOCALE = UI.locale, TZ = UI.tz || undefined;

export const t = (text, v) => { const s = UI.messages[text] || text; return v ? s.replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m) : s; };
export const tn = (n, one, many, v) => t(n === 1 ? one : many, { n, ...v });
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Fixed text in the HTML is English; this replaces it once, before the page fills up.
export function translatePage(root = document.documentElement) {
  document.documentElement.lang = UI.lang;
  if (UI.lang !== "en") {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const s = n.nodeValue.trim();
      if (s && UI.messages[s] && !["SCRIPT", "STYLE"].includes(n.parentElement.tagName)) n.nodeValue = n.nodeValue.replace(s, () => UI.messages[s]);
    }
    for (const a of ["title", "aria-label", "placeholder"]) for (const el of root.querySelectorAll(`[${a}]`)) el.setAttribute(a, t(el.getAttribute(a)));
  }
  for (const el of root.querySelectorAll("[data-company]")) el.textContent = UI.company;
}

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const shade = (c, k) => "#" + hex(c).map((v) => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k).toString(16).padStart(2, "0")).join("");
export const ACCENT = { base: UI.accent, dark: shade(UI.accent, -0.2), light: shade(UI.accent, 0.3), soft: shade(UI.accent, 0.55), pale: shade(UI.accent, 0.88), rgb: hex(UI.accent).join(",") };
if (typeof document !== "undefined") for (const [k, v] of Object.entries(ACCENT)) document.documentElement.style.setProperty(k === "base" ? "--accent" : `--accent-${k}`, v);
