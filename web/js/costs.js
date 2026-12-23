// Agents Office · The "Costs and profit" tab: only for yourself. Draws the result and saves your own prices and the amounts you paid.
import { LOCALE, UI, esc, t } from "./i18n.js";
import { cents, clock, costSummary, money, readNumber, restName, share, tokens } from "./hours-calc.js";

const T = (s, v) => esc(t(s, v)), CUR = UI.currency;
const month = (m) => new Date(m + "-15T12:00:00").toLocaleDateString(LOCALE, { month: "long", year: "numeric" });
const day = (d) => new Date(d + "T12:00:00").toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: "numeric" });
const num = (v) => (v === null || v === undefined ? "" : new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 6, useGrouping: false }).format(v));
const SRC = { claude: "Claude", codex: "OpenAI (Codex)" }, FIELDS = ["input", "output", "read", "write5", "write60"];
const names = (a) => new Intl.ListFormat(LOCALE).format(a);
const open = new Set(), typed = new Map();   // what you typed but did not save yet survives a redraw

function months(from, to) {
  const out = [];
  for (let [y, m] = from.split("-").map(Number); ; m === 12 ? (y++, m = 1) : m++) { const k = `${y}-${String(m).padStart(2, "0")}`; if (k > to.slice(0, 7)) return out.reverse(); out.push(k); }
}

