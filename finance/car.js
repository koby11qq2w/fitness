const money = (n) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(Math.round(n || 0)) + " ₽";
const money1 = (n) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(n || 0);

async function init() {
  const r = await fetch("/api/car");
  const d = await r.json();
  document.getElementById("sub").textContent =
    `пробег ${new Intl.NumberFormat("ru-RU").format(d.пробег)} км · ${d.заправок} заправок · ${money1(d.расход_л_100)} л/100 км`;

  document.getElementById("car-cards").innerHTML = `
    <div class="card"><div class="label">Потрачено всего</div><div class="value">${money(d.всего)}</div>
      <div class="hint">с топливом, за всё время в Fuelio</div></div>
    <div class="card"><div class="label">Сервис и ремонт</div><div class="value">${money(d.сервис)}</div>
      <div class="hint">${(d.сервис / d.всего * 100).toFixed(0)}% всех расходов</div></div>
    <div class="card"><div class="label">Топливо</div><div class="value">${money(d.топливо)}</div>
      <div class="hint">${money1(d.стоимость_км_топливо)} ₽ за километр</div></div>
    <div class="card"><div class="label">За 2026 год</div><div class="value">${money(d.за_2026)}</div>
      <div class="hint">сервис ${money(d.за_2026_сервис)} + топливо ${money(d.за_2026_топливо)}</div></div>`;

  const monthly = d.авто_в_месяц || 0;
  const saved = d.на_авто || 0;
  const plans = (d.планы || []).map((p) => {
    const max = p.максимум || 0;
    const pct = max ? Math.min(100, saved / max * 100) : 0;
    const need = Math.max(0, max - saved);
    const months = monthly > 0 ? Math.ceil(need / monthly) : null;
    return `<div class="goal">
      <div class="top-line"><strong>${p.название}</strong>
        <span class="goal-num">${money(p.минимум)} – ${money(p.максимум)}</span></div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="top-line" style="margin-top:6px">
        <span class="goal-num">в конверте «Авто» ${money(saved)} из ${money(max)}</span>
        <span class="goal-num">${months ? `накопится за ${months} мес.` : "задай процент на авто"}</span>
      </div></div>`;
  }).join("");

  document.getElementById("panel-plans").innerHTML = `
    <h2>Что нужно сделать</h2>
    ${plans || "<p class='muted'>Планов нет.</p>"}
    <p class="muted" style="font-size:12px;margin:10px 0 0">
      Деньги берутся из конверта «Авто»: ${money(monthly)} в месяц. Поменять процент — на странице «Финансы».
    </p>`;

  const rows = (d.история || []).slice().sort((a, b) => b.дата.localeCompare(a.дата)).map((h) => `<tr>
      <td style="width:110px">${h.дата.split("-").reverse().join(".")}</td>
      <td>${h.работа}${h.заметка ? `<div class="muted" style="font-size:12px">${h.заметка}</div>` : ""}</td>
      <td class="num muted">${h.км ? new Intl.NumberFormat("ru-RU").format(h.км) + " км" : ""}</td></tr>`).join("");

  document.getElementById("panel-history").innerHTML = `
    <h2>История работ из Fuelio</h2>
    <table><thead><tr><th>Дата</th><th>Работа</th><th class="num">Пробег</th></tr></thead><tbody>${rows}</tbody></table>`;
}

init();
