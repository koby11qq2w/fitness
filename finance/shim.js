/* Финансы — зашифрованное хранилище в публичном репозитории koby11qq2w/finance.
   Пароль вводится один раз на устройстве; данные и GitHub-токен лежат в vault.json
   зашифрованными (AES-GCM, PBKDF2 300 000, SHA-256). */
(function () {
  "use strict";

  const VAULT_URL = "vault.json";
  const API = "https://api.github.com/repos/koby11qq2w/fitness/contents/finance/vault.json";
  const LS_PW = "fin-online-pw";
  const realFetch = window.fetch.bind(window);
  const enc = new TextEncoder(), dec = new TextDecoder();
  const CATEGORIES = [
    "Продукты", "Кафе и рестораны", "Авто", "Дом и ЖКХ", "Здоровье",
    "Связь и интернет", "Покупки", "Развлечения", "Бизнес",
    "Переводы", "Между своими", "Наличные", "Доход", "Прочее",
  ];

  const b64 = (buf) => {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const unb64 = (s) => {
    const bin = atob(String(s).replace(/\s/g, ""));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  async function derive(pw, salt) {
    const base = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: 300000, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function encryptObj(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj)));
    return { iv: b64(iv), data: b64(ct) };
  }
  async function decryptObj(key, iv, data) {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(data));
    return JSON.parse(dec.decode(pt));
  }

  const num = (v) => {
    const x = parseFloat(String(v == null ? "" : v).replace(/\s/g, "").replace(",", "."));
    return isNaN(x) ? 0 : x;
  };
  const fmt0 = (n) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(Math.round(n || 0)).replace(/\u00a0/g, " ");
  const fmt1 = (n) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(n || 0).replace(/\u00a0/g, " ");
  const pctOf = (a, b) => (b > 0 ? Math.max(0, Math.min(100, (a / b) * 100)) : 0);

  let vault = null, data = null, key = null, ghToken = "", sha = null;
  let resolveReady;
  const ready = new Promise((r) => { resolveReady = r; });

  function normData(d) {
    d = d || {};
    ["счета", "доходы", "расходы", "алименты", "долги", "цели", "конверты", "операции", "принципы"]
      .forEach((k) => { if (!Array.isArray(d[k])) d[k] = []; });
    return d;
  }

  function categoryList() {
    return (vault && Array.isArray(vault.категории) && vault.категории.length) ? vault.категории : CATEGORIES;
  }

  // ---- расчёты: порт app/model.py и app/ops.py ----
  function opsStats(list, month) {
    const rows = month ? list.filter((o) => String(o.дата || "").startsWith(month)) : list.slice();
    const by = {};
    let spend = 0, transfers = 0, cash = 0, income = 0;
    for (const o of rows) {
      const amount = num(o.сумма);
      const cat = o.категория || "Прочее";
      if (cat === "Доход") { income += Math.abs(amount); continue; }
      if (cat === "Наличные") { cash += Math.abs(amount); continue; }
      if (cat === "Между своими") { continue; }
      if (cat === "Переводы") transfers += Math.abs(amount);
      if (amount < 0) {
        spend += -amount;
        by[cat] = (by[cat] || 0) + -amount;
      }
    }
    return {
      месяц: month,
      операций: rows.length,
      траты: spend,
      переводы: transfers,
      наличные: cash,
      доход: income,
      по_категориям: Object.keys(by).map((k) => ({ категория: k, сумма: by[k] }))
        .sort((a, b) => b.сумма - a.сумма),
    };
  }

  function summary(d) {
    d = d || {};
    const accounts = d.счета || [];
    const liquid = accounts.filter((a) => a.ликвидный !== false).reduce((s, a) => s + num(a.баланс), 0);
    const assets = accounts.reduce((s, a) => s + num(a.баланс), 0);
    const debts = (d.долги || []).reduce((s, x) => s + num(x.остаток), 0);
    const debtPay = (d.долги || []).reduce((s, x) => s + num(x.платёж_в_месяц), 0);
    const income = (d.доходы || []).filter((r) => r.действует !== false).reduce((s, r) => s + num(r.сумма), 0);
    const expenses = (d.расходы || []).reduce((s, r) => s + num(r.сумма), 0);
    const alimony = (d.алименты || []).reduce((s, r) => s + num(r.сумма), 0);
    const goalsMonth = (d.цели || []).reduce((s, g) => s + num(g.в_месяц), 0);
    const reserveNeed = num(d.резерв_месяцев) || 6;
    const mandatory = expenses + alimony + debtPay;
    const free = income - mandatory - goalsMonth;
    const reserveMonths = mandatory ? liquid / mandatory : null;

    const goals = (d.цели || []).map((g) => {
      const cost = num(g.стоимость), saved = num(g.накоплено), per = num(g.в_месяц);
      const left = Math.max(0, cost - saved);
      return {
        название: g.название || "Цель", стоимость: cost, накоплено: saved, в_месяц: per,
        осталось: left, процент: cost ? saved / cost * 100 : 0,
        месяцев: per > 0 ? Math.ceil(left / per) : null,
        нужно_в_месяц_5_лет: left ? left / 60 : 0,
        нужно_в_месяц_10_лет: left ? left / 120 : 0,
      };
    });

    const envelopes = (d.конверты || []).map((e) => {
      const per = num(e.процент), month = income * per / 100;
      const saved = num(e.накоплено), goal = num(e.цель), left = Math.max(0, goal - saved);
      return {
        id: e.id, название: e.название || "Конверт", процент: per, в_месяц: month,
        накоплено: saved, цель: goal, осталось: left,
        процент_цели: goal ? saved / goal * 100 : 0,
        месяцев: month > 0 ? Math.ceil(left / month) : null,
      };
    });
    const envMonth = envelopes.reduce((s, x) => s + x.в_месяц, 0);
    const envPct = envelopes.reduce((s, x) => s + x.процент, 0);
    const monthOps = opsStats(d.операции || [], new Date().toISOString().slice(0, 7));
    const rentTransfer = num(d.аренда_переводом);
    const business = num(d.бизнес_вложено);
    const planIncome = (d.доходы || []).filter((r) => r.действует === false).reduce((s, r) => s + num(r.сумма), 0);

    return {
      конверты: envelopes, конверты_в_месяц: envMonth, конверты_процент: envPct,
      свободно_после_конвертов: free - envMonth, накопления: liquid, бизнес: business,
      план_доход: planIncome, ликвидные: liquid, активы: assets, долги: debts,
      чистый_капитал: assets - debts, доход: income, расходы: expenses, алименты: alimony,
      платежи_по_долгам: debtPay, обязательные: mandatory, взносы_в_цели: goalsMonth,
      свободно: free, операции_месяц: monthOps, аренда_переводом: rentTransfer,
      свободно_факт: income - alimony - debtPay - monthOps.траты - goalsMonth,
      траты_факт: monthOps.траты, траты_по_категориям: monthOps.по_категориям,
      переводы_факт: monthOps.переводы, наличные_факт: monthOps.наличные,
      подушка_мес: reserveMonths, подушка_цель: reserveNeed,
      подушка_не_хватает: Math.max(0, reserveNeed * mandatory - liquid),
      цели: goals,
      проверка: {
        обязательные: `${fmt0(expenses)} расходы + ${fmt0(alimony)} алименты + ${fmt0(debtPay)} долги`,
        свободно: `${fmt0(income)} доход − ${fmt0(mandatory)} обязательные − ${fmt0(goalsMonth)} цели`,
        подушка: `${fmt0(liquid)} деньги / ${fmt0(mandatory)} обязательные`,
      },
    };
  }

  function afford(d, price, name) {
    const s = summary(d);
    const target = s.подушка_цель, available = s.ликвидные, free = s.свободно, mandatory = s.обязательные;
    const after = available - price;
    const afterMonths = mandatory ? after / mandatory : null;
    const m = free > 0 ? Math.ceil(price / free) : null;
    let code, verdict;

    if (price > available) {
      code = "red"; verdict = "Денег не хватает: сумма больше свободных остатков.";
    } else if (s.подушка_мес >= target && afterMonths >= target) {
      if (price <= free) {
        code = "green"; verdict = "Можно сейчас: подушка в норме, сумма в пределах свободных денег месяца.";
      } else {
        code = "yellow"; verdict = `Можно, но это свободные деньги за ${m} мес. Подушка останется в норме.`;
      }
    } else if (afterMonths >= target) {
      code = "yellow"; verdict = "Можно: подушка останется в норме. Сейчас она ниже цели — покупка задержит восстановление.";
    } else if (s.подушка_мес >= target) {
      code = "orange"; verdict = "Лучше отложить: после покупки подушка упадёт ниже твоего минимума.";
    } else {
      code = "orange";
      verdict = `Подушка ${fmt1(s.подушка_мес)} мес. вместо ${target}. Покупка отложит её восстановление на ${m || 0} мес.`;
    }

    const options = [];
    if (m) options.push({ что: "Копить", детали: `${m} мес. по ${fmt0(Math.min(free, price))} ₽` });
    else options.push({ что: "Копить", детали: "свободных денег в месяц нет" });
    [3, 6, 12].forEach((n) => {
      const pay = price / n, left = free - pay;
      const tail = left >= 0 ? "свободные деньги останутся" : `не хватит ${fmt0(-left)} ₽ в месяц`;
      options.push({ что: `Рассрочка ${n} мес.`, детали: `${fmt0(pay)} ₽/мес — ${tail}` });
    });

    return {
      название: name, цена: price, код: code, вердикт: verdict,
      до: available, после: after, подушка_до: s.подушка_мес, подушка_после: afterMonths,
      подушка_цель: target,
      нужно_до_цели_сейчас: Math.max(0, target * mandatory - available),
      нужно_до_цели_после: Math.max(0, target * mandatory - after),
      варианты: options,
      цели: s.цели.filter((g) => g.в_месяц > 0).map((g) => ({
        название: g.название, сдвиг_мес: Math.ceil(price / g.в_месяц),
      })),
    };
  }

  // ---- GitHub ----
  async function getSha() {
    try {
      const r = await realFetch(API, {
        headers: { Authorization: "Bearer " + ghToken, Accept: "application/vnd.github+json" },
        cache: "no-store",
      });
      if (r.ok) { const j = await r.json(); sha = j.sha || null; }
      else sha = null;
    } catch (e) { sha = null; }
  }

  async function putVault(out) {
    if (!ghToken) throw new Error("нет доступа к GitHub");
    const body = {
      message: "vault " + new Date().toISOString(),
      content: b64(enc.encode(JSON.stringify(out))),
      branch: "main",
    };
    if (!sha) await getSha();
    if (sha) body.sha = sha;
    const headers = {
      Authorization: "Bearer " + ghToken,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    };
    let r = await realFetch(API, { method: "PUT", headers, body: JSON.stringify(body) });
    if (r.status === 409) {
      await getSha();
      body.sha = sha;
      r = await realFetch(API, { method: "PUT", headers, body: JSON.stringify(body) });
    }
    if (!r.ok) throw new Error("GitHub " + r.status);
    try { const j = await r.json(); if (j.content && j.content.sha) sha = j.content.sha; } catch (e) {}
  }

  async function loadVault(pw) {
    const r = await realFetch(VAULT_URL + "?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error("vault.json не найден");
    const v = await r.json();
    const k = await derive(pw, unb64(v.salt));
    const payload = await decryptObj(k, v.dataIv, v.data);
    let tok = dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(v.tokenIv) }, k, unb64(v.token)));
    try { tok = JSON.parse(tok); } catch (e) {}  // Python кладёт строку в JSON — снимаем кавычки
    vault = Object.assign({}, v, {
      выписка: payload.выписка || null,
      категории: payload.категории || CATEGORIES,
      car: payload.car || null,
    });
    key = k; ghToken = tok;
    data = normData(payload.данные || payload);
    // не ждём GitHub: страница должна открыться сразу, sha доберём перед записью
    getSha();
  }

  async function saveVault() {
    if (!key || !vault) throw new Error("хранилище не открыто");
    const payload = {
      данные: data,
      выписка: vault.выписка || null,
      категории: categoryList(),
      car: vault.car || null,
      updated: Math.floor(Date.now() / 1000),
    };
    const e = await encryptObj(key, payload);
    const out = {
      v: 1, salt: vault.salt, dataIv: e.iv, data: e.data,
      tokenIv: vault.tokenIv, token: vault.token, updated: payload.updated,
    };
    await putVault(out);
    vault = Object.assign({}, vault, out, {
      выписка: payload.выписка, категории: payload.категории, car: payload.car,
    });
  }

  function json(obj, status) {
    return new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  // ---- вход по паролю ----
  function gate() {
    const st = document.createElement("style");
    st.textContent = `#fin-gate{position:fixed;inset:0;z-index:9999;background:#141518;color:#e8e8ea;display:flex;align-items:center;justify-content:center;font:14px/1.4 -apple-system,"Segoe UI",Roboto,Arial,sans-serif}#fin-gate .b{background:#1e2024;border:1px solid #2c2f34;border-radius:12px;padding:20px;width:min(92vw,360px)}#fin-gate h2{margin:0 0 4px;font-size:17px}#fin-gate p{margin:0 0 14px;color:#9aa0a6;font-size:12px}#fin-gate input{width:100%;box-sizing:border-box;background:#141518;border:1px solid #2c2f34;border-radius:6px;padding:10px;color:#e8e8ea;font:inherit;margin-bottom:10px}#fin-gate button{width:100%;background:#3b82f6;color:#fff;border:0;border-radius:6px;padding:10px;font:600 14px inherit;cursor:pointer}#fin-gate .e{color:#e5484d;font-size:12px;min-height:16px;margin-top:8px}`;
    document.head.appendChild(st);
    const d = document.createElement("div");
    d.id = "fin-gate";
    d.innerHTML = `<div class="b"><h2>Финансы</h2><p>Введите пароль. Он один для всех устройств.</p><input id="fin-pw" type="password" autocomplete="current-password" placeholder="пароль"><button id="fin-go">Открыть</button><div class="e" id="fin-err"></div></div>`;
    document.body.appendChild(d);
    const go = async () => {
      const pw = document.getElementById("fin-pw").value;
      document.getElementById("fin-err").textContent = "";
      try {
        await loadVault(pw);
        try { localStorage.setItem(LS_PW, pw); } catch (e) {}
        d.remove();
        resolveReady();
      } catch (e) {
        document.getElementById("fin-err").textContent = "Неверный пароль или нет vault.json";
      }
    };
    document.getElementById("fin-go").onclick = go;
    document.getElementById("fin-pw").onkeydown = (e) => { if (e.key === "Enter") go(); };
    document.getElementById("fin-pw").focus();
  }

  // ---- перехват API страницы ----
  window.fetch = async function (url, opts) {
    const u = String(url);
    const method = (opts && opts.method) || "GET";
    try {
      if (u.indexOf("/api/state") === 0) {
        await ready;
        if (method === "GET") {
          return json({
            данные: data,
            итоги: summary(data),
            выписка: vault.выписка,
            смс: [],
            операции: data.операции || [],
            категории: categoryList(),
          });
        }
        const body = JSON.parse((opts && opts.body) || "{}");
        const d = body.данные || {};
        if (!Array.isArray(d.счета) || !Array.isArray(d.доходы) || !Array.isArray(d.расходы)) {
          return json({ ошибка: "в данных нет обязательных разделов" }, 400);
        }
        d.операции = Array.isArray(d.операции) ? d.операции : (data.операции || []);
        d.обновлено = body.обновлено || d.обновлено;
        data = normData(d);
        await saveVault();
        return json({ итоги: summary(data), операции: data.операции || [] });
      }
      if (u.indexOf("/api/ops") === 0) {
        await ready;
        const body = JSON.parse((opts && opts.body) || "{}");
        const ops = data.операции || [];
        const i = ops.findIndex((o) => o.id === body.id);
        if (i >= 0) {
          if (body.удалить) ops.splice(i, 1);
          else if (body.категория) ops[i].категория = body.категория;
        }
        await saveVault();
        return json({ ок: true, операции: ops, итоги: summary(data) });
      }
      if (u.indexOf("/api/afford") === 0) {
        await ready;
        const body = JSON.parse((opts && opts.body) || "{}");
        return json({ покупка: afford(data, num(body.цена), body.название || "Покупка") });
      }
      if (u.indexOf("/api/car") === 0) {
        await ready;
        return json(vault.car || {});
      }
      if (u.indexOf("/api/house") === 0) {
        await ready;
        return json({ дом: {} });
      }
    } catch (e) {
      return json({ ошибка: String(e && e.message || e) }, 500);
    }
    return realFetch(url, opts);
  };

  // ---- запуск ----
  (async function boot() {
    let saved = null;
    try { saved = localStorage.getItem(LS_PW); } catch (e) {}
    if (saved) {
      try {
        await loadVault(saved);
        resolveReady();
        return;
      } catch (e) {
        try { localStorage.removeItem(LS_PW); } catch (e2) {}
      }
    }
    gate();
  })();
})();
