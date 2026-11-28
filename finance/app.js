const $ = (s) => document.querySelector(s);

const money = (n) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(Math.round(n || 0)) + " ₽";
const money1 = (n) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(n || 0);
const num = (v) => { const x = parseFloat(String(v).replace(/\s/g, "").replace(",", ".")); return isNaN(x) ? 0 : x; };
const round100 = (n) => Math.round((n || 0) / 100) * 100;
const fmtInput = (n) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(Math.round(n || 0));
const uid = () => Math.random().toString(36).slice(2, 9);
const clampPct = (v) => Math.max(0, Math.min(100, v || 0));
const pctOf = (a, b) => (b > 0 ? clampPct((a / b) * 100) : 0);

let state = { данные: {}, итоги: {}, выписка: null };
let saveTimer = null;

const SECTIONS = {
  счета: {
    panel: "panel-accounts", title: "Счета",
    cols: [
      { k: "название", t: "text", ph: "Название" },
      { k: "вид", t: "text", ph: "Вид" },
      { k: "баланс", t: "money", ph: "Баланс" },
    ],
    blank: () => ({ id: uid(), название: "", вид: "", баланс: 0, ликвидный: true, примечание: "" }),
    total: (rows) => rows.reduce((s, r) => s + num(r.баланс), 0),
    totalLabel: "всего на счетах",
  },
  доходы: {
    panel: "panel-income", title: "Доходы",
    cols: [
      { k: "название", t: "text", ph: "Источник" },
      { k: "сумма", t: "money", ph: "В месяц", suffix: "₽/мес" },
      { k: "действует", t: "check", label: "уже получаю" },
    ],
    blank: () => ({ id: uid(), название: "", сумма: 0, действует: true }),
    total: (rows) => rows.filter((r) => r.действует !== false).reduce((s, r) => s + num(r.сумма), 0),
    totalLabel: "сейчас в месяц",
  },
  расходы: {
    panel: "panel-expenses", title: "Обязательные расходы",
    cols: [
      { k: "название", t: "text", ph: "На что" },
      { k: "сумма", t: "money", ph: "В месяц", suffix: "₽/мес" },
    ],
    blank: () => ({ id: uid(), название: "", сумма: 0 }),
    total: (rows) => rows.reduce((s, r) => s + num(r.сумма), 0),
    totalLabel: "итого в месяц",
  },
  алименты: {
    panel: "panel-alimony", title: "Алименты",
    cols: [
      { k: "название", t: "text", ph: "Кому / за что" },
      { k: "сумма", t: "money", ph: "В месяц", suffix: "₽/мес" },
    ],
    blank: () => ({ id: uid(), название: "", сумма: 0 }),
    total: (rows) => rows.reduce((s, r) => s + num(r.сумма), 0),
    totalLabel: "итого в месяц",
  },
  долги: {
    panel: "panel-debts", title: "Долги",
    cols: [
      { k: "название", t: "text", ph: "Кредит, карта" },
      { k: "остаток", t: "money", ph: "Остаток" },
      { k: "платёж_в_месяц", t: "money", ph: "Платёж" },
    ],
    blank: () => ({ id: uid(), название: "", остаток: 0, платёж_в_месяц: 0 }),
    total: (rows) => rows.reduce((s, r) => s + num(r.остаток), 0),
    totalLabel: "всего долга",
  },
};

function rowHtml(sec, key, row, idx) {
  const cols = SECTIONS[sec].cols;
  let cells = "";
  for (const c of cols) {
    const v = row[c.k];
    if (c.t === "check") {
      cells += `<td style="width:1%"><label style="display:flex;gap:6px;align-items:center;font-size:12.5px;color:var(--muted);white-space:nowrap">
        <input type="checkbox" data-sec="${sec}" data-idx="${idx}" data-key="${c.k}" ${v === false ? "" : "checked"}>${c.label || ""}</label></td>`;
    } else if (c.t === "money") {
      cells += `<td class="num"><input type="text" inputmode="decimal" data-money="1" data-sec="${sec}" data-idx="${idx}" data-key="${c.k}" value="${fmtInput(v)}"></td>`;
    } else {
      cells += `<td><input type="text" data-sec="${sec}" data-idx="${idx}" data-key="${c.k}" value="${(v ?? "").toString().replace(/"/g, "&quot;")}" placeholder="${c.ph || ""}"></td>`;
    }
  }
  const note = sec === "счета" ? `<tr class="note-row"><td colspan="${cols.length}">
      <input type="text" data-sec="счета" data-idx="${idx}" data-key="примечание"
        value="${(row.примечание || "").replace(/"/g, "&quot;")}" placeholder="На что счёт">
    </td><td style="width:1%"></td></tr>` : "";
  return `<tr data-row="${idx}">${cells}
    <td style="width:1%"><button class="ghost" data-del="${sec}" data-idx="${idx}" title="Удалить строку">×</button></td></tr>` + note;
}

