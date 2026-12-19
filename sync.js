// 以 GitHub 私人 Gist 同步。Token 只存在這台裝置的 localStorage，不會被同步或上傳到別處。
(function () {
  const CFG = "dss-sync-v1";
  const FILE = "diamond-sutra-study.json";
  const DESC = "金剛經概念學習・同步資料 (diamond-sutra-study)";
  const API = "https://api.github.com";

  let cfg = {};
  try { cfg = JSON.parse(localStorage.getItem(CFG)) || {}; } catch (e) { cfg = {}; }
  const saveCfg = () => localStorage.setItem(CFG, JSON.stringify(cfg));

  let busy = false, again = false, timer = null;
  const statusFns = [];
  function setStatus(msg) { cfg.lastMsg = msg; for (const f of statusFns) f(msg); }

  async function gh(path, opts = {}) {
    const res = await fetch(API + path, Object.assign({}, opts, {
      headers: Object.assign({
        "Accept": "application/vnd.github+json",
        "Authorization": "Bearer " + cfg.token,
        "X-GitHub-Api-Version": "2022-11-28"
      }, opts.body ? { "Content-Type": "application/json" } : {}),
      cache: "no-store"
    }));
    if (res.status === 401) throw new Error("Token 無效或已過期");
    if (res.status === 404) { const e = new Error("找不到"); e.notFound = true; throw e; }
    if (!res.ok) throw new Error("GitHub 回應 " + res.status);
    return res.status === 204 ? null : res.json();
  }

  async function findGist() {
    for (let page = 1; page <= 5; page++) {
      const list = await gh(`/gists?per_page=100&page=${page}`);
      const hit = list.find(g => g.files && g.files[FILE]);
      if (hit) return hit.id;
      if (list.length < 100) break;
    }
    return null;
  }

  async function readGist(id) {
    const g = await gh(`/gists/${id}`);
    const f = g.files[FILE];
    if (!f) return null;
    let text = f.content;
    if (f.truncated) text = await (await fetch(f.raw_url, { cache: "no-store" })).text();
    try { return JSON.parse(text); } catch (e) { return null; }
  }

  async function syncNow() {
    if (!cfg.token) { setStatus(""); return; }
    if (!navigator.onLine) { setStatus("離線中"); return; }
    if (busy) { again = true; return; }
    busy = true;
    setStatus("同步中…");
    try {
      if (!cfg.gistId) cfg.gistId = await findGist();
      let remote = null;
      if (cfg.gistId) {
        try { remote = await readGist(cfg.gistId); }
        catch (e) { if (e.notFound) cfg.gistId = await findGist(); else throw e; if (cfg.gistId) remote = await readGist(cfg.gistId); }
      }
      if (remote) Store.replaceFromMerge(remote.data || remote);
      const local = Store.snapshot();
      const payload = JSON.stringify({ app: "diamond-sutra-study", v: 1, data: local }, null, 0);
      const remoteSame = remote && JSON.stringify(Store.merge(remote.data || remote, {})) === JSON.stringify(Store.merge(local, {}));
      if (!cfg.gistId) {
        const g = await gh("/gists", { method: "POST", body: JSON.stringify({ description: DESC, public: false, files: { [FILE]: { content: payload } } }) });
        cfg.gistId = g.id;
      } else if (!remoteSame) {
        await gh(`/gists/${cfg.gistId}`, { method: "PATCH", body: JSON.stringify({ files: { [FILE]: { content: payload } } }) });
      }
      if (cfg.pair && cfg.pair.exp < Date.now()) { const id = cfg.pair.id; delete cfg.pair; try { await gh(`/gists/${id}`, { method: "DELETE" }); } catch (e) {} }
      cfg.lastSync = Date.now();
      saveCfg();
      setStatus("已同步 " + new Date(cfg.lastSync).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit" }));
    } catch (e) {
      saveCfg();
      setStatus("同步失敗：" + e.message);
    } finally {
      busy = false;
      if (again) { again = false; syncNow(); }
    }
  }


  // ── 配對碼：手機產生 6 位數字，Boox 輸入後取得 token ──
  // 加密後的 {token, gistId} 暫放在一個公開 gist（檔名 dss-pair.json），10 分鐘後失效，用過即刪。
  const PAIR_FILE = "dss-pair.json";
  const PAIR_DESC = "金剛經學習・暫時配對資料（10 分鐘內自動刪除）";
  const PAIR_TTL = 10 * 60 * 1000;
  const ITER = 200000;
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function deriveKey(code, salt) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode("dss-pair:" + code), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  async function pub(path) { // 不帶 token 的公開讀取
    const res = await fetch(API + path, { headers: { "Accept": "application/vnd.github+json" }, cache: "no-store" });
    if (res.status === 404) { const e = new Error("找不到這個 GitHub 帳號"); e.notFound = true; throw e; }
    if (res.status === 403 || res.status === 429) throw new Error("GitHub 暫時限制查詢次數，請稍後再試");
    if (!res.ok) throw new Error("GitHub 回應 " + res.status);
    return res.json();
  }

  async function cleanupPairs(all) {
    const list = await gh("/gists?per_page=100");
    for (const g of list) {
      if (!g.files || !g.files[PAIR_FILE]) continue;
      if (all || Date.now() - new Date(g.created_at).getTime() > PAIR_TTL) {
        try { await gh(`/gists/${g.id}`, { method: "DELETE" }); } catch (e) {}
      }
    }
  }

  async function createPairing() {
    if (!cfg.token) throw new Error("這台裝置尚未連線");
    await cleanupPairs(true);
    if (!cfg.gistId) await syncNow();
    const n = new Uint32Array(1); crypto.getRandomValues(n);
    const code = String(n[0] % 1000000).padStart(6, "0");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(code, salt);
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify({ token: cfg.token, gistId: cfg.gistId || null })));
    const exp = Date.now() + PAIR_TTL;
    const body = JSON.stringify({ v: 1, salt: b64(salt), iv: b64(iv), ct: b64(ct), exp });
    const g = await gh("/gists", { method: "POST", body: JSON.stringify({ description: PAIR_DESC, public: true, files: { [PAIR_FILE]: { content: body } } }) });
    cfg.pair = { id: g.id, code, exp };
    saveCfg();
    return cfg.pair;
  }

  async function cancelPairing() {
    const id = cfg.pair && cfg.pair.id;
    delete cfg.pair; saveCfg();
    if (id) { try { await gh(`/gists/${id}`, { method: "DELETE" }); } catch (e) {} }
  }

  function ownerFromHost() {
    const m = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname);
    return m ? m[1] : "";
  }

  async function redeemPairing(code, owner) {
    code = String(code).replace(/\D/g, "");
    if (code.length !== 6) throw new Error("配對碼是 6 位數字");
    owner = (owner || ownerFromHost()).trim();
    if (!owner) throw new Error("請輸入 GitHub 帳號名稱");
    const list = await pub(`/users/${encodeURIComponent(owner)}/gists?per_page=30`);
    const cands = list.filter(g => g.files && g.files[PAIR_FILE] && Date.now() - new Date(g.created_at).getTime() < PAIR_TTL + 60000);
    if (!cands.length) throw new Error("找不到有效的配對碼，請在已連線的裝置重新產生");
    for (const c of cands) {
      try {
        const g = await pub(`/gists/${c.id}`);
        const d = JSON.parse(g.files[PAIR_FILE].content);
        if (!d.exp || d.exp < Date.now()) continue;
        const key = await deriveKey(code, unb64(d.salt));
        const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(d.iv) }, key, unb64(d.ct));
        const got = JSON.parse(new TextDecoder().decode(pt));
        cfg = { token: got.token, gistId: got.gistId || undefined };
        saveCfg();
        try { await gh(`/gists/${c.id}`, { method: "DELETE" }); } catch (e) {}
        await syncNow();
        return true;
      } catch (e) { if (cfg.token) throw e; }
    }
    throw new Error("配對碼錯誤或已過期");
  }

  function schedule() {
    if (!cfg.token) return;
    clearTimeout(timer);
    timer = setTimeout(syncNow, 6000);
  }

  Store.onChange(fromSync => { if (!fromSync) schedule(); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") syncNow();
    else if (timer) { clearTimeout(timer); timer = null; syncNow(); }
  });
  window.addEventListener("online", syncNow);

  window.Sync = {
    get configured() { return !!cfg.token; },
    get lastSync() { return cfg.lastSync; },
    get gistId() { return cfg.gistId; },
    get lastMsg() { return cfg.lastMsg || ""; },
    async connect(token) {
      cfg = { token: token.trim() };
      saveCfg();
      await gh("/gists?per_page=1"); // 驗證 token 是否具 gist 權限
      await syncNow();
    },
    disconnect() { cfg = {}; saveCfg(); setStatus(""); },
    get pairing() { return cfg.pair && cfg.pair.exp > Date.now() ? cfg.pair : null; },
    get ownerKnown() { return !!ownerFromHost(); },
    createPairing, cancelPairing, redeemPairing,
    syncNow,
    onStatus(fn) { statusFns.push(fn); }
  };
})();
