/* ==========================================================================
   假資料：宿舍 → 大樓 → 樓層 → 住戶 → 房間
   每個房間、每一天都會產生 96 筆（每 15 分鐘）用電，
   數值以 房間 ID + 日期 為種子，重新整理後結果一致。
   加總關係：房間 → 住戶 → 樓層 → 大樓，96 筆加總 = 當日度數。
   ========================================================================== */
(function () {
  "use strict";

  /* ---------- Seeded random ---------- */
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- Tree ---------- */
  const BUILDINGS = [
    { id: "b1", name: "宿舍樓一", floors: [2, 3, 4, 5], households: 5, rooms: 3 },
    { id: "b2", name: "宿舍樓二", floors: [2, 3, 4], households: 4, rooms: 2 }
  ];

  const tree = {
    id: "site",
    name: "歸仁總公司宿舍",
    type: "site",
    children: BUILDINGS.map(function (b) {
      return {
        id: b.id,
        name: b.name,
        type: "building",
        children: b.floors.map(function (f) {
          const fid = b.id + "-f" + f;
          return {
            id: fid,
            name: f + "F",
            type: "floor",
            children: Array.from({ length: b.households }, function (_, hi) {
              const hid = fid + "-h" + (hi + 1);
              return {
                id: hid,
                name: "住戶" + (hi + 1),
                type: "household",
                children: Array.from({ length: b.rooms }, function (_, ri) {
                  return { id: hid + "-r" + (ri + 1), name: "房間" + (ri + 1), type: "room" };
                })
              };
            })
          };
        })
      };
    })
  };

  /* ---------- Load profile (kWh per 15 min, per room) ---------- */
  // 依小時設定基準：深夜低、白天上班時段低（假日較高）、晚間尖峰
  const WEEKDAY = [0.07, 0.065, 0.06, 0.06, 0.06, 0.065, 0.12, 0.14, 0.06, 0.03, 0.03, 0.03,
                   0.04, 0.035, 0.03, 0.03, 0.035, 0.09, 0.17, 0.22, 0.25, 0.24, 0.19, 0.12];
  const WEEKEND = [0.08, 0.07, 0.065, 0.06, 0.06, 0.06, 0.08, 0.10, 0.12, 0.13, 0.14, 0.15,
                   0.16, 0.15, 0.14, 0.13, 0.13, 0.15, 0.19, 0.22, 0.24, 0.23, 0.19, 0.12];

  function seasonFactor(month) {
    if (month >= 6 && month <= 9) return 1.55;   // 夏季冷氣
    if (month === 5 || month === 10) return 1.2;
    if (month === 12 || month <= 2) return 0.9;
    return 1;
  }

  const roomTraits = {};
  function traits(roomId) {
    if (!roomTraits[roomId]) {
      const r = rng(hash("trait:" + roomId));
      const vacant = r() < 0.06;                    // 少數空房
      roomTraits[roomId] = {
        scale: vacant ? 0.12 : 0.75 + r() * 0.6,
        nightOwl: r() < 0.25                         // 晚睡的人深夜用電較高
      };
    }
    return roomTraits[roomId];
  }

  const cache = new Map();
  /** 回傳該房間該日 96 筆（每 15 分鐘）用電 kWh */
  function roomIntervals(roomId, dateStr) {
    const key = roomId + "|" + dateStr;
    if (cache.has(key)) return cache.get(key);
    const d = new Date(dateStr + "T00:00:00");
    const dow = d.getDay();
    const profile = dow === 0 || dow === 6 ? WEEKEND : WEEKDAY;
    const t = traits(roomId);
    const r = rng(hash(key));
    const dayFactor = 0.88 + r() * 0.24;
    const s = seasonFactor(d.getMonth() + 1) * t.scale * dayFactor;
    const out = new Array(96);
    for (let i = 0; i < 96; i++) {
      const hour = i >> 2;
      let base = profile[hour];
      if (t.nightOwl && (hour >= 23 || hour <= 1)) base *= 1.6;
      const v = base * s * (0.75 + r() * 0.5);
      out[i] = Math.round(v * 1000) / 1000;
    }
    cache.set(key, out);
    return out;
  }

  function roomDayTotal(roomId, dateStr) {
    const arr = roomIntervals(roomId, dateStr);
    let sum = 0;
    for (let i = 0; i < 96; i++) sum += arr[i];
    return sum;
  }

  window.DormData = {
    tree: tree,
    roomIntervals: roomIntervals,
    roomDayTotal: roomDayTotal
  };
})();