function panelHtml(sec) {
  const s = SECTIONS[sec];
  const rows = state.данные[sec] || [];
  const plan = sec === "доходы"
    ? rows.filter((r) => r.действует === false).reduce((a, r) => a + num(r.сумма), 0)
    : 0;
  const sum = money(s.total(rows)) + (plan ? ` <span class="muted">+${money(plan)}</span>` : "");
  const head = s.cols.map((c) => `<th class="${c.t === "money" ? "num" : ""}">${c.ph || c.label || ""}</th>`).join("");
  const body = rows.map((r, i) => rowHtml(sec, sec, r, i)).join("");
  return `<div class="panel-head"><h2>${s.title}</h2>
      <span class="head-val"><span class="hl">${s.totalLabel}</span><b id="sum-${sec}">${sum}</b></span></div>
    <table><thead><tr>${head}<th></th></tr></thead><tbody>${body}</tbody></table>
    <div class="row-add">
      <button class="ghost" data-add="${sec}">+ добавить строку</button>
    </div>`;
}

function renderPanel(sec) {
  const s = SECTIONS[sec];
  const el = document.getElementById(s.panel);
  if (!el) return;
  el.innerHTML = panelHtml(sec) + (sec === "бизнес"
    ? `<p class="muted" style="font-size:10.5px;margin:8px 0 0">Деньги бизнеса, в личный капитал не входят. Здесь же будет оборот WB/Ozon.</p>`
    : "");
}

function refreshSums() {
  for (const sec of Object.keys(SECTIONS)) {
    const el = document.getElementById("sum-" + sec);
    if (!el) continue;
    const s = SECTIONS[sec];
    let html = money(s.total(state.данные[sec] || []));
    if (sec === "доходы") {
      const plan = (state.данные.доходы || []).filter((r) => r.действует === false).reduce((a, r) => a + num(r.сумма), 0);
      if (plan) html += ` <span class="muted">+${money(plan)}</span>`;
    }
    el.innerHTML = html;
  }
}

function renderGoals() {
  const el = document.getElementById("panel-goals");
  const goals = state.данные.цели || [];
  const res = (state.итоги.цели || []);
  const cost = goals.reduce((a, g) => a + num(g.стоимость), 0);
  const saved = goals.reduce((a, g) => a + num(g.накоплено), 0);
  let html = `<div class="panel-head"><h2>Цели</h2>
    <span class="head-val info">${pctOf(saved, cost).toFixed(0)}%</span></div>`;
  goals.forEach((g, i) => {
    const r = res[i] || {};
    const pct = clampPct(r.процент || 0);
    const months = r.месяцев ? `${r.месяцев} мес.` : "взнос не задан";
    html += `<div class="goal">
      <div class="top-line"><strong>${(g.название || "Цель")}</strong><span class="goal-num ${pct >= 100 ? "ok" : ""}">${pct.toFixed(0)}%</span></div>
      <div class="bar"><i class="info" style="width:${pct}%"></i></div>
      <div class="top-line" style="margin-top:4px">
        <span class="goal-num">${money(r.накоплено)} из ${money(r.стоимость)}</span>
        <span class="goal-num">${months}</span>
      </div>
      <div class="goal-grid">
        <input type="text" data-sec="цели" data-idx="${i}" data-key="название" value="${(g.название || "").replace(/"/g, "&quot;")}" placeholder="Название">
        <label>стоимость<input type="text" inputmode="decimal" data-money="1" data-sec="цели" data-idx="${i}" data-key="стоимость" value="${fmtInput(g.стоимость)}"></label>
        <label>накоплено<input type="text" inputmode="decimal" data-money="1" data-sec="цели" data-idx="${i}" data-key="накоплено" value="${fmtInput(g.накоплено)}"></label>
        <label>в месяц<input type="text" inputmode="decimal" data-money="1" data-sec="цели" data-idx="${i}" data-key="в_месяц" value="${fmtInput(g.в_месяц)}"></label>
      </div>
      ${r.нужно_в_месяц_10_лет ? `<div class="goal-num" style="font-size:11px;margin-top:4px">
        за 10 лет — ${money(r.нужно_в_месяц_10_лет)}/мес, за 5 лет — ${money(r.нужно_в_месяц_5_лет)}/мес</div>` : ""}
    </div>`;
  });
  html += `<div class="row-add" style="border-top:0;padding-top:0">
    <button class="ghost" data-add="цели">+ добавить цель</button>
    <span class="sum"></span></div>`;
  el.innerHTML = html;
}

