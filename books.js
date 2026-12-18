// 本機書庫：使用者自己匯入的 epub，只存在這台裝置的 IndexedDB。
// 不會上傳到 GitHub，也不會透過 Gist 同步。
(function () {
  const DB = "dss-books", STORE = "books";
  const cache = {};
  let keys = new Set();

  function idb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function tx(mode, fn) {
    const db = await idb();
    return new Promise((res, rej) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  }

  // ---- 解 zip（只讀中央目錄，用瀏覽器內建的 DecompressionStream 解壓） ----
  async function unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("不是有效的 epub（zip）檔案");
    const n = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const td = new TextDecoder();
    const files = {};
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nlen));
      files[name] = { method, csize, off };
      p += 46 + nlen + xlen + clen;
    }
    async function read(name) {
      const f = files[name];
      if (!f) return null;
      const lnl = dv.getUint16(f.off + 26, true), lxl = dv.getUint16(f.off + 28, true);
      const start = f.off + 30 + lnl + lxl;
      const data = u8.subarray(start, start + f.csize);
      if (f.method === 0) return td.decode(data);
      if (f.method !== 8) throw new Error("不支援的壓縮方式");
      if (typeof DecompressionStream === "undefined") throw new Error("這個瀏覽器版本太舊，無法解壓 epub，請更新瀏覽器");
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Response(stream).text();
    }
    return { names: Object.keys(files), read };
  }

  const resolve = (base, href) => {
    const parts = (base ? base + "/" : "").concat(decodeURIComponent(href.split("#")[0])).split("/");
    const out = [];
    for (const x of parts) { if (x === "..") out.pop(); else if (x && x !== ".") out.push(x); }
    return out.join("/");
  };

  // 把一個 xhtml 章節轉成段落陣列
  const BLOCK = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "BLOCKQUOTE", "DIV", "PRE", "TD"]);
  function toParas(html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("script,style").forEach(e => e.remove());
    const out = [];
    const walk = el => {
      for (const c of el.children) {
        if (BLOCK.has(c.tagName) && ![...c.children].some(k => BLOCK.has(k.tagName))) {
          c.querySelectorAll("br").forEach(b => b.replaceWith("\n"));
          const t = c.textContent.replace(/[ \t\u3000]+/g, s => s.includes("\u3000") ? "\u3000" : " ").replace(/^\s+|\s+$/g, "");
          if (t) out.push({ h: /^H\d$/.test(c.tagName), t });
        } else walk(c);
      }
    };
    if (doc.body) walk(doc.body);
    if (!out.length && doc.body) {
      doc.body.textContent.split(/\n+/).map(s => s.trim()).filter(Boolean).forEach(t => out.push({ h: false, t }));
    }
    return out;
  }

  const CN = "一二三四五六七八九十";
  const clean = t => t.replace(/[│┃|]/g, " ").replace(/^[\s\u3000]+|[\s\u3000]+$/g, "").replace(/ {2,}/g, " ");
  function chapterTitle(paras, bookTitle) {
    const lines = paras.slice(0, 8).map(x => clean(x.t.split("\n")[0]));
    const hit = lines.find(l => /^第[一二三四五六七八九十]+(堂課|品)/.test(l));
    if (hit) return hit.slice(0, 40);
    const first = lines.find(l => l && l !== "Unknown" && l !== bookTitle && l.length <= 40);
    return first || "";
  }

  function detect(title) {
    if (/金剛經白話講座/.test(title)) return "wang";
    if (/能斷/.test(title)) return "sodargye";
    return null;
  }

  async function importFile(file) {
    const z = await unzip(await file.arrayBuffer());
    const container = await z.read("META-INF/container.xml");
    let opfPath = container && (container.match(/full-path="([^"]+)"/) || [])[1];
    if (!opfPath) opfPath = z.names.find(n => n.endsWith(".opf"));
    if (!opfPath) throw new Error("找不到 epub 的目錄檔（opf）");
    const opf = await z.read(opfPath);
    const base = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/")) : "";
    const title = ((opf.match(/<dc:title[^>]*>([^<]*)/) || [])[1] || "").trim();
    const key = detect(title);
    if (!key) throw new Error(`這本書（${title || "未知書名"}）不是 App 支援的兩本書之一`);
    const manifest = {};
    for (const m of opf.matchAll(/<item\b[^>]*>/g)) {
      const id = (m[0].match(/\bid="([^"]+)"/) || [])[1], href = (m[0].match(/\bhref="([^"]+)"/) || [])[1];
      if (id && href) manifest[id] = href;
    }
    const chapters = [];
    for (const m of opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)) {
      const href = manifest[m[1]];
      if (!href) continue;
      const html = await z.read(resolve(base, href));
      if (!html) continue;
      const paras = toParas(html).filter(x => x.t !== "Unknown");
      const len = paras.reduce((s, x) => s + x.t.length, 0);
      if (len < 20) continue; // 封面、空白頁
      chapters.push({ title: chapterTitle(paras, title) || `第 ${chapters.length + 1} 段`, len, paras });
    }
    if (!chapters.length) throw new Error("讀不到任何章節內容");
    const book = { key, title, imported: Date.now(), chapters };
    await tx("readwrite", s => s.put(book, key));
    cache[key] = book; keys.add(key);
    return book;
  }

  // 依「第九堂課（第十分）」「第十品 莊嚴淨土」「序「能斷金剛的智慧」」這類出處找章節
  function findChapter(book, ref) {
    if (!book || !ref) return -1;
    const m = ref.match(/第([一二三四五六七八九十]+)[、，]?[一二三四五六七八九十、]*\s*(堂課|品)/);
    const all = book.chapters.map((c, i) => ({ c, i, t: clean(c.title) }));
    let cands = [];
    if (m) {
      const tok = "第" + m[1] + m[2];
      cands = all.filter(x => x.t.startsWith(tok));
    }
    if (!cands.length) {
      const words = [(ref.match(/「([^」]+)」/) || [])[1], (ref.match(/[（(]([^）)]+)[）)]/) || [])[1], ref.replace(/[（(「].*$/, "").trim()]
        .filter(w => w && w.length >= 2);
      for (const w of words) { cands = all.filter(x => x.t.includes(w.slice(0, 12))); if (cands.length) break; }
      if (!cands.length) for (const w of words) { cands = all.filter(x => x.c.paras.slice(0, 5).some(p => p.t.includes(w))); if (cands.length) break; }
    }
    if (!cands.length) return -1;
    cands.sort((a, b) => b.c.len - a.c.len); // 同名時取講解篇（較長者），不取經文原文頁
    return cands[0].i;
  }

  window.Books = {
    async init() {
      try { const ks = await tx("readonly", s => s.getAllKeys()); keys = new Set(ks || []); } catch (e) { keys = new Set(); }
    },
    has: k => keys.has(k),
    async get(k) {
      if (cache[k]) return cache[k];
      const b = await tx("readonly", s => s.get(k));
      if (b) cache[k] = b;
      return b || null;
    },
    cached: k => cache[k] || null,
    importFile,
    async remove(k) { await tx("readwrite", s => s.delete(k)); delete cache[k]; keys.delete(k); },
    findChapter
  };
})();
