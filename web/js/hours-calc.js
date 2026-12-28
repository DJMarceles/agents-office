// Agents Office · Arithmetic for the hours overview. Everything in whole minutes and whole cents, so every sum adds up.
import { LOCALE, UI, t, tn } from "./i18n.js";

const COMMA = new Intl.NumberFormat(LOCALE).format(1.5).includes(",");
export const clock = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
// Days on which work was measured, with the words for it. Cloud work has no days here: the words say so, and without measured days there is nothing to show.
export function workdays(rows, cloud) {
  const n = new Set(rows.filter((r) => r.minutes).map((r) => r.day)).size;
  if (cloud) return n ? [n, t(n === 1 ? "day with measured work" : "days with measured work")] : null;
  return [n, t(n === 1 ? "day with work" : "days with work")];
}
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
// Empty = null, nonsense = NaN. A token price such as 1.250 or 1,250 is never read as thousands; an amount of money can be.
export function readNumber(s, amount, comma = COMMA) {
  s = String(s ?? "").trim();
  if (!s) return null;
  s = s.replace(/[\p{Sc}\s]|^[A-Z]{3}|[A-Z]{3}$/gu, "");
  const both = s.includes(",") && s.includes("."), last = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
  if (both) s = s.slice(0, last).replace(/[.,]/g, "") + "." + s.slice(last + 1);
  else if (amount && (comma ? /^\d{1,3}(\.\d{3})+$/.test(s) : /^\d{1,3}(,\d{3})+$/.test(s))) s = s.replace(/[.,]/g, "");
  else s = s.replace(",", ".");
  return /^(\d+(\.\d*)?|\.\d+)$/.test(s) ? Number(s) : NaN;
}
const cost = (min, rate) => Math.round(min * cents(rate) / 60);

/** vat: percentage, 0 = do not show it */
export function summary(projects, { rate = 0, own = false, ownRate = 0, vat = 0, cloud = false }) {
  const lines = projects.map((p) => ({ id: p.id, name: p.name, minutes: p.minutes, own: p.own, amount: cost(p.minutes, rate) + (own ? cost(p.own, ownRate) : 0) }));
  const add = (k) => lines.reduce((s, l) => s + l[k], 0), amount = add("amount");
  // reported cloud work: always a line of its own, never in the measured hours
  const clouds = (cloud ? projects : []).filter((p) => p.cloud).map((p) => ({ id: p.id, name: p.name, minutes: p.cloud, amount: cost(p.cloud, rate) }));
  const cloudMinutes = clouds.reduce((s, l) => s + l.minutes, 0), cloudAmount = clouds.reduce((s, l) => s + l.amount, 0);
  const net = amount + cloudAmount, tax = Math.round(net * vat / 100);
  return { lines, minutes: add("minutes"), own: add("own"), amount, clouds, cloudMinutes, cloudAmount, net, vat: tax, total: net + tax };
}

