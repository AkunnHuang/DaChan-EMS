/* ==========================================================================
   宿舍用電紀錄 — 互動邏輯
   ========================================================================== */
(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const WEEK = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];
  const TODAY = new Date();
  const MIN_YEAR = 2023;

  /* ---------- Tree index ---------- */
  const nodes = new Map();
  (function index(node, parent) {
    node.parent = parent || null;
    nodes.set(node.id, node);
    if (node.children) node.children.forEach((c) => index(c, node));
    node.leaves = node.children ? node.children.flatMap((c) => c.leaves) : [node.id];
  })(DormData.tree);

  /* ---------- State ---------- */
  const defaultChecked = ["b1-f2", "b1-f3", "b1-f4"].flatMap((id) => nodes.get(id).leaves);
  const state = {
    month: { y: 2025, m: 11 },      // 已套用的月份
    pending: { y: 2025, m: 11 },    // 月份面板目前選擇（按查詢後才套用）
    panelYear: 2025,
    checked: new Set(defaultChecked),
    expanded: new Set(["site", "b1", "b1-f2", "b1-f2-h1"]),
    query: "",
    collapsed: new Set(),           // 搜尋時手動收合的節點
    sort: { key: "date", dir: "asc" },
    page: 1,
    size: 10,
    rows: [],
    activeDate: null,
    loading: false
  };

  /* ---------- Helpers ---------- */
  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (n, d = 1) => n.toLocaleString("zh-TW", { minimumFractionDigits: d, maximumFractionDigits: d });
  const dateStr = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const slotTime = (i, step) => { const mins = i * step; return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`; };
  const isFutureMonth = (y, m) => y > TODAY.getFullYear() || (y === TODAY.getFullYear() && m > TODAY.getMonth() + 1);

  function nodeState(node) {
    let n = 0;
    for (const id of node.leaves) if (state.checked.has(id)) n++;
    return n === 0 ? "false" : n === node.leaves.length ? "true" : "mixed";
  }
  function pathOf(node) {
    const parts = [];
    for (let n = node; n && n.type !== "site"; n = n.parent) parts.unshift(n.name);
    return parts.length ? parts.join(" ") : node.name;
  }

  /* ---------- Scope (勾選範圍) ---------- */
  function scope() {
    const picked = [];
    (function walk(node) {
      const s = nodeState(node);
      if (s === "true") picked.push(node);
      else if (s === "mixed") node.children.forEach(walk);
    })(DormData.tree);
    const households = new Set();
    state.checked.forEach((id) => households.add(nodes.get(id).parent.id));
    const labels = picked.map((n) => (n.type === "site" ? `${n.name}（全部）` : pathOf(n)));
    return {
      labels,
      households: households.size,
      rooms: state.checked.size,
      short: labels.length === 1 ? labels[0] : `已選 ${households.size} 戶`
    };
  }

  /* ---------- Tree render ---------- */
  function matches(node, q) { return node.name.toLowerCase().includes(q); }
  function visibleSet(q) {
    if (!q) return null;
    const vis = new Set();
    (function walk(node) {
      let hit = matches(node, q);
      if (node.children) node.children.forEach((c) => { if (walk(c)) hit = true; });
      if (hit) vis.add(node.id);
      return hit;
    })(DormData.tree);
    return vis;
  }
  function highlight(name, q) {
    if (!q) return name;
    const i = name.toLowerCase().indexOf(q);
    if (i < 0) return name;
    return `${name.slice(0, i)}<mark>${name.slice(i, i + q.length)}</mark>${name.slice(i + q.length)}`;
  }

  function renderTree() {
    const q = state.query.trim().toLowerCase();
    const vis = visibleSet(q);
    const html = [];
    (function walk(node, depth) {
      if (vis && !vis.has(node.id) && !(node.parent && vis.has(node.parent.id) && matches(node.parent, q))) return;
      const hasKids = !!node.children;
      const open = hasKids && (q ? (state.expanded.has(node.id) || node.children.some((c) => vis.has(c.id))) && !state.collapsed.has(node.id) : state.expanded.has(node.id));
      const s = nodeState(node);
      html.push(
        `<div class="tree-row" role="treeitem" aria-level="${depth + 1}" ${hasKids ? `aria-expanded="${open}"` : ""} data-id="${node.id}" style="padding-left:${16 + depth * 8}px">` +
          `<button class="tree-toggle ${hasKids ? "" : "tree-toggle--leaf"}" type="button" data-act="toggle" aria-expanded="${open}" aria-label="${open ? "收合" : "展開"} ${node.name}" tabindex="${hasKids ? 0 : -1}">` +
            `<span class="icon icon--24 i-tree-arrow"></span></button>` +
          `<button class="cb" type="button" role="checkbox" aria-checked="${s}" data-act="check" aria-label="${node.name}"></button>` +
          `<span class="tree-label truncate" data-act="check">${highlight(node.name, q)}</span>` +
        `</div>`
      );
      if (open) node.children.forEach((c) => walk(c, depth + 1));
    })(DormData.tree, 0);
    $("#tree").innerHTML = html.length ? html.join("") : `<p class="tree-empty">找不到符合「${state.query}」的項目</p>`;
  }

  $("#tree").addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]");
    if (!act) return;
    const id = act.closest(".tree-row").dataset.id;
    const node = nodes.get(id);
    if (act.dataset.act === "toggle") {
      if (!node.children) return;
      const q = state.query.trim().toLowerCase();
      const isOpen = q ? (state.expanded.has(id) || node.children.some((c) => visibleSet(q).has(c.id))) && !state.collapsed.has(id) : state.expanded.has(id);
      if (q) { isOpen ? (state.collapsed.add(id), state.expanded.delete(id)) : (state.collapsed.delete(id), state.expanded.add(id)); }
      else state.expanded.has(id) ? state.expanded.delete(id) : state.expanded.add(id);
      renderTree();
    } else {
      const all = nodeState(node) === "true";
      node.leaves.forEach((l) => (all ? state.checked.delete(l) : state.checked.add(l)));
      renderTree();
      refresh(true);
    }
  });
  
  /* ---------- Data ---------- */
  function computeRows() {
    const { y, m } = state.month;
    const days = new Date(y, m, 0).getDate();
    const lastDay = (y === TODAY.getFullYear() && m === TODAY.getMonth() + 1) ? TODAY.getDate() : days;
    const leaves = Array.from(state.checked);
    const rows = [];
    for (let d = 1; d <= lastDay; d++) {
      const ds = dateStr(y, m, d);
      let sum = 0;
      for (const id of leaves) sum += DormData.roomDayTotal(id, ds);
      rows.push({ date: ds, dow: new Date(y, m - 1, d).getDay(), kwh: Math.round(sum * 10) / 10 });
    }
    return rows;
  }
  function sortedRows() {
    const { key, dir } = state.sort;
    const k = dir === "asc" ? 1 : -1;
    return state.rows.slice().sort((a, b) => (key === "date" ? a.date.localeCompare(b.date) : a.kwh - b.kwh) * k);
  }

  let loadTimer = null;
  function refresh(withLoading) {
    state.page = 1;
    if (!state.checked.size) {
      state.rows = [];
      closeDrawer();
      renderAll();
      return;
    }
    state.rows = computeRows();
    if (state.activeDate && !state.rows.some((r) => r.date === state.activeDate)) closeDrawer();
    if (withLoading) {
      state.loading = true;
      renderTable();
      clearTimeout(loadTimer);
      loadTimer = setTimeout(() => { state.loading = false; renderAll(); }, 450);
    } else {
      renderAll();
    }
  }

  function renderAll() {
    renderTable();
    renderPager();
    if (state.activeDate) renderDrawer();
  }

  /* ---------- Table ---------- */
  function renderTable() {
    const body = $("#tableBody");
    const empty = $("#emptyState");
    $$(".th-sort").forEach((b) => b.dataset.dir = b.dataset.sort === state.sort.key ? state.sort.dir : "");

    if (state.loading) {
      empty.hidden = true;
      body.innerHTML = Array.from({ length: Math.min(state.size, 10) }, (_, i) =>
        `<tr><td><span class="skeleton" style="width:${60 + (i % 3) * 10}%"></span></td><td><span class="skeleton" style="width:${30 + (i % 4) * 8}%"></span></td><td></td></tr>`
      ).join("");
      return;
    }
    if (!state.checked.size || !state.rows.length) {
      body.innerHTML = "";
      empty.hidden = false;
      $("#emptyTitle").textContent = state.checked.size ? "此月份尚無資料" : "尚未選擇範圍";
      $("#emptyDesc").textContent = state.checked.size ? "請選擇其他月份後再查詢" : "請從左側勾選要查看的宿舍、樓層、住戶或房間";
      return;
    }
    empty.hidden = true;
    const start = (state.page - 1) * state.size;
    body.innerHTML = sortedRows().slice(start, start + state.size).map((r) => {
      const active = r.date === state.activeDate;
      return `<tr data-date="${r.date}">` +
        `<td class="truncate">${r.date}</td>` +
        `<td class="truncate">${fmt(r.kwh)}</td>` +
        `<td><button class="eye-btn" type="button" data-date="${r.date}" aria-pressed="${active}" aria-label="查看 ${r.date} 用電明細"><span class="icon i-view"></span></button></td>` +
      `</tr>`;
    }).join("");
  }

  $("#tableBody").addEventListener("click", (e) => {
    const btn = e.target.closest(".eye-btn");
    if (!btn) return;
    const d = btn.dataset.date;
    if (state.activeDate === d) closeDrawer();
    else openDrawer(d);
  });

  $$(".th-sort").forEach((b) => b.addEventListener("click", () => {
    const key = b.dataset.sort;
    if (state.sort.key === key) state.sort.dir = state.sort.dir === "asc" ? "desc" : "asc";
    else state.sort = { key, dir: key === "kwh" ? "desc" : "asc" };
    state.page = 1;
    renderTable(); renderPager();
  }));

  /* ---------- Pager ---------- */
  function pageCount() { return Math.max(1, Math.ceil(state.rows.length / state.size)); }
  function renderPager() {
    const total = pageCount();
    const p = state.page;
    let list = [];
    if (total <= 7) list = Array.from({ length: total }, (_, i) => i + 1);
    else {
      list = [1];
      if (p > 3) list.push("…");
      for (let i = Math.max(2, p - 1); i <= Math.min(total - 1, p + 1); i++) list.push(i);
      if (p < total - 2) list.push("…");
      list.push(total);
    }
    $("#pagerPages").innerHTML = list.map((n) => n === "…" ? `<span class="page-btn" aria-hidden="true">…</span>` :
      `<button class="page-btn ${n === p ? "is-current" : ""}" type="button" data-page="${n}" ${n === p ? 'aria-current="page"' : ""}>${n}</button>`).join("");
    $("#pagePrev").disabled = p <= 1;
    $("#pageNext").disabled = p >= total;
    $("#pagerTotal").textContent = `共 ${state.rows.length} 筆資料`;
    $("#sizeLabel").textContent = `${state.size} 條/頁`;
    $$("#sizeMenu li").forEach((li) => li.setAttribute("aria-selected", String(+li.dataset.size === state.size)));
  }
  $("#pagerPages").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-page]");
    if (!b || b.disabled) return;
    state.page = +b.dataset.page;
    renderTable(); renderPager();
  });
  $("#pagePrev").addEventListener("click", () => { if (state.page > 1) { state.page--; renderTable(); renderPager(); } });
  $("#pageNext").addEventListener("click", () => { if (state.page < pageCount()) { state.page++; renderTable(); renderPager(); } });
  $("#jumpInput").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const v = parseInt(e.target.value, 10);
    if (isNaN(v)) { e.target.value = ""; return; }
    state.page = Math.min(Math.max(1, v), pageCount());
    e.target.value = state.page;
    renderTable(); renderPager();
  });

  // Page-size dropdown
  const sizeBtn = $("#sizeBtn"), sizeMenu = $("#sizeMenu");
  sizeBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePop(sizeMenu, sizeBtn); });
  sizeMenu.addEventListener("click", (e) => {
    const li = e.target.closest("li");
    if (!li) return;
    state.size = +li.dataset.size;
    state.page = 1;
    closePops();
    renderTable(); renderPager();
  });

  /* ---------- Month picker ---------- */
  const monthBtn = $("#monthBtn"), monthPanel = $("#monthPanel");
  function renderMonthPanel() {
    const y = state.panelYear;
    $("#yearLabel").textContent = y;
    $("#yearPrev").disabled = y <= MIN_YEAR;
    $("#yearNext").disabled = y >= TODAY.getFullYear();
    $("#monthGrid").innerHTML = Array.from({ length: 12 }, (_, i) => {
      const m = i + 1;
      const sel = state.pending.y === y && state.pending.m === m;
      const cur = TODAY.getFullYear() === y && TODAY.getMonth() + 1 === m;
      return `<button type="button" class="month-cell ${sel ? "is-selected" : ""} ${cur ? "is-current" : ""}" data-m="${m}" ${isFutureMonth(y, m) ? "disabled" : ""}>${m} 月</button>`;
    }).join("");
  }
  monthBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    state.panelYear = state.pending.y;
    renderMonthPanel();
    togglePop(monthPanel, monthBtn);
  });
  monthPanel.addEventListener("click", (e) => e.stopPropagation());
  $("#yearPrev").addEventListener("click", () => { state.panelYear--; renderMonthPanel(); });
  $("#yearNext").addEventListener("click", () => { state.panelYear++; renderMonthPanel(); });
  $("#monthGrid").addEventListener("click", (e) => {
    const b = e.target.closest(".month-cell");
    if (!b || b.disabled) return;
    state.pending = { y: state.panelYear, m: +b.dataset.m };
    $("#monthLabel").textContent = `${state.pending.y}.${pad(state.pending.m)}`;
    closePops();
    $("#queryBtn").classList.toggle("is-pending", state.pending.y !== state.month.y || state.pending.m !== state.month.m);
  });
  $("#queryBtn").addEventListener("click", () => {
    state.month = { ...state.pending };
    $("#queryBtn").classList.remove("is-pending");
    closeDrawer();
    state.page = 1;
    refresh(true);
  });

  /* ---------- Popovers ---------- */
  function togglePop(pop, btn) {
    const willOpen = pop.hidden;
    closePops();
    if (willOpen) { pop.hidden = false; btn.setAttribute("aria-expanded", "true"); }
  }
  function closePops() {
    [[monthPanel, monthBtn], [sizeMenu, sizeBtn]].forEach(([p, b]) => { p.hidden = true; b.setAttribute("aria-expanded", "false"); });
  }
  document.addEventListener("click", closePops);

  /* ---------- Drawer ---------- */
  const workspace = $("#workspace"), drawer = $("#drawer");
  function openDrawer(date) {
    state.activeDate = date;
    workspace.classList.add("drawer-open");
    drawer.setAttribute("aria-hidden", "false");
    renderDrawer();
    renderTable();
    $(".detail-wrap").scrollTop = 0;
  }
  function closeDrawer() {
    if (!state.activeDate) return;
    state.activeDate = null;
    workspace.classList.remove("drawer-open");
    drawer.setAttribute("aria-hidden", "true");
    renderTable();
  }
  $("#drawerClose").addEventListener("click", closeDrawer);

  function aggregateSlots(date) {
    const slots = new Array(96).fill(0);
    state.checked.forEach((id) => {
      const arr = DormData.roomIntervals(id, date);
      for (let i = 0; i < 96; i++) slots[i] += arr[i];
    });
    return slots;
  }

  function renderDrawer() {
    const date = state.activeDate;
    if (!date) return;
    $("#drawerTitle").textContent = `${scope().short} (${date})`;
    const slots = aggregateSlots(date);
    $("#detailBody").innerHTML = slots.map((v, i) =>
      `<tr><td class="truncate">${slotTime(i, 15)}</td><td class="truncate">${fmt(v, 2)}</td></tr>`
    ).join("");
  }

  /* ---------- Nav toggle (完全收起側邊欄) ---------- */
  $("#navToggle").addEventListener("click", (e) => {
    const hidden = document.body.classList.toggle("nav-hidden");
    e.currentTarget.setAttribute("aria-expanded", String(!hidden));
  });

  /* ---------- Keyboard ---------- */
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!monthPanel.hidden || !sizeMenu.hidden) closePops();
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
  renderTree();
  refresh(false);
})();
