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
    syncNow,
    onStatus(fn) { statusFns.push(fn); }
  };
})();
