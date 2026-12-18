// 本機資料儲存。每一筆記錄都帶有時間戳 t，同步時以「每筆較新者勝出」合併。
(function () {
  const KEY = "dss-state-v1";
  const SECTIONS = ["units", "cards", "notes", "prefs"];
  const listeners = [];

  function empty() { return { units: {}, cards: {}, notes: {}, prefs: {} }; }

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && typeof s === "object") {
        for (const k of SECTIONS) if (!s[k] || typeof s[k] !== "object") s[k] = {};
        return s;
      }
    } catch (e) { /* 損壞的資料就重來 */ }
    return empty();
  }

  let state = load();

  function persist(fromSync) {
    localStorage.setItem(KEY, JSON.stringify(state));
    for (const fn of listeners) fn(fromSync);
  }

  // 合併兩份狀態：每個區塊、每個鍵，取 t 較大者
  function merge(a, b) {
    const out = empty();
    for (const sec of SECTIONS) {
      const A = (a && a[sec]) || {}, B = (b && b[sec]) || {};
      const keys = new Set([...Object.keys(A), ...Object.keys(B)]);
      for (const k of keys) {
        const x = A[k], y = B[k];
        if (!x) out[sec][k] = y;
        else if (!y) out[sec][k] = x;
        else out[sec][k] = (y.t || 0) > (x.t || 0) ? y : x;
      }
    }
    return out;
  }

  window.Store = {
    get(sec, key) { return state[sec][key]; },
    all(sec) { return state[sec]; },
    set(sec, key, val) {
      state[sec][key] = Object.assign({}, val, { t: Date.now() });
      persist(false);
    },
    snapshot() { return JSON.parse(JSON.stringify(state)); },
    replaceFromMerge(remote) {
      const merged = merge(state, remote);
      const changed = JSON.stringify(merged) !== JSON.stringify(state);
      state = merged;
      if (changed) persist(true);
      return changed;
    },
    reset() { state = empty(); persist(false); },
    merge,
    onChange(fn) { listeners.push(fn); }
  };
})();
