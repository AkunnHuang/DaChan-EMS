/* ==========================================================================
   宿舍用電紀錄 — 互動邏輯
   列表：所有房間在查詢期間的總用電 → 小眼睛進入房間詳情
   詳情：該房間每日用電 → 小眼睛從右側展開當日每 15 分鐘紀錄
   ========================================================================== */
(function () {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const TODAY = new Date(); TODAY.setHours(0, 0, 0, 0);
  const MIN_DATE = new Date(2023, 0, 1);
  const MAX_RANGE_DAYS = 366;           // 自訂區間上限

  /* ---------- Helpers ---------- */
  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (n, d = 1) => n.toLocaleString("zh-TW", { minimumFractionDigits: d, maximumFractionDigits: d });
  const iso = (dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;   // 資料 key
  const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const show = (s) => s.replace(/-/g, "/");                                                   // 顯示用 2025/11/01
  const addDays = (dt, n) => { const r = new Date(dt); r.setDate(r.getDate() + n); return r; };
  const minDate = (a, b) => (a < b ? a : b);
  const slotTime = (i, step) => { const mins = i * step; return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`; };
  const isFutureMonth = (y, m) => y > TODAY.getFullYear() || (y === TODAY.getFullYear() && m > TODAY.getMonth() + 1);
  function eachDay(start, end) {
    const out = [];
    for (let d = parse(start), e = parse(end); d <= e; d = addDays(d, 1)) out.push(iso(d));
    return out;
  }
  function monthPeriod({ y, m }) {
    return { start: iso(new Date(y, m - 1, 1)), end: iso(minDate(new Date(y, m, 0), TODAY)) };
  }

  /* ---------- Rooms (攤平樹狀資料) ---------- */
  const nodeById = new Map();
  const rooms = [];
  (function walk(node, path) {
    nodeById.set(node.id, node);
    if (node.type === "room") {
      const [b, f, h] = path;
      rooms.push({ id: node.id, bId: b.id, fId: f.id, hId: h.id, building: b.name, floor: f.name, household: h.name, room: node.name, order: rooms.length });
      return;
    }
    const next = node.type === "site" ? path : path.concat(node);
    node.children.forEach((c) => walk(c, next));
  })(DormData.tree, []);
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const roomName = (r) => `${r.building} ${r.floor} ${r.household} ${r.room}`;

  /* ---------- 位置篩選：宿舍樓 → 樓層 → 戶別 → 房號 ---------- */
  const LOC = [
    { key: "b", label: "宿舍樓", parent: null, opts: () => DormData.tree.children },
    { key: "f", label: "樓層", parent: "b", opts: (L) => nodeById.get(L.b).children },
    { key: "h", label: "戶別", parent: "f", opts: (L) => nodeById.get(L.f).children },
    { key: "r", label: "房號", parent: "h", opts: (L) => nodeById.get(L.h).children }
  ];
  const emptyLoc = () => ({ b: null, f: null, h: null, r: null });
  const sameLoc = (x, y) => LOC.every((d) => x[d.key] === y[d.key]);
  const inLoc = (r, L) => (!L.b || r.bId === L.b) && (!L.f || r.fId === L.f) && (!L.h || r.hId === L.h) && (!L.r || r.id === L.r);

  /* ---------- State ---------- */
  const state = {
    mode: "month",                       // 畫面上的時間條件（月／週／日／自訂）
    pendingMonth: { y: 2025, m: 11 },
    pendingWeek: "2025-10-26",           // 週的第一天（週日）
    pendingDay: "2025-11-01",
    pendingRange: { start: "2025-11-01", end: "2025-11-30" },
    pendingLoc: emptyLoc(),
    applied: { mode: "month", start: "2025-11-01", end: "2025-11-30", loc: emptyLoc() },   // 按查詢後才套用
    panelYear: 2025,
    cal: { y: 2025, m: 11, draft: null },
    roomRows: [],
    roomSort: { key: null, dir: "desc" },
    selected: new Set(),
    loading: false,
    roomId: null,                        // 詳情頁的房間
    dayRows: [],
    daySort: { key: "date", dir: "asc" },
    activeDate: null
  };
  const weekStart = (ds) => { const d = parse(ds); return iso(addDays(d, -d.getDay())); };
  const weekPeriod = (start) => ({ start, end: iso(minDate(addDays(parse(start), 6), TODAY)) });
  function pendingPeriod() {
    switch (state.mode) {
      case "month": return monthPeriod(state.pendingMonth);
      case "week": return weekPeriod(state.pendingWeek);
      case "day": return { start: state.pendingDay, end: state.pendingDay };
      default: return state.pendingRange;
    }
  }
  const periodLabel = (p) => (p.start === p.end ? show(p.start) : `${show(p.start)}~${show(p.end)}`);

  /* ---------- Popovers ---------- */
  function togglePop(pop, btn) {
    const willOpen = pop.hidden;
    closePops();
    if (willOpen) { pop.hidden = false; btn.setAttribute("aria-expanded", "true"); }
  }
  function closePops() {
    $$(".popover").forEach((p) => (p.hidden = true));
    $$('[aria-haspopup][aria-expanded="true"]').forEach((b) => b.setAttribute("aria-expanded", "false"));
    state.cal.draft = null;
  }
  const anyPopOpen = () => $$(".popover").some((p) => !p.hidden);
  document.addEventListener("click", closePops);

  /* ---------- Pager (列表、詳情共用) ---------- */
  function makePager(root, sizes, onChange) {
    const pg = { page: 1, size: sizes[0], total: 0 };
    root.innerHTML =
      `<button class="pager__arrow" data-act="prev" type="button" aria-label="上一頁"><span class="icon icon--24 i-page-prev"></span></button>` +
      `<div class="pager__pages"></div>` +
      `<button class="pager__arrow" data-act="next" type="button" aria-label="下一頁"><span class="icon icon--24 i-page-next"></span></button>` +
      `<div class="pager__meta">` +
        `<span class="pager__total">共 0 筆資料</span>` +
        `<div class="dropdown">` +
          `<button class="field field--size" type="button" aria-haspopup="listbox" aria-expanded="false"><span class="field__text truncate"></span><span class="icon icon--20 i-chevron" aria-hidden="true"></span></button>` +
          `<ul class="popover dropdown__menu" role="listbox" hidden>${sizes.map((n) => `<li role="option" data-size="${n}">${n} 條/頁</li>`).join("")}</ul>` +
        `</div>` +
        `<label class="pager__jump">跳頁<input class="field field--jump" type="text" inputmode="numeric" aria-label="跳至頁碼" /></label>` +
      `</div>`;
    const pages = $(".pager__pages", root), sizeBtn = $(".field--size", root), menu = $(".dropdown__menu", root), jump = $(".field--jump", root);
    pg.count = () => Math.max(1, Math.ceil(pg.total / pg.size));
    pg.render = () => {
      const total = pg.count(), p = pg.page;
      let list;
      if (total <= 7) list = Array.from({ length: total }, (_, i) => i + 1);
      else {
        list = [1];
        if (p > 3) list.push("…");
        for (let i = Math.max(2, p - 1); i <= Math.min(total - 1, p + 1); i++) list.push(i);
        if (p < total - 2) list.push("…");
        list.push(total);
      }
      pages.innerHTML = list.map((n) => n === "…" ? `<span class="page-btn" aria-hidden="true">…</span>` :
        `<button class="page-btn ${n === p ? "is-current" : ""}" type="button" data-page="${n}" ${n === p ? 'aria-current="page"' : ""}>${n}</button>`).join("");
      $('[data-act="prev"]', root).disabled = p <= 1;
      $('[data-act="next"]', root).disabled = p >= total;
      $(".pager__total", root).textContent = `共 ${pg.total} 筆資料`;
      $(".field__text", sizeBtn).textContent = `${pg.size} 條/頁`;
      $$("li", menu).forEach((li) => li.setAttribute("aria-selected", String(+li.dataset.size === pg.size)));
    };
    const go = (n) => { pg.page = Math.min(Math.max(1, n), pg.count()); onChange(); };
    root.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-page]");
      if (b) go(+b.dataset.page);
      if (e.target.closest('[data-act="prev"]')) go(pg.page - 1);
      if (e.target.closest('[data-act="next"]')) go(pg.page + 1);
    });
    sizeBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePop(menu, sizeBtn); });
    menu.addEventListener("click", (e) => {
      const li = e.target.closest("li");
      if (!li) return;
      pg.size = +li.dataset.size; pg.page = 1;
      closePops(); onChange();
    });
    jump.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const v = parseInt(jump.value, 10);
      if (isNaN(v)) { jump.value = ""; return; }
      go(v); jump.value = pg.page;
    });
    return pg;
  }

  const sortIcons = (scope, sort) => $$(".th-sort", scope).forEach((b) => (b.dataset.dir = b.dataset.sort === sort.key ? sort.dir : ""));
  const skeletonRows = (n, cols) => Array.from({ length: n }, (_, i) =>
    `<tr>${cols.map((w) => `<td>${w ? `<span class="skeleton" style="width:${w + (i % 3) * 8}%"></span>` : ""}</td>`).join("")}</tr>`).join("");

  /* ==========================================================================
     時間條件：月／週／日／自訂
     ========================================================================== */
  function renderMode() {
    const m = state.mode;
    $$(".segmented__btn").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.mode === m)));
    $("#monthPicker").hidden = m !== "month";
    $("#datePicker").hidden = m === "month";
    $("#dayBtn").hidden = m !== "day";
    $("#rangeBtn").hidden = m !== "week" && m !== "custom";
    $("#rangeBtn").setAttribute("aria-label", m === "week" ? "選擇週" : "選擇日期區間");
    $("#monthLabel").textContent = `${state.pendingMonth.y}/${pad(state.pendingMonth.m)}`;
    $("#dayLabel").textContent = show(state.pendingDay);
    const p = pendingPeriod(), a = state.applied;
    $("#rangeStart").textContent = show(p.start);
    $("#rangeEnd").textContent = show(p.end);
    $("#queryBtn").classList.toggle("is-pending", p.start !== a.start || p.end !== a.end || !sameLoc(state.pendingLoc, a.loc));
  }
  $$(".segmented__btn").forEach((b) => b.addEventListener("click", () => {
    if (state.mode === b.dataset.mode) return;
    const prev = pendingPeriod();          // 切換時沿用目前選的時間
    state.mode = b.dataset.mode;
    const s = parse(prev.start);
    if (state.mode === "month") state.pendingMonth = { y: s.getFullYear(), m: s.getMonth() + 1 };
    if (state.mode === "week") state.pendingWeek = weekStart(prev.start);
    if (state.mode === "day") state.pendingDay = prev.start;
    if (state.mode === "custom") state.pendingRange = { ...prev };
    closePops();
    renderMode();
  }));

  /* ---------- Month picker ---------- */
  const monthBtn = $("#monthBtn"), monthPanel = $("#monthPanel");
  function renderMonthPanel() {
    const y = state.panelYear;
    $("#yearLabel").textContent = y;
    $("#yearPrev").disabled = y <= MIN_DATE.getFullYear();
    $("#yearNext").disabled = y >= TODAY.getFullYear();
    $("#monthGrid").innerHTML = Array.from({ length: 12 }, (_, i) => {
      const m = i + 1;
      const sel = state.pendingMonth.y === y && state.pendingMonth.m === m;
      const cur = TODAY.getFullYear() === y && TODAY.getMonth() + 1 === m;
      return `<button type="button" class="month-cell ${sel ? "is-selected" : ""} ${cur ? "is-current" : ""}" data-m="${m}" ${isFutureMonth(y, m) ? "disabled" : ""}>${m} 月</button>`;
    }).join("");
  }
  monthBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    state.panelYear = state.pendingMonth.y;
    renderMonthPanel();
    togglePop(monthPanel, monthBtn);
  });
  monthPanel.addEventListener("click", (e) => e.stopPropagation());
  $("#yearPrev").addEventListener("click", () => { state.panelYear--; renderMonthPanel(); });
  $("#yearNext").addEventListener("click", () => { state.panelYear++; renderMonthPanel(); });
  $("#monthGrid").addEventListener("click", (e) => {
    const b = e.target.closest(".month-cell");
    if (!b || b.disabled) return;
    state.pendingMonth = { y: state.panelYear, m: +b.dataset.m };
    closePops();
    renderMode();
  });

  /* ---------- 日曆（週／日／自訂共用） ---------- */
  const dayBtn = $("#dayBtn"), rangeBtn = $("#rangeBtn"), calPanel = $("#calPanel");
  function calSelection() {
    const m = state.mode, draft = state.cal.draft;
    if (m === "day") return { start: state.pendingDay, end: state.pendingDay };
    if (m === "week") { const w = weekPeriod(state.pendingWeek); return { start: w.start, end: iso(addDays(parse(w.start), 6)) }; }
    return draft ? { start: draft, end: null } : state.pendingRange;
  }
  function renderCal() {
    const { y, m, draft } = state.cal;
    const sel = calSelection();
    const maxEnd = state.mode === "custom" && draft ? iso(minDate(addDays(parse(draft), MAX_RANGE_DAYS - 1), TODAY)) : iso(TODAY);
    $("#calLabel").textContent = `${y}/${pad(m)}`;
    $("#calPrev").disabled = new Date(y, m - 1, 1) <= MIN_DATE;
    $("#calNext").disabled = new Date(y, m, 1) > TODAY;
    calPanel.classList.toggle("cal-panel--week", state.mode === "week");
    const lead = new Date(y, m - 1, 1).getDay();
    const days = new Date(y, m, 0).getDate();
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(`<span></span>`);
    for (let d = 1; d <= days; d++) {
      const ds = iso(new Date(y, m - 1, d));
      const cls = ["cal-cell"];
      if (ds === sel.start) cls.push("is-start");
      if (sel.end && ds === sel.end) cls.push("is-end");
      if (sel.end && ds > sel.start && ds < sel.end) cls.push("in-range");
      if (ds === iso(TODAY)) cls.push("is-today");
      const off = ds > maxEnd || ds < iso(MIN_DATE);
      cells.push(`<button type="button" class="${cls.join(" ")}" data-date="${ds}" ${off ? "disabled" : ""} aria-label="${show(ds)}">${d}</button>`);
    }
    $("#calGrid").innerHTML = cells.join("");
    $("#calHint").textContent =
      state.mode === "day" ? "請選擇日期" :
      state.mode === "week" ? "點選任一天即選取該週（週日～週六）" :
      draft ? `請選擇結束日期（最長 ${MAX_RANGE_DAYS} 天）` : "請選擇開始日期";
  }
  function openCal(btn, e) {
    e.stopPropagation();
    const willOpen = calPanel.hidden;
    togglePop(calPanel, btn);
    if (!willOpen) return;
    const s = parse(calSelection().start);
    state.cal = { y: s.getFullYear(), m: s.getMonth() + 1, draft: null };
    renderCal();
  }
  dayBtn.addEventListener("click", (e) => openCal(dayBtn, e));
  rangeBtn.addEventListener("click", (e) => openCal(rangeBtn, e));
  calPanel.addEventListener("click", (e) => e.stopPropagation());
  function shiftCal(n) {
    const d = new Date(state.cal.y, state.cal.m - 1 + n, 1);
    state.cal.y = d.getFullYear(); state.cal.m = d.getMonth() + 1;
    renderCal();
  }
  $("#calPrev").addEventListener("click", () => shiftCal(-1));
  $("#calNext").addEventListener("click", () => shiftCal(1));
  // 週模式：滑過任一天時整週一起亮起
  $("#calGrid").addEventListener("mouseover", (e) => {
    if (state.mode !== "week") return;
    const b = e.target.closest(".cal-cell");
    const ws = b && !b.disabled ? weekStart(b.dataset.date) : null;
    const we = ws ? iso(addDays(parse(ws), 6)) : null;
    $$(".cal-cell", calPanel).forEach((c) => c.classList.toggle("is-week-hover", !!ws && c.dataset.date >= ws && c.dataset.date <= we));
  });
  $("#calGrid").addEventListener("mouseleave", () => $$(".is-week-hover", calPanel).forEach((c) => c.classList.remove("is-week-hover")));
  $("#calGrid").addEventListener("click", (e) => {
    const b = e.target.closest(".cal-cell");
    if (!b || b.disabled) return;
    const ds = b.dataset.date;
    if (state.mode === "day") state.pendingDay = ds;
    else if (state.mode === "week") state.pendingWeek = weekStart(ds);
    else {
      const draft = state.cal.draft;
      if (!draft || ds < draft) {
        state.cal.draft = ds;            // 第一下：開始日期
        renderCal();
        return;
      }
      state.pendingRange = { start: draft, end: ds };   // 第二下：結束日期
    }
    closePops();
    renderMode();
  });

  /* ---------- 位置篩選 ---------- */
  function renderLoc() {
    const L = state.pendingLoc;
    $("#locFilters").innerHTML = LOC.map((d) => {
      const locked = d.parent && !L[d.parent];
      const val = L[d.key];
      const parentLabel = d.parent && LOC.find((x) => x.key === d.parent).label;
      return `<div class="select" data-key="${d.key}">` +
        `<button class="field field--select ${val ? "has-value" : ""}" type="button" aria-haspopup="listbox" aria-expanded="false" aria-label="${d.label}" ${locked ? `disabled title="請先選擇${parentLabel}"` : ""}>` +
          `<span class="field__text truncate">${val ? nodeById.get(val).name : d.label}</span>` +
          `<span class="icon icon--20 i-chevron" aria-hidden="true"></span>` +
        `</button>` +
        `<ul class="popover dropdown__menu select__menu" role="listbox" aria-label="${d.label}" hidden></ul>` +
      `</div>`;
    }).join("");
  }
  $("#locFilters").addEventListener("click", (e) => {
    e.stopPropagation();
    const box = e.target.closest(".select");
    if (!box) return;
    const d = LOC.find((x) => x.key === box.dataset.key);
    const btn = $(".field--select", box), menu = $(".select__menu", box);
    const li = e.target.closest("li");
    if (li) {
      const L = state.pendingLoc;
      L[d.key] = li.dataset.id || null;
      // 上一層改變時，下層全部清空
      LOC.slice(LOC.indexOf(d) + 1).forEach((x) => (L[x.key] = null));
      closePops();
      renderLoc();
      renderMode();
      return;
    }
    if (!e.target.closest(".field--select") || btn.disabled) return;
    const cur = state.pendingLoc[d.key];
    menu.innerHTML = `<li role="option" data-id="" aria-selected="${!cur}">全部</li>` +
      d.opts(state.pendingLoc).map((n) => `<li role="option" data-id="${n.id}" aria-selected="${n.id === cur}">${n.name}</li>`).join("");
    togglePop(menu, btn);
  });

  /* ---------- 查詢 ---------- */
  let loadTimer = null;
  $("#queryBtn").addEventListener("click", () => {
    state.applied = { mode: state.mode, ...pendingPeriod(), loc: { ...state.pendingLoc } };
    roomPager.page = 1;
    loadRooms(true);
    renderMode();
  });

  /* ==========================================================================
     列表：所有房間的總用電度數
     ========================================================================== */
  function computeRoomRows() {
    const days = eachDay(state.applied.start, state.applied.end);
    return rooms.filter((r) => inLoc(r, state.applied.loc)).map((r) => {
      let sum = 0;
      for (const d of days) sum += DormData.roomDayTotal(r.id, d);
      return { ...r, kwh: Math.round(sum * 10) / 10 };
    });
  }
  function sortedRoomRows() {
    const { key, dir } = state.roomSort;
    if (!key) return state.roomRows;
    const k = dir === "asc" ? 1 : -1;
    return state.roomRows.slice().sort((a, b) => (a.kwh - b.kwh) * k || a.order - b.order);
  }
  function loadRooms(withLoading) {
    state.roomRows = computeRoomRows();
    const visible = new Set(state.roomRows.map((r) => r.id));
    state.selected.forEach((id) => { if (!visible.has(id)) state.selected.delete(id); });   // 篩掉的房間取消勾選
    roomPager.total = state.roomRows.length;
    if (!withLoading) return renderRooms();
    state.loading = true;
    renderRooms();
    clearTimeout(loadTimer);
    loadTimer = setTimeout(() => { state.loading = false; renderRooms(); }, 450);
  }

  function renderRooms() {
    const body = $("#roomBody");
    sortIcons($("#listView"), state.roomSort);
    if (state.loading) {
      body.innerHTML = skeletonRows(Math.min(roomPager.size, 10), [0, 50, 30, 40, 40, 30, 0]);
    } else {
      const start = (roomPager.page - 1) * roomPager.size;
      body.innerHTML = sortedRoomRows().slice(start, start + roomPager.size).map((r) => {
        const on = state.selected.has(r.id);
        return `<tr data-id="${r.id}" class="${on ? "is-selected" : ""}">` +
          `<td><button class="cb" type="button" role="checkbox" aria-checked="${on}" data-act="check" aria-label="選取 ${roomName(r)}"></button></td>` +
          `<td class="truncate">${r.building}</td>` +
          `<td class="truncate">${r.floor}</td>` +
          `<td class="truncate">${r.household}</td>` +
          `<td class="truncate">${r.room}</td>` +
          `<td class="truncate">${fmt(r.kwh)}</td>` +
          `<td><button class="eye-btn" type="button" data-act="view" aria-label="查看 ${roomName(r)} 用電詳情"><span class="icon i-view"></span></button></td>` +
        `</tr>`;
      }).join("");
    }
    roomPager.render();
    renderSelection();
  }

  function renderSelection() {
    const n = state.selected.size;
    const all = n === 0 ? "false" : n === state.roomRows.length ? "true" : "mixed";
    $("#headCheck").setAttribute("aria-checked", all);
    $("#selectAll").setAttribute("aria-checked", all);
    $("#selectAll .cb").setAttribute("aria-checked", all);
    const dl = $("#downloadBtn");
    dl.disabled = n === 0;
    dl.title = n ? `下載已選 ${n} 間房間` : "請先勾選要下載的房間";
  }
  function toggleAll() {
    if (state.selected.size === state.roomRows.length) state.selected.clear();
    else state.roomRows.forEach((r) => state.selected.add(r.id));
    renderRooms();
  }
  $("#headCheck").addEventListener("click", toggleAll);
  $("#selectAll").addEventListener("click", toggleAll);

  $("#roomBody").addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]");
    if (!act) return;
    const id = act.closest("tr").dataset.id;
    if (act.dataset.act === "check") {
      state.selected.has(id) ? state.selected.delete(id) : state.selected.add(id);
      renderRooms();
    } else {
      openRoom(id);
    }
  });

  $$("#listView .th-sort").forEach((b) => b.addEventListener("click", () => {
    const s = state.roomSort;
    // 無排序 → 降冪 → 升冪 → 無排序
    if (!s.key) state.roomSort = { key: "kwh", dir: "desc" };
    else if (s.dir === "desc") s.dir = "asc";
    else state.roomSort = { key: null, dir: "desc" };
    roomPager.page = 1;
    renderRooms();
  }));

  // 下載已選房間（CSV）
  $("#downloadBtn").addEventListener("click", () => {
    const rows = state.roomRows.filter((r) => state.selected.has(r.id));
    if (!rows.length) return;
    const lines = [["宿舍樓", "樓層", "住戶", "房間", "總用電度數 (kWh)"].join(",")]
      .concat(rows.map((r) => [r.building, r.floor, r.household, r.room, r.kwh.toFixed(1)].join(",")));
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `宿舍用電紀錄_${state.applied.start.replace(/-/g, "")}-${state.applied.end.replace(/-/g, "")}.csv`;   // 檔名不能有斜線
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  /* ==========================================================================
     詳情：單一房間每日用電
     ========================================================================== */
  const listView = $("#listView"), detailView = $("#detailView");
  let cameFromList = false;
  function openRoom(id) {
    cameFromList = true;
    location.hash = `room=${id}`;
  }
  $("#backBtn").addEventListener("click", () => {
    if (cameFromList) history.back();
    else { history.replaceState(null, "", location.pathname + location.search); route(); }
  });

  function route() {
    const m = location.hash.match(/^#room=(.+)$/);
    const id = m && roomById.has(m[1]) ? m[1] : null;
    closePops();
    if (!id) {
      cameFromList = false;
      state.roomId = null;
      closeDrawer();
      detailView.hidden = true; listView.hidden = false;
      renderRooms();
      return;
    }
    state.roomId = id;
    state.activeDate = null;
    workspace.classList.remove("drawer-open");
    drawer.setAttribute("aria-hidden", "true");
    dayPager.page = 1;
    state.dayRows = eachDay(state.applied.start, state.applied.end).map((d) => ({ date: d, kwh: Math.round(DormData.roomDayTotal(id, d) * 10) / 10 }));
    dayPager.total = state.dayRows.length;
    const r = roomById.get(id);
    $("#detailTitle").textContent = `${roomName(r)} (${periodLabel(state.applied)})`;
    $("#statValue").textContent = fmt(state.dayRows.reduce((s, x) => s + x.kwh, 0));
    listView.hidden = true; detailView.hidden = false;
    renderDays();
    $("#detailView .table-wrap").scrollTop = 0;
  }
  window.addEventListener("hashchange", route);

  function sortedDayRows() {
    const { key, dir } = state.daySort;
    const k = dir === "asc" ? 1 : -1;
    return state.dayRows.slice().sort((a, b) => (key === "date" ? a.date.localeCompare(b.date) : a.kwh - b.kwh) * k);
  }
  function renderDays() {
    const body = $("#tableBody");
    sortIcons(detailView, state.daySort);
    $("#emptyState").hidden = state.dayRows.length > 0;
    const start = (dayPager.page - 1) * dayPager.size;
    body.innerHTML = sortedDayRows().slice(start, start + dayPager.size).map((r) => {
      const active = r.date === state.activeDate;
      return `<tr data-date="${r.date}">` +
        `<td class="truncate">${show(r.date)}</td>` +
        `<td class="truncate">${fmt(r.kwh)}</td>` +
        `<td><button class="eye-btn" type="button" data-date="${r.date}" aria-pressed="${active}" aria-label="查看 ${show(r.date)} 用電明細"><span class="icon i-view"></span></button></td>` +
      `</tr>`;
    }).join("");
    dayPager.render();
  }
  $("#tableBody").addEventListener("click", (e) => {
    const btn = e.target.closest(".eye-btn");
    if (!btn) return;
    const d = btn.dataset.date;
    if (state.activeDate === d) closeDrawer();
    else openDrawer(d);
  });
  $$("#detailView .th-sort").forEach((b) => b.addEventListener("click", () => {
    const key = b.dataset.sort;
    if (state.daySort.key === key) state.daySort.dir = state.daySort.dir === "asc" ? "desc" : "asc";
    else state.daySort = { key, dir: key === "kwh" ? "desc" : "asc" };
    dayPager.page = 1;
    renderDays();
  }));

  /* ---------- Drawer ---------- */
  const workspace = $("#workspace"), drawer = $("#drawer");
  function openDrawer(date) {
    state.activeDate = date;
    workspace.classList.add("drawer-open");
    drawer.setAttribute("aria-hidden", "false");
    renderDrawer();
    renderDays();
    $(".detail-wrap").scrollTop = 0;
  }
  function closeDrawer() {
    if (!state.activeDate) return;
    state.activeDate = null;
    workspace.classList.remove("drawer-open");
    drawer.setAttribute("aria-hidden", "true");
    renderDays();
  }
  $("#drawerClose").addEventListener("click", closeDrawer);
  function renderDrawer() {
    const date = state.activeDate;
    if (!date || !state.roomId) return;
    $("#drawerTitle").textContent = show(date);
    $("#detailBody").innerHTML = DormData.roomIntervals(state.roomId, date).map((v, i) =>
      `<tr><td class="truncate">${slotTime(i, 15)}</td><td class="truncate">${fmt(v, 2)}</td></tr>`
    ).join("");
  }

  const roomPager = makePager($("#roomPager"), [10, 20, 50], renderRooms);
  const dayPager = makePager($("#dayPager"), [10, 20, 31], renderDays);

  /* ---------- Nav toggle (完全收起側邊欄) ---------- */
  $("#navToggle").addEventListener("click", (e) => {
    const hidden = document.body.classList.toggle("nav-hidden");
    e.currentTarget.setAttribute("aria-expanded", String(!hidden));
  });

  /* ---------- Keyboard ---------- */
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (anyPopOpen()) closePops();
    else closeDrawer();
  });

  /* ---------- Truncation tooltip ----------
     任何加上 .truncate 的元素，文字被省略成「…」時，
     滑鼠移上去（或鍵盤聚焦）約 0.3 秒後顯示完整文字。 */
  const tipEl = $("#tooltip");
  const TIP_DELAY = 300;
  const TIP_OFFSET = { x: 12, y: 20 };
  let tipTimer = null, tipTarget = null;

  const isTruncated = (el) => el.scrollWidth > el.clientWidth + 1;
  function placeTip(x, y, below) {
    tipEl.style.left = "0px"; tipEl.style.top = "0px";
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight, pad = 8;
    let left = x + (below ? 0 : TIP_OFFSET.x), top = y + (below ? 6 : TIP_OFFSET.y);
    if (left + w > innerWidth - pad) left = Math.max(pad, x - w - (below ? 0 : TIP_OFFSET.x));
    if (top + h > innerHeight - pad) top = y - h - (below ? 6 : TIP_OFFSET.x);
    tipEl.style.left = left + "px"; tipEl.style.top = top + "px";
  }
  function showTip(el, x, y, below) {
    clearTimeout(tipTimer);
    tipTarget = el;
    tipTimer = setTimeout(() => {
      if (tipTarget !== el || !isTruncated(el)) return;
      tipEl.textContent = el.textContent.trim();
      tipEl.hidden = false;
      placeTip(x, y, below);
    }, TIP_DELAY);
  }
  function hideTip() { clearTimeout(tipTimer); tipTarget = null; tipEl.hidden = true; }

  document.addEventListener("mouseover", (e) => {
    const el = e.target.closest(".truncate");
    if (!el || el === tipTarget) return;
    const cut = isTruncated(el);
    el.classList.toggle("is-truncated", cut);
    if (cut) showTip(el, e.clientX, e.clientY, false); else hideTip();
  });
  document.addEventListener("mouseout", (e) => {
    if (!tipTarget) return;
    if (!e.relatedTarget || !tipTarget.contains(e.relatedTarget)) hideTip();
  });
  document.addEventListener("focusin", (e) => {
    const el = e.target.closest(".truncate") || e.target.querySelector?.(".truncate");
    if (!el || !isTruncated(el)) return;
    const r = el.getBoundingClientRect();
    showTip(el, r.left, r.bottom, true);
  });
  document.addEventListener("focusout", hideTip);
  document.addEventListener("mousedown", hideTip);
  document.addEventListener("scroll", hideTip, true);

  /* ---------- Init ---------- */
  renderLoc();
  renderMode();
  loadRooms(false);
  route();
})();