function renderCards() {
  const s = state.итоги || {};
  const reserveBad = (s.подушка_мес || 0) < (s.подушка_цель || 0);
  const freeBad = (s.свободно || 0) < 0;
  const capPct = pctOf((s.активы || 0) - (s.долги || 0), s.активы);
  const freePct = pctOf(s.свободно, s.доход);
  const reservePct = pctOf(s.подушка_мес, s.подушка_цель);
  const janFree = (s.свободно || 0) + (s.план_доход ? s.план_доход - s.доход : 0);
  const janPct = pctOf(janFree, s.план_доход || s.доход);
  const cards = [
    `<div class="card ${capPct >= 80 ? "ok" : capPct >= 50 ? "warn" : "bad"}"><div class="label">Чистый капитал</div>
      <div class="value">${money(s.чистый_капитал)}</div>
      <div class="hint">${money(s.активы)} активы − ${money(s.долги)} долги</div>
      <div class="meter"><i class="${capPct >= 80 ? "ok" : capPct >= 50 ? "warn" : "bad"}" style="width:${capPct}%" title="своё ${capPct.toFixed(0)} % от активов"></i></div></div>`,
    `<div class="card ${freeBad ? "bad" : freePct >= 20 ? "ok" : "warn"}"><div class="label">Свободно в месяц</div>
      <div class="value">${money(s.свободно)}</div>
      <div class="hint">${money(s.доход)} доход − ${money(s.обязательные)} обязательные − ${money(s.взносы_в_цели)} цели${s.план_доход ? ` · с января +${money(s.план_доход - s.доход)}` : ""}</div>
      <div class="hint fact ${(s.свободно_факт || 0) < 0 ? "bad" : ""}">по факту: ${money(s.свободно_факт)} <span class="muted">(аренда ${money(s.аренда_переводом)} переводом + траты ${money(s.траты_факт)} по уведомлениям)</span></div>
      <div class="meter"><i class="${freeBad ? "bad" : freePct >= 20 ? "ok" : "warn"}" style="width:${freePct}%" title="свободно ${freePct.toFixed(0)} % от дохода"></i></div></div>`,
    `<div class="card ${reserveBad ? "warn" : "ok"}"><div class="label">Подушка</div>
      <div class="value">${money1(s.подушка_мес)} мес.</div>
      <div class="hint">цель ${s.подушка_цель} мес.${s.подушка_не_хватает ? ` · не хватает ${money(s.подушка_не_хватает)}` : " · набрана"}</div>
      <div class="meter"><i class="${reserveBad ? "warn" : "ok"}" style="width:${reservePct}%" title="подушка ${reservePct.toFixed(0)} % от цели"></i></div></div>`,
    `<div class="card info"><div class="label">Свободно с января</div>
      <div class="value">${money(janFree)}</div>
      <div class="hint">доход ${money(s.план_доход || s.доход)} − ${money(s.обязательные)} обязательные</div>
      <div class="meter"><i class="info" style="width:${janPct}%" title="свободно ${janPct.toFixed(0)} % от будущего дохода"></i></div></div>`,
  ];
  $("#cards").innerHTML = cards.join("");
  $("#updated").textContent = `данные от ${state.данные.обновлено || "—"}` +
    (state.данные.резерв_месяцев ? ` · подушка ${state.данные.резерв_месяцев} мес.` : "");
}

