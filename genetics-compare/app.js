/* Сравнение двух ДНК-отчётов. Данные — два уже зашифрованных vault.json. */
(function () {
  'use strict';

  const LS_FIT = 'fit-vault-pw';
  const LS_DNA = 'dna-pw';
  const VAULT_T = '../genetics/vault.json';
  const VAULT_K = '../genetics-kristina/vault.json';
  const MAPS_URL = '../genetics-kristina/maps.json';
  const PAGE_SIZE = 48;
  const SECTION_ORDER = ['health', 'diet', 'sport', 'abilities', 'drug', 'ancestry'];
  const TAB_ORDER = ['overview', 'health', 'diet', 'sport', 'abilities', 'drug', 'origin', 'all'];
  const SECTION_TAB = { health: 'Здоровье', diet: 'Питание', sport: 'Спорт', abilities: 'Способности', drug: 'Лекарства' };
  const SECTION_TITLE = {
    health: 'Риски заболеваний', diet: 'Питание', sport: 'Спорт', abilities: 'Способности и характер',
    drug: 'Эффективность лекарств', ancestry: 'Происхождение'
  };

  const $ = (id) => document.getElementById(id);
  const gate = $('gate');
  const app = $('app');
  const gateForm = $('gate-form');
  const gatePw = $('gate-pw');
  const gateErr = $('gate-err');
  const tabs = $('tabs');
  const overview = $('overview');
  const originSection = $('origin');
  const listSection = $('list');
  const search = $('search');
  const filter = $('filter');
  const sort = $('sort');
  const listGrid = $('list-grid');
  const resultsMeta = $('results-meta');
  const more = $('more');
  const empty = $('empty');
  const dialog = $('detail');
  const dialogContent = $('detail-content');
  const dialogClose = $('detail-close');

  let vaults = {};
  let maps = null;
  let T = null;
  let K = null;
  let tEntries = [], kEntries = [];
  let tById = new Map(), kById = new Map();
  let all = [];
  let S = null;
  let booted = false;
  const state = { tab: 'overview', filter: 'all', q: '', sort: 'section', visible: PAGE_SIZE };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cap = (s) => { const v = String(s == null ? '' : s); return v ? v[0].toUpperCase() + v.slice(1) : v; };
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  const nf = new Intl.NumberFormat('ru-RU');
  const fmt = (n) => nf.format(n);
  const formatDate = (s) => {
    if (!s) return '';
    const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[3] + '.' + m[2] + '.' + m[1] : String(s);
  };
  function plural(n, one, few, many) {
    const m10 = Math.abs(n) % 10, m100 = Math.abs(n) % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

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
  const setGateError = (msg) => { gateErr.textContent = msg || ''; };
  const showGate = (msg) => {
    gate.hidden = false; app.hidden = true;
    if (msg) setGateError(msg);
    setTimeout(() => { try { gatePw.focus(); } catch (e) {} }, 60);
  };

  async function unlockWith(pw) {
    const [t, k] = await Promise.all([decrypt(pw, vaults.t), decrypt(pw, vaults.k)]);
    lsSet(LS_DNA, pw);
    return { t, k };
  }

  async function load() {
    try {
      const [rt, rk, rm] = await Promise.all([
        fetch(VAULT_T + '?t=' + Date.now(), { cache: 'no-store' }),
        fetch(VAULT_K + '?t=' + Date.now(), { cache: 'no-store' }),
        fetch(MAPS_URL + '?t=' + Date.now(), { cache: 'no-store' }).catch(() => null)
      ]);
      if (!rt.ok || !rk.ok) throw new Error('vault');
      vaults.t = await rt.json();
      vaults.k = await rk.json();
      if (rm && rm.ok) maps = await rm.json();
    } catch (e) {
      showGate('Не удалось загрузить данные сравнения. Проверь соединение.');
      return;
    }
    const candidates = [lsGet(LS_DNA), lsGet(LS_FIT)].filter(Boolean);
    for (const pw of candidates) {
      try {
        const d = await unlockWith(pw);
        T = d.t; K = d.k;
        await onUnlocked();
        return;
      } catch (e) {}
    }
    showGate(candidates.length ? 'Пароль дневника не подошёл. Введи его ещё раз.' : '');
  }

  async function onUnlocked() {
    gate.hidden = true;
    app.hidden = false;
    build();
    renderHero();
    renderOverview();
    renderOrigin();
    bind();
    showTab('overview', false);
    window.scrollTo(0, 0);
  }

  function flatten(report, who) {
    const out = [];
    (report.sections || []).forEach((s) => {
      (s.subsections || []).forEach((sub) => {
        (sub.items || []).forEach((item) => {
          out.push(Object.assign({}, item, { section: s.id, sectionTitle: s.title, group: item.group || sub.title || '', who: who }));
        });
      });
    });
    return out;
  }

  function build() {
    tEntries = flatten(T, 'tim');
    kEntries = flatten(K, 'kristina');
    tById = new Map(tEntries.map((e) => [e.id, e]));
    kById = new Map(kEntries.map((e) => [e.id, e]));
    const ids = tEntries.map((e) => e.id).concat(kEntries.filter((e) => !tById.has(e.id)).map((e) => e.id));
    all = ids.map((id, index) => {
      const t = tById.get(id) || null;
      const k = kById.get(id) || null;
      const base = t || k;
      return {
        id: id, name: base.name, group: base.group || '', section: base.section, sectionTitle: base.sectionTitle,
        t: t, k: k, index: index,
        diff: !!(t && k && t.level !== k.level),
        only: t && !k ? 'tim' : (!t && k ? 'kristina' : null),
        bothCarriers: !!(t && k && t.section === 'health' && t.level === 'carrier' && k.level === 'carrier'),
        important: !!(t && t.important || k && k.important),
        bothHigh: !!(t && k && t.level === 'high' && k.level === 'high'),
        search: norm([base.name, base.group || '', base.sectionTitle, t && t.summary, k && k.summary].join(' '))
      };
    });

    const by = (sec) => all.filter((i) => i.section === sec);
    const count = (list, fn) => list.filter(fn).length;
    const common = all.filter((i) => i.t && i.k);
    const onlyT = all.filter((i) => i.only === 'tim');
    const onlyK = all.filter((i) => i.only === 'kristina');
    const diffs = all.filter((i) => i.diff);
    const carriers = all.filter((i) => i.bothCarriers);
    const highT = {}, highK = {}, diffBy = {}, commonBy = {}, onlyTBy = {}, onlyKBy = {};
    SECTION_ORDER.forEach((sec) => {
      const arr = by(sec);
      highT[sec] = count(arr, (i) => i.t && i.t.level === 'high');
      highK[sec] = count(arr, (i) => i.k && i.k.level === 'high');
      diffBy[sec] = count(arr, (i) => i.diff);
      commonBy[sec] = count(arr, (i) => i.t && i.k);
      onlyTBy[sec] = count(arr, (i) => i.only === 'tim');
      onlyKBy[sec] = count(arr, (i) => i.only === 'kristina');
    });
    const tRegions = new Set(((T.ancestryGeo || {}).ethnic || {}).regions ? T.ancestryGeo.ethnic.regions.map((r) => r.code) : []);
    const kRegions = new Set(((K.ancestryGeo || {}).ethnic || {}).regions ? K.ancestryGeo.ethnic.regions.map((r) => r.code) : []);
    const commonRegions = Array.from(tRegions).filter((c) => kRegions.has(c));
    const sharedHigh = {};
    ['health', 'diet', 'sport', 'abilities', 'drug'].forEach((sec) => { sharedHigh[sec] = count(by(sec), (i) => i.bothHigh); });

    S = {
      common: common.length, onlyT: onlyT.length, onlyK: onlyK.length, diffs: diffs.length,
      carriers: carriers.length, carriersList: carriers, commonList: common, onlyTList: onlyT, onlyKList: onlyK,
      highT: highT, highK: highK, diffBy: diffBy, commonBy: commonBy, onlyTBy: onlyTBy, onlyKBy: onlyKBy,
      sharedHigh: sharedHigh, tRegions: tRegions, kRegions: kRegions, commonRegions: commonRegions,
      sharedEthnic: norm(((T.ancestryGeo || {}).ethnic || {}).label) === norm(((K.ancestryGeo || {}).ethnic || {}).label),
      tEthnic: (T.ancestryGeo || {}).ethnic || {}, kEthnic: (K.ancestryGeo || {}).ethnic || {},
      tGeo: T.ancestryGeo || {}, kGeo: K.ancestryGeo || {},
      total: { tim: T.meta.total, kristina: K.meta.total }
    };
  }

  function heroGenetics(D) {
    const g = D.ancestryGeo || {};
    const y = (g.y || {}).summary || '';
    const mt = (g.mt || {}).summary || '';
    const yLabel = /female/i.test(y) ? 'Y не определяется' : 'Y ' + y;
    return 'mtDNA ' + mt + ' · ' + yLabel;
  }

  function renderHero() {
    $('hero-tim-name').textContent = T.meta.patient || 'Тимофей';
    $('hero-tim-total').textContent = fmt(T.meta.total);
    $('hero-tim-high').textContent = fmt((T.stats.health || {}).high || 0);
    $('hero-tim-carriers').textContent = fmt((T.stats.health || {}).carrier || 0);
    $('hero-tim-genetics').textContent = heroGenetics(T);
    $('hero-k-name').textContent = K.meta.patient || 'Кристина';
    $('hero-k-total').textContent = fmt(K.meta.total);
    $('hero-k-high').textContent = fmt((K.stats.health || {}).high || 0);
    $('hero-k-carriers').textContent = fmt((K.stats.health || {}).carrier || 0);
    $('hero-k-genetics').textContent = heroGenetics(K);
    $('list-eyebrow').textContent = 'ВСЕ ПОКАЗАТЕЛИ';
    $('list-title').textContent = 'Полный список';
  }

  function summaryCard(value, label, hint, cls) {
    return '<div class="summary-card ' + (cls || '') + '"><strong>' + esc(value) + '</strong><span>' + esc(label) + '</span><small>' + esc(hint) + '</small></div>';
  }

  function carrierBlock() {
    const list = S.carriersList;
    if (!list.length) return '';
    const items = list.map((i) => '<button type="button" class="carrier-item" data-open="' + esc(i.id) + '"><span>' + esc(i.name) + '</span><b>оба носители</b></button>').join('');
    return '<div class="carrier-head"><div><p class="eyebrow">СОВПАДАЮЩИЕ НОСИТЕЛЬСТВА</p><h3>' + list.length + ' ' + esc(plural(list.length, 'общее носительство', 'общих носительства', 'общих носительств')) + '</h3></div><span class="carrier-mark">!</span></div>' +
      '<div class="carrier-list">' + items + '</div>' +
      '<p class="carrier-note">Это не диагноз. Носительство — не то же самое, что заболевание. Если оба носители одного и того же гена, перед планированием беременности стоит обсудить результат с генетиком. Мы не считаем «процент совместимости» и не даём медицинских выводов.</p>';
  }

  function renderOverview() {
    $('summary-grid').innerHTML =
      summaryCard(fmt(S.common), 'общих показателей', 'сравниваем по ID') +
      summaryCard(fmt(S.diffs), 'отличий по уровню', 'из ' + fmt(S.common) + ' общих') +
      summaryCard(fmt(S.onlyT), 'только у Тимофея', 'есть в его отчёте') +
      summaryCard(fmt(S.onlyK), 'только у Кристины', 'есть в её отчёте') +
      summaryCard(fmt(S.carriers), 'совпадающих носительства', 'синдром Жильбера и гемохроматоз') +
      summaryCard(fmt(S.commonRegions.length), 'общих регионов', fmt(S.tRegions.size) + ' и ' + fmt(S.kRegions.size) + ' в отчётах');

    $('carrier-block').innerHTML = carrierBlock();

    const chartLabels = ['health', 'diet', 'sport', 'abilities', 'drug'];
    $('high-chart').innerHTML = chartLabels.map((sec) => {
      const max = Math.max(1, S.highT[sec], S.highK[sec]);
      return '<div class="chart-row"><div class="chart-label">' + esc(SECTION_TITLE[sec]) + '<small>общих ' + S.sharedHigh[sec] + '</small></div>' +
        '<div class="chart-pair"><span class="chart-bar tim" style="width:' + (S.highT[sec] / max * 100) + '%"></span><span class="chart-bar kristina" style="width:' + (S.highK[sec] / max * 100) + '%"></span></div>' +
        '<div class="chart-values"><b class="tim">' + S.highT[sec] + '</b><b class="kristina">' + S.highK[sec] + '</b></div></div>';
    }).join('') + '<div class="chart-legend"><span><i class="tim"></i>Тимофей</span><span><i class="kristina"></i>Кристина</span></div>';

    $('diff-chart').innerHTML = chartLabels.map((sec) => {
      const max = Math.max(1, ...chartLabels.map((x) => S.diffBy[x]));
      return '<div class="diff-row"><span>' + esc(SECTION_TITLE[sec]) + '</span><div class="diff-track"><i style="width:' + Math.max(3, S.diffBy[sec] / max * 100) + '%"></i></div><b>' + S.diffBy[sec] + '</b></div>';
    }).join('') + '<p class="chart-note">Больше всего расхождений — в лекарствах и здоровье. Это не значит, что один отчёт «лучше».</p>';

    $('overview-ancestry').innerHTML =
      '<div class="panel-kicker"><div><p class="eyebrow">ПРОИСХОЖДЕНИЕ</p><h3>' + (S.sharedEthnic ? 'Общие корни' : 'Разные корни') + '</h3></div><button type="button" class="panel-link" data-tab="origin">Смотреть карты →</button></div>' +
      '<div class="ancestry-facts"><div><strong>100 %</strong><span>' + esc((S.tEthnic.composition || [{}])[0].label || 'восточные славяне и мордва') + '</span><small>у обоих</small></div><div><strong>' + S.commonRegions.length + '</strong><span>общих регионов</span><small>из ' + S.tRegions.size + ' и ' + S.kRegions.size + '</small></div><div><strong>' + (S.sharedEthnic ? 'да' : 'нет') + '</strong><span>общий этнический состав</span><small>по данным Genotek</small></div></div>' +
      '<p class="panel-note">mtDNA: ' + esc((S.tGeo.mt || {}).summary || '') + ' у Тимофея и ' + esc((S.kGeo.mt || {}).summary || '') + ' у Кристины. Y-линия: ' + esc(/female/i.test((S.kGeo.y || {}).summary || '') ? 'у Кристины не определяется' : 'сравнивается') + '.' + '</p>';
  }

  function mapSvgWorld() {
    if (!maps || !maps.world) return '<div class="map-empty">Карта миграций недоступна.</div>';
    const b = maps.world.bounds;
    const countries = (maps.world.countries || []).map((c) => '<path d="' + c.d + '"><title>' + esc(c.name) + '</title></path>').join('');
    const route = (geo, who, cls, dash) => {
      if (!geo || !geo.route || !geo.route.length) return '';
      const d = geo.route.map((p, i) => { const xy = proj(p[0], p[1], b); return (i ? 'L' : 'M') + xy[0].toFixed(1) + ' ' + xy[1].toFixed(1); }).join(' ');
      return '<path class="route-line ' + cls + (dash ? ' dash' : '') + '" d="' + d + '"/>';
    };
    const markers = (geo, cls) => ((geo && geo.markers) || []).map((m) => { if (!m.coords) return ''; const xy = proj(m.coords[0], m.coords[1], b); return '<circle class="route-marker ' + cls + '" cx="' + xy[0].toFixed(1) + '" cy="' + xy[1].toFixed(1) + '" r="1.9"><title>' + esc(m.name) + '</title></circle>'; }).join('');
    return '<svg class="map-svg" viewBox="' + maps.world.viewBox + '" role="img" aria-label="Карта миграций"><g class="map-land">' + countries + '</g>' +
      route((S.tGeo || {}).y, 'tim', 'tim', false) + route((S.kGeo || {}).mt, 'kristina', 'kristina', false) +
      route((S.tGeo || {}).mt, 'tim', 'tim', true) + markers((S.tGeo || {}).y, 'tim') + markers((S.kGeo || {}).mt, 'kristina') + '</svg>';
  }

  function proj(lon, lat, b) {
    const pad = b.pad == null ? 6 : b.pad;
    const x = (lon - b.lonMin) / (b.lonMax - b.lonMin) * (b.width - 2 * pad) + pad;
    const y = (b.latMax - lat) / (b.latMax - b.latMin) * (b.height - 2 * pad) + pad;
    return [x, y];
  }

  function mapSvgRegions() {
    if (!maps || !maps.russia) return '<div class="map-empty">Карта регионов недоступна.</div>';
    const base = (maps.russia.countries || []).map((c) => '<path d="' + c.d + '"><title>' + esc(c.name) + '</title></path>').join('');
    const paths = (maps.russia.regions || []).map((r) => {
      const inT = S.tRegions.has(r.code), inK = S.kRegions.has(r.code);
      const cls = inT && inK ? 'both' : inT ? 'tim' : inK ? 'kristina' : 'other';
      const name = (maps.russia.names || {})[r.code] || r.code;
      return '<path class="region ' + cls + '" d="' + r.d + '"><title>' + esc(name) + '</title></path>';
    }).join('');
    return '<svg class="map-svg" viewBox="' + maps.russia.viewBox + '" role="img" aria-label="Карта регионов"><g class="map-land">' + base + '</g><g class="map-regions">' + paths + '</g></svg>';
  }

  function blockHtml(title, html) {
    if (!html) return '';
    return '<section class="detail-block"><h4>' + esc(title) + '</h4>' + html + '</section>';
  }

  function markerTable(m) {
    const head = '<thead><tr>' + (m.columns || []).map((c) => '<th>' + esc(c) + '</th>').join('') + '</tr></thead>';
    const body = '<tbody>' + (m.rows || []).map((r) => '<tr>' + r.map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody>';
    return '<div class="table-wrap"><table>' + head + body + '</table></div>';
  }

  function recHtml(rec) {
    if (!rec || (!rec.full && !rec.short)) return '';
    let out = '<div class="detail-rec">';
    if (rec.full) out += rec.full;
    if (rec.short && rec.short !== rec.full) out += (rec.full ? '<div class="rec-short">' : '<div>') + rec.short + '</div>';
    return out + '</div>';
  }

  function detailSide(row, item) {
    const e = row.data;
    if (!e) return '<div class="detail-side ' + row.cls + '"><div class="detail-side-head"><span>' + row.label + '</span><b>нет в отчёте</b></div><p class="detail-empty">В этом отчёте показатель не найден. Сравнение по ID, а не по названию.</p></div>';
    const tags = (e.tags || []).length ? '<div class="detail-tags">' + e.tags.map((t) => '<span>' + esc(t) + '</span>').join('') + '</div>' : '';
    const blocks = [];
    if (e.short) blocks.push(blockHtml('Коротко', e.short));
    if (e.description) blocks.push(blockHtml('Описание', e.description));
    (e.details || []).forEach((d) => blocks.push(blockHtml(d.title || '', d.html || '')));
    const rec = recHtml(e.recommendation);
    if (rec) blocks.push('<section class="detail-block"><h4>Рекомендация</h4>' + rec + '</section>');
    (e.markers || []).forEach((m) => blocks.push('<section class="detail-block"><h4>' + esc(m.title || 'Генетические маркеры') + '</h4>' + markerTable(m) + '</section>'));
    if (!e.short && !e.description && !(e.details || []).length && !(e.markers || []).length) blocks.push(blockHtml('Описание', '<p>Для этой записи нет дополнительного текста.</p>'));
    return '<div class="detail-side ' + row.cls + '"><div class="detail-side-head"><span>' + row.label + '</span><span class="badge ' + (row.cls === 'tim' ? 'badge-tim' : '') + ' ' + toneClass(e) + '">' + esc(e.levelLabel || e.level) + '</span></div>' +
      (e.summary ? '<p class="detail-summary">' + esc(e.summary) + '</p>' : '') + tags + blocks.join('') + '</div>';
  }

  function detailHtml(item) {
    const rows = [
      { key: 't', label: 'Тимофей', cls: 'tim', data: item.t },
      { key: 'k', label: 'Кристина', cls: 'kristina', data: item.k }
    ];
    return '<div class="detail-head"><p class="eyebrow">' + esc(item.sectionTitle) + '</p><h2>' + esc(item.name) + '</h2>' +
      (item.diff ? '<span class="flag diff">Разные уровни</span>' : '') +
      (item.only === 'tim' ? '<span class="flag only-tim">Только у Тимофея</span>' : '') +
      (item.only === 'kristina' ? '<span class="flag only-k">Только у Кристины</span>' : '') +
      (item.bothCarriers ? '<span class="flag carrier">Оба носители</span>' : '') +
      (item.important ? '<span class="flag important">Важно</span>' : '') +
      '</div><div class="detail-grid">' + detailSide(rows[0], item) + detailSide(rows[1], item) + '</div>' +
      (item.bothCarriers ? '<div class="detail-care">Оба носители. Это не диагноз. Обсудите с генетиком, особенно если планируете детей.</div>' : '') +
      '<p class="detail-disclaimer">Не медицинское заключение. Подробности — в личных отчётах.</p>';
  }

  function openDetail(id) {
    const item = all.find((i) => i.id === id);
    if (!item) return;
    dialogContent.innerHTML = detailHtml(item);
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    dialogContent.scrollTop = 0;
  }

  function renderOrigin() {
    const w = $('origin-content');
    const tEth = S.tEthnic, kEth = S.kEthnic;
    const tPop = (tEth.clusters || []).length ? tEth.clusters : (tEth.populations || []);
    const kPop = (kEth.clusters || []).length ? kEth.clusters : (kEth.populations || []);
    const regionsCommon = S.commonRegions.map((code) => (maps && maps.russia && maps.russia.names && maps.russia.names[code]) || code);
    const tN = (S.tGeo.neanderthal || {}), kN = (S.kGeo.neanderthal || {});
    w.innerHTML =
      '<div class="origin-grid">' +
        '<article class="panel panel-pad origin-card"><div class="panel-kicker"><div><p class="eyebrow">ЭТНИЧЕСКИЙ СОСТАВ</p><h3>Общие корни</h3></div><span class="origin-badge">' + (S.sharedEthnic ? '100 %' : 'различается') + '</span></div>' +
          '<div class="origin-ethnic"><div><strong>' + esc((tEth.composition || [{}])[0].percent || 100) + ' %</strong><span>Восточные славяне и мордва</span></div></div>' +
          '<p class="panel-note">Ближайшие популяции: у Тимофея — ' + esc(tPop.join(', ') || '—') + '; у Кристины — ' + esc(kPop.join(', ') || '—') + '.</p>' +
        '</article>' +
        '<article class="panel panel-pad origin-card"><div class="panel-kicker"><div><p class="eyebrow">ГАПЛОГРУППЫ</p><h3>Две линии</h3></div></div>' +
          '<div class="haplo-grid">' +
            '<div class="haplo tim"><span>Тимофей</span><b>Y ' + esc((S.tGeo.y || {}).summary || '—') + '</b><b>mtDNA ' + esc((S.tGeo.mt || {}).summary || '—') + '</b></div>' +
            '<div class="haplo kristina"><span>Кристина</span><b>Y ' + esc(/female/i.test((S.kGeo.y || {}).summary || '') ? 'не определяется' : (S.kGeo.y || {}).summary || '—') + '</b><b>mtDNA ' + esc((S.kGeo.mt || {}).summary || '—') + '</b></div>' +
          '</div>' +
        '</article>' +
        '<article class="panel panel-pad origin-card origin-map-card"><div class="panel-kicker"><div><p class="eyebrow">КАРТА</p><h3>Миграции предков</h3></div><div class="map-legend"><span><i class="tim"></i>Тимофей</span><span><i class="kristina"></i>Кристина</span></div></div>' +
          '<div class="map-box">' + mapSvgWorld() + '</div>' +
          '<p class="panel-note">Y-линия Тимофея и mtDNA обоих. Y Кристины не определяется.</p>' +
        '</article>' +
        '<article class="panel panel-pad origin-card origin-map-card"><div class="panel-kicker"><div><p class="eyebrow">РЕГИОНЫ</p><h3>' + S.commonRegions.length + ' общих регионов</h3></div></div>' +
          '<div class="map-box">' + mapSvgRegions() + '</div>' +
          '<div class="region-legend"><span><i class="tim"></i>Тимофей ' + S.tRegions.size + '</span><span><i class="kristina"></i>Кристина ' + S.kRegions.size + '</span><span><i class="both"></i>Оба ' + S.commonRegions.length + '</span></div>' +
          '<p class="panel-note">' + (regionsCommon.length ? 'Общие: ' + esc(regionsCommon.join(', ')) + '.' : 'Общих регионов нет.') + '</p>' +
        '</article>' +
        '<article class="panel panel-pad origin-card"><div class="panel-kicker"><div><p class="eyebrow">НЕАНДЕРТАЛЬЦЫ</p><h3>Гены предков</h3></div></div>' +
          '<div class="nean-grid"><div><span>Тимофей</span><strong>' + esc(fmt(tN.found || 0)) + '</strong><small>из ' + esc(fmt(tN.total || 0)) + '</small><div class="nean-bar"><i style="width:' + ((tN.found || 0) / (tN.total || 1) * 100).toFixed(1) + '%"></i></div></div>' +
          '<div><span>Кристина</span><strong>' + esc(fmt(kN.found || 0)) + '</strong><small>из ' + esc(fmt(kN.total || 0)) + '</small><div class="nean-bar"><i style="width:' + ((kN.found || 0) / (kN.total || 1) * 100).toFixed(1) + '%"></i></div></div></div>' +
          '<p class="panel-note">Доли отличаются в пределах нормального разброса; это не диагноз.</p>' +
        '</article>' +
      '</div>';
  }

  function renderList() {
    const tab = state.tab;
    const isAll = tab === 'all';
    const section = isAll ? null : tab;
    let items = all.slice();
    if (section) items = items.filter((i) => i.section === section);
    if (state.filter === 'diff') items = items.filter((i) => i.diff);
    else if (state.filter === 'important') items = items.filter((i) => i.important);
    else if (state.filter === 'carriers') items = items.filter((i) => i.bothCarriers);
    else if (state.filter === 'onlyTim') items = items.filter((i) => i.only === 'tim');
    else if (state.filter === 'onlyK') items = items.filter((i) => i.only === 'kristina');
    if (state.q) items = items.filter((i) => i.search.includes(state.q));
    const rank = { health: 0, diet: 1, sport: 2, abilities: 3, drug: 4, ancestry: 5 };
    if (state.sort === 'diff') items.sort((a, b) => Number(b.diff) - Number(a.diff) || a.index - b.index);
    else if (state.sort === 'important') items.sort((a, b) => Number(b.important) - Number(a.important) || a.index - b.index);
    else if (state.sort === 'name') items.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    else items.sort((a, b) => (rank[a.section] || 0) - (rank[b.section] || 0) || a.index - b.index);

    $('list-eyebrow').textContent = section ? 'РАЗДЕЛ' : 'ВСЕ ПОКАЗАТЕЛИ';
    $('list-title').textContent = section ? SECTION_TITLE[section] : 'Полный список';
    $('list-note').textContent = section ? 'Показатели раздела в обоих отчётах.' : 'Все показатели двух отчётов. Показатель, которого нет в одном, так и подписан.';
    resultsMeta.innerHTML = 'Показано <strong>' + Math.min(state.visible, items.length) + '</strong> из <strong>' + items.length + '</strong>';
    listGrid.innerHTML = items.slice(0, state.visible).map((i) => {
      const flags = [];
      if (i.diff) flags.push('<span class="flag diff">Разные уровни</span>');
      if (i.only === 'tim') flags.push('<span class="flag only-tim">Только у Тимофея</span>');
      if (i.only === 'kristina') flags.push('<span class="flag only-k">Только у Кристины</span>');
      if (i.bothCarriers) flags.push('<span class="flag carrier">Оба носители</span>');
      if (i.important) flags.push('<span class="flag important">Важно</span>');
      const side = (e, label, cls) => {
        if (!e) return '<div class="cmp-side ' + cls + '"><span class="cmp-side-label">' + label + '</span><b class="cmp-missing">нет в отчёте</b></div>';
        return '<div class="cmp-side ' + cls + '"><span class="cmp-side-label">' + label + '</span><span class="badge ' + toneClass(e) + '">' + esc(e.levelLabel || e.level) + '</span><p>' + esc(e.summary || '—') + '</p></div>';
      };
      return '<article class="cmp-card' + (i.diff ? ' is-diff' : '') + (i.only ? ' only' : '') + (i.bothCarriers ? ' is-carrier' : '') + '" data-open="' + esc(i.id) + '">' +
        '<div class="cmp-head"><div><p class="cmp-section">' + esc(i.sectionTitle) + '</p><h3>' + esc(i.name) + '</h3></div><div class="cmp-flags">' + flags.join('') + '</div></div>' +
        '<div class="cmp-body">' + side(i.t, 'Тимофей', 'tim') + side(i.k, 'Кристина', 'kristina') + '</div>' +
        '<div class="cmp-arrow">→</div></article>';
    }).join('');
    more.hidden = items.length <= state.visible;
    empty.hidden = items.length !== 0;
    if (!items.length) listGrid.innerHTML = '';
  }

  function showTab(tab, scroll) {
    const isOverview = tab === 'overview';
    const isOrigin = tab === 'origin';
    state.tab = tab;
    state.visible = PAGE_SIZE;
    overview.hidden = !isOverview;
    originSection.hidden = !isOrigin;
    listSection.hidden = isOverview || isOrigin;
    Array.from(tabs.querySelectorAll('button')).forEach((b) => {
      const on = b.getAttribute('data-tab') === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (!isOverview && !isOrigin) renderList();
    if (scroll) {
      const y = tabs.getBoundingClientRect().top + window.scrollY - 80;
      window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    }
  }

  function bind() {
    tabs.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-tab]');
      if (b) showTab(b.getAttribute('data-tab'), true);
    });
    document.addEventListener('click', (ev) => {
      const open = ev.target.closest('[data-open]');
      if (open) openDetail(open.getAttribute('data-open'));
      const tab = ev.target.closest('[data-tab]');
      if (tab && !tab.closest('#tabs')) showTab(tab.getAttribute('data-tab'), true);
    });
    search.addEventListener('input', () => { state.q = norm(search.value); state.visible = PAGE_SIZE; renderList(); });
    filter.addEventListener('change', () => { state.filter = filter.value; state.visible = PAGE_SIZE; renderList(); });
    sort.addEventListener('change', () => { state.sort = sort.value; state.visible = PAGE_SIZE; renderList(); });
    more.addEventListener('click', () => { state.visible += PAGE_SIZE; renderList(); });
    $('reset').addEventListener('click', () => {
      state.q = ''; state.filter = 'all'; state.sort = 'section'; search.value = ''; filter.value = 'all'; sort.value = 'section'; state.visible = PAGE_SIZE; renderList();
    });
    dialogClose.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (ev) => { if (ev.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { document.body.style.overflow = ''; });
    window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && dialog.open) dialog.close(); });
  }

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

  function setupGate() {
    gateForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const pw = gatePw.value;
      if (!pw) { setGateError('Введи пароль.'); gatePw.focus(); return; }
      if (!crypto.subtle) { setGateError('Нужен HTTPS-адрес.'); return; }
      gateErr.textContent = '';
      $('gate-go').disabled = true;
      try {
        const d = await unlockWith(pw);
        T = d.t; K = d.k;
        await onUnlocked();
      } catch (e) {
        setGateError('Пароль дневника не подошёл. Проверь и попробуй ещё раз.');
      } finally {
        $('gate-go').disabled = false;
      }
    });
  }

  setupGate();
  load();
})();
