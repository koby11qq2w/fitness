/* Канбан «ИИ — функции для внедрения».
   Данные лежат в зашифрованном ai/vault.json в публичном репозитории koby11qq2w/fitness.
   Пароль и токен расшифровываются в браузере; токен в localStorage не пишется. */
(function () {
  "use strict";

  var API = "https://api.github.com/repos/koby11qq2w/fitness/contents/ai/vault.json";
  var BRANCH = "main";
  var LS_PW = "ai-board-pw";
  var LS_NO_AUTO = "ai-board-no-auto";
  var PBKDF2_ITER = 300000;

  var USEFUL = {
    yes: { label: "Полезно", cls: "yes", color: "#3fbf4f" },
    maybe: { label: "Возможно", cls: "maybe", color: "#e6a700" },
    no: { label: "Не сейчас", cls: "no", color: "#a1a1aa" },
    done: { label: "Уже работает", cls: "done", color: "#3b82f6" }
  };
  var COLORS = ["#3b82f6", "#e6892a", "#3fbf4f", "#8b5cf6", "#e5484d", "#5ec8f2", "#f59e0b", "#ec4899", "#14b8a6"];
  var COLUMN_WIDTH = 450, MIN_WIDTH = 360, MAX_WIDTH = 800;
  var CATEGORY_IMG = {
    "Заметки": "img/cat-notes.svg",
    "Голос": "img/cat-voice.svg",
    "Задачи": "img/cat-tasks.svg",
    "Финансы": "img/cat-finance.svg",
    "Инфраструктура": "img/cat-infra.svg",
    "Спорт": "img/cat-sport.svg",
    "Почта": "img/cat-mail.svg",
    "ИИ": "img/cat-ai.svg",
    "Бизнес": "img/cat-business.svg",
    "Дизайн": "img/cat-design.svg",
    "Телефон": "img/cat-phone.svg",
    "ПК": "img/cat-pc.svg",
    "Контент": "img/cat-content.svg",
    "Хобби": "img/cat-hobby.svg",
    "Дом": "img/cat-home.svg"
  };
  var DEFAULT_IMG = "img/cat-ai.svg";

  var $ = function (id) { return document.getElementById(id); };
  var boardEl = $("board");
  var gateEl = $("gate");

  var vault = null, sha = null, key = null, ghToken = "", state = null;
  var saveTimer = null, saving = false, dirty = false, suppressClick = false;
  var modalCardId = null;
  var drag = null, dropLine = null, resize = null;
  var toastTimer = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function uid(prefix) {
    if (window.crypto && crypto.randomUUID) return prefix + "-" + crypto.randomUUID().slice(0, 8);
    return prefix + "-" + Math.random().toString(36).slice(2, 10);
  }
  function b64ToBytes(s) {
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function bytesToB64(bytes) {
    var binary = "", chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }
  async function deriveKey(pw, salt) {
    var base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: salt, iterations: PBKDF2_ITER, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
    );
  }
  async function decryptText(k, iv, data) {
    var buf = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(iv) }, k, b64ToBytes(data));
    return new TextDecoder().decode(buf);
  }
  async function encryptObj(k, obj) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, k, new TextEncoder().encode(JSON.stringify(obj)));
    return { iv: bytesToB64(iv), data: bytesToB64(new Uint8Array(ct)) };
  }

  function toast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2400);
  }
  function setSync(kind, text) {
    var el = $("sync");
    el.className = "sync" + (kind === "saving" ? " saving" : kind === "error" ? " error" : "");
    $("sync-text").textContent = text;
  }

  /* ---------- загрузка и расшифровка ---------- */
  async function fetchFromApi() {
    var r = await fetch(API + "?ref=" + BRANCH + "&t=" + Date.now(), {
      cache: "no-store", headers: { Accept: "application/vnd.github+json" }
    });
    if (!r.ok) throw new Error("GitHub " + r.status);
    var j = await r.json();
    sha = j.sha;
    var bytes = b64ToBytes(String(j.content || "").replace(/\n/g, ""));
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  async function fetchFromPages() {
    var r = await fetch("vault.json?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error("vault.json " + r.status);
    return r.json();
  }
  async function loadVault() {
    try { return await fetchFromApi(); }
    catch (e) { return await fetchFromPages(); }
  }
  async function unlock(pw) {
    if (!vault) throw new Error("нет данных");
    if (!window.crypto || !crypto.subtle) throw new Error("нужен https");
    var k = await deriveKey(pw, b64ToBytes(vault.salt));
    var data = JSON.parse(await decryptText(k, vault.dataIv, vault.data));
    var tok = await decryptText(k, vault.tokenIv, vault.token);
    // В vault токен лежит как JSON-строка; на всякий случай понимаем и сырой текст.
    try { tok = JSON.parse(tok); } catch (e) {}
    if (!data || !Array.isArray(data.columns)) throw new Error("неверный формат");
    key = k;
    ghToken = String(tok || "").trim();
    state = data;
    localStorage.setItem(LS_PW, pw);
    try { localStorage.removeItem(LS_NO_AUTO); } catch (e) {}
    gateEl.hidden = true;
    $("gate-err").textContent = "";
    render();
    setSync("ok", "Данные загружены");
  }
  async function gateGo() {
    var pw = $("gate-pw").value;
    if (!pw) { $("gate-err").textContent = "Введите пароль"; return; }
    $("gate-err").textContent = "";
    try {
      if (!vault) vault = await loadVault();
      await unlock(pw);
    } catch (e) {
      $("gate-err").textContent = "Неверный пароль или нет данных";
      $("gate-pw").select();
    }
  }

  /* ---------- сохранение ---------- */
  function scheduleSave() {
    dirty = true;
    setSync("saving", "Сохранение…");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 500);
  }
  async function refreshSha() {
    var r = await fetch(API + "?ref=" + BRANCH + "&t=" + Date.now(), {
      cache: "no-store", headers: { Accept: "application/vnd.github+json" }
    });
    if (!r.ok) throw new Error("не удалось получить SHA");
    var j = await r.json();
    sha = j.sha;
  }
  async function saveNow() {
    if (!key || !state) return;
    if (saving) { dirty = true; return; }
    saving = true;
    try {
      while (dirty) {
        dirty = false;
        var dataEnc = await encryptObj(key, state);
        var tokEnc = await encryptObj(key, ghToken);
        var out = {
          v: 1, salt: vault.salt,
          dataIv: dataEnc.iv, data: dataEnc.data,
          tokenIv: tokEnc.iv, token: tokEnc.data,
          updated: Math.floor(Date.now() / 1000)
        };
        if (!sha) await refreshSha();
        var body = {
          message: "ai board " + new Date().toISOString(),
          content: bytesToB64(new TextEncoder().encode(JSON.stringify(out))),
          branch: BRANCH, sha: sha
        };
        var r = await fetch(API, {
          method: "PUT",
          headers: {
            Authorization: "Bearer " + ghToken,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify(body)
        });
        if (r.status === 409) {
          await refreshSha();
          body.sha = sha;
          r = await fetch(API, {
            method: "PUT",
            headers: {
              Authorization: "Bearer " + ghToken,
              Accept: "application/vnd.github+json",
              "Content-Type": "application/json"
            },
            body: JSON.stringify(body)
          });
        }
        if (!r.ok) {
          var msg = "HTTP " + r.status;
          try { var j = await r.json(); if (j && j.message) msg = j.message; } catch (e) {}
          throw new Error(msg);
        }
        var res = await r.json();
        if (res && res.content && res.content.sha) sha = res.content.sha;
        vault = out;
        setSync("ok", "Сохранено");
      }
    } catch (e) {
      dirty = true;
      setSync("error", "Ошибка сохранения");
      toast("Не удалось сохранить: " + (e && e.message ? e.message : e));
    } finally {
      saving = false;
    }
  }

  /* ---------- отрисовка ---------- */
  function cardImage(c) {
    if (c.image) return c.image;
    if (c.tag && CATEGORY_IMG[c.tag]) return CATEGORY_IMG[c.tag];
    return DEFAULT_IMG;
  }
  function categoryImage(c) {
    return (c.tag && CATEGORY_IMG[c.tag]) || DEFAULT_IMG;
  }
  function findColumn(id) {
    return (state.columns || []).filter(function (c) { return c.id === id; })[0] || null;
  }
  function findCard(id) {
    var cols = state.columns || [];
    for (var i = 0; i < cols.length; i++) {
      for (var j = 0; j < cols[i].cards.length; j++) {
        if (cols[i].cards[j].id === id) return { col: cols[i], card: cols[i].cards[j] };
      }
    }
    return null;
  }
  function cardShots(c) {
    var out = [];
    var hasNote = !!(c.note && Array.isArray(c.note.shots) && c.note.shots.length);
    if (hasNote) {
      c.note.shots.forEach(function (s) {
        if (s && s.src) out.push({ src: s.src, caption: s.caption || "", fit: "contain" });
      });
      if (c.image && !out.some(function (s) { return s.src === c.image; })) {
        out.push({ src: c.image, caption: "Обложка заметки", fit: c.image.slice(-4) === ".svg" ? "cover" : "contain" });
      }
    } else {
      var img = cardImage(c);
      out.push({ src: img, caption: c.tag || "", fit: img.slice(-4) === ".svg" ? "cover" : "contain" });
    }
    if (!out.length) {
      var d = cardImage(c);
      out.push({ src: d, caption: c.tag || "", fit: d.slice(-4) === ".svg" ? "cover" : "contain" });
    }
    return out;
  }
  function noteList(items) {
    if (!items || !items.length) return "";
    return '<ul class="note-list">' + items.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>";
  }
  function noteHtml(note, showLink, inCard) {
    if (!note) return "";
    var h = '<div class="' + (inCard ? "note-block" : "note-body") + '">';
    h += '<div class="note-head">Из заметки' + (note.title ? " · " + esc(note.title) : "") + "</div>";
    if (note.summary) h += '<div class="note-sec"><div class="note-h">Суть</div><p>' + esc(note.summary) + "</p></div>";
    if (note.points && note.points.length) h += '<div class="note-sec"><div class="note-h">Главное</div>' + noteList(note.points) + "</div>";
    if (note.apply && note.apply.length) h += '<div class="note-sec"><div class="note-h">Что можно применить</div>' + noteList(note.apply) + "</div>";
    if (note.mentioned && note.mentioned.length) h += '<div class="note-sec"><div class="note-h">Упомянуто</div>' + noteList(note.mentioned) + "</div>";
    if (showLink && note.source) h += '<a class="note-link" href="' + esc(note.source) + '" target="_blank" rel="noopener">Открыть источник</a>';
    h += "</div>";
    return h;
  }
  function noteShotsHtml(note) {
    if (!note || !note.shots || !note.shots.length) return "";
    return '<div class="note-shots">' + note.shots.map(function (s) {
      return '<div class="note-shot"><img src="' + esc(s.src) + '" alt="" loading="lazy"><div class="cap">' + esc(s.caption || "") + "</div></div>";
    }).join("") + "</div>";
  }
  function renderCard(c) {
    var u = USEFUL[c.useful] || USEFUL.maybe;
    var el = document.createElement("article");
    el.className = "card";
    el.dataset.id = c.id;
    el.tabIndex = 0;
    el.style.setProperty("--vc", u.color);

    var text = document.createElement("div");
    text.className = "card-text";
    text.innerHTML =
      '<div class="card-head">' +
        '<div class="card-top">' +
          '<span class="grip" title="Перетащить">⠿</span>' +
          (c.tag ? '<span class="tag">' + esc(c.tag) + "</span>" : "") +
          '<span class="verdict ' + u.cls + '">' + esc(u.label) + "</span>" +
        "</div>" +
        '<h3 class="card-title">' + esc(c.title) + "</h3>" +
      "</div>" +
      '<div class="card-scroll">' +
        '<div class="card-fields">' +
          (c.what ? '<div class="cf"><div class="cf-label">Что делает</div><p>' + esc(c.what) + "</p></div>" : "") +
          (c.why ? '<div class="cf"><div class="cf-label">Полезно ли нам</div><p>' + esc(c.why) + "</p></div>" : "") +
          (c.source ? '<div class="cf"><div class="cf-label">Источник</div><p>' + esc(c.source) + "</p></div>" : "") +
        "</div>" +
        (c.note ? noteHtml(c.note, false, true) : "") +
      "</div>";
    el.appendChild(text);

    var shots = cardShots(c);
    var media = document.createElement("div");
    media.className = "card-media";
    media.dataset.idx = "0";
    media.innerHTML =
      '<div class="shot-wrap">' +
        '<img class="shot-img" loading="lazy" decoding="async" alt="' + esc(c.title || "") + '" src="' + esc(shots[0].src) + '">' +
        (shots.length > 1 ? '<button class="shot-btn prev" type="button" aria-label="Предыдущий скриншот">‹</button><button class="shot-btn next" type="button" aria-label="Следующий скриншот">›</button><span class="shot-count">1 / ' + shots.length + "</span>" : "") +
      "</div>" +
      '<div class="shot-cap">' + esc(shots[0].caption || c.tag || "") + "</div>";
    el.appendChild(media);

    var img = media.querySelector(".shot-img");
    img.style.objectFit = shots[0].fit;
    img.dataset.fallbackSrc = categoryImage(c);
    img.dataset.fb = "0";
    img.addEventListener("error", function () {
      if (img.dataset.fb === "1") return;
      img.dataset.fb = "1";
      img.src = img.dataset.fallbackSrc;
    });
    return el;
  }
  function setShot(media, card, shots, idx) {
    var shot = shots[idx];
    var img = media.querySelector(".shot-img");
    if (!img) return;
    media.dataset.idx = String(idx);
    img.dataset.fb = "0";
    img.style.objectFit = shot.fit;
    img.src = shot.src;
    var cap = media.querySelector(".shot-cap");
    if (cap) cap.textContent = shot.caption || card.tag || "";
    var cnt = media.querySelector(".shot-count");
    if (cnt) cnt.textContent = (idx + 1) + " / " + shots.length;
  }
  function cycleShot(btn) {
    var cardEl = btn.closest(".card");
    if (!cardEl) return;
    var found = findCard(cardEl.dataset.id);
    if (!found) return;
    var media = cardEl.querySelector(".card-media");
    if (!media) return;
    var shots = cardShots(found.card);
    if (shots.length < 2) return;
    var idx = parseInt(media.dataset.idx || "0", 10) || 0;
    idx = (idx + (btn.classList.contains("next") ? 1 : -1) + shots.length) % shots.length;
    setShot(media, found.card, shots, idx);
  }
  function renderColumn(col) {
    var el = document.createElement("section");
    el.className = "column";
    el.dataset.id = col.id;
    el.style.width = (col.width || COLUMN_WIDTH) + "px";
    el.style.setProperty("--cc", col.color || "#3b82f6");
    var cards = col.cards || [];

    var head = document.createElement("div");
    head.className = "col-head";
    head.innerHTML =
      '<span class="col-dot"></span>' +
      '<h2 class="col-title" title="Двойной клик — переименовать">' + esc(col.title) + "</h2>" +
      '<span class="col-count">' + cards.length + "</span>" +
      '<button class="icon edit" type="button" title="Переименовать">✎</button>' +
      '<button class="icon del" type="button" title="Удалить колонку">×</button>';
    el.appendChild(head);

    var list = document.createElement("div");
    list.className = "cards";
    cards.forEach(function (c) { list.appendChild(renderCard(c)); });
    if (!cards.length) {
      var empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "Пока пусто — добавьте первую функцию";
      list.appendChild(empty);
    }
    var addBtn = document.createElement("button");
    addBtn.className = "add-card";
    addBtn.type = "button";
    addBtn.textContent = "+ Функция";
    addBtn.dataset.action = "add-card";
    addBtn.dataset.col = col.id;
    list.appendChild(addBtn);
    el.appendChild(list);

    var resizer = document.createElement("div");
    resizer.className = "resizer";
    resizer.title = "Потяните, чтобы изменить ширину";
    resizer.dataset.col = col.id;
    el.appendChild(resizer);
    return el;
  }
  function render() {
    if (!state) return;
    var frag = document.createDocumentFragment();
    (state.columns || []).forEach(function (col) { frag.appendChild(renderColumn(col)); });
    var add = document.createElement("button");
    add.className = "add-col";
    add.type = "button";
    add.id = "add-col-end";
    add.textContent = "+ Колонка";
    add.addEventListener("click", addColumn);
    frag.appendChild(add);
    boardEl.innerHTML = "";
    boardEl.appendChild(frag);
  }

  /* ---------- колонки ---------- */
  function addColumn() {
    var used = {};
    state.columns.forEach(function (c) { used[c.color] = true; });
    var color = COLORS.filter(function (c) { return !used[c]; })[0] || COLORS[state.columns.length % COLORS.length];
    var col = { id: uid("col"), title: "Новая колонка", width: COLUMN_WIDTH, color: color, cards: [] };
    state.columns.push(col);
    render();
    startRename(col.id);
    scheduleSave();
  }
  function deleteColumn(id) {
    var col = findColumn(id);
    if (!col) return;
    var extra = col.cards.length ? " вместе с " + col.cards.length + " карточками" : "";
    if (!confirm("Удалить колонку «" + col.title + "»" + extra + "?")) return;
    state.columns = state.columns.filter(function (c) { return c.id !== id; });
    render();
    scheduleSave();
  }
  function startRename(id) {
    var col = findColumn(id);
    if (!col) return;
    var colEl = Array.prototype.filter.call(boardEl.querySelectorAll(".column"), function (c) {
      return c.dataset.id === id;
    })[0];
    if (!colEl) return;
    var el = colEl.querySelector(".col-title");
    if (!el) return;
    el.contentEditable = "true";
    el.focus();
    var range = document.createRange();
    range.selectNodeContents(el);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    var finished = false;
    function finish(saveIt) {
      if (finished) return;
      finished = true;
      el.contentEditable = "false";
      var t = el.textContent.trim();
      if (saveIt && t && t !== col.title) {
        col.title = t;
        render();
        scheduleSave();
      } else {
        el.textContent = col.title;
        render();
      }
    }
    el.addEventListener("blur", function () { finish(true); });
    el.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); el.blur(); }
      else if (e.key === "Escape") { e.preventDefault(); el.textContent = col.title; el.blur(); }
    });
  }

  /* ---------- размер колонок ---------- */
  function startResize(e, handle) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    var colEl = handle.closest(".column");
    var col = findColumn(colEl.dataset.id);
    if (!col) return;
    e.preventDefault();
    resize = {
      colId: col.id, colEl: colEl, handle: handle,
      startX: e.clientX, startW: colEl.getBoundingClientRect().width,
      width: null, pointerId: e.pointerId
    };
    handle.classList.add("active");
    if (handle.setPointerCapture) {
      try { handle.setPointerCapture(e.pointerId); } catch (err) {}
    }
    window.addEventListener("pointermove", onResizeMove);
    window.addEventListener("pointerup", onResizeUp);
    window.addEventListener("pointercancel", onResizeUp);
  }
  function onResizeMove(e) {
    if (!resize || e.pointerId !== resize.pointerId) return;
    e.preventDefault();
    var w = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, resize.startW + (e.clientX - resize.startX)));
    resize.width = w;
    resize.colEl.style.width = w + "px";
  }
  function onResizeUp(e) {
    if (!resize) return;
    var r = resize;
    resize = null;
    window.removeEventListener("pointermove", onResizeMove);
    window.removeEventListener("pointerup", onResizeUp);
    window.removeEventListener("pointercancel", onResizeUp);
    r.handle.classList.remove("active");
    if (r.width != null) {
      var col = findColumn(r.colId);
      if (col) { col.width = Math.round(r.width); scheduleSave(); }
    }
  }

  /* ---------- перетаскивание карточек ---------- */
  function onBoardPointerDown(e) {
    var resizer = e.target.closest(".resizer");
    if (resizer) { startResize(e, resizer); return; }

    var cardEl = e.target.closest(".card");
    if (!cardEl) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    var grip = e.target.closest(".grip");
    if (e.pointerType !== "mouse" && !grip) return; // на телефоне тянем за ручку
    if (e.target.closest("button, a, input, select, textarea")) return;
    // Текст заметки внутри карточки прокручивается; тянем за заголовок или картинку.
    if (e.pointerType === "mouse" && !e.target.closest(".card-head, .card-media, .grip")) return;

    var colEl = cardEl.closest(".column");
    var col = colEl && findColumn(colEl.dataset.id);
    var card = col && col.cards.filter(function (c) { return c.id === cardEl.dataset.id; })[0];
    if (!col || !card) return;

    drag = {
      pointerId: e.pointerId, cardId: card.id, fromColId: col.id,
      cardEl: cardEl, startX: e.clientX, startY: e.clientY,
      started: false, touch: e.pointerType !== "mouse", target: null
    };
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragUp);
    window.addEventListener("pointercancel", onDragCancel);

    if (drag.touch) {
      e.preventDefault();
      startDrag(e);
    }
  }
  function startDrag(e) {
    if (!drag || drag.started) return;
    drag.started = true;
    var rect = drag.cardEl.getBoundingClientRect();
    drag.offsetX = drag.startX - rect.left;
    drag.offsetY = drag.startY - rect.top;
    var ghost = drag.cardEl.cloneNode(true);
    ghost.classList.add("ghost");
    ghost.classList.remove("drag-origin");
    ghost.style.width = rect.width + "px";
    ghost.style.margin = "0";
    ghost.style.left = "0";
    ghost.style.top = "0";
    ghost.style.transform = "translate(" + (e.clientX - drag.offsetX) + "px," + (e.clientY - drag.offsetY) + "px) rotate(1.1deg)";
    document.body.appendChild(ghost);
    drag.ghost = ghost;
    drag.cardEl.classList.add("drag-origin");
    if (drag.cardEl.setPointerCapture) {
      try { drag.cardEl.setPointerCapture(drag.pointerId); } catch (err) {}
    }
    document.body.classList.add("drag-active");
    dropLine = document.createElement("div");
    dropLine.className = "drop-line";
    suppressClick = true;
  }
  function onDragMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.started) {
      var dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
      if (Math.sqrt(dx * dx + dy * dy) < 6) return;
      startDrag(e);
    }
    e.preventDefault();
    if (drag.ghost) {
      drag.ghost.style.transform = "translate(" + (e.clientX - drag.offsetX) + "px," + (e.clientY - drag.offsetY) + "px) rotate(1.1deg)";
    }
    updateDropTarget(e.clientX, e.clientY);
    autoscroll(e.clientX, e.clientY);
  }
  function autoscroll(x, y) {
    var r = boardEl.getBoundingClientRect();
    var margin = 50;
    if (x < r.left + margin) boardEl.scrollLeft -= 14;
    else if (x > r.right - margin) boardEl.scrollLeft += 14;
    if (y < 70 && window.scrollY > 0) window.scrollBy(0, -14);
    else if (y > window.innerHeight - 70) window.scrollBy(0, 14);
  }
  function removeDropLine() {
    if (dropLine && dropLine.parentNode) dropLine.parentNode.removeChild(dropLine);
  }
  function updateDropTarget(x, y) {
    if (!drag) return;
    var under = document.elementFromPoint(x, y);
    var colEl = under && under.closest ? under.closest(".column") : null;
    if (!colEl) {
      var best = null, bestDist = 1e9;
      boardEl.querySelectorAll(".column").forEach(function (c) {
        var r = c.getBoundingClientRect();
        var dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
        var dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
        var d = Math.sqrt(dx * dx + dy * dy);
        if (d < bestDist) { bestDist = d; best = c; }
      });
      if (best && bestDist < 260) colEl = best;
    }
    if (!colEl) { drag.target = null; removeDropLine(); return; }
    var list = colEl.querySelector(".cards");
    if (!list) return;
    var cards = Array.prototype.filter.call(list.querySelectorAll(".card"), function (c) {
      return !c.classList.contains("drag-origin") && !c.classList.contains("ghost");
    });
    var index = cards.length;
    for (var i = 0; i < cards.length; i++) {
      var r = cards[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) { index = i; break; }
    }
    drag.target = { colId: colEl.dataset.id, index: index };
    var addBtn = list.querySelector(".add-card");
    if (!dropLine) dropLine = document.createElement("div");
    dropLine.className = "drop-line";
    if (index < cards.length) list.insertBefore(dropLine, cards[index]);
    else list.insertBefore(dropLine, addBtn || null);
  }
  function onDragUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (drag.started) finishDrag();
    else cleanupDrag();
  }
  function finishDrag() {
    var d = drag;
    if (!d) return;
    if (d.target) {
      var fromCol = findColumn(d.fromColId);
      var toCol = findColumn(d.target.colId);
      if (fromCol && toCol) {
        var idx = -1;
        for (var i = 0; i < fromCol.cards.length; i++) {
          if (fromCol.cards[i].id === d.cardId) { idx = i; break; }
        }
        if (idx >= 0) {
          var card = fromCol.cards[idx];
          var targetIndex = Math.max(0, Math.min(d.target.index, toCol.cards.length));
          if (!(fromCol === toCol && idx === targetIndex)) {
            fromCol.cards.splice(idx, 1);
            toCol.cards.splice(targetIndex, 0, card);
            render();
            scheduleSave();
          }
        }
      }
    }
    cleanupDrag();
  }
  function onDragCancel(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    cleanupDrag();
  }
  function cleanupDrag() {
    if (!drag) return;
    var wasDragging = drag.started;
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragUp);
    window.removeEventListener("pointercancel", onDragCancel);
    if (drag.ghost && drag.ghost.parentNode) drag.ghost.parentNode.removeChild(drag.ghost);
    if (drag.cardEl) {
      drag.cardEl.classList.remove("drag-origin");
      if (drag.cardEl.releasePointerCapture) {
        try { drag.cardEl.releasePointerCapture(drag.pointerId); } catch (err) {}
      }
    }
    document.body.classList.remove("drag-active");
    removeDropLine();
    drag = null;
    if (!wasDragging) return;
    var stop = function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      if (ev && ev.preventDefault) ev.preventDefault();
    };
    document.addEventListener("click", stop, true);
    setTimeout(function () {
      document.removeEventListener("click", stop, true);
      suppressClick = false;
    }, 90);
  }

  /* ---------- окно карточки ---------- */
  function fillImagePresets() {
    var dl = $("image-presets");
    if (!dl || !state) return;
    var seen = {}, out = [];
    Object.keys(CATEGORY_IMG).forEach(function (k) {
      var v = CATEGORY_IMG[k];
      if (seen[v]) return;
      seen[v] = true;
      out.push('<option value="' + esc(v) + '">Категория: ' + esc(k) + "</option>");
    });
    (state.columns || []).forEach(function (col) {
      (col.cards || []).forEach(function (c) {
        if (!c.image || seen[c.image]) return;
        seen[c.image] = true;
        out.push('<option value="' + esc(c.image) + '">' + esc(c.title) + "</option>");
      });
    });
    dl.innerHTML = out.join("");
  }
  function openCardDialog(cardId, colId) {
    var dialog = $("card-dialog");
    var sel = $("f-col");
    sel.innerHTML = state.columns.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(c.title) + "</option>";
    }).join("");
    fillImagePresets();
    if (cardId) {
      var found = findCard(cardId);
      if (!found) return;
      modalCardId = cardId;
      $("dlg-title").textContent = "Функция";
      $("f-title").value = found.card.title || "";
      $("f-what").value = found.card.what || "";
      $("f-useful").value = found.card.useful || "maybe";
      $("f-why").value = found.card.why || "";
      $("f-tag").value = found.card.tag || "";
      $("f-source").value = found.card.source || "";
      $("f-image").value = found.card.image || "";
      sel.value = found.col.id;
      $("f-del").style.display = "";
      var preview = $("note-preview");
      if (found.card.note) {
        preview.innerHTML = noteHtml(found.card.note, true, false) + noteShotsHtml(found.card.note);
        preview.hidden = false;
      } else {
        preview.innerHTML = "";
        preview.hidden = true;
      }
    } else {
      modalCardId = null;
      $("dlg-title").textContent = "Новая функция";
      $("f-title").value = "";
      $("f-what").value = "";
      $("f-useful").value = "yes";
      $("f-why").value = "";
      $("f-tag").value = "";
      $("f-source").value = "";
      $("f-image").value = "";
      sel.value = colId || (state.columns[0] && state.columns[0].id) || "";
      $("f-del").style.display = "none";
      $("note-preview").innerHTML = "";
      $("note-preview").hidden = true;
    }
    if (!dialog.open) dialog.showModal();
    setTimeout(function () { $("f-title").focus(); }, 30);
  }
  function closeDialog() {
    var dialog = $("card-dialog");
    if (dialog.open) dialog.close();
  }
  function saveCardForm(e) {
    e.preventDefault();
    var title = $("f-title").value.trim();
    if (!title) { $("f-title").focus(); return; }
    var targetId = $("f-col").value;
    var target = findColumn(targetId);
    if (!target) return;
    var data = {
      title: title,
      what: $("f-what").value.trim(),
      useful: $("f-useful").value,
      why: $("f-why").value.trim(),
      tag: $("f-tag").value.trim(),
      source: $("f-source").value.trim(),
      image: $("f-image").value.trim()
    };
    if (modalCardId) {
      var found = findCard(modalCardId);
      if (!found) return;
      Object.assign(found.card, data);
      if (found.col.id !== targetId) {
        found.col.cards = found.col.cards.filter(function (c) { return c.id !== modalCardId; });
        target.cards.push(found.card);
      }
    } else {
      target.cards.push(Object.assign({ id: uid("card") }, data));
    }
    closeDialog();
    render();
    scheduleSave();
  }
  function deleteCard() {
    if (!modalCardId) return;
    if (!confirm("Удалить эту функцию?")) return;
    var found = findCard(modalCardId);
    if (found) {
      found.col.cards = found.col.cards.filter(function (c) { return c.id !== modalCardId; });
      closeDialog();
      render();
      scheduleSave();
    }
  }

  /* ---------- события ---------- */
  boardEl.addEventListener("pointerdown", onBoardPointerDown);
  boardEl.addEventListener("click", function (e) {
    if (suppressClick) return;
    var add = e.target.closest(".add-card");
    if (add) { openCardDialog(null, add.dataset.col); return; }
    var edit = e.target.closest(".icon.edit");
    if (edit) { startRename(edit.closest(".column").dataset.id); return; }
    var del = e.target.closest(".icon.del");
    if (del) { deleteColumn(del.closest(".column").dataset.id); return; }
    var shotBtn = e.target.closest(".shot-btn");
    if (shotBtn) { e.preventDefault(); cycleShot(shotBtn); return; }
    var cardEl = e.target.closest(".card");
    if (cardEl && !e.target.closest(".grip")) {
      openCardDialog(cardEl.dataset.id);
    }
  });
  boardEl.addEventListener("dblclick", function (e) {
    var title = e.target.closest(".col-title");
    if (title) startRename(title.closest(".column").dataset.id);
  });
  boardEl.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var cardEl = e.target.closest(".card");
    if (!cardEl) return;
    if (e.target.closest(".grip, button, a, input, select, textarea")) return;
    e.preventDefault();
    if (!drag) openCardDialog(cardEl.dataset.id);
  });
  window.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && drag) cleanupDrag();
  });
  $("add-col").addEventListener("click", addColumn);
  $("gate-go").addEventListener("click", gateGo);
  $("gate-pw").addEventListener("keydown", function (e) { if (e.key === "Enter") gateGo(); });
  $("lock").addEventListener("click", function () {
    if (confirm("Забыть пароль на этом устройстве? Придётся ввести его снова.")) {
      localStorage.removeItem(LS_PW);
      try { localStorage.setItem(LS_NO_AUTO, "1"); } catch (e) {}
      location.reload();
    }
  });
  $("dlg-close").addEventListener("click", closeDialog);
  $("f-cancel").addEventListener("click", closeDialog);
  $("f-del").addEventListener("click", deleteCard);
  $("card-form").addEventListener("submit", saveCardForm);
  $("card-dialog").addEventListener("click", function (e) {
    if (e.target === $("card-dialog")) closeDialog();
  });

  /* ---------- старт ---------- */
  (async function init() {
    try {
      vault = await loadVault();
    } catch (e) {
      $("gate-text").textContent = "Не удалось загрузить доску. Проверьте интернет и обновите страницу.";
      $("gate-err").textContent = e && e.message ? e.message : String(e);
      return;
    }
    var saved = "";
    try { saved = localStorage.getItem(LS_PW) || ""; } catch (e) {}
    if (saved) {
      try { await unlock(saved); return; }
      catch (e) { try { localStorage.removeItem(LS_PW); } catch (err) {} }
    }
    // Пароль доски совпадает с паролем «Тренировок»: на знакомом устройстве можно открыть сразу.
    var inherited = "", noAuto = false;
    try {
      inherited = localStorage.getItem("fit-vault-pw") || "";
      noAuto = localStorage.getItem(LS_NO_AUTO) === "1";
    } catch (e) {}
    if (!noAuto && inherited && inherited !== saved) {
      try { await unlock(inherited); return; }
      catch (e) {}
    }
    $("gate-pw").focus();
  })();
})();
