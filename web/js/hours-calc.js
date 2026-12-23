// Agents Office · Arithmetic for the hours overview. Everything in whole minutes and whole cents, so every sum adds up.
import { LOCALE, UI, t } from "./i18n.js";

const COMMA = new Intl.NumberFormat(LOCALE).format(1.5).includes(",");
export const clock = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
export const cents = (amount) => Math.round(amount * 100);
export const money = (c) => new Intl.NumberFormat(LOCALE, { style: "currency", currency: UI.currency }).format(c / 100);
// "1.250,50", "1,250.50" and "85" are all read correctly; nonsense or a negative amount becomes 0.
// With a single kind of separator, three digits after it means thousands, unless it is your own decimal sign.
export function parseRate(s, comma = COMMA) {
  s = String(s ?? "").replace(/[^\d.,-]/g, "");
  const both = s.includes(",") && s.includes("."), last = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
  if (both) s = s.slice(0, last).replace(/[.,]/g, "") + "." + s.slice(last + 1);
  else if (comma ? /^\d{1,3}(\.\d{3})+$/.test(s) : /^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/[.,]/g, "");
  else s = s.replace(",", ".");
  const n = /^\d+(\.\d*)?$/.test(s) ? Number(s) : 0;
  return Math.round(n * 100) / 100;
}
const cost = (min, rate) => Math.round(min * cents(rate) / 60);

/** vat: percentage, 0 = do not show it */
export function summary(projects, { rate = 0, own = false, ownRate = 0, vat = 0 }) {
  const lines = projects.map((p) => ({ id: p.id, name: p.name, minutes: p.minutes, own: p.own, amount: cost(p.minutes, rate) + (own ? cost(p.own, ownRate) : 0) }));
  const add = (k) => lines.reduce((s, l) => s + l[k], 0), amount = add("amount"), tax = Math.round(amount * vat / 100);
  return { lines, minutes: add("minutes"), own: add("own"), amount, vat: tax, total: amount + tax };
}

// Separators follow your language, the way Excel expects them; text that could start a formula becomes plain text.
export function csv(projects, rows, o, period, comma = COMMA) {
  const SEP = comma ? ";" : ",", dec = (n) => comma ? n.toFixed(2).replace(".", ",") : n.toFixed(2);
  const text = (s) => { s = String(s); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[";,\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const sum = summary(projects, o), pay = o.rate > 0 || o.own && o.ownRate > 0, name = new Map(projects.map((p) => [p.id, p.name]));
  const T = (s, v) => text(t(s, v)), guide = o.own ? [T("Guidance minutes"), T("Guidance hours")] : [];
  const out = [[T("Period"), period.from, period.to], [], [T("Project"), T("Agent minutes"), T("Agent hours"), ...guide, ...(pay ? [UI.vat ? T("Amount excl. VAT") : T("Amount")] : [])]];
  const line = (n, l) => [text(n), l.minutes, dec(l.minutes / 60), ...(o.own ? [l.own, dec(l.own / 60)] : []), ...(pay ? [dec(l.amount / 100)] : [])];
  for (const l of sum.lines) out.push(line(l.name, l));
  out.push(line(t("Total"), sum), []);
  if (pay) out.push([T("Rate per agent hour"), dec(o.rate)], ...(o.own ? [[T("Rate per hour of guidance"), dec(o.ownRate)]] : []), ...(o.vat ? [[T("VAT {n}%", { n: o.vat }), dec(sum.vat / 100)], [T("Total incl. VAT"), dec(sum.total / 100)]] : []), []);
  out.push([T("Date"), T("Project"), T("Agent minutes"), T("Agent hours"), ...guide]);
  for (const r of rows) if (r.minutes || o.own && r.own) out.push([r.day, text(name.get(r.id)), r.minutes, dec(r.minutes / 60), ...(o.own ? [r.own, dec(r.own / 60)] : [])]);
  return out.map((r) => r.join(SEP)).join("\r\n") + "\r\n";
}
