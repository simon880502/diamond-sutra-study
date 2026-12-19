(function () {
  "use strict";
  const { paras: P, sections: SECS } = window.SUTRA;
  const UNITS = window.UNITS;
  const GLOSS = window.GLOSSARY;
  const $app = document.getElementById("app");
  const CN = "〇一二三四五六七八九";

  // ---------- 工具 ----------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const unitById = id => UNITS.find(u => u.id === id);
  const unitNo = u => UNITS.indexOf(u) + 1;
  function cnNum(n) {
    if (n <= 10) return n === 10 ? "十" : CN[n];
    const t = Math.floor(n / 10), o = n % 10;
    return (t === 1 ? "" : CN[t]) + "十" + (o ? CN[o] : "");
  }
  const secOf = p => SECS.find(s => p >= s.from && p <= s.to);
  const secLabel = s => `第${cnNum(s.n)}分・${s.name}`;
  function today(offset = 0) {
    const d = new Date(); d.setDate(d.getDate() + offset);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function daysFromToday(n) { return today(Math.round(n)); }

  // 名相連結：長詞優先
  const termList = GLOSS.map((g, i) => ({ g, i })).sort((a, b) => b.g.term.length - a.g.term.length);
  const termRe = new RegExp(termList.map(x => x.g.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const termIdx = Object.fromEntries(termList.map(x => [x.g.term, x.i]));
  // 只在 HTML 標籤以外的文字中加連結
  // 同一頁中每個詞只標示第一次出現，避免畫面雜亂
  let seenTerms = new Set();
  function linkTerms(html) {
    return html.split(/(<[^>]+>)/).map(part => part.startsWith("<") ? part :
      part.replace(termRe, m => {
        if (seenTerms.has(m)) return m;
        seenTerms.add(m);
        return `<span class="term" data-term="${termIdx[m]}">${m}</span>`;
      })).join("");
  }
  function highlight(text, hl) {
    let h = esc(text);
    for (const x of [].concat(hl || [])) h = h.split(esc(x)).join(`<mark>${esc(x)}</mark>`);
    return h;
  }

  // ---------- 學習狀態 ----------
  const uState = id => Store.get("units", id) || {};
  const setU = (id, patch) => Store.set("units", id, Object.assign({}, uState(id), patch));
  const doneCount = () => UNITS.filter(u => uState(u.id).done).length;

  function steps(u) {
    const s = ["core", "body", "sources", "misread", "example"];
    if (u.teachers && u.teachers.length) s.push("teachers");
    if (u.practice) s.push("practice");
    if (u.stories && u.stories.length) s.push("stories");
    u.quiz.forEach((_, i) => s.push("q" + i));
    s.push("done");
    return s;
  }
  const stepNames = { core: "核心", body: "解說", sources: "原典", misread: "常見誤解", example: "生活中", teachers: "兩位老師怎麼說", practice: "生活中怎麼練習", stories: "書中的故事與經驗", done: "完成" };
  const BOOKS = window.BOOKS || {};
  const bookName = k => BOOKS[k] ? `${BOOKS[k].author}《${BOOKS[k].title}》` : k;

  // ---------- 間隔複習 ----------
  function unlockCards(u) {
    u.cards.forEach((_, i) => {
      const id = u.id + "#" + i;
      if (!Store.get("cards", id)) Store.set("cards", id, { due: today(), ivl: 0, ease: 2.5, reps: 0 });
    });
  }
  function dueCards() {
    const t = today(), all = Store.all("cards");
    return Object.keys(all).filter(k => all[k].due <= t && cardData(k)).sort((a, b) => all[a].due.localeCompare(all[b].due));
  }
  function cardData(id) {
    const [uid, i] = id.split("#");
    const u = unitById(uid);
    return u && u.cards[+i] ? { u, c: u.cards[+i] } : null;
  }
  function rate(id, r) { // r: 0 忘了, 1 模糊, 2 記得
    const c = Object.assign({ ivl: 0, ease: 2.5, reps: 0 }, Store.get("cards", id));
    if (r === 0) { c.reps = 0; c.ivl = 0; c.ease = Math.max(1.3, c.ease - 0.2); c.due = today(); }
    else if (r === 1) { c.ivl = Math.max(1, Math.round(c.ivl * 1.2)); c.ease = Math.max(1.3, c.ease - 0.15); c.reps++; c.due = daysFromToday(c.ivl); }
    else { c.ivl = c.reps === 0 ? 1 : c.reps === 1 ? 3 : Math.round(c.ivl * c.ease); c.reps++; c.due = daysFromToday(c.ivl); }
    Store.set("cards", id, c);
  }
  function updateBadge() {
    const n = dueCards().length;
    document.getElementById("due-badge").textContent = n ? `（${n}）` : "";
  }

  // ---------- 畫面 ----------
  function pager(prevHref, nextHref, pos, nextLabel = "下一頁 →", prevLabel = "← 上一頁") {
    return `<div class="pager">
      ${prevHref ? `<a class="btn" href="${prevHref}" data-nav="prev">${prevLabel}</a>` : `<button class="btn" disabled>${prevLabel}</button>`}
      ${pos ? `<span class="pos">${pos}</span>` : ""}
      ${nextHref ? `<a class="btn primary" href="${nextHref}" data-nav="next">${nextLabel}</a>` : `<button class="btn" disabled>${nextLabel}</button>`}
    </div>`;
  }

  function viewHome() {
    const d = doneCount(), due = dueCards().length;
    const notes = Object.values(Store.all("notes")).filter(n => n.text && n.text.trim()).length;
    const next = UNITS.find(u => !uState(u.id).done);
    let cont = "";
    if (next) {
      const st = uState(next.id).step || 0;
      cont = `<a class="btn primary block" href="#/u/${next.id}/${st}">${st ? "繼續" : "開始"}：第 ${unitNo(next)} 單元　${esc(next.title)}</a>`;
    } else cont = `<p class="card">十二個單元都完成了。可以到「原典」通讀全經，看看每個概念出現在哪裡。</p>`;
    return `
      <h1>金剛經・概念學習</h1>
      <p class="muted">以概念為主線理解《金剛般若波羅蜜經》（鳩摩羅什譯）。經文只作為原典出處，隨時可以對照。</p>
      <div class="progress" aria-label="學習進度"><div style="width:${d / UNITS.length * 100}%"></div></div>
      <div class="stats">
        <div><b>${d}/${UNITS.length}</b>單元</div>
        <div><b>${due}</b>張待複習</div>
        <div><b>${notes}</b>則筆記</div>
      </div>
      ${cont}
      ${due ? `<a class="btn block" href="#/review">複習今天的 ${due} 張卡片</a>` : ""}
      ${["wang", "sodargye"].some(k => Books.has(k)) ? `<h2>我的書庫</h2><ul class="list">${["wang", "sodargye"].filter(k => Books.has(k)).map(k => `<li><a href="#/b/${k}"><span>${esc(bookName(k))}</span><span class="meta">閱讀 →</span></a></li>`).join("")}</ul>` : ""}
      <h2>學習路徑</h2>
      <ul class="list">${UNITS.map(u => {
        const s = uState(u.id);
        const meta = s.done ? `✓ 完成${s.score != null ? `・${s.score}/${u.quiz.length}` : ""}` : (s.step ? "進行中" : "");
        return `<li><a href="#/u/${u.id}/${s.done ? 0 : (s.step || 0)}"><span class="num">${unitNo(u)}</span><span><b>${esc(u.title)}</b><br><span class="small muted">${esc(u.subtitle)}</span></span><span class="meta">${meta}</span></a></li>`;
      }).join("")}</ul>`;
  }

  function quote(src) {
    const s = secOf(src.p);
    return `<div class="quote">${linkTerms(highlight(P[src.p], src.hl))}
      <a class="src" href="#/s/${s.n}?p=${src.p}">— ${secLabel(s)}　→ 在原典中閱讀</a></div>`;
  }

  function viewUnit(id, stepIdx) {
    const u = unitById(id);
    if (!u) return viewNotFound();
    const st = steps(u);
    const i = Math.max(0, Math.min(st.length - 1, stepIdx | 0));
    const step = st[i];
    const s = uState(id);
    if (!s.done && (s.step || 0) < i) setU(id, { step: i });
    const head = `<span class="eyebrow">第 ${unitNo(u)} 單元・${step.startsWith("q") ? "理解測驗" : stepNames[step]}</span>`;
    let body = "";
    if (step === "core") {
      body = `<h1>${esc(u.title)}</h1><p class="muted">${esc(u.subtitle)}</p><p class="core">${esc(u.core)}</p>`;
    } else if (step === "body") {
      body = `<h1>${esc(u.title)}</h1>${u.body.map(t => `<p class="pre">${linkTerms(esc(t))}</p>`).join("")}`;
    } else if (step === "sources") {
      body = `<h1>經文怎麼說</h1>${u.sources.map(quote).join("")}<p class="small muted">點虛線底線的詞可查名相解釋。</p>`;
    } else if (step === "misread") {
      body = `<h1>常見誤解</h1>${u.misread.map(m => `<div class="card"><p class="wrong">${esc(m.wrong)}</p><p class="right">${esc(m.right)}</p></div>`).join("")}`;
    } else if (step === "example") {
      body = `<h1>放到生活中</h1><div class="card thick"><p class="pre">${esc(u.example)}</p></div>`;
    } else if (step === "teachers") {
      body = `<h1>兩位老師怎麼說</h1>
        ${u.teachers.map(t => `<div class="card">
          <h2 style="margin-top:0">${esc(BOOKS[t.book] ? BOOKS[t.book].author : t.book)}</h2>
          <p class="small muted">${esc(bookName(t.book))}${BOOKS[t.book] && BOOKS[t.book].note ? "・" + esc(BOOKS[t.book].note) : ""}</p>
          <ul>${t.points.map(x => `<li>${linkTerms(esc(x))}</li>`).join("")}</ul>
          ${t.quote ? `<blockquote class="quote" style="margin:.8rem 0 0">${esc(t.quote.text)}<span class="src">— ${esc(t.quote.ref)}</span></blockquote>` : ""}
        </div>`).join("")}
        ${u.reading && u.reading.length ? `<h2>延伸閱讀</h2><ul>${u.reading.map(r => `<li><b>${esc(bookName(r.book))}</b> ${Books.has(r.book) ? `<a href="#/b/${r.book}?ref=${encodeURIComponent(r.ref)}">${esc(r.ref)} →</a>` : esc(r.ref)}<br><span class="small">${esc(r.why)}</span></li>`).join("")}</ul>
          ${["wang", "sodargye"].some(k => !Books.has(k)) ? `<p class="small muted">在「設定 → 我的書庫」匯入 epub 後，可以直接點開對應章節閱讀。</p>` : ""}` : ""}`;
    } else if (step === "practice") {
      const pr = u.practice;
      body = `<h1>生活中怎麼練習</h1>
        ${pr.intro ? `<p>${esc(pr.intro)}</p>` : ""}
        ${(pr.situations || []).map(x => `<div class="card"><h3 style="margin-top:0">${esc(x.title)}</h3><p class="pre">${esc(x.text)}</p>${x.src ? `<p class="small muted">參考：${esc(x.src)}</p>` : ""}</div>`).join("")}
        ${pr.daily && pr.daily.length ? `<div class="card thick"><h3 style="margin-top:0">這幾天試試看</h3><ol>${pr.daily.map(d => `<li>${esc(d)}</li>`).join("")}</ol></div>` : ""}`;
    } else if (step === "stories") {
      const groups = [];
      for (const x of u.stories) {
        const gk = x.book + "|" + x.kind;
        let g = groups.find(y => y.k === gk);
        if (!g) groups.push(g = { k: gk, book: x.book, kind: x.kind, items: [] });
        g.items.push(x);
      }
      body = `<h1>書中的故事與經驗</h1>
        <p class="small muted">以下依兩本書的記載整理改寫，屬於作者轉述的故事、個人經驗或功德說法，並非本 App 的考證或主張。</p>
        ${groups.map(g => `<h2>${esc(BOOKS[g.book] ? BOOKS[g.book].author : g.book)}・${esc(g.kind)}</h2>
          ${g.items.map(x => `<div class="card"><h3 style="margin-top:0">${esc(x.title)}</h3><p class="pre">${esc(x.text)}</p>
            ${x.note ? `<p class="small">${esc(x.note).replace(/(^|\s)(作者的保留：|提醒：)/g, "$1<b>$2</b>")}</p>` : ""}
            <p class="small muted">出處：${Books.has(x.book) ? `<a href="#/b/${x.book}?ref=${encodeURIComponent(x.src)}">${esc(x.src)} →</a>` : esc(x.src)}</p></div>`).join("")}`).join("")}`;
    } else if (step.startsWith("q")) {
      const qi = +step.slice(1), q = u.quiz[qi];
      const picked = (s.answers || {})[qi];
      const answered = picked != null;
      body = `<h1 style="font-size:1.3rem">${qi + 1}. ${esc(q.q)}</h1>
        ${q.options.map((o, k) => {
          let cls = "btn opt";
          if (answered && k === q.answer) cls += " correct";
          else if (answered && k === picked) cls += " picked-wrong";
          const mk = answered ? (k === q.answer ? "✓" : k === picked ? "✗" : "ABCD"[k]) : "ABCD"[k];
          return `<button class="${cls}" data-act="answer" data-q="${qi}" data-k="${k}" ${answered ? "disabled" : ""}><span class="mk">${mk}</span>${esc(o)}</button>`;
        }).join("")}
        ${answered ? `<div class="card"><p class="verdict">${picked === q.answer ? "✓ 答對了" : "✗ 再想想"}</p><p>${linkTerms(esc(q.why))}</p></div>
          <button class="btn" data-act="retry" data-q="${qi}">重新作答</button>` : ""}`;
    } else if (step === "done") {
      const ans = s.answers || {};
      const score = u.quiz.filter((q, k) => ans[k] === q.answer).length;
      if (!s.done || s.score !== score) { setU(id, { done: true, score }); unlockCards(u); }
      const note = (Store.get("notes", id) || {}).text || "";
      body = `<h1>完成：${esc(u.title)}</h1>
        <p class="core">${esc(u.core)}</p>
        <p>測驗：答對 <b>${score} / ${u.quiz.length}</b>。這個單元的 ${u.cards.length} 張複習卡已加入「複習」。</p>
        <label for="note">我的理解・筆記</label>
        <textarea id="note" data-note="${id}" placeholder="用自己的話寫下這個概念……">${esc(note)}</textarea>
        <p class="small muted" id="note-msg"></p>
        <h2>相關單元</h2>
        <ul class="list">${u.related.map(rid => { const r = unitById(rid); return `<li><a href="#/u/${rid}/0"><span class="num">${unitNo(r)}</span><span>${esc(r.title)}</span></a></li>`; }).join("")}</ul>`;
    }
    const idx = UNITS.indexOf(u);
    const nextUnit = UNITS[idx + 1];
    const prev = i > 0 ? `#/u/${id}/${i - 1}` : null;
    let next = i < st.length - 1 ? `#/u/${id}/${i + 1}` : (nextUnit ? `#/u/${nextUnit.id}/${uState(nextUnit.id).done ? 0 : (uState(nextUnit.id).step || 0)}` : "#/");
    const nextLabel = i < st.length - 1 ? "下一頁 →" : (nextUnit ? "下一單元 →" : "回首頁");
    return head + body + pager(prev, next, `${i + 1} / ${st.length}`, nextLabel);
  }

  let session = null;
  function viewReview() {
    if (!session || session.done) session = { queue: dueCards(), shown: false, count: 0, done: false };
    if (!session.queue.length) {
      session.done = true;
      const total = Object.keys(Store.all("cards")).length;
      return `<h1>複習</h1><div class="card flash">${session.count ? `今天複習了 ${session.count} 張，完成了。` : total ? "今天沒有要複習的卡片。" : "完成一個單元後，它的複習卡就會出現在這裡。"}</div>
        <a class="btn block" href="#/">回首頁</a>`;
    }
    const id = session.queue[0];
    const { u, c } = cardData(id);
    return `<span class="eyebrow">複習・剩 ${session.queue.length} 張</span>
      <div class="card thick flash">
        <div><b>${esc(c.q)}</b></div>
        ${session.shown ? `<div class="a pre">${linkTerms(esc(c.a))}</div>` : ""}
      </div>
      <p class="small muted">出自：<a href="#/u/${u.id}/0">第 ${unitNo(u)} 單元・${esc(u.title)}</a></p>
      ${session.shown
        ? `<div class="row"><button class="btn" data-act="rate" data-r="0">忘了</button><button class="btn" data-act="rate" data-r="1">模糊</button><button class="btn primary" data-act="rate" data-r="2">記得</button></div>`
        : `<button class="btn primary block" data-act="show">顯示答案</button>`}`;
  }

  function viewSutra(n, hitP) {
    const s = SECS.find(x => x.n === n) || SECS[0];
    const ps = [];
    for (let p = s.from; p <= s.to; p++) {
      const verse = P[p].includes("\n");
      ps.push(`<p id="p${p}" class="${verse ? "verse" : ""}${p === hitP ? " hit" : ""}">${linkTerms(esc(P[p]))}</p>`);
    }
    const rel = UNITS.filter(u => u.sources.some(x => x.p >= s.from && x.p <= s.to));
    return `<details><summary>${secLabel(s)}　（選擇其他分）</summary>
        <div class="sec-grid" style="margin:.6rem 0">${SECS.map(x => `<a href="#/s/${x.n}" class="${x.n === s.n ? "on" : ""}">${x.n}. ${x.name}</a>`).join("")}</div></details>
      ${s.n === 1 ? `<p class="small muted">金剛般若波羅蜜經　姚秦三藏法師鳩摩羅什譯。經文據 CBETA T08n0235；三十二分為傳為昭明太子所分，非原譯本所有。</p>` : ""}
      <h1>${secLabel(s)}</h1>
      <div class="sutra">${ps.join("")}</div>
      ${rel.length ? `<h2>這一分相關的概念</h2><ul class="list">${rel.map(u => `<li><a href="#/u/${u.id}/0"><span class="num">${unitNo(u)}</span><span>${esc(u.title)}</span></a></li>`).join("")}</ul>` : ""}
      ${pager(s.n > 1 ? `#/s/${s.n - 1}` : null, s.n < 32 ? `#/s/${s.n + 1}` : null, `${s.n} / 32`, "下一分 →", "← 上一分")}`;
  }

  function viewGlossary() {
    return `<h1>名相小辭典</h1><p class="muted small">在解說和原典中，虛線底線的詞都可以點開查詢。</p>
      <ul class="list">${GLOSS.map(g => `<li style="padding:.7rem .2rem"><b>${esc(g.term)}</b>　${esc(g.def)}${g.unit ? `　<a class="small" href="#/u/${g.unit}/0">→ 第 ${unitNo(unitById(g.unit))} 單元</a>` : ""}</li>`).join("")}</ul>`;
  }

  function viewNotes() {
    const items = UNITS.map(u => ({ u, n: Store.get("notes", u.id) })).filter(x => x.n && x.n.text && x.n.text.trim());
    return `<h1>我的筆記</h1>
      ${items.length ? items.map(({ u, n }) => `<div class="card"><h3><a href="#/u/${u.id}/${steps(u).length - 1}">第 ${unitNo(u)} 單元・${esc(u.title)}</a></h3><p class="pre">${esc(n.text)}</p><p class="small muted">${new Date(n.t).toLocaleString("zh-TW")}</p></div>`).join("")
        : `<p class="card">還沒有筆記。每個單元的最後一頁都可以寫下自己的理解。</p>`}`;
  }

  function viewSettings() {
    const scale = (Store.get("prefs", "font") || {}).scale || 1;
    const last = Sync.lastSync ? new Date(Sync.lastSync).toLocaleString("zh-TW") : "尚未同步";
    return `<h1>設定</h1>
      <h2>字級</h2>
      <div class="row"><button class="btn" data-act="font" data-d="-0.1">A－</button><span style="min-width:4em;text-align:center">${Math.round(scale * 100)}%</span><button class="btn" data-act="font" data-d="0.1">A＋</button></div>

      <h2>同步（GitHub Gist）</h2>
      ${Sync.configured ? `
        <p>已連線。最後同步：${esc(last)}<br><span class="small muted">${esc(Sync.lastMsg)}</span></p>
        <div class="row"><button class="btn primary" data-act="sync">立即同步</button><button class="btn" data-act="disconnect">在這台裝置中斷連線</button></div>
        <h3>連接其他裝置（例如 Boox）</h3>
        ${Sync.pairing ? `
          <p>在另一台裝置的「設定 → 用配對碼連線」輸入：</p>
          <p class="paircode">${Sync.pairing.code.slice(0, 3)} ${Sync.pairing.code.slice(3)}</p>
          <p class="small">有效到 ${new Date(Sync.pairing.exp).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit" })}，用過一次就失效。</p>
          <div class="row"><button class="btn" data-act="pair-new">重新產生</button><button class="btn" data-act="pair-cancel">取消配對碼</button></div>
        ` : `
          <p class="small">產生一組 6 位數配對碼，在另一台裝置輸入就能連線，不必打 token。</p>
          <button class="btn primary" data-act="pair-new">產生配對碼</button>
        `}
        <p id="pair-msg" class="small"></p>
      ` : `
        <h3>用配對碼連線</h3>
        <p class="small">在已連線的裝置（例如手機）打開「設定 → 產生配對碼」，把 6 位數字輸入這裡。</p>
        ${Sync.ownerKnown ? "" : `<label for="owner">GitHub 帳號名稱</label><input id="owner" type="text" autocapitalize="off" spellcheck="false" autocomplete="off">`}
        <label for="pcode">配對碼</label>
        <input id="pcode" type="text" inputmode="numeric" maxlength="7" autocomplete="off" placeholder="000 000" class="paircode-in">
        <button class="btn primary block" data-act="pair-redeem">連線</button>
        <p id="pair-msg" class="small"></p>
        <details><summary>或手動貼上 token（第一台裝置用）</summary>
        <p>學習進度、測驗、複習卡和筆記會存到你 GitHub 帳號下的一個<b>私人 Gist</b>。在每台裝置貼上同一個 token 就會自動同步。</p>
        <details><summary>如何取得 token</summary>
          <ol>
            <li>到 GitHub → Settings → Developer settings → Personal access tokens → <b>Tokens (classic)</b>。</li>
            <li>Generate new token (classic)，<b>只勾選 <code>gist</code></b>，到期日自選。</li>
            <li>複製產生的 token（ghp_ 開頭），貼到下面。</li>
          </ol>
          <p class="small">Token 只存在這台裝置，不會上傳到 Gist 或其他地方。只勾 gist 權限，就無法存取你的程式碼。</p>
        </details>
        <label for="tok">GitHub token</label>
        <input id="tok" type="text" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="ghp_…">
        <button class="btn primary block" data-act="connect">連線並同步</button>
        <p id="sync-msg" class="small"></p>
        </details>
      `}

      <h2>我的書庫</h2>
      <p class="small">匯入你自己的 epub 檔，就能在 App 裡閱讀全書，並從各單元的「延伸閱讀」直接跳到對應章節。書只存在<b>這台裝置</b>，不會上傳到 GitHub，也不會同步；每台裝置要各匯入一次。</p>
      ${["wang", "sodargye"].map(k => `<div class="card"><b>${esc(bookName(k))}</b><br>
        ${Books.has(k) ? `<span class="small">✓ 已匯入</span>
          <div class="row" style="margin-top:.5rem"><a class="btn" href="#/b/${k}">閱讀</a><button class="btn" data-act="book-remove" data-k="${k}">從這台裝置移除</button></div>`
        : `<span class="small muted">尚未匯入</span>`}
      </div>`).join("")}
      <label class="btn block" style="font-weight:400">選擇 epub 檔匯入<input type="file" id="book-file" accept=".epub,application/epub+zip" class="hide"></label>
      <p id="book-msg" class="small"></p>

      <h2>備份</h2>
      <div class="row"><button class="btn" data-act="export">匯出備份檔</button><label class="btn" style="margin:0;font-weight:400">匯入備份檔<input type="file" id="imp" accept="application/json,.json" class="hide"></label></div>

      <h2>在 Boox 上安裝</h2>
      <ol class="small">
        <li>用 Boox 內建瀏覽器或 Chrome 開啟這個網址，選單 →「加到主畫面」或「安裝應用程式」。</li>
        <li>第一次開啟後就能離線使用。</li>
        <li>建議在 Boox 的 App 優化（E-Ink Center）把刷新模式設為「平衡」，並關閉動畫。</li>
      </ol>

      <h2>資料與出處</h2>
      <p class="small">經文：CBETA 電子佛典 T08n0235《金剛般若波羅蜜經》姚秦鳩摩羅什譯。三十二分依傳統昭明太子分法。概念解說、測驗與辭典為本 App 撰寫，採主流般若・中觀的理解，僅供學習參考。</p>
      <p class="small">「兩位老師怎麼說」與「生活中怎麼練習」整理自：王思迅《金剛經白話講座：放下的人生修行》（如果出版，2025）、索達吉堪布《能斷：金剛經給你強大》（2015）。內容為本 App 的摘要改寫，引文均標明出處；完整講解請閱讀原書。</p>
      <button class="btn" data-act="reset">清除這台裝置的學習資料</button>`;
  }

  // ---------- 本機書庫閱讀 ----------
  function viewBook(key, idx, ref) {
    if (!window.BOOKS[key]) return viewNotFound();
    const b = Books.cached(key);
    if (!b) {
      if (!Books.has(key)) {
        return `<h1>${esc(bookName(key))}</h1><p class="card">這台裝置還沒有匯入這本書。請到「設定 → 我的書庫」選擇 epub 檔。</p><a class="btn" href="#/settings">前往設定</a>`;
      }
      const h = location.hash;
      Books.get(key).then(() => { if (location.hash === h) route(); });
      return `<p class="muted">載入中…</p>`;
    }
    if (ref != null && idx == null) {
      const i = Books.findChapter(b, ref);
      if (i >= 0) { location.replace(`#/b/${key}/${i}`); return `<p class="muted">載入中…</p>`; }
    }
    if (idx == null || !(idx >= 0 && idx < b.chapters.length)) {
      return `<h1>${esc(BOOKS[key].title)}</h1><p class="muted">${esc(BOOKS[key].author)}・本機匯入（只存在這台裝置）</p>
        ${ref != null ? `<p class="card small">找不到「${esc(ref)}」對應的章節，請從目錄選擇。</p>` : ""}
        <ul class="list">${b.chapters.map((c, i) => `<li><a href="#/b/${key}/${i}"><span class="num">${i + 1}</span><span>${esc(c.title)}</span><span class="meta">${Math.round(c.len / 100) / 10} 千字</span></a></li>`).join("")}</ul>`;
    }
    const c = b.chapters[idx];
    return `<span class="eyebrow">${esc(BOOKS[key].author)}《${esc(BOOKS[key].title)}》</span>
      <p class="small"><a href="#/b/${key}">← 目錄</a></p>
      <div class="bookpage">${c.paras.map(p => p.h ? `<h2>${esc(p.t)}</h2>` : `<p class="pre">${linkTerms(esc(p.t))}</p>`).join("")}</div>
      ${pager(idx > 0 ? `#/b/${key}/${idx - 1}` : null, idx < b.chapters.length - 1 ? `#/b/${key}/${idx + 1}` : null, `${idx + 1} / ${b.chapters.length}`, "下一章 →", "← 上一章")}`;
  }

  const viewNotFound = () => `<h1>找不到這一頁</h1><a class="btn" href="#/">回首頁</a>`;

  // ---------- 路由 ----------
  let navPrev = null, navNext = null;
  function route() {
    const h = location.hash.replace(/^#/, "") || "/";
    const [path, qs] = h.split("?");
    const q = new URLSearchParams(qs || "");
    const parts = path.split("/").filter(Boolean);
    let html, tab = "home", focusP = null;
    seenTerms = new Set();
    if (!parts.length) html = viewHome();
    else if (parts[0] === "u") { html = viewUnit(parts[1], parseInt(parts[2] || "0", 10)); tab = ""; }
    else if (parts[0] === "review") { html = viewReview(); tab = "review"; }
    else if (parts[0] === "s") { focusP = q.has("p") ? +q.get("p") : null; html = viewSutra(parseInt(parts[1] || "1", 10), focusP); tab = "sutra"; }
    else if (parts[0] === "g") { html = viewGlossary(); tab = "glossary"; }
    else if (parts[0] === "notes") { html = viewNotes(); tab = "notes"; }
    else if (parts[0] === "b") { html = viewBook(parts[1], parts[2] != null ? parseInt(parts[2], 10) : null, q.get("ref")); tab = ""; }
    else if (parts[0] === "settings") { html = viewSettings(); tab = "settings"; }
    else html = viewNotFound();
    $app.innerHTML = html;
    document.querySelectorAll("#tabs a").forEach(a => a.classList.toggle("on", a.dataset.tab === tab));
    const pv = $app.querySelector('[data-nav="prev"]'), nx = $app.querySelector('[data-nav="next"]');
    navPrev = pv ? pv.getAttribute("href") : null; navNext = nx ? nx.getAttribute("href") : null;
    const target = focusP != null && document.getElementById("p" + focusP);
    if (target) target.scrollIntoView(); else window.scrollTo(0, 0);
    updateBadge();
  }

  function rerender() { const y = window.scrollY; route(); window.scrollTo(0, y); }

  // ---------- 事件 ----------
  const pop = document.getElementById("pop");
  $app.addEventListener("click", async e => {
    const term = e.target.closest(".term");
    if (term) {
      const g = GLOSS[+term.dataset.term];
      document.getElementById("pop-body").innerHTML = `<h2 style="margin-top:0">${esc(g.term)}</h2><p>${esc(g.def)}</p>${g.unit ? `<p><a href="#/u/${g.unit}/0" data-close>→ 第 ${unitNo(unitById(g.unit))} 單元：${esc(unitById(g.unit).title)}</a></p>` : ""}`;
      if (pop.showModal) pop.showModal(); else alert(g.term + "：" + g.def);
      return;
    }
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act;
    if (act === "answer" || act === "retry") {
      const id = location.hash.split("/")[2];
      const s = uState(id), answers = Object.assign({}, s.answers);
      if (act === "answer") answers[el.dataset.q] = +el.dataset.k; else delete answers[el.dataset.q];
      setU(id, { answers });
      rerender();
    } else if (act === "show") { session.shown = true; route(); }
    else if (act === "rate") {
      const id = session.queue.shift(), r = +el.dataset.r;
      rate(id, r);
      if (r === 0) session.queue.push(id);
      session.shown = false; session.count++;
      route();
    } else if (act === "font") {
      const cur = (Store.get("prefs", "font") || {}).scale || 1;
      const scale = Math.max(0.7, Math.min(1.8, Math.round((cur + +el.dataset.d) * 10) / 10));
      Store.set("prefs", "font", { scale }); applyFont(); rerender();
    } else if (act === "connect") {
      const tok = document.getElementById("tok").value;
      const msg = document.getElementById("sync-msg");
      if (!tok.trim()) { msg.textContent = "請先貼上 token。"; return; }
      msg.textContent = "連線中…"; el.disabled = true;
      try { await Sync.connect(tok); route(); }
      catch (err) { Sync.disconnect(); msg.textContent = "連線失敗：" + err.message + "。請確認 token 有勾選 gist 權限。"; el.disabled = false; }
    } else if (act === "pair-new") {
      const msg = document.getElementById("pair-msg");
      msg.textContent = "產生中…"; el.disabled = true;
      try { await Sync.createPairing(); route(); }
      catch (err) { msg.textContent = "產生失敗：" + err.message; el.disabled = false; }
    } else if (act === "pair-cancel") { await Sync.cancelPairing(); route(); }
    else if (act === "pair-redeem") {
      const msg = document.getElementById("pair-msg");
      const owner = document.getElementById("owner");
      msg.textContent = "連線中…（約需幾秒）"; el.disabled = true;
      try { await Sync.redeemPairing(document.getElementById("pcode").value, owner && owner.value); route(); }
      catch (err) { msg.textContent = err.message; el.disabled = false; }
    } else if (act === "sync") { await Sync.syncNow(); rerender(); }
    else if (act === "disconnect") { if (confirm("中斷後，這台裝置不再同步（雲端與本機資料都會保留）。確定？")) { Sync.disconnect(); route(); } }
    else if (act === "export") {
      const blob = new Blob([JSON.stringify({ app: "diamond-sutra-study", v: 1, data: Store.snapshot() }, null, 1)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = `金剛經學習備份-${today()}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } else if (act === "book-remove") {
      if (confirm("從這台裝置移除這本書？（之後可以再匯入）")) { await Books.remove(el.dataset.k); route(); }
    } else if (act === "reset") {
      if (confirm("確定清除這台裝置上的所有學習資料？（若已連線同步，下次同步時會再從雲端取回）")) { Store.reset(); route(); }
    }
  });
  pop.addEventListener("click", e => { if (e.target.closest("[data-close]")) pop.close(); });

  $app.addEventListener("change", e => {
    if (e.target.id === "book-file" && e.target.files[0]) {
      const msg = document.getElementById("book-msg");
      msg.textContent = "匯入中，請稍候…";
      Books.importFile(e.target.files[0])
        .then(b => { route(); const m = document.getElementById("book-msg"); if (m) m.textContent = `✓ 已匯入《${b.title}》，共 ${b.chapters.length} 章。`; })
        .catch(err => { msg.textContent = "匯入失敗：" + err.message; });
      return;
    }
    if (e.target.id !== "imp" || !e.target.files[0]) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const j = JSON.parse(r.result);
        Store.replaceFromMerge(j.data || j);
        alert("已匯入並合併。"); route();
      } catch (err) { alert("檔案格式不正確。"); }
    };
    r.readAsText(e.target.files[0]);
  });

  let noteTimer = null;
  $app.addEventListener("input", e => {
    const id = e.target.dataset && e.target.dataset.note;
    if (!id) return;
    clearTimeout(noteTimer);
    const msg = document.getElementById("note-msg");
    if (msg) msg.textContent = "…";
    noteTimer = setTimeout(() => { Store.set("notes", id, { text: e.target.value }); if (msg) msg.textContent = "已儲存"; }, 800);
  });

  document.addEventListener("keydown", e => {
    if (/INPUT|TEXTAREA/.test(document.activeElement.tagName) || pop.open) return;
    if ((e.key === "ArrowRight" || e.key === "PageDown") && navNext) { e.preventDefault(); location.hash = navNext; }
    if ((e.key === "ArrowLeft" || e.key === "PageUp") && navPrev) { e.preventDefault(); location.hash = navPrev; }
  });

  function applyFont() {
    const scale = (Store.get("prefs", "font") || {}).scale || 1;
    document.documentElement.style.setProperty("--fs", (20 * scale) + "px");
  }

  const $status = document.getElementById("sync-status");
  Sync.onStatus(m => { $status.textContent = m; });
  Store.onChange(fromSync => {
    if (!fromSync) return;
    applyFont();
    // 從雲端取回新資料時，若不在輸入中就重繪
    if (!/INPUT|TEXTAREA/.test(document.activeElement.tagName)) rerender(); else updateBadge();
  });

  window.addEventListener("hashchange", route);
  applyFont();
  route();
  Books.init().then(() => { if (!/INPUT|TEXTAREA/.test(document.activeElement.tagName)) rerender(); });
  Sync.syncNow();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