const format = (comma) => ({ SEP: comma ? ";" : ",", dec: (n) => comma ? n.toFixed(2).replace(".", ",") : n.toFixed(2),
  text: (s) => { s = String(s); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[";,\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; } });

// Separators follow your language, the way Excel expects them; text that could start a formula becomes plain text.
export function csv(projects, rows, o, period, comma = COMMA) {
  const { SEP, dec, text } = format(comma);
  const sum = summary(projects, o), pay = o.rate > 0 || o.own && o.ownRate > 0, name = new Map(projects.map((p) => [p.id, p.name]));
  const T = (s, v) => text(t(s, v)), guide = o.own ? [T("Guidance minutes"), T("Guidance hours")] : [], price = pay ? [UI.vat ? T("Amount excl. VAT") : T("Amount")] : [];
  const out = [[T("Period"), period.from, period.to], [], [T("Project"), T("Agent minutes"), T("Agent hours"), ...guide, ...price]];
  const line = (n, l) => [text(n), l.minutes, dec(l.minutes / 60), ...(o.own ? [l.own, dec(l.own / 60)] : []), ...(pay ? [dec(l.amount / 100)] : [])];
  for (const l of sum.lines) out.push(line(l.name, l));
  out.push(line(sum.clouds.length ? t("Total measured") : t("Total"), sum), []);
  if (sum.clouds.length) {
    out.push([T("Cloud work (reported by the cloud, not measured)"), T("Agent minutes"), T("Agent hours"), ...price]);
    for (const l of [...sum.clouds, { name: t("Total cloud work"), minutes: sum.cloudMinutes, amount: sum.cloudAmount }]) out.push([text(l.name), l.minutes, dec(l.minutes / 60), ...(pay ? [dec(l.amount / 100)] : [])]);
    if (pay) out.push([UI.vat ? T("Together excl. VAT") : T("Together"), "", "", dec(sum.net / 100)]);
    out.push([]);
  }
  if (pay) out.push([T("Rate per agent hour"), dec(o.rate)], ...(o.own ? [[T("Rate per hour of guidance"), dec(o.ownRate)]] : []), ...(o.vat ? [[T("VAT {n}%", { n: o.vat }), dec(sum.vat / 100)], [T("Total incl. VAT"), dec(sum.total / 100)]] : []), []);
  out.push([T("Date"), T("Project"), T("Agent minutes"), T("Agent hours"), ...guide]);
  for (const r of rows) if (r.minutes || o.own && r.own) out.push([r.day, text(name.get(r.id)), r.minutes, dec(r.minutes / 60), ...(o.own ? [r.own, dec(r.own / 60)] : [])]);
  return out.map((r) => r.join(SEP)).join("\r\n") + "\r\n";
}

// ---- Costs and profit: only for your own tab, never in the document or the CSV for a client
const SUM = ["n", "in", "out", "read", "write", "unknown", "api", "paid"];
export function costSummary(projects, { rate = 0, own = false, ownRate = 0, ownCost = 0, margin = 0, model = "" }, others = []) {
  const shown = (p) => (model ? p.models.filter((m) => m.model === model) : p.models), sum = (ms) => Object.fromEntries(SUM.map((k) => [k, ms.reduce((s, m) => s + m[k], 0)]));
  const finish = (l, whole = false) => {
    l.tokens = l.in + l.out + l.read + l.write;
    // hours on days without any token count have unknown costs; a few minutes around midnight do not matter
    if (!whole && l.untracked * 20 <= l.minutes) l.untracked = 0;                    // per project only: a whole project without tokens always counts
    l.incomplete = l.unknown > 0 || l.untracked > 0;
    l.none = l.incomplete && !l.api;                                                 // nothing known: never show that as zero
    const counted = Math.round(l.minutes - l.untracked - l.blind);                   // time without a known price does not make the others cheaper
    l.perHour = counted > 0 && !l.none ? l.api * 60 / counted : null;                // cents per agent hour
    l.floor = l.perHour === null ? null : Math.ceil(l.perHour / (1 - margin / 100) - 1e-9);
    l.marginApi = l.revenue - l.api - l.guide; l.profit = l.revenue - l.paid - l.guide;
    return l;
  };
  const lines = projects.map((p) => {
    const ms = shown(p);
    const l = { id: p.id, name: p.name, minutes: model ? Math.round(ms.reduce((s, m) => s + m.minutes, 0)) : p.minutes, untracked: model ? 0 : p.untracked || 0 };
    Object.assign(l, sum(ms));
    l.blind = ms.reduce((s, m) => s + (m.unknown ? m.minutes * m.unknown / (m.in + m.out + m.read + m.write) : 0), 0);
    l.api = cents(l.api);
    const mine = own && !model;                                                      // guidance cannot be assigned to one model
    l.guide = mine ? cost(p.own, ownCost) : 0;
    l.revenue = cost(l.minutes, rate) + (mine ? cost(p.own, ownRate) : 0);
    return l;
  }).filter((l) => !model || l.n);
  // usage that is not ticked or has no hours: never part of the hours or profit of a project, but you do pay for it
  const rest = others.map((g) => ({ kind: g.kind, name: g.name, count: g.count, unpaid: g.unpaid, ...sum(shown(g)) })).filter((l) => l.n);
  for (const l of rest) { l.api = cents(l.api); l.tokens = l.in + l.out + l.read + l.write; l.incomplete = l.unknown > 0; l.none = l.incomplete && !l.api; }
  spread([...lines, ...rest]);
  lines.forEach((l) => finish(l));
  const total = {};
  for (const k of ["minutes", "untracked", "blind", "guide", "revenue", ...SUM]) total[k] = lines.reduce((s, l) => s + l[k], 0);
  finish(total, true);
  const all = { unpaid: rest.some((l) => l.unpaid) };
  for (const k of ["tokens", ...SUM]) all[k] = [total, ...rest].reduce((s, l) => s + l[k], 0);
  all.incomplete = all.unknown > 0 || total.untracked > 0; all.none = all.incomplete && !all.api;
  // profit over everything is only known when no project is left out: the revenue of those projects is unknown
  all.profit = others.some((g) => g.kind === "other") || total.untracked ? null : total.revenue - total.guide - all.paid;
  return { lines, total, rest, all, models: modelTotals(projects, model) };
}

// Amounts paid in whole cents, rounded so that the lines together are exactly the amount of the month.
function spread(lines) {
  let left = cents(lines.reduce((s, l) => s + l.paid, 0));
  const parts = lines.map((l) => ({ l, exact: l.paid * 100 }));
  for (const p of parts) left -= p.l.paid = Math.floor(p.exact + 1e-6);
  for (const { l } of parts.sort((a, b) => b.exact - b.l.paid - (a.exact - a.l.paid)).slice(0, Math.max(0, left))) l.paid++;
}
export const restName = (l) => (l.kind === "other" ? tn(l.count, "{n} project, not ticked", "{n} projects, not ticked") : l.kind === "helper" ? t("{name} (helper program)", { name: l.name }) : l.name);

export function modelTotals(projects, model = "") {
  const by = new Map();
  for (const p of projects) for (const m of p.models) {
    if (model && m.model !== model) continue;
    const sum = by.get(m.model) || by.set(m.model, { model: m.model, minutes: 0, ...Object.fromEntries(SUM.map((k) => [k, 0])) }).get(m.model);
    sum.minutes += m.minutes;
    for (const k of SUM) sum[k] += m[k];
  }
  return [...by.values()].map((s) => ({ ...s, tokens: s.in + s.out + s.read + s.write })).sort((a, b) => b.api - a.api || b.tokens - a.tokens);
}
/** Are tokens missing in this period: before the usage book began, while the office was off, or on days with hours? */
export const tokensMissing = (costs) => costs.gaps.length > 0 || Object.values(costs.since).some((d) => costs.from < d) || costSummary(costs.projects, {}).total.untracked > 0;
export const share = (part, whole) => (whole ? Math.round(part / whole * 100) : null);
export const tokens = (n) => new Intl.NumberFormat(LOCALE, { notation: "compact", maximumFractionDigits: n >= 1e6 ? 1 : 0 }).format(n);

export function costCsv(projects, o, period, paidKnown, comma = COMMA) {
  const { SEP, dec, text } = format(comma), T = (s, v) => text(t(s, v));
  const sum = costSummary(projects, o, period.rest), amount = (c) => dec(c / 100), unknown = T("unknown");
  const part = (l, c) => (l.incomplete ? text(`${amount(c)} (${t("incomplete")})`) : amount(c)), value = (l) => (l.none ? unknown : part(l, l.api));
  const pay = o.rate > 0 || o.own && o.ownRate > 0;
  const lost = (l) => l.untracked > 0, heads = [T("Input tokens"), T("Output tokens"), T("Cache read"), T("Cache write")];
  const out = [[T("INTERNAL, not for the client")], [T("Period"), period.from, period.to], [T("Currency"), UI.currency], ...(o.model ? [[T("Model"), text(o.model)]] : []), [],
    [T("Project"), T("Agent minutes"), T("Agent hours"), ...heads, T("Tokens without a price"), T("API value"), T("API value per agent hour"), T("Minimum rate"), T("Revenue"), T("Margin on API value"), T("Actually paid"), T("Profit")]];
  for (const l of [...sum.lines, { ...sum.total, name: t("Total") }]) out.push([text(l.name), l.minutes, dec(l.minutes / 60), l.in, l.out, l.read, l.write, l.unknown, value(l), l.perHour === null ? "" : part(l, l.perHour), l.floor === null ? "" : part(l, l.floor),
    pay ? amount(l.revenue) : "", pay && !l.none ? part(l, l.marginApi) : "", paidKnown && !lost(l) ? amount(l.paid) : "", paidKnown && !lost(l) && pay ? amount(l.profit) : ""]);
  if (sum.rest.length) for (const l of [...sum.rest, sum.all]) {
    const whole = l === sum.all, sure = !l.unpaid && (!whole || paidKnown);
    out.push([whole ? T("Everything together") : text(restName(l)), "", whole ? "" : T(l.kind === "other" ? "not included" : "no measured hours"), l.in, l.out, l.read, l.write, l.unknown, value(l), "", "", "", "", sure ? amount(l.paid) : "", whole && sure && pay && l.profit !== null ? amount(l.profit) : ""]);
  }
  out.push([], [T("Project"), T("Model"), T("Agent hours (estimated)"), T("Answers"), ...heads, T("API value"), T("Actually paid")]);
  for (const p of projects) for (const m of p.models) if (!o.model || m.model === o.model) out.push([text(p.name), text(m.model), dec(m.minutes / 60), m.n, m.in, m.out, m.read, m.write, m.unknown ? unknown : dec(m.api), paidKnown ? dec(m.paid) : ""]);
  return out.map((r) => r.join(SEP)).join("\r\n") + "\r\n";
}