function renderPrinciples() {
  const el = document.getElementById("panel-principles");
  if (!el) return;
  const rows = state.данные.принципы || [];
  const done = rows.filter((p) => p.соблюдаю !== false).length;
  const pct = pctOf(done, rows.length);
  const good = done === rows.length;
  const envPct = state.итоги.конверты_процент || 0;
  const envOk = envPct >= 10;
  const body = rows.map((p, i) => `
    <label class="principle ${p.соблюдаю === false ? "" : "done"}">
      <input type="checkbox" data-sec="принципы" data-idx="${i}" data-key="соблюдаю" ${p.соблюдаю === false ? "" : "checked"}>
      <input type="text" data-sec="принципы" data-idx="${i}" data-key="текст" value="${(p.текст || "").replace(/"/g, "&quot;")}">
      <button class="ghost" data-del="принципы" data-idx="${i}" title="Удалить">×</button>
    </label>`).join("");
  el.innerHTML = `<div class="panel-head"><h2>Принципы — сверяться каждый месяц</h2>
      <span class="head-val ${good ? "ok" : "warn"}">${done} из ${rows.length}</span></div>
    <div class="meter big"><i class="${good ? "ok" : "warn"}" style="width:${pct}%"></i></div>
    <div class="principles">${body}</div>
    <div class="row-add">
      <button class="ghost" data-add="принципы">+ добавить принцип</button>
      <span class="sum ${envOk ? "ok" : "warn"}">конверты ${envPct}% — ${envOk ? "норма ≥ 10%" : "мало, нужно 10%"}</span>
    </div>`;
}

function renderBusiness() {
  const el = document.getElementById("panel-business");
  if (!el) return;
  const invested = num(state.данные.бизнес_вложено);
  const account = num(state.данные.бизнес_счёт);
  const ads = num(state.данные.бизнес_реклама);
  const adsCount = num(state.данные.бизнес_реклама_платежей);
  const adsPeriod = state.данные.бизнес_реклама_период || "";
  const adsMonths = state.данные.бизнес_реклама_по_месяцам || [];
  const monthly = adsMonths.map((m) => `${m.месяц} ${money(m.сумма)}`).join(" · ");
  const adsList = state.данные.бизнес_реклама_список || [];
  el.innerHTML = `<div class="panel-head"><h2>Бизнес</h2>
      <span class="head-val warn">${money(invested)}</span></div>
    <div class="kv">
      <div>Всего из личных на бизнес</div>
      <div><input type="text" inputmode="decimal" data-money="1" data-biz="1" value="${fmtInput(invested)}" style="max-width:130px;text-align:right"></div>
      ${ads ? `<div>из них реклама WB/Ozon (расход)</div><div class="bal-warn">${money(ads)}</div>` : ""}
      <div>На счёте Т-Бизнес</div><div class="${account >= 0 ? "bal-pos" : "bal-neg"}">${money(account)}</div>
    </div>
    ${monthly ? `<div class="biz-months">по месяцам: ${monthly}</div>` : ""}
    ${adsList.length ? `<details class="biz-details"><summary>все ${adsList.length} платежа</summary>
      <div class="biz-list">${adsList.map((x) => `<span>${x.дата.slice(0, 5)} — ${money(x.сумма)}</span>`).join("")}</div></details>` : ""}
    <p class="muted" style="font-size:10.5px;margin:7px 0 0">${ads
      ? `Реклама WB/Ozon: ${adsCount} платежа по 1 000, 2 000 и 3 000 ₽, ${adsPeriod}. Это расход, а не вложение. `
      : ""}Личные деньги, ушедшие в бизнес. В капитал не входят.</p>`;
}

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function opRowHtml(o, i) {
  const sum = Number(o.сумма) || 0;
  const when = (o.дата || "").slice(5);
  const cats = (state.категории || []).map((c) =>
    `<option value="${c}" ${c === o.категория ? "selected" : ""}>${c}</option>`).join("");
  return `<tr>
    <td class="muted" style="width:92px">${esc(when)}</td>
    <td>${esc(o.место || "—")}<div class="muted" style="font-size:10.5px">${esc(o.тип || "")}</div></td>
    <td style="width:150px"><select data-op="${esc(o.id)}" class="op-cat">${cats}</select></td>
    <td class="num" style="width:96px;color:${sum < 0 ? "#e8e8ea" : "#3fbf4f"}">${sum < 0 ? "−" : "+"}${money(Math.abs(sum))}</td>
    <td style="width:1%"><button class="ghost" data-op-del="${esc(o.id)}" title="Удалить операцию">×</button></td></tr>`;
}

