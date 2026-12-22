/* ДНК-отчёт: расшифровка, интерфейс, поиск. Без внешних библиотек. */
(function () {
  'use strict';

  const LS_FIT = 'fit-vault-pw';
  const LS_DNA = 'dna-pw';
  const VAULT_URL = 'vault.json';
  const PAGE_SIZE = 48;

  const $ = (id) => document.getElementById(id);
  const gate = $('gate');
  const app = $('app');
  const gateForm = $('gate-form');
  const gatePw = $('gate-pw');
  const gateGo = $('gate-go');
  const gateErr = $('gate-err');
  const search = $('search');
  const sort = $('sort');
  const toggle = $('important-toggle');
  const chips = $('chips');
  const entryGrid = $('entry-grid');
  const resultsMeta = $('results-meta');
  const more = $('more');
  const empty = $('empty');
  const dialog = $('entry-dialog');
  const dialogContent = $('dialog-content');
  const dialogClose = $('dialog-close');

  let vault = null;
  let data = null;
  let sections = [];
  let entries = [];
  let byId = new Map();
  let booted = false;
  const state = { section: 'all', important: false, q: '', visible: PAGE_SIZE, sort: 'section' };

  const iconSvg = (name) => {
    const paths = {
      heart: '<path d="M20.8 5.8a5.2 5.2 0 0 0-7.4 0L12 7.2l-1.4-1.4a5.2 5.2 0 0 0-7.4 7.4L12 21l8.8-7.8a5.2 5.2 0 0 0 0-7.4Z"/><path d="M3.5 12.5h4l1.4-3 2.4 6 1.7-3h7.5"/>',
      leaf: '<path d="M20 4C11 4 5 8.5 5 15c0 2 .7 3.7 1.2 4.7 1.1.5 2.8.8 4.5.8 7 0 9.3-7 9.3-16.5Z"/><path d="M5 20 14.5 10.5"/>',
      dumbbell: '<path d="M6.5 8v8M3.5 10v4M17.5 8v8M20.5 10v4M6.5 12h11"/>',
      spark: '<path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z"/><path d="m19 16 .7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z"/>',
      pill: '<rect x="4" y="8" width="16" height="8" rx="4" transform="rotate(-45 12 12)"/><path d="m8.2 8.2 7.6 7.6"/>',
      globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>'
    };
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || paths.heart) + '</svg>';
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cap = (s) => { const v = String(s == null ? '' : s); return v ? v[0].toUpperCase() + v.slice(1) : v; };
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  const nf = new Intl.NumberFormat('ru-RU');
  const fmt = (n) => nf.format(n);
  const formatDate = (s) => {
    if (!s) return '';
    const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[3] + '.' + m[2] + '.' + m[1] : String(s);
  };

  const b64bytes = (s) => {
    const bin = atob(String(s).replace(/\s/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  const deriveKey = async (pw, salt, iterations) => {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iterations || 300000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  };
  const decrypt = async (pw, v) => {
    const key = await deriveKey(pw, b64bytes(v.salt), v.iterations);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64bytes(v.iv) }, key, b64bytes(v.data));
    return JSON.parse(new TextDecoder().decode(plain));
  };

  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

  function toneClass(e) {
    if (e.type === 'health') {
      if (e.level === 'high') return 'tone-danger';
      if (e.level === 'moderate') return 'tone-warn';
      if (e.level === 'carrier') return 'tone-purple';
      if (e.level === 'nodata') return 'tone-muted';
      return 'tone-normal';
    }
    if (e.type === 'diet') return e.level === 'high' ? 'tone-danger' : (e.level === 'moderate' ? 'tone-warn' : 'tone-normal');
    if (e.type === 'drug') return e.level === 'high' ? 'tone-warn' : (e.level === 'nodata' ? 'tone-muted' : 'tone-normal');
    if (e.type === 'ancestry') return 'tone-positive';
    return e.level === 'high' ? 'tone-positive' : (e.level === 'moderate' ? 'tone-normal' : 'tone-muted');
  }

  function cardClass(e) {
    let c = ['entry', 'level-' + e.level];
    if (e.type === 'health' && e.level === 'high') c.push('is-high-health');
    if ((e.type === 'sport' || e.type === 'abilities') && e.level === 'high') c.push('is-positive-high');
    if (e.type === 'drug' && e.level === 'high') c.push('is-drug-high');
    return c.join(' ');
  }

  function badge(e) {
    return '<span class="badge ' + toneClass(e) + '">' + esc(e.levelLabel) + '</span>';
  }

  function setGateError(msg) {
    gateErr.textContent = msg || '';
  }

  function showGate(msg) {
    gate.hidden = false;
    app.hidden = true;
    if (msg) setGateError(msg);
    setTimeout(() => { try { gatePw.focus(); } catch (e) {} }, 60);
  }

  async function unlockWith(pw) {
    const d = await decrypt(pw, vault);
    lsSet(LS_DNA, pw);
    return d;
  }

  async function onUnlocked(d) {
    data = d;
    gate.hidden = true;
    app.hidden = false;
    initApp();
    window.scrollTo(0, 0);
  }

  async function loadVault() {
    try {
      const r = await fetch(VAULT_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('vault.json');
      vault = await r.json();
    } catch (e) {
      showGate('Не удалось загрузить файл отчёта. Проверь соединение.');
      return;
    }
    const candidates = [lsGet(LS_DNA), lsGet(LS_FIT)].filter(Boolean);
    for (const pw of candidates) {
      try {
        const d = await unlockWith(pw);
        await onUnlocked(d);
        return;
      } catch (e) {}
    }
    showGate(candidates.length ? 'Пароль из тренировок не подошёл. Введи его ещё раз.' : '');
  }

  function setupGate() {
    gateForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const pw = gatePw.value;
      if (!pw) { setGateError('Введи пароль.'); gatePw.focus(); return; }
      if (!crypto.subtle) { setGateError('Нужен HTTPS-адрес.'); return; }
      gateGo.disabled = true;
      setGateError('');
      try {
        const d = await unlockWith(pw);
        await onUnlocked(d);
      } catch (e) {
        setGateError('Неверный пароль.');
        gateGo.disabled = false;
      }
    });
    if (!crypto.subtle) setGateError('Нужен HTTPS-адрес.');
  }

  function initApp() {
    if (booted) return;
    booted = true;
    const order = ['health','ancestry','diet','sport','abilities','drug'];
    sections = (data.sections || []).slice().sort((a,b) => order.indexOf(a.id) - order.indexOf(b.id));
    entries = sections.flatMap((s) => s.subsections.flatMap((sub) => sub.items.map((e) => Object.assign({}, e, { sectionTitle: s.title }))));
    byId = new Map(entries.map((e) => [e.id, e]));

    $('hero-patient').textContent = data.meta.patient || '';
    $('hero-sub').textContent = 'Образец ' + formatDate(data.meta.sampleDate) + ' · выгрузка ' + data.meta.exportDate + ' · ' + data.meta.unique + ' уникальных показателей';
    document.title = 'ДНК-отчёт — ' + (data.meta.patient || 'Генетика');

    renderHeroRing();
    renderStats();
    renderOverview();
    renderSections();
    renderChips();
    bindResults();
    bindDialog();
    renderResults();
  }

  // ---------- графика ----------
  function ringSvg(size, radius, stroke, segments, centerValue, centerLabel, withCenter) {
    const cx = size / 2, cy = size / 2;
    const c = 2 * Math.PI * radius;
    let offset = 0;
    const circles = segments.map((seg) => {
      const len = c * (seg.value / seg.total);
      const visible = Math.max(0, len - (seg.gap == null ? 3 : seg.gap));
      const dash = visible + ' ' + (c - visible);
      const el = '<circle class="ring-seg" cx="' + cx + '" cy="' + cy + '" r="' + radius + '" stroke="' + seg.color + '" stroke-dasharray="' + dash + '" stroke-dashoffset="' + (-offset) + '" transform="rotate(-90 ' + cx + ' ' + cy + ')"><title>' + esc(seg.label) + ' — ' + esc(seg.value) + '</title></circle>';
      offset += len;
      return el;
    }).join('');
    const center = '<circle class="ring-center" cx="' + cx + '" cy="' + cy + '" r="' + (radius - 25) + '"/>' +
      (withCenter === false ? '' : '<text class="ring-total" x="' + cx + '" y="' + (cy + 7) + '" text-anchor="middle">' + esc(centerValue) + '</text>' +
      '<text class="ring-label" x="' + cx + '" y="' + (cy + 27) + '" text-anchor="middle">' + esc(centerLabel) + '</text>');
    return '<svg viewBox="0 0 ' + size + ' ' + size + '" aria-label="' + esc(centerLabel) + '">' +
      '<circle class="ring-bg" cx="' + cx + '" cy="' + cy + '" r="' + radius + '" stroke-width="' + stroke + '"/>' +
      circles + center + '</svg>';
  }

  function renderHeroRing() {
    const colors = ['#28c7d8', '#6ee7d8', '#2d7fb5', '#b79cff', '#f0a45c', '#7fd4f0'];
    const total = data.meta.total || entries.length;
    const segments = sections.map((s, i) => ({ value: s.count, total, color: colors[i % colors.length], label: s.title, gap: 3 }));
    $('hero-ring').innerHTML = ringSvg(320, 123, 17, segments, fmt(total), 'результата');
  }

  function renderStats() {
    const h = data.stats.health || {};
    const carriers = entries.filter((e) => e.type === 'health' && e.level === 'carrier');
    const hintCarriers = carriers.map((e) => e.name).join(' · ');
    const stats = [
      { cls: '', label: 'записей', value: data.meta.total, hint: data.meta.unique + ' уникальных показателей' },
      { cls: '', label: 'разделов', value: sections.length, hint: 'Здоровье и происхождение' },
      { cls: '', label: 'высоких рисков', value: h.high || 0, hint: 'По здоровью' },
      { cls: '', label: 'носительства', value: h.carrier || 0, hint: hintCarriers || 'Наследственные мутации' }
    ];
    $('stats').innerHTML = stats.map((s) => '<div class="stat"><div class="stat-label">' + esc(s.label) + '</div><div class="stat-value">' + esc(s.value) + '</div><div class="stat-hint">' + esc(s.hint) + '</div></div>').join('');
  }

  function keyList(list) {
    return '<ul class="key-list">' + list.map((e) => '<li><button type="button" data-open="' + esc(e.id) + '">' + esc(e.name) + '</button></li>').join('') + '</ul>';
  }

  function renderOverview() {
    const h = data.stats.health || {};
    const health = entries.filter((e) => e.type === 'health');
    const highHealth = health.filter((e) => e.level === 'high');
    const moderateHealth = health.filter((e) => e.level === 'moderate');
    const carriers = health.filter((e) => e.level === 'carrier');
    const dietHigh = entries.filter((e) => e.type === 'diet' && e.level === 'high');
    const sportHigh = entries.filter((e) => e.type === 'sport' && e.level === 'high');
    const abilitiesHigh = entries.filter((e) => e.type === 'abilities' && e.level === 'high');
    const drug = entries.filter((e) => e.type === 'drug');
    const drugAttention = drug.filter((e) => e.important);
    const drugTox = drug.filter((e) => (e.tags || []).includes('Высокий риск побочных эффектов'));
    const drugEff = drug.filter((e) => (e.tags || []).includes('Низкая эффективность'));
    const drugDose = drug.filter((e) => (e.tags || []).some((t) => String(t).startsWith('Дозировка')));

    const donutSegments = [
      { label: 'Высокий риск', value: h.high || 0, color: '#ff7373', total: (h.high || 0) + (h.moderate || 0) + (h.carrier || 0) + (h.nodata || 0) },
      { label: 'Умеренный риск', value: h.moderate || 0, color: '#f0a45c', total: (h.high || 0) + (h.moderate || 0) + (h.carrier || 0) + (h.nodata || 0) },
      { label: 'Носительство', value: h.carrier || 0, color: '#b79cff', total: (h.high || 0) + (h.moderate || 0) + (h.carrier || 0) + (h.nodata || 0) },
      { label: 'Нет данных', value: h.nodata || 0, color: '#7d8f9f', total: (h.high || 0) + (h.moderate || 0) + (h.carrier || 0) + (h.nodata || 0) }
    ];
    const donut = ringSvg(160, 58, 14, donutSegments, '', '', false);
    const legend = donutSegments.map((s) => '<div><span><i style="background:' + s.color + '"></i>' + esc(s.label) + '</span><b>' + esc(s.value) + '</b></div>').join('');

    const maxBar = Math.max(1, drugAttention.length, drugTox.length, drugEff.length, drugDose.length);
    const bar = (label, value, cls) => '<div class="bar-row"><div><div class="bar-label"><span>' + esc(label) + '</span></div><div class="bar-track"><div class="bar-fill ' + cls + '" style="width:' + Math.max(2, Math.round(value / maxBar * 100)) + '%"></div></div></div><strong>' + esc(value) + '</strong></div>';
    const bars = [
      bar('Высокий риск побочных', drugTox.length, 'red'),
      bar('Низкая эффективность', drugEff.length, 'orange'),
      bar('Нестандартная дозировка', drugDose.length, 'orange'),
      bar('Требуют внимания', drugAttention.length, '')
    ].join('');

    const ancestry = entries.filter((e) => e.type === 'ancestry');
    const ancestryCards = ancestry.map((e) => '<div class="ancestry-item"><span>' + esc(e.name) + '</span><strong>' + esc(cap(e.summary)) + '</strong></div>').join('');
    const ancestryPanel = '<article class="panel panel-pad ancestry-panel" id="ancestry">' +
      '<div class="panel-kicker"><div><p class="eyebrow">ПРОИСХОЖДЕНИЕ</p><h3>Ваши предки</h3></div><button type="button" class="panel-link" data-section="ancestry">Открыть раздел →</button></div>' +
      '<div class="ancestry-grid">' + ancestryCards + '</div>' +
      '<p class="panel-note">Y- и митохондриальная линии, гены неандертальцев и этнический состав. Нажми на карточку, чтобы открыть раздел.</p>' +
      '</article>';
    $('overview-grid').innerHTML =
      '<article class="panel panel-pad">' +
        '<div class="panel-kicker"><div><p class="eyebrow">ЗДОРОВЬЕ</p><h3>Что требует внимания</h3></div></div>' +
        '<div class="donut-wrap"><div class="donut" style="position:relative">' + donut + '<div class="donut-center"><div><strong>' + fmt((h.high || 0) + (h.moderate || 0) + (h.carrier || 0) + (h.nodata || 0)) + '</strong><span>показателей</span></div></div></div><div class="donut-legend">' + legend + '</div></div>' +
        '<p class="panel-note">Остальные ' + esc(h.low || 0) + ' показателей — низкий риск или мутации не обнаружены.</p>' +
      '</article>' +
      '<article class="panel panel-pad">' +
        '<div class="panel-kicker"><div><p class="eyebrow">ЛЕКАРСТВА</p><h3>' + esc(drugAttention.length) + ' препаратов требуют внимания</h3></div></div>' +
        '<div class="bars">' + bars + '</div>' +
        '<p class="panel-note">Всего ' + esc(drug.length) + ' уникальных препаратов. Нажми на карточку, чтобы увидеть маркеры.</p>' +
      '</article>' +
      ancestryPanel +
      '<article class="panel panel-pad key-panel">' +
        '<div class="panel-kicker"><div><p class="eyebrow">КЛЮЧЕВЫЕ НАХОДКИ</p><h3>Что важно знать</h3></div></div>' +
        '<div class="key-grid">' +
          '<div><p class="key-title danger">Высокий риск</p>' + keyList(highHealth) + '<p class="key-title purple" style="margin-top:20px">Носительство</p>' + keyList(carriers) + '</div>' +
          '<div><p class="key-title orange">Умеренный риск</p>' + keyList(moderateHealth) + '<p class="key-title orange" style="margin-top:20px">Питание: высокий риск</p>' + keyList(dietHigh) + '</div>' +
          '<div><p class="key-title">Спорт: высокая предрасположенность</p>' + keyList(sportHigh) + '<p class="key-title" style="margin-top:20px">Способности: высокая предрасположенность</p>' + keyList(abilitiesHigh) + '</div>' +
        '</div>' +
      '</article>';
  }

  function renderSections() {
    $('section-grid').innerHTML = sections.map((s) =>
      '<button type="button" class="section-card" data-section="' + esc(s.id) + '" aria-label="' + esc(s.title) + '">' +
        '<div class="section-card-top"><span class="section-card-icon">' + iconSvg(s.icon) + '</span><span class="section-card-count">' + esc(s.count) + '</span></div>' +
        '<div><h3>' + esc(s.title) + '</h3><p>' + esc(s.description || '') + '</p><span class="card-link">Смотреть карточки →</span></div>' +
      '</button>'
    ).join('');
  }

  function renderChips() {
    const total = data.meta.total || entries.length;
    let html = '<button type="button" class="chip chip-all' + (state.section === 'all' ? ' on' : '') + '" data-section="all">Все <b>' + total + '</b></button>';
    html += sections.map((s) => '<button type="button" class="chip' + (state.section === s.id ? ' on' : '') + '" data-section="' + esc(s.id) + '">' + esc(s.title) + ' <b>' + s.count + '</b></button>').join('');
    chips.innerHTML = html;
  }

  function updateChips() {
    chips.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', b.dataset.section === state.section));
  }

  function filtered() {
    let list = entries;
    if (state.section !== 'all') list = list.filter((e) => e.sectionId === state.section);
    if (state.important) list = list.filter((e) => e.important);
    if (state.q) {
      const q = norm(state.q);
      list = list.filter((e) => norm(e.searchText || '').includes(q));
    }
    return list;
  }

  function entryCard(e) {
    const tags = (e.tags || []).slice(0, 3).map((t) => '<span class="entry-tag">' + esc(t) + '</span>').join('');
    return '<button type="button" class="' + cardClass(e) + '" data-id="' + esc(e.id) + '" aria-label="' + esc(e.name) + '">' +
      '<span class="entry-top"><span class="entry-section">' + esc(e.sectionTitle) + '</span>' + badge(e) + '</span>' +
      '<h3>' + esc(e.name) + '</h3>' +
      (e.type === 'ancestry' ? '' : '<p class="entry-group">' + esc(e.group) + '</p>') +
      (e.summary ? '<p class="entry-summary">' + esc(cap(e.summary)) + '</p>' : '') +
      '<span class="entry-tags">' + tags + '<span class="entry-arrow">→</span></span>' +
    '</button>';
  }

  function renderResults() {
    const list = filtered().slice();
    const rankHigh = { high: 0, moderate: 1, carrier: 2, low: 3, normal: 3, nodata: 4, info: 5 };
    const rankLow = { low: 0, normal: 0, carrier: 1, moderate: 2, high: 3, nodata: 4, info: 5 };
    if (state.sort !== 'section') {
      const rank = state.sort === 'low' ? rankLow : rankHigh;
      list.sort((a, b) => (rank[a.level] == null ? 9 : rank[a.level]) - (rank[b.level] == null ? 9 : rank[b.level]));
    }
    const shown = list.slice(0, state.visible);
    if (!list.length) {
      entryGrid.innerHTML = '';
      resultsMeta.innerHTML = 'Найдено <strong>0</strong>';
      empty.hidden = false;
      more.hidden = true;
      return;
    }
    empty.hidden = true;
    entryGrid.innerHTML = shown.map(entryCard).join('');
    if (list.length === entries.length && state.visible >= list.length) {
      resultsMeta.innerHTML = 'Показано <strong>' + fmt(list.length) + '</strong> из <strong>' + fmt(entries.length) + '</strong>';
    } else if (list.length === entries.length) {
      resultsMeta.innerHTML = 'Показано <strong>' + fmt(shown.length) + '</strong> из <strong>' + fmt(entries.length) + '</strong>';
    } else {
      resultsMeta.innerHTML = 'Найдено <strong>' + fmt(list.length) + '</strong>' + (shown.length < list.length ? ' · показано ' + fmt(shown.length) : '');
    }
    more.hidden = shown.length >= list.length;
    if (!more.hidden) more.textContent = 'Показать ещё ' + fmt(list.length - shown.length);
  }

  function bindResults() {
    chips.addEventListener('click', (ev) => {
      const b = ev.target.closest('.chip');
      if (!b) return;
      state.section = b.dataset.section || 'all';
      state.visible = PAGE_SIZE;
      updateChips();
      renderResults();
      document.getElementById('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    search.addEventListener('input', () => {
      state.q = search.value;
      state.visible = PAGE_SIZE;
      renderResults();
    });
    sort.addEventListener('change', () => {
      state.sort = sort.value;
      state.visible = PAGE_SIZE;
      renderResults();
    });
    toggle.addEventListener('click', () => {
      state.important = !state.important;
      toggle.setAttribute('aria-pressed', state.important ? 'true' : 'false');
      state.visible = PAGE_SIZE;
      renderResults();
    });
    more.addEventListener('click', () => {
      state.visible += PAGE_SIZE;
      renderResults();
    });
    $('reset').addEventListener('click', () => {
      state.section = 'all'; state.important = false; state.q = ''; state.visible = PAGE_SIZE; state.sort = 'section';
      search.value = ''; sort.value = 'section';
      toggle.setAttribute('aria-pressed', 'false');
      updateChips();
      renderResults();
    });
    document.getElementById('section-grid').addEventListener('click', (ev) => {
      const b = ev.target.closest('.section-card');
      if (!b) return;
      state.section = b.dataset.section || 'all';
      state.important = false;
      state.q = '';
      state.visible = PAGE_SIZE;
      search.value = '';
      toggle.setAttribute('aria-pressed', 'false');
      updateChips();
      renderResults();
      document.getElementById('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('overview-grid').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-open]');
      if (b) { openEntry(b.dataset.open); return; }
      const sec = ev.target.closest('[data-section]');
      if (sec) {
        state.section = sec.dataset.section || 'all';
        state.important = false; state.q = ''; state.visible = PAGE_SIZE;
        search.value = ''; toggle.setAttribute('aria-pressed', 'false');
        updateChips(); renderResults();
        document.getElementById('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    entryGrid.addEventListener('click', (ev) => {
      const b = ev.target.closest('.entry');
      if (b) openEntry(b.dataset.id);
    });
  }

  // ---------- карточка ----------
  function tableHtml(m) {
    const head = '<thead><tr>' + (m.columns || []).map((c) => '<th>' + esc(c) + '</th>').join('') + '</tr></thead>';
    const body = '<tbody>' + (m.rows || []).map((r) => '<tr>' + r.map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody>';
    return '<div class="table-wrap"><table>' + head + body + '</table></div>';
  }

  function block(title, html, cls) {
    if (!html) return '';
    return '<div class="dialog-block ' + (cls || '') + '"><h3>' + esc(title) + '</h3><div class="content">' + html + '</div></div>';
  }

  function renderDetail(e) {
    const tags = (e.tags || []).map((t) => '<span class="badge tone-muted">' + esc(t) + '</span>').join('');
    let html = '<div class="dialog-hero">' +
      '<p class="eyebrow">' + esc(e.type === 'ancestry' ? e.sectionTitle : e.sectionTitle + ' · ' + e.group) + '</p>' +
      '<h2>' + esc(e.name) + '</h2>' +
      '<div class="tags">' + badge(e) + tags + '</div>' +
      (e.summary ? '<p class="summary">' + esc(cap(e.summary)) + '</p>' : '') +
      '</div>';
    html += block('Коротко', e.short);
    html += block('Описание', e.description);
    (e.details || []).forEach((d) => { html += block(d.title || '', d.html || ''); });
    if (e.recommendation && (e.recommendation.full || e.recommendation.short)) {
      let rec = '<div class="rec-box">';
      if (e.recommendation.full) rec += e.recommendation.full;
      if (e.recommendation.short && e.recommendation.short !== e.recommendation.full) rec += (e.recommendation.full ? '<div class="rec-short content">' : '<div class="content">') + e.recommendation.short + '</div>';
      rec += '</div>';
      html += '<div class="dialog-block"><h3>Рекомендация</h3>' + rec + '</div>';
    }
    (e.markers || []).forEach((m) => {
      html += '<div class="dialog-block"><h3>' + esc(m.title || 'Генетические маркеры') + '</h3>' + tableHtml(m) + '</div>';
    });
    if (!e.short && !e.description && !(e.details || []).length && !(e.markers || []).length) {
      html += block('Описание', '<p>Для этой записи нет дополнительного текста.</p>');
    }
    html += '<div class="dialog-foot">Источник: Genotek · зашифрованные данные личного кабинета.<br>Не является медицинским заключением. Обсуждайте результаты с врачом.</div>';
    return html;
  }

  function openEntry(id) {
    const e = byId.get(id);
    if (!e) return;
    dialogContent.innerHTML = renderDetail(e);
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    dialogContent.scrollTop = 0;
  }

  function closeDialog() {
    if (dialog.open) dialog.close();
    document.body.style.overflow = '';
  }

  function bindDialog() {
    dialogClose.addEventListener('click', closeDialog);
    dialog.addEventListener('click', (ev) => { if (ev.target === dialog) closeDialog(); });
    dialog.addEventListener('close', () => { document.body.style.overflow = ''; });
  }

  setupGate();
  loadVault();
})();