export function costPage(el, { costs, prices, o, problem, save }) {
  if (problem) { el.innerHTML = `<p class="empty">${esc(problem)}</p>`; return; }
  if (!costs || !costs.projects.length) { el.innerHTML = `<p class="empty">${T("Tick one or more projects on the left to see the costs.")}</p>`; return; }
  const { lines, total, models, rest, all } = costSummary(costs.projects, o, costs.rest), pay = o.rate > 0 || o.own && o.ownRate > 0, paid = !costs.unpaid.length;
  const amount = (c) => `<span class="${c < 0 ? "neg" : ""}">${money(c)}</span>`, pct = (a, b) => (share(a, b) === null ? "" : `<small>${share(a, b)}%</small>`);
  const api = (l) => (l.none ?? (l.unknown && !l.api) ? `<span class="dim">${T("unknown")}</span>` : l.unknown || l.untracked ? `${money(l.api)}<small>${T("incomplete")}</small>` : money(l.api));
  const priced = (v) => (v === null ? "" : money(v)), known = (l) => paid && !l.untracked;
  const row = (l, name = l.name) => `<td>${esc(name)}</td><td>${clock(l.minutes)}</td><td>${tokens(l.tokens)}</td><td>${api(l)}</td><td>${priced(l.perHour)}</td><td>${priced(l.floor)}</td>`
    + (pay ? `<td>${money(l.revenue)}</td><td>${l.none ? "" : amount(l.marginApi) + (l.incomplete ? `<small>${T("at most")}</small>` : pct(l.marginApi, l.revenue))}</td>` : "") + `<td>${known(l) ? money(l.paid) : `<span class="dim">${T(paid ? "unknown" : "not filled in")}</span>`}</td>` + (pay ? `<td>${known(l) ? amount(l.profit) + pct(l.profit, l.revenue) : ""}</td>` : "");
  const HOURS = { other: "not included", helper: "none", untimed: "not measured" }, whole = paid && !all.unpaid;
  const extra = !rest.length ? "" : [...rest, all].map((l) => { const sum = l === all;
    return `<tr class="${sum ? "all" : "rest"}"><td>${sum ? T("Everything together") : esc(restName(l))}</td><td>${sum ? "" : `<span class="dim">${T(HOURS[l.kind])}</span>`}</td><td>${tokens(l.tokens)}</td><td>${api(l)}</td><td></td><td></td>${pay ? "<td></td><td></td>" : ""}`
      + `<td>${(sum ? whole : !l.unpaid) ? money(l.paid) : `<span class="dim">${T("not filled in")}</span>`}</td>${pay ? `<td>${sum && whole && l.profit !== null ? amount(l.profit) : ""}</td>` : ""}</tr>`; }).join("");
  const helpers = rest.filter((l) => l.kind === "helper"), loose = rest.filter((l) => l.kind === "untimed"), why = [];
  if (rest.length) why.push(T("Everything together is what you paid for all recorded usage in this period. With whole months it is exactly the amount of those months.") + (pay && whole && all.profit !== null ? " " + T("The profit there is after everything that has no hours.") : ""));
  if (helpers.length) why.push(T("A helper program ({list}) runs in the background of your sessions. It uses tokens of your subscription but does not work on a project, so it gets no hours on purpose.", { list: names(helpers.map((l) => l.name)) }));
  if (loose.length) why.push(T("For {list} there are tokens but no measured hours. How long that took is unknown and is not estimated.", { list: names(loose.map((l) => l.name)) }));
  const unknown = models.filter((m) => m.unknown), missing = costs.no_rate || costs.closed || total.incomplete, notes = [];
  if (costs.closed) notes.push(T("The usage book cannot be read right now, so the tokens and costs are unknown. The office tries again every minute; then refresh this page."));
  if (costs.no_rate) notes.push(T("Token prices are in dollars and the office does not know a rate for {cur}. Fill in the exchange rate below; until then the costs are unknown.", { cur: CUR }));
  else if (unknown.length) notes.push(T("Incomplete: no price is known for {n}% of the tokens ({models}). The real costs are therefore higher; the amounts per hour are based on the hours with a price. Fill in the price below.", { n: share(total.unknown, total.tokens) || "<1", models: names(unknown.map((m) => m.model)) }));
  const late = Object.entries(costs.since).filter(([, d]) => costs.from < d).map(([s, d]) => t("{source} from {date}", { source: SRC[s] || s, date: day(d) }));
  if (total.untracked) notes.push(T("No tokens were recorded for {n} of the agent hours. Their costs are unknown; the amounts per hour are based on the other hours.", { n: clock(total.untracked) }));
  if (late.length) notes.push(T("Tokens are completely known for {list}.", { list: names(late) }));
  if (costs.undivided.length) notes.push(T("Paid but without recorded usage, so not included in these figures: {list}.", { list: names(costs.undivided.map(([m, s, a]) => `${SRC[s]} ${month(m)} ${money(cents(a))}`)) }));
  if (costs.gaps.length) notes.push(T("The office was off for more than four weeks in this period. Some usage may be missing."));
  if (costs.fast_unknown.length) notes.push(T("Fast mode without a known rate, counted at the ordinary rate: {models}.", { models: names(costs.fast_unknown) }));
  if (costs.rate_guessed.length) notes.push(T("For {months} the nearest known exchange rate was used.", { months: names(costs.rate_guessed.map(month)) }));
  if (costs.old_prices) notes.push(T("The supplied price list was checked on {date}. Check whether prices have changed since then.", { date: day(prices?.checked || costs.to) }));
  if (prices?.other_currency) notes.push(T("Your currency has changed. Amounts you paid and exchange rates have to be filled in again; the old ones are kept in the hours folder."));
  if (prices?.broken) notes.push(T("The file with your own prices was damaged. It was put aside in the hours folder; fill them in again."));
  if (paid && costs.running) notes.push(T("This month is still running: the amount paid is divided over the usage so far and goes down per project as you do more."));
  const v = { margin: num(o.margin), floor: money(total.floor), rate: money(cents(o.rate)) };
  const verdict = total.floor === null || costs.no_rate ? "" : !o.rate ? `<div class="box">${T("Fill in your rate per agent hour on the left to see margin and profit.")}</div>`
    : missing ? `<div class="box ${cents(o.rate) < total.floor ? "bad" : "note"}"><b>${T(cents(o.rate) < total.floor ? "Your rate seems too low, but data is missing." : "It is not possible to say yet whether your rate is high enough: data is missing.")}</b> ${T("Calculated over the hours that are complete, a margin of {margin}% takes {floor} per agent hour. You charge {rate}.", v)}</div>`
    : cents(o.rate) < total.floor ? `<div class="box bad"><b>${T("Your rate is too low.")}</b> ${T("For a margin of {margin}% you need at least {floor} per agent hour. You charge {rate}.", v)}</div>`
    : `<div class="box good"><b>${T("Your rate covers the tokens.")}</b> ${T("For a margin of {margin}% the minimum is {floor} per agent hour. You charge {rate}.", v)}</div>`;
  const th = (a) => `<thead><tr>${a.map((h) => `<th>${h}</th>`).join("")}</tr></thead>`;
  const own = prices?.own || { prices: [], months: {} };
  const inherit = (m, s) => { const k = Object.keys(own.months).filter((x) => x < m && own.months[x][s] !== undefined).sort().at(-1); return k ? num(own.months[k][s]) : ""; };
  const used = new Set(models.map((m) => m.model)), list = (prices?.prices || []).filter((p) => used.has(p.model) || p.own);
  const labels = [T("Input"), T("Output"), T("Cache read"), T("Cache write, 5 minutes"), T("Cache write, 1 hour")], fx = CUR !== "USD";

  el.innerHTML = `
    <header><div><span class="badge">${T("For your eyes only")}</span><h1>${T("Costs and profit")}</h1><p>${T("{a} up to and including {b}", { a: day(costs.from), b: day(costs.to) })}${o.model ? `, ${T("only {model}", { model: o.model })}` : ""}. ${T("Everything excluding VAT.")}</p></div></header>
    <div class="sum"><div><b>${clock(total.minutes)}</b><span>${T(o.model ? "agent hours (estimated)" : "agent hours")}</span></div><div><b>${total.none ? T("unknown") : money(total.api)}</b><span>${T("API value of the tokens")}</span></div>
      ${total.perHour !== null ? `<div><b>${money(total.perHour)}</b><span>${T("API value per agent hour")}</span></div><div><b>${money(total.floor)}</b><span>${T("minimum rate at a margin of {n}%", { n: num(o.margin) })}</span></div>` : ""}
      ${pay && known(total) ? `<div><b>${amount(total.profit)}</b><span>${T("profit")}</span></div>` : pay && !total.none ? `<div><b>${amount(total.marginApi)}</b><span>${T(total.incomplete ? "margin based on API value, at most" : "margin based on API value")}</span></div>` : ""}</div>
    ${verdict}${notes.map((n) => `<div class="box note">${n}</div>`).join("")}
    ${paid ? "" : `<div class="box">${T("What you really pay has not been filled in yet for {list}. Until then you see a margin based on API value and no profit.", { list: names([...new Set(costs.unpaid.map((u) => SRC[u[1]] || u[1]))]) })} <a href="#paid">${T("Fill in now")}</a></div>`}
    <h2>${T("Per project")}</h2>
    <div class="scroll"><table>${th([T("Project"), T("Agent hours"), T("Tokens"), T("API value"), T("Per agent hour"), T("Minimum rate"), ...(pay ? [T("Revenue"), T("Margin on API value")] : []), T("Actually paid"), ...(pay ? [T("Profit")] : [])])}<tbody>${lines.map((l) => `<tr>${row(l)}</tr>`).join("")}</tbody><tfoot><tr>${row(total, t(rest.length ? "Total ticked" : "Total"))}</tr>${extra}</tfoot></table></div>
    ${why.map((x) => `<p class="hint">${x}</p>`).join("")}
    <h2>${T("Per model")}</h2>
    <div class="scroll"><table>${th([T("Model"), T("Agent hours (estimated)"), T("Input"), T("Output"), T("Cache read"), T("Cache write"), T("API value"), T("Per agent hour")])}<tbody>${models.map((m) =>
      `<tr><td>${esc(m.model)}</td><td>${clock(Math.round(m.minutes))}</td><td>${tokens(m.in)}</td><td>${tokens(m.out)}</td><td>${tokens(m.read)}</td><td>${tokens(m.write)}</td><td>${api({ ...m, api: cents(m.api) })}</td><td>${m.minutes >= 1 && !m.unknown ? money(cents(m.api * 60 / m.minutes)) : ""}</td></tr>`).join("")}</tbody></table></div>

    <details id="paid"${open.has("paid") ? " open" : ""}><summary>${T(fx ? "What I really pay, and the exchange rate" : "What I really pay")}</summary>
      <p class="hint">${T("Fill in your subscriptions plus any API costs per month, in {cur} without VAT. An amount stays valid until you fill in another one; stopped is 0. The amount is divided over all your projects by usage, including projects that are not ticked here.", { cur: CUR })}</p>
      <table>${th([T("Month"), `Claude (${esc(CUR)})`, `OpenAI (${esc(CUR)})`, ...(fx ? [T("{cur} per dollar", { cur: CUR })] : [])])}<tbody>${months(costs.from, costs.to).map((m) => { const w = own.months[m] || {};
        return `<tr data-month="${m}"><td>${esc(month(m))}</td>${["claude", "codex"].map((s) => `<td><input inputmode="decimal" data-f="${s}" value="${num(w[s])}" placeholder="${inherit(m, s)}" aria-label="${SRC[s]} ${esc(month(m))}"></td>`).join("")}${fx ? `<td><input inputmode="decimal" data-f="rate" value="${num(w.rate)}" placeholder="${num(prices?.rates[m])}" aria-label="${T("Exchange rate {month}", { month: month(m) })}"></td>` : ""}</tr>`; }).join("")}</tbody></table>
      <p><button class="main" data-do="months">${T("Save")}</button> <span class="hint" data-msg="months"></span></p></details>
    <details id="prices"${open.has("prices") ? " open" : ""}><summary>${T("Prices per model")}</summary>
      <p class="hint">${T("Dollars per million tokens. All usage gets the price that applied on that day. What you fill in goes first and survives an update.")} ${T("Sources, checked on {date}:", { date: day(prices?.checked || costs.to) })} <a href="https://platform.claude.com/docs/en/about-claude/pricing" target="_blank" rel="noreferrer">Anthropic</a>, <a href="https://developers.openai.com/api/docs/pricing" target="_blank" rel="noreferrer">OpenAI</a>.</p>
      <div class="scroll"><table>${th([T("Model"), T("From"), ...labels, ""])}<tbody>${list.map((p) =>
        `<tr><td class="nw">${esc(p.model)}</td><td class="nw">${esc(p.since)}</td>${FIELDS.map((f) => `<td>${num(p[f])}</td>`).join("")}<td>${p.own ? `<button class="link" data-del="${esc(p.model)}|${esc(p.since)}">${T("Remove")}</button>` : ""}</td></tr>`).join("")}
        <tr id="new"><td><input data-f="model" list="models" placeholder="${T("model")}" aria-label="${T("Model")}" value="${esc(costs.no_rate ? "" : unknown[0]?.model)}"><datalist id="models">${models.map((m) => `<option>${esc(m.model)}</option>`).join("")}</datalist></td><td><input type="date" data-f="since" aria-label="${T("From")}" value="${esc(costs.from)}"></td>${FIELDS.map((f, i) => `<td><input inputmode="decimal" data-f="${f}" aria-label="${labels[i]}"></td>`).join("")}<td></td></tr></tbody></table></div>
      <p><button class="main" data-do="price">${T("Add price")}</button> <span class="hint" data-msg="price"></span></p></details>
    <section class="how"><p><b>${T("How is this calculated?")}</b> ${T("API value is what these tokens would have cost through the API. The minimum rate is based on that, so that your rate still holds when your subscription is no longer enough. Margin is the part of your revenue that remains.")}</p>
      <p>${T(o.own ? "Profit is revenue minus what you really pay for tokens and minus the cost price of your guidance. Tax and fixed costs are not included." : "Profit is revenue minus what you really pay for tokens. Your own time, tax and fixed costs are not included.")}</p>
      <p>${T("Hours per model are an estimate: the hours of a day are divided by the number of answers per model. Work in the cloud and by separate bots is not in the logs. Those costs are unknown and missing here.")}${UI.sample ? ` <b>${T("This is sample data with invented projects.")}</b>` : ""}</p></section>`;

  const say = (k, s) => { const m = el.querySelector(`[data-msg=${k}]`); if (m) m.textContent = s; };
  for (const d of el.querySelectorAll("details")) d.addEventListener("toggle", () => (d.open ? open.add(d.id) : open.delete(d.id)));
  el.querySelector('a[href="#paid"]')?.addEventListener("click", (e) => { e.preventDefault(); const d = el.querySelector("#paid"); d.open = true; d.scrollIntoView({ behavior: "smooth" }); });
  for (const i of el.querySelectorAll("[data-month] input, #new input")) {
    const key = `${i.closest("[data-month]")?.dataset.month || "new"}|${i.dataset.f}`;
    if (typed.has(key)) i.value = typed.get(key);
    i.addEventListener("input", () => typed.set(key, i.value));
  }
  // the text counts as saved only when it really is; otherwise it stays where you typed it
  const keep = async (group, change) => {
    const mine = [...typed].filter(([k]) => k.startsWith("new|") === (group === "price"));
    for (const [k] of mine) typed.delete(k);
    const wrong = await save(change);
    if (wrong) for (const [k, v] of mine) typed.set(k, v);
    return wrong;
  };
  el.querySelector("[data-do=months]").addEventListener("click", async () => {
    const changes = [];
    for (const i of el.querySelectorAll("[data-month] input")) {
      const { month: m } = i.closest("[data-month]").dataset, n = readNumber(i.value, i.dataset.f !== "rate");
      if (Number.isNaN(n)) { i.focus(); return say("months", t("This amount cannot be read.")); }
      if (typed.has(`${m}|${i.dataset.f}`)) changes.push([m, i.dataset.f, n]);
    }
    say("months", await keep("months", (now) => {
      for (const [m, f, n] of changes) { const w = now.months[m] ??= {}; if (n === null) delete w[f]; else w[f] = n; }
      return now;
    }) || t("Saved."));
  });
  el.querySelector("[data-do=price]").addEventListener("click", async () => {
    const p = {};
    for (const i of el.querySelectorAll("#new input")) p[i.dataset.f] = i.dataset.f === "model" ? i.value.trim().toLowerCase() : i.type === "date" ? i.value : readNumber(i.value, false);
    // without a separate cache price, cache counts as ordinary input: rather slightly too high than zero without noticing
    for (const f of ["read", "write5", "write60"]) p[f] ??= p.input;
    if (!p.model || !p.since || !FIELDS.every((f) => p[f] >= 0 && p[f] !== null)) return say("price", t("Fill in at least model, date, input and output."));
    say("price", await keep("price", (now) => ({ ...now, prices: [...now.prices.filter((x) => x.model !== p.model || x.since !== p.since), p] })) || t("Saved. Empty cache prices count as ordinary input."));
  });
  for (const b of el.querySelectorAll("[data-del]")) b.addEventListener("click", () => save((now) => ({ ...now, prices: now.prices.filter((x) => `${x.model}|${x.since}` !== b.dataset.del) })));
}