function renderOps() {
  const el = document.getElementById("panel-sms");
  if (!el) return;
  const ops = (state.операции || []).slice().sort((a, b) =>
    (b.дата || "").localeCompare(a.дата || "") || String(b.id || "").localeCompare(String(a.id || "")));
  if (!ops.length) {
    el.innerHTML = `<div class="panel-head"><h2>Операции</h2><span class="head-val">пусто</span></div>
      <p class="muted">Как только телефон пришлёт SMS от Сбера, операции появятся здесь и попадут в учёт.</p>`;
    return;
  }
  const month = new Date().toISOString().slice(0, 7);
  const now = ops.filter((o) => (o.дата || "").startsWith(month));
  const st = state.итоги.операции_месяц || {};
  const byCat = (st.по_категориям || []).map((c) =>
    `<span class="chip">${esc(c.категория)} — ${money(c.сумма)}</span>`).join("");
  const rows = ops.map(opRowHtml).join("");
  el.innerHTML = `<div class="panel-head"><h2>Операции</h2>
      <span class="head-val info">${now.length} за месяц</span></div>
    <div class="ops-scroll">
      <table><thead><tr><th>Когда</th><th>Где</th><th>Категория</th><th class="num">Сумма</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table>
    </div>
    <div class="row-add"><span class="sum">траты за месяц по уведомлениям: ${money(st.траты || 0)}</span>
      ${st.переводы ? `<span class="sum muted">переводы: ${money(st.переводы)}</span>` : ""}
      ${st.наличные ? `<span class="sum muted">наличные: ${money(st.наличные)}</span>` : ""}</div>
    ${byCat ? `<div class="op-cats">${byCat}</div>` : ""}
    <p class="muted" style="font-size:10.5px;margin:8px 0 0">Переводы входят в траты: бот спросит, на что ушёл перевод. Не входят только снятие наличных и поступления.</p>`;
}

function renderEnvelopes() {
  const el = document.getElementById("panel-envelopes");
  if (!el) return;
  const rows = state.данные.конверты || [];
  const sum = state.итоги || {};
  const income = num(sum.доход);
  const total = rows.reduce((a, e) => a + round100(income * num(e.процент) / 100), 0);
  const body = rows.map((e, i) => {
    const pct = num(e.процент);
    const month = round100(income * pct / 100);
    const goal = (e.цель || 0) > 0 ? money(e.цель) : "—";
    const left = (e.цель || 0) > 0 ? Math.max(0, e.цель - (e.накоплено || 0)) : 0;
    const months = month > 0 && left > 0 ? Math.ceil(left / month) + " мес." : "";
    const pctText = pct.toFixed(1).replace(".", ",") + "% от ЗП";
    return `<tr>
      <td><input type="text" data-sec="конверты" data-idx="${i}" data-key="название" value="${(e.название || "").replace(/"/g, "&quot;")}"></td>
      <td class="num" style="width:135px">
        <input type="text" inputmode="decimal" data-amount-pct="1" data-idx="${i}" value="${fmtInput(month)}">
        <div class="muted" style="font-size:9.5px" data-pct-hint="${i}">${pctText}</div>
      </td>
      <td class="num" style="width:120px"><input type="text" inputmode="decimal" data-money="1" data-sec="конверты" data-idx="${i}" data-key="накоплено" value="${fmtInput(e.накоплено)}"></td>
      <td class="num" style="width:130px"><input type="text" inputmode="decimal" data-money="1" data-sec="конверты" data-idx="${i}" data-key="цель" value="${fmtInput(e.цель)}"></td>
      <td class="num muted">${left ? money(left) + (months ? " · " + months : "") : goal === "—" ? "—" : "готово"}</td>
      <td style="width:1%"><button class="ghost" data-del="конверты" data-idx="${i}">×</button></td></tr>`;
  }).join("");
  const over = total > (sum.свободно || 0);
  const freeAfter = (sum.свободно || 0) - total;
  el.innerHTML = `<div class="panel-head"><h2>Счета на карте — пополнять с каждой ЗП</h2>
      <span class="head-val ${over ? "bad" : "ok"}">${money(total)} с ЗП</span></div>
    <table><thead><tr><th>Счёт</th><th class="num">Пополнить с ЗП</th><th class="num">Накоплено</th><th class="num">Цель</th><th class="num">Осталось</th><th></th></tr></thead>
    <tbody>${body}</tbody></table>
    <div class="row-add">
      <button class="ghost" data-add="конверты">+ добавить счёт</button>
      <span class="sum ${over ? "warn" : "ok"}">${money(total)} из ${money(sum.свободно)} ${over ? "— не хватает " + money(total - (sum.свободно || 0)) : "— останется " + money(freeAfter)}</span>
    </div>
    <p class="muted" style="font-size:10.5px;margin:8px 0 0">Сумму можно поправить в строке — процент от ЗП пересчитается сам. Здесь план на полную ЗП; бот пришлёт суммы по фактическому поступлению (с аванса — меньше).</p>`;
}

