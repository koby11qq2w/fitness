(function () {
  'use strict';

  const data = window.TRIP_DATA;
  if (!data) return;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const money = (n) => new Intl.NumberFormat('ru-RU').format(n) + ' ₽';

  function todayId() {
    const d = new Date();
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const day = d.getDate();
    if (y === 2026 && m === 12 && day >= 30) return day === 30 ? '30.12' : '31.12';
    if (y === 2027 && m === 1 && day <= 5) return '0' + day + '.01';
    return null;
  }

  const today = todayId();
  let selectedDay = today || 'all';
  let mapDay = today || '31.12';
  let currentView = 'plan';
  let map = null;
  let mapLayer = null;

  /* ---------- Расписание ---------- */
  function renderDayChips() {
    const root = $('#day-chips');
    root.innerHTML = '';
    const items = [{ id: 'all', label: 'Все' }].concat(data.days.map((d) => ({ id: d.id, label: d.id })));
    items.forEach((it) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'day-chip' + (selectedDay === it.id ? ' on' : '');
      b.textContent = it.label;
      b.setAttribute('aria-pressed', selectedDay === it.id ? 'true' : 'false');
      b.addEventListener('click', () => {
        selectedDay = it.id;
        renderDayChips();
        renderDays();
      });
      root.appendChild(b);
    });
  }

  function dayCard(day) {
    const el = document.createElement('article');
    el.className = 'day' + (day.id === today ? ' today' : '');
    const items = day.items.map((it) => (
      '<div class="tl-item">' +
        '<div class="tl-time">' + esc(it.time) + '</div>' +
        '<div>' +
          '<div class="tl-title">' + esc(it.title) + '</div>' +
          (it.note ? '<div class="tl-note">' + esc(it.note) + '</div>' : '') +
        '</div>' +
      '</div>'
    )).join('');
    const routeLinks = (day.yandex || []).map((l) =>
      '<a class="route-link" href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.label) + ' ↗</a>'
    ).join('');
    el.innerHTML =
      '<div class="day-head">' +
        '<div>' +
          '<div class="day-weekday">' + esc(day.weekday) + '</div>' +
          '<div class="day-date">' + esc(day.id) + '</div>' +
        '</div>' +
        (day.id === today ? '<span class="today-badge">сегодня</span>' : '') +
      '</div>' +
      '<h3 class="day-title">' + esc(day.title) + '</h3>' +
      '<p class="day-summary">' + esc(day.summary) + '</p>' +
      (routeLinks ? '<div class="day-links"><span class="day-links-label">Яндекс.Карты:</span>' + routeLinks + '</div>' : '') +
      '<div class="timeline">' + items + '</div>';
    return el;
  }

  function renderDays() {
    const root = $('#days');
    root.innerHTML = '';
    const days = selectedDay === 'all' ? data.days : data.days.filter((d) => d.id === selectedDay);
    if (!days.length) {
      root.innerHTML = '<div class="panel">На этот день пока нет расписания.</div>';
      return;
    }
    days.forEach((day) => root.appendChild(dayCard(day)));
  }

  /* ---------- Траты ---------- */
  function renderBudget() {
    const cards = [
      { label: 'Оплачено', value: money(data.budget.paid), hint: 'отели', cls: 'ok' },
      { label: 'Еда', value: money(data.budget.food), hint: 'по средним чекам', cls: 'info' },
      { label: 'Билеты', value: money(data.ticketsTotal), hint: 'Охта, Спас, Исаакий, Петергоф', cls: 'warn' },
      { label: 'Итого', value: data.budget.totalWithRoad, hint: 'с дорогой и парковкой', cls: 'total' }
    ];
    $('#budget-cards').innerHTML = cards.map((c) => (
      '<div class="card ' + esc(c.cls) + '">' +
        '<div class="label">' + esc(c.label) + '</div>' +
        '<div class="value">' + esc(c.value) + '</div>' +
        '<div class="hint2">' + esc(c.hint) + '</div>' +
      '</div>'
    )).join('');

    const rows = data.budget.rows.map((r) => (
      '<tr>' +
        '<td>' + esc(r.label) + (r.note ? '<span class="row-note">' + esc(r.note) + '</span>' : '') + '</td>' +
        '<td>' + esc(r.value) + '</td>' +
      '</tr>'
    )).join('');
    $('#budget-table').innerHTML =
      '<table class="budget-table">' +
        '<thead><tr><th>Статья</th><th>Сумма</th></tr></thead>' +
        '<tbody>' +
          rows +
          '<tr class="total"><td>Итого без дороги</td><td>' + esc(data.budget.totalNoRoad) + '</td></tr>' +
          '<tr class="road"><td>Дорога</td><td>' + esc(data.budget.road) + '</td></tr>' +
          '<tr class="total"><td>Всего с дорогой</td><td>' + esc(data.budget.totalWithRoad) + '</td></tr>' +
        '</tbody>' +
      '</table>';
    $('#budget-note').textContent = data.budget.note;
    $('#tickets-total').textContent = 'известно ' + money(data.ticketsTotal);

    $('#tickets').innerHTML = data.tickets.map((t) => (
      '<div class="ticket">' +
        '<div class="ticket-main">' +
          '<div class="ticket-name">' + esc(t.name) + '</div>' +
          '<div class="ticket-note">' + esc(t.note) + '</div>' +
          (t.url
            ? '<a class="ticket-link" href="' + esc(t.url) + '" target="_blank" rel="noopener">' + esc(t.link) + ' ↗</a>'
            : '') +
        '</div>' +
        '<div class="ticket-price">' + esc(t.price) + '</div>' +
      '</div>'
    )).join('');
  }

  /* ---------- Карта ---------- */
  function markerIcon(type) {
    return L.divIcon({
      className: 'trip-pin',
      html: '<span class="pin ' + esc(type) + '"></span>',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
      popupAnchor: [0, -10]
    });
  }

  function renderMapChips() {
    const root = $('#map-chips');
    if (!root) return;
    root.innerHTML = '';
    const items = [{ id: 'all', label: 'Петербург' }]
      .concat(data.days.map((d) => ({ id: d.id, label: d.id === '30.12' ? '30.12 · Новгород' : d.id })));
    items.forEach((it) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'day-chip' + (mapDay === it.id ? ' on' : '');
      b.textContent = it.label;
      b.setAttribute('aria-pressed', mapDay === it.id ? 'true' : 'false');
      b.addEventListener('click', () => {
        mapDay = it.id;
        renderMapChips();
        refreshMap();
      });
      root.appendChild(b);
    });
  }

  function hotelView() {
    return [58.5226888, 31.2893430];
  }

  function refreshMap() {
    if (!map || !mapLayer) return;
    mapLayer.clearLayers();

    const spbDays = new Set(['31.12', '01.01', '02.01', '03.01', '04.01', '05.01']);
    const places = mapDay === 'all'
      ? data.places.filter((p) => p.days.some((d) => spbDays.has(d)))
      : data.places.filter((p) => p.days.includes(mapDay));

    const bounds = L.latLngBounds([]);
    places.forEach((p) => {
      const marker = L.marker(p.coords, {
        icon: markerIcon(p.type),
        title: p.name,
        keyboard: true
      }).bindPopup(
        '<div class="map-pop"><b>' + esc(p.name) + '</b><span>' + esc(p.note) + '</span></div>'
      );
      marker.addTo(mapLayer);
      bounds.extend(p.coords);
    });

    const dayRoutes = (data.routes && data.routes.byDay && data.routes.byDay[mapDay]) || [];
    dayRoutes.forEach((route) => {
      const style = route.mode === 'auto'
        ? { color: '#5ec8f2', weight: 3, opacity: 0.8 }
        : route.mode === 'evening'
          ? { color: '#f7a8d8', weight: 2, opacity: 0.8, dashArray: '5,7' }
          : { color: '#f7a8d8', weight: 3, opacity: 0.82 };
      const line = L.polyline(route.points, Object.assign({ interactive: false }, style));
      line.addTo(mapLayer);
      route.points.forEach((c) => bounds.extend(c));
    });

    if (mapDay === '30.12') {
      map.setView(hotelView(), 14);
    } else if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [18, 18], maxZoom: 15 });
    }
  }

  function ensureMap() {
    if (map) return;
    if (!window.L) {
      $('#map-fallback').hidden = false;
      return;
    }
    try {
      map = L.map('map', {
        zoomControl: true,
        scrollWheelZoom: false,
        attributionControl: true,
        preferCanvas: true
      });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(map);
      mapLayer = L.layerGroup().addTo(map);
      map.setView([59.930, 30.330], 12);
      refreshMap();
    } catch (e) {
      $('#map-fallback').hidden = false;
      console.error(e);
    }
  }

  /* ---------- Вкладки ---------- */
  function setView(view, updateHash) {
    if (!['plan', 'budget', 'map'].includes(view)) view = 'plan';
    currentView = view;
    $$('#viewtabs button').forEach((b) => {
      const on = b.dataset.v === view;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('.view').forEach((section) => {
      section.hidden = section.id !== 'view-' + view;
    });
    if (updateHash && location.hash !== '#' + view) {
      try { history.replaceState(null, '', '#' + view); } catch (e) {}
    }
    if (view === 'map') {
      ensureMap();
      if (map) {
        setTimeout(() => map.invalidateSize(), 60);
      }
    }
  }

  /* ---------- Старт ---------- */
  renderDayChips();
  renderDays();
  renderBudget();
  renderMapChips();

  $$('#viewtabs button').forEach((b) => {
    b.addEventListener('click', () => setView(b.dataset.v, true));
  });

  const initial = location.hash.replace('#', '');
  setView(['plan', 'budget', 'map'].includes(initial) ? initial : 'plan', false);

  window.addEventListener('hashchange', () => {
    const v = location.hash.replace('#', '');
    if (['plan', 'budget', 'map'].includes(v) && v !== currentView) setView(v, false);
  });
})();