function renderChart() {
  const el = document.getElementById("panel-chart");
  if (!el) return;
  const st = state.выписка;
  if (!st || !st.месяцы || !st.месяцы.length) {
    el.innerHTML = `<div class="panel-head"><h2>График трат</h2></div>
      <p class="muted">Выписка не загружена.</p>`;
    return;
  }
  const mmax = Math.max(...st.месяцы.map((m) => m.расход), 1);
  const bars = st.месяцы.map((m) => `<div class="bar-v" style="height:${Math.max(3, (m.расход / mmax) * 100)}%" title="${m.месяц}: ${money(m.расход)}"></div>`).join("");
  const labels = st.месяцы.map((m) => `<span>${m.месяц.slice(0, 3)}</span>`).join("");
  const peak = st.месяцы.reduce((a, b) => (b.расход > a.расход ? b : a), st.месяцы[0]);
  const cap = `${st.месяцы[0].месяц} → ${st.месяцы[st.месяцы.length - 1].месяц} · пик: ${peak.месяц} — ${money(peak.расход)}`;
  el.innerHTML = `<div class="panel-head"><h2>График трат</h2>
      <span class="head-val info">${money(st.траты_в_месяц)}/мес</span></div>
    <div class="chart">${bars}</div>
    <div class="chart-lbl">${labels}</div>
    <p class="muted" style="font-size:10.5px;margin:6px 0 0">${cap}</p>
    <p class="muted" style="font-size:10.5px;margin:4px 0 0">Столбик — траты за месяц. Наличные и переводы не входят: по ним не видно, на что ушли деньги.</p>`;
}

function renderStatement() {
  const el = document.getElementById("panel-statement");
  const st = state.выписка;
  if (!st) {
    el.innerHTML = `<div class="panel-head"><h2>По выписке</h2></div>
      <p class="muted">Выписка не загружена.</p>`;
    return;
  }
  const now = {};
  (st.категории_сейчас || []).forEach((c) => { now[c.название] = c.в_месяц; });
  const maxNow = Math.max(...Object.values(now), 1);
  const palette = ["#3fbf4f", "#3b82f6", "#e6892a", "#8b5cf6", "#e6a700", "#14b8a6", "#e5484d", "#60a5fa", "#ec4899", "#84cc16"];
  const rows = st.категории.map((c, i) => {
    const cur = now[c.название] || 0;
    return `<tr>
      <td style="width:36%">${c.название}</td>
      <td style="width:22%"><div class="bar"><i style="width:${(cur / maxNow) * 100}%;background:${palette[i % palette.length]}"></i></div></td>
      <td class="num">${money(cur)}</td>
      <td class="num muted">${money(c.в_месяц)}</td></tr>`;
  }).join("");
  el.innerHTML = `<div class="panel-head"><h2>По выписке · ${st.источник} · ${st.период}</h2>
      <span class="head-val info">${money(st.траты_сейчас_в_месяц)}/мес</span></div>
    <table><thead><tr><th>Категория</th><th></th><th class="num">Сейчас</th><th class="num">За год</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <div class="chips">
      <div class="chip c-ok">Траты сейчас<b>${money(st.траты_сейчас_в_месяц)}/мес</b></div>
      <div class="chip">Среднее за год<b>${money(st.траты_в_месяц)}/мес</b></div>
      <div class="chip c-warn">Наличные за 10 мес<b>${money(st.наличные_всего)}</b></div>
      <div class="chip c-info">Переводы близким<b>${money(st.семье_всего / st.месяцев)}/мес</b></div>
      <div class="chip">Операций<b>${st.операций}</b></div>
    </div>
    <p class="muted" style="font-size:10.5px;margin:8px 0 0">«Сейчас» — среднее за последние месяцы, «за год» — среднее за 10 месяцев выписки.</p>`;
}

function renderAlerts() {
  const st = state.выписка;
  const el = $("#alerts");
  el.innerHTML = "";
}

// Левая колонка с операциями подстраивается по высоте под более высокую
// из двух других колонок, а история внутри прокручивается.
function alignOps() {
  const ops = document.getElementById("panel-sms");
  if (!ops) return;
  if (window.innerWidth <= 1400) { ops.style.height = ""; return; }
  const grid = ops.closest(".grid");
  if (!grid || grid.children.length < 3) return;
  const h = Math.max(
    grid.children[1].getBoundingClientRect().height,
    grid.children[2].getBoundingClientRect().height,
  );
  if (h > 0) ops.style.height = Math.round(h) + "px";
}

function renderAll() {
  renderCards();
  renderAlerts();
  ["счета", "доходы", "расходы", "алименты", "долги"].forEach(renderPanel);
  renderBusiness();
  renderOps();
  renderEnvelopes();
  renderGoals();
  renderChart();
  renderStatement();
  setTimeout(alignOps, 0);
}

function setSave(text, ok) {
  const el = $("#save-state");
  el.textContent = text;
  el.className = "save" + (ok ? " ok" : "");
  const dot = $("#save-dot");
  if (dot) dot.className = "live " + (ok ? "ok" : "warn");
}

function scheduleSave() {
  setSave("сохраняю…", false);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 500);
}

async function save() {
  const today = new Date().toLocaleDateString("ru-RU");
  state.данные.обновлено = today;
  try {
    const r = await fetch("/api/state", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ данные: state.данные, обновлено: today }),
    });
    const res = await r.json();
    state.итоги = res.итоги;
    renderCards();
    refreshSums();
    const prEl = document.getElementById("panel-principles");
    if (prEl && !prEl.contains(document.activeElement)) renderPrinciples();
    const envEl = document.getElementById("panel-envelopes");
    if (!envEl.contains(document.activeElement)) renderEnvelopes();
    const goalsEl = document.getElementById("panel-goals");
    if (!goalsEl.contains(document.activeElement)) renderGoals();
    setSave("сохранено", true);
  } catch (e) {
    setSave("не сохранено — проверь сервер", false);
    const dot = $("#save-dot");
    if (dot) dot.className = "live bad";
  }
}

async function checkBuy() {
  const price = num($("#buy-price").value);
  const name = $("#buy-name").value.trim() || "Покупка";
  if (!price) return;
  const r = await fetch("/api/afford", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ цена: price, название: name }),
  });
  const { покупка: a } = await r.json();
  const goals = (a.цели || []).map((g) => `<li><span>Цель «${g.название}»</span><span>сдвинется на ${g.сдвиг_мес} мес.</span></li>`).join("");
  $("#buy-result").innerHTML = `
    <div class="verdict ${a.код}">${a.вердикт}</div>
    <div class="kv">
      <div>Свободные остатки</div><div>${money(a.до)} → ${money(a.после)}</div>
      <div>Подушка</div><div>${money1(a.подушка_до)} → ${money1(a.подушка_после)} мес.</div>
      <div>Не хватает до цели подушки</div><div>${money(a.нужно_до_цели_после)}</div>
    </div>
    <ul class="opts">${a.варианты.map((o) => `<li><span>${o.что}</span><span>${o.детали}</span></li>`).join("")}${goals}</ul>`;
  setTimeout(alignOps, 0);
}

async function sendOp(payload) {
  try {
    const r = await fetch("/api/ops", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const res = await r.json();
    if (res.ок) {
      state.операции = res.операции;
      state.итоги = res.итоги;
      renderOps();
      renderCards();
      setSave("сохранено", true);
    }
  } catch (e) {
    setSave("не сохранено — проверь сервер", false);
  }
}

document.addEventListener("change", (e) => {
  const t = e.target;
  if (!t.dataset || !t.dataset.op) return;
  sendOp({ id: t.dataset.op, категория: t.value });
});

document.addEventListener("focusin", (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.money) t.value = String(num(t.value)).replace(".", ",");
});

document.addEventListener("focusout", (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.money) t.value = fmtInput(num(t.value));
});

document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.biz) {
    state.данные.бизнес_вложено = num(t.value);
    scheduleSave();
    return;
  }
  if (t.dataset && t.dataset.amountPct) {
    const i = Number(t.dataset.idx);
    const income = num(state.итоги.доход);
    const amount = num(t.value);
    const row = (state.данные.конверты || [])[i];
    if (row && income > 0) {
      row.процент = Math.round((amount / income) * 100 * 100) / 100;
      const hint = document.querySelector(`[data-pct-hint="${i}"]`);
      if (hint) hint.textContent = row.процент.toFixed(1).replace(".", ",") + "% от ЗП";
      scheduleSave();
    }
    return;
  }
  if (!t.dataset || !t.dataset.sec) return;
  const { sec, idx, key } = t.dataset;
  const i = Number(idx);
  if (!state.данные[sec] || !state.данные[sec][i]) return;
  state.данные[sec][i][key] = t.type === "checkbox" ? t.checked : (t.type === "number" ? num(t.value) : t.value);
  if (sec === "принципы" && t.type === "checkbox") {
    t.closest("label").classList.toggle("done", t.checked);
  }
  refreshSums();
  scheduleSave();
});

document.addEventListener("change", (e) => {
  const t = e.target;
  if (!t.dataset || !t.dataset.amountPct) return;
  t.value = fmtInput(num(t.value));
  renderEnvelopes();
});

document.addEventListener("click", (e) => {
  const add = e.target.dataset && e.target.dataset.add;
  if (add) {
    state.данные[add] = state.данные[add] || [];
    state.данные[add].push((SECTIONS[add] && SECTIONS[add].blank)
      ? SECTIONS[add].blank()
      : add === "принципы"
        ? { id: uid(), текст: "", соблюдаю: false }
        : add === "конверты"
          ? { id: uid(), название: "", процент: 0, накоплено: 0, цель: 0 }
          : { id: uid(), название: "", стоимость: 0, накоплено: 0, в_месяц: 0 });
    if (add === "цели") renderGoals();
    else if (add === "конверты") renderEnvelopes();
    else if (add === "принципы") renderPrinciples();
    else renderPanel(add);
    scheduleSave();
    return;
  }
  const opDel = e.target.dataset && e.target.dataset.opDel;
  if (opDel) {
    sendOp({ id: opDel, удалить: true });
    return;
  }
  const del = e.target.dataset && e.target.dataset.del;
  if (del) {
    const i = Number(e.target.dataset.idx);
    if (i >= 0) state.данные[del].splice(i, 1);
    if (del === "цели") renderGoals();
    else if (del === "конверты") renderEnvelopes();
    else if (del === "принципы") renderPrinciples();
    else renderPanel(del);
    refreshSums();
    scheduleSave();
  }
});

async function calcHouse() {
  const body = {
    цена: num($("#h-price").value),
    взнос_проц: num($("#h-down").value),
    ставка: num($("#h-rate").value),
    срок_лет: num($("#h-years").value),
    откладываю: num($("#h-save").value) || 0,
  };
  const r = await fetch("/api/house", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const { дом: h } = await r.json();
  const badge = h.хватает
    ? `<span class="badge good">влезает в свободные</span>`
    : `<span class="badge bad">не хватает ${money(-h.разница)}/мес</span>`;
  $("#house-result").innerHTML = `
    <div class="kv" style="margin-top:12px">
      <div><b>Платёж по ипотеке</b></div><div><b>${money(h.платёж)}</b>${badge}</div>
      <div>Первый взнос</div><div>${money(h.взнос)}</div>
      <div>Кредит</div><div>${money(h.кредит)}</div>
      <div>Проценты за ${h.срок_лет} лет</div><div>${money(h.проценты_за_срок)}</div>
      <div>Максимальная цена сейчас</div><div>${money(h.макс_цена)}</div>
      <div>До первого взноса</div><div>${h.месяцев_до_взноса ? h.месяцев_до_взноса + " мес." : "уже есть"}</div>
    </div>
    <p class="muted" style="font-size:12.5px;margin:10px 0 0">
      ${h.хватает
        ? `При доходе и расходах как сейчас такой дом проходит. После платежа останется ${money(h.разница)}.`
        : `При свободных ${money(h.свободно)} в месяц потолок — ${money(h.макс_цена)}. Для этой цены нужно ещё ${money(-h.разница)} свободных в месяц или взнос больше на ${money(h.до_взноса)}.`}
    </p>`;
}

$("#buy-go").addEventListener("click", checkBuy);
$("#buy-price").addEventListener("keydown", (e) => { if (e.key === "Enter") checkBuy(); });

(async function init() {
  const r = await fetch("/api/state");
  state = await r.json();
  renderAll();
  setSave("загружено", true);
  const grid = document.querySelector(".grid");
  if (window.ResizeObserver && grid && grid.children.length >= 3) {
    const ro = new ResizeObserver(() => alignOps());
    ro.observe(grid.children[1]);
    ro.observe(grid.children[2]);
  }
  window.addEventListener("resize", alignOps);
})();
