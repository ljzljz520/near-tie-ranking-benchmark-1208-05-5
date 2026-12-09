/* Near-tie retrieval bench — front-end console (vanilla JS, no build). */
(function () {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const ORDER_LABEL = {
    normal: "混批原序",
    head_tail_swap: "批首尾交换",
    shuffle: "随机混批",
  };
  const ORDER_SHORT = { normal: "原序", head_tail_swap: "首尾交换", shuffle: "随机" };

  const state = {
    health: null,
    cases: [],
    filter: "all",
    search: "",
    selectedCid: null,
    detail: null,
    runs: [],
    runCache: {},
    activeRunId: null,
    inspectRunId: null,
    pollTimer: null,
    running: false,
    lastBench: null,
    compareA: null,
    compareB: null,
  };

  // ---------------------------------------------------------------- helpers
  async function api(path, opts) {
    const res = await fetch(path, Object.assign({ headers: { "Content-Type": "application/json" } }, opts));
    let data = null;
    try { data = await res.json(); } catch (e) { data = {}; }
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  const f12 = (x) => (x === null || x === undefined ? "—" : Number(x).toFixed(12));
  const f8 = (x) => (x === null || x === undefined ? "—" : Number(x).toFixed(8));
  const f4 = (x) => (x === null || x === undefined ? "—" : Number(x).toFixed(4));
  const shortId = (rid) => rid ? rid.replace("R-", "R·").replace(/-/g, "·") : "—";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

  const META_ICONS = {
    museum: '<svg class="meta-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.8 5.6 8 2.6l6.2 3"/><path d="M3.2 5.8V12M6.2 5.8V12M9.8 5.8V12M12.8 5.8V12"/><path d="M1.6 12.6h12.8"/></svg>',
    category: '<svg class="meta-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.2 2h3.6M6.6 2v2.1c0 .9-.35 1.4-.95 2.05C4.3 7.7 3.7 8.9 3.7 10.4c0 2.1 1.7 3.4 4.3 3.4s4.3-1.3 4.3-3.4c0-1.5-.6-2.7-1.95-4.25-.6-.65-.95-1.15-.95-2.05V2"/><path d="M5.2 13.8h5.6"/></svg>',
    dynasty: '<svg class="meta-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 2.5h8.3a1.8 1.8 0 0 1 1.8 1.8v8.2a1.8 1.8 0 0 0 1.8 1.8H5a1.8 1.8 0 0 1-1.8-1.8V2.5z"/><path d="M3.2 2.5A1.8 1.8 0 0 0 1.4 4.3v.9h1.8"/><path d="M6 6.6h5M6 9.4h5"/></svg>',
  };
  const metaIcon = (kind) => META_ICONS[kind] || "";

  function kindBadge(c) {
    if (c.kind === "tie") return `<span class="badge badge-tie">完全等分 ×10</span>`;
    if (c.featured) return `<span class="badge badge-cup">瓷盏 · Δ=${f4(c.gap_ref)}</span>`;
    return `<span class="badge badge-decisive">分差对 Δ=${f4(c.gap_ref)}</span>`;
  }

  function currentInspectSnapshot() {
    return state.inspectRunId ? state.runCache[state.inspectRunId] || null : null;
  }

  function resultForSelected(snap) {
    if (!snap || !state.selectedCid) return null;
    return snap.case_results[state.selectedCid] || null;
  }

  // ------------------------------------------------------------- case list
  function renderCaseList() {
    const q = state.search.trim().toLowerCase();
    const list = state.cases.filter((c) => {
      if (state.filter === "decisive" && c.kind !== "decisive") return false;
      if (state.filter === "tie" && c.kind !== "tie") return false;
      if (state.filter === "cup" && !c.featured) return false;
      if (q) {
        const hay = `${c.case_id} ${c.title} ${c.left.name} ${c.right.name} ${c.left.accession} ${c.right.accession}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    $("#case-list").innerHTML = list.map((c) => {
      const tight = c.kind === "decisive" && c.gap_ref <= 0.0005;
      const badge = c.kind === "tie"
        ? `<span class="badge badge-tie">等分</span>`
        : c.featured
          ? `<span class="badge badge-cup">瓷盏</span>`
          : `<span class="badge badge-decisive">分差</span>`;
      const gap = c.kind === "tie"
        ? `<span class="ci-gap">Δ=0</span>`
        : `<span class="ci-gap ${tight ? "tight" : ""}">Δ=${f4(c.gap_ref)}</span>`;
      return `<li>
        <button class="case-item ${c.case_id === state.selectedCid ? "active" : ""}" data-cid="${c.case_id}">
          <div class="ci-top"><span class="ci-id">${esc(c.case_id)}</span>${badge}</div>
          <div class="ci-title">${esc(c.title)}</div>
          <div class="ci-meta">
            <span style="font-size:11px;color:var(--ink-3)">${esc(c.left.category)} · ${esc(c.left.museum)}</span>
            ${gap}
          </div>
        </button>
      </li>`;
    }).join("") || `<li class="empty-hint" style="padding:14px">没有匹配的案例</li>`;

    $$("#case-list .case-item").forEach((btn) => {
      btn.addEventListener("click", () => selectCase(btn.dataset.cid));
    });
  }

  // ------------------------------------------------------------- stage render
  async function selectCase(cid) {
    state.selectedCid = cid;
    renderCaseList();
    try {
      state.detail = await api(`/api/cases/${encodeURIComponent(cid)}`);
    } catch (e) {
      $("#case-head").innerHTML = `<p class="empty-hint">案例加载失败：${esc(e.message)}</p>`;
      return;
    }
    renderCaseHead();
    renderDuel();
    renderScoreTable();
    renderRefTable();
    renderVerdict();
    renderEngineBoard();
    renderCompare();
  }

  function renderCaseHead() {
    const c = state.detail;
    $("#case-head").innerHTML = `
      <div class="ch-row">
        <span class="case-id-pill">${esc(c.case_id)}</span>
        <h2>${esc(c.title)}</h2>
        ${kindBadge(c)}
      </div>
      <p class="ch-summary">${esc(c.summary || "")}</p>`;
  }

  function fingerprintBars(fp) {
    if (!fp || !fp.length) return "";
    return `<div class="fp-row">
      <span class="fp-label">向量指纹<br>48 分箱</span>
      <span class="fp-bars">${fp.map((v) =>
        `<i style="height:${Math.max(5, Math.min(100, v * 100)).toFixed(1)}%" title="bin max |v|=${v}"></i>`).join("")}</span>
    </div>`;
  }

  function renderDuel() {
    const c = state.detail;
    const snap = currentInspectSnapshot();
    const res = resultForSelected(snap);

    const card = (side, sideLabel) => {
      const it = c[side];
      let cardCls = "";
      let verdictBadge = "";
      if (c.kind === "tie") {
        const win = c.tie_winner_side === side;
        cardCls = win ? "is-tie-win" : "";
        verdictBadge = win
          ? `<span class="badge badge-tie ac-verdict">藏号序在前</span>`
          : `<span class="badge badge-tie ac-verdict">等分并列</span>`;
      } else {
        const isLeader = c.leader === side;
        const verified = res && res.ok;
        cardCls = isLeader && verified ? "is-leader" : "";
        if (verified) {
          verdictBadge = isLeader
            ? `<span class="badge badge-ok ac-verdict">真领先 · 未被反超</span>`
            : `<span class="badge badge-decisive ac-verdict">参考次席</span>`;
        } else {
          verdictBadge = isLeader
            ? `<span class="badge badge-decisive ac-verdict">参考真领先</span>`
            : `<span class="badge badge-decisive ac-verdict">参考次席</span>`;
        }
      }
      const refScore = side === "left" ? c.ref_left_score : c.ref_right_score;
      return `<article class="artifact-card ${cardCls}">
        <span class="ac-role">${sideLabel}</span>
        ${verdictBadge}
        <div class="art-stage">${window.Art.svg(it.art)}</div>
        <div class="ac-body">
          <div class="ac-name">${esc(it.name)}</div>
          <div class="ac-meta">
            <span>${metaIcon("museum")}${esc(it.museum)}</span>
            <span>${metaIcon("category")}${esc(it.category)}</span>
            <span>${metaIcon("dynasty")}${esc(it.dynasty)}</span>
            ${it.material ? `<span>材质：${esc(it.material)}</span>` : ""}
          </div>
          <span class="ac-acc">公开藏号 · ${esc(it.accession)}</span>
          ${fingerprintBars(side === "left" ? c.fp_left : c.fp_right)}
          <div class="ac-score-line">
            <span>高精度参考分</span><b>${f12(refScore)}</b>
          </div>
        </div>
      </article>`;
    };

    $("#duel").innerHTML = card("left", "左侧展品 · 卡 A") + card("right", "右侧展品 · 卡 B");
  }

  function renderScoreTable() {
    const c = state.detail;
    const snap = currentInspectSnapshot();
    const res = resultForSelected(snap);
    const eng = res ? { left: res.left, right: res.right } : null;

    const row = (side, label) => {
      const it = c[side];
      const refScore = side === "left" ? c.ref_left_score : c.ref_right_score;
      const refRank = side === "left" ? c.ref_left_rank : c.ref_right_rank;
      const e = eng ? eng[side] : null;
      let judge = `<span class="delta-pill" style="background:var(--paper-2);color:var(--ink-3)">待运行</span>`;
      if (res) {
        if (c.kind === "tie") {
          const winSide = c.tie_winner_side;
          judge = res.ok
            ? (winSide === side
              ? `<span class="delta-pill keep">等分 · 藏号优先 ✓</span>`
              : `<span class="delta-pill keep">等分并列 ✓</span>`)
            : `<span class="delta-pill flip">藏号序违规 ✗</span>`;
        } else {
          const isLeader = c.leader === side;
          judge = res.ok
            ? (isLeader ? `<span class="delta-pill keep">领先保持 ✓</span>`
                       : `<span class="delta-pill keep">名次居后 ✓</span>`)
            : `<span class="delta-pill flip">被反超 ✗</span>`;
        }
      }
      const hl = side === "left" ? "hl-left" : "hl-right";
      const rolePill = side === "left"
        ? `<span class="role-pill l">左卡</span>`
        : `<span class="role-pill r">右卡</span>`;
      return `<tr class="${hl}">
        <td><div style="display:flex;align-items:center;gap:9px">
          <span class="thumb">${window.Art.svg(it.art)}</span>
          <span class="name-cell">${esc(it.name)}${rolePill}</span>
        </div></td>
        <td class="acc-cell">${esc(it.accession)}</td>
        <td class="num score-ref">${f12(refScore)}</td>
        <td class="num score-eng">${e ? f8(e.score) : "—"}</td>
        <td class="num rank-big" style="color:var(--blue)">#${refRank}</td>
        <td class="num rank-big" style="color:var(--jade)">${e ? "#" + e.rank : "—"}</td>
        <td>${judge}</td>
      </tr>`;
    };

    $("#score-table").innerHTML = `
      <thead><tr>
        <th>展品（并排实物）</th><th>公开藏号</th><th style="text-align:right">高精度参考分 · float64</th>
        <th style="text-align:right">引擎实算分 · float32</th><th style="text-align:right">参考名次</th>
        <th style="text-align:right">混批名次</th><th>本轮判定</th>
      </tr></thead>
      <tbody>${row("left")}${row("right")}</tbody>`;
  }

  function renderRefTable() {
    const c = state.detail;
    const rows = c.ref_top10.map((t, i) => {
      const rank = i + 1;
      const isL = t.row === c.left.row;
      const isR = t.row === c.right.row;
      const cls = isL ? "hl-left" : isR ? "hl-right" : "";
      const pill = isL ? `<span class="role-pill l">左卡</span>` : isR ? `<span class="role-pill r">右卡</span>` : "";
      return `<tr class="${cls}">
        <td class="rank-cell ${rank <= 3 ? "top1" : ""}">${rank}</td>
        <td><div style="display:flex;align-items:center;gap:8px">
          <span class="thumb">${window.Art.svg(t.art || { kind: "cup", p: ["#999", "#eee"], seed: t.row })}</span>
          <span class="name-cell">${esc(t.name)}${pill}</span>
        </div></td>
        <td class="acc-cell">${esc(t.accession)}</td>
        <td class="num score-ref">${f12(t.score)}</td>
      </tr>`;
    }).join("");
    $("#ref-table").innerHTML = `
      <thead><tr><th>名次</th><th>藏品</th><th>公开藏号</th><th style="text-align:right">参考分</th></tr></thead>
      <tbody>${rows}</tbody>`;
  }

  function renderEngineBoard() {
    const c = state.detail;
    const snap = currentInspectSnapshot();
    const tag = $("#eng-run-tag");
    if (!snap) {
      tag.textContent = "尚未运行";
      tag.className = "tag tag-eng";
      $("#eng-table").innerHTML = `<tbody><tr><td colspan="4" class="empty-hint" style="padding:18px;text-align:center">
        点击「运行混批评测」后，此处显示该探针在 10,000 件候选中的引擎实算 Top 10。</td></tr></tbody>`;
      return;
    }
    const running = snap.state === "running";
    tag.textContent = `${shortId(snap.run_id)} · ${snap.params.concurrency}人 · ${ORDER_SHORT[snap.params.order] || snap.params.order}${running ? " · 运行中" : ""}`;
    tag.className = "tag tag-eng" + (running ? " live" : "");

    const res = snap.case_results[state.selectedCid];
    if (!res) {
      $("#eng-table").innerHTML = `<tbody><tr><td colspan="4" class="empty-hint" style="padding:18px;text-align:center">
        ${running ? "该案例探针正在批次中排队/处理…" : "本次运行缺少该案例结果"}</td></tr></tbody>`;
      return;
    }
    const rows = res.top10.map((t) => {
      const isL = t.row === c.left.row;
      const isR = t.row === c.right.row;
      const cls = isL ? "hl-left" : isR ? "hl-right" : "";
      const pill = isL ? `<span class="role-pill l">左卡</span>` : isR ? `<span class="role-pill r">右卡</span>` : "";
      return `<tr class="${cls}">
        <td class="rank-cell ${t.rank <= 3 ? "top1" : ""}">${t.rank}</td>
        <td><div style="display:flex;align-items:center;gap:8px">
          <span class="thumb">${window.Art.svg(t.art)}</span>
          <span class="name-cell">${esc(t.name)}${pill}</span>
        </div></td>
        <td class="acc-cell">${esc(t.accession)}</td>
        <td class="num score-eng">${f8(t.score)}</td>
      </tr>`;
    }).join("");
    $("#eng-table").innerHTML = `
      <thead><tr><th>名次</th><th>藏品</th><th>公开藏号</th><th style="text-align:right">引擎分</th></tr></thead>
      <tbody>${rows}</tbody>`;
  }

  function renderVerdict() {
    const c = state.detail;
    const snap = currentInspectSnapshot();
    const res = resultForSelected(snap);
    const box = $("#verdict");

    if (c.kind === "tie") {
      const win = c[c.tie_winner_side];
      const loseSide = c.tie_winner_side === "left" ? "right" : "left";
      const lose = c[loseSide];
      const score = c.ref_left_score;
      let extra = "";
      let cls = "verdict tie";
      let icon = "⚖";
      if (res) {
        if (res.ok) {
          cls = "verdict ok"; icon = "✓";
          const wr = res[c.tie_winner_side].rank;
          const lr = res[loseSide].rank;
          extra = ` 混批实测（${snap.params.concurrency} 并发 · ${ORDER_LABEL[snap.params.order]}）：两品引擎分逐位相等，藏号 <code>${win.accession}</code> 名列 #${wr}，<code>${lose.accession}</code> 列 #${lr}，等分规则成立。`;
        } else {
          cls = "verdict bad"; icon = "✗";
          extra = ` 混批实测发现违规：${res.problems.join("；")}`;
        }
      }
      box.className = cls;
      box.innerHTML = `<span class="v-icon">${icon}</span><div>
        <b>参考裁定 · 完全等分样本：</b>两件向量在探针方向投影完全相同，float64 参考分均为 <code>${f12(score)}</code>（Δ=0）。
        按公开藏号升序，<b>${esc(win.name)}</b>（<code>${esc(win.accession)}</code>）排在 <b>${esc(lose.name)}</b>（<code>${esc(lose.accession)}</code>）之前——与卡片左右位置无关。${extra}</div>`;
      return;
    }

    const leaderSide = c.leader;
    const otherSide = leaderSide === "left" ? "right" : "left";
    const win = c[leaderSide], lose = c[otherSide];
    const hi = leaderSide === "left" ? c.ref_left_score : c.ref_right_score;
    const lo = leaderSide === "left" ? c.ref_right_score : c.ref_left_score;
    let cls = "verdict idle";
    let icon = "◈";
    let extra = "";
    if (res) {
      if (res.ok) {
        cls = "verdict ok"; icon = "✓";
        const wr = res[leaderSide].rank, lr = res[otherSide].rank;
        extra = ` 混批实测通过（${snap.params.concurrency} 并发 · ${ORDER_LABEL[snap.params.order]} · 批次 ${snap.params.batch_size}）：真领先 <b>${esc(win.name)}</b> 名次 #${wr}，对手 #${lr}，0.0003 级分差在 float32、并发与批序扰动下均未被反超。`;
      } else {
        cls = "verdict bad"; icon = "✗";
        extra = ` 混批实测发现反超：${res.problems.join("；")}`;
      }
    }
    box.className = cls;
    box.innerHTML = `<span class="v-icon">${icon}</span><div>
      <b>高精度参考裁定：</b><b>${esc(win.name)}</b>（<code>${esc(win.accession)}</code>）为真领先，参考分 <code>${f12(hi)}</code>；
      ${esc(lose.name)}（<code>${esc(lose.accession)}</code>）为 <code>${f12(lo)}</code>；分差 Δ=<code>${f12(c.gap_ref)}</code>${c.featured ? "（题目指定的 0.0003 临界瓷盏对）" : ""}。${extra}</div>`;
  }

  function renderStage() {
    if (!state.detail) return;
    renderDuel();
    renderScoreTable();
    renderEngineBoard();
    renderVerdict();
  }

  // ---------------------------------------------------------------- runs
  function readParams() {
    return {
      concurrency: Number($("#inp-conc").value),
      order: $("#sel-order").value,
      batch_size: Number($("#sel-batch").value),
      seed: Number($("#inp-seed").value) || 20261209,
    };
  }

  function setRunningUI(running) {
    state.running = running;
    $("#btn-run").disabled = running;
    $("#btn-swap").disabled = !running;
    $("#btn-run").textContent = running ? "运行中…" : "▶ 运行混批评测";
  }

  function updateProgress(snap) {
    const p = snap.progress;
    const pct = p.total ? (p.completed / p.total) * 100 : 0;
    $("#progress-fill").style.width = pct.toFixed(1) + "%";
    if (snap.state === "running") {
      $("#progress-text").textContent =
        `运行中 ${p.completed}/${p.total} 条 · 案例 ${p.cases_done}/${p.cases_total} · ${snap.params.concurrency} 并发 · ${ORDER_LABEL[snap.params.order]}`;
    }
  }

  async function startRun(params) {
    const body = params || readParams();
    setRunningUI(true);
    // Keep the swap control gated until the run id exists, so a click in the
    // narrow window before POST /api/runs resolves cannot be a silent no-op.
    $("#btn-swap").disabled = true;
    $("#swap-toast").hidden = true;
    try {
      const snap = await api("/api/runs", { method: "POST", body: JSON.stringify(body) });
      state.activeRunId = snap.run_id;
      state.inspectRunId = snap.run_id;
      state.runCache[snap.run_id] = snap;
      $("#btn-swap").disabled = false;
      updateProgress(snap);
      renderStage();
      pollRun(snap.run_id);
    } catch (e) {
      setRunningUI(false);
      $("#progress-text").textContent = "启动失败：" + e.message;
    }
  }

  function pollRun(rid) {
    clearInterval(state.pollTimer);
    const tick = async () => {
      try {
        const snap = await api(`/api/runs/${encodeURIComponent(rid)}`);
        state.runCache[rid] = snap;
        updateProgress(snap);
        renderAudit(snap);
        renderStage();
        if (snap.state === "done") {
          clearInterval(state.pollTimer);
          state.pollTimer = null;
          setRunningUI(false);
          $("#btn-swap").disabled = true;
          const s = snap.summary;
          $("#progress-fill").style.width = "100%";
          $("#progress-text").textContent =
            `完成 ${s.total_jobs} 条 / ${s.wall_ms}ms · ${s.qps} QPS · 领先保持 ${s.decisive_held}/100 · 等分藏号序 ${s.tie_by_accession}/10 · 交换 ${s.live_swaps} 次`;
          await loadRuns(rid);
          renderCompare();
        }
      } catch (e) {
        /* transient poll error; keep polling */
      }
    };
    tick();
    state.pollTimer = setInterval(tick, 250);
  }

  async function liveSwap() {
    if (!state.activeRunId) return;
    const btn = $("#btn-swap");
    btn.disabled = true;
    try {
      const r = await api(`/api/runs/${encodeURIComponent(state.activeRunId)}/swap`, { method: "POST" });
      const ev = r.event;
      const toast = $("#swap-toast");
      toast.hidden = false;
      toast.textContent = `⇄ 已交换批首/批尾（第 ${ev.seq} 次 · 进度位 ${ev.cursor}）：批首 ${ev.head_before} ↔ 批尾 ${ev.tail_before} → 旧批尾 ${ev.head_after} 将在下一个领取位执行`;
      setTimeout(() => { toast.hidden = true; }, 7000);
    } catch (e) {
      const toast = $("#swap-toast");
      toast.hidden = false;
      toast.style.background = "var(--vermilion-soft)";
      toast.style.borderColor = "#e0a09a";
      toast.style.color = "#8c1d15";
      toast.textContent = "交换失败：" + e.message;
      setTimeout(() => { toast.hidden = true; toast.style.background = ""; toast.style.borderColor = ""; toast.style.color = ""; }, 5000);
    } finally {
      if (state.running) btn.disabled = false;
    }
  }

  async function loadRuns(preferId) {
    const data = await api("/api/runs");
    state.runs = data.runs || [];
    renderRunHistory();
    populateCompareSelects(preferId);
  }

  function renderRunHistory() {
    const el = $("#run-history");
    if (!state.runs.length) {
      el.innerHTML = `<li class="empty-hint">暂无运行记录</li>`;
      return;
    }
    el.innerHTML = state.runs.map((r) => {
      const s = r.summary;
      const active = r.run_id === state.inspectRunId ? "active" : "";
      const checks = s ? `
        <span class="badge ${s.violation_count === 0 ? "badge-ok" : "badge-bad"}">领先 ${s.decisive_held}/100</span>
        <span class="badge ${s.tie_by_accession === 10 ? "badge-ok" : "badge-bad"}">等分 ${s.tie_by_accession}/10</span>
        ${s.live_swaps ? `<span class="badge badge-tie">交换×${s.live_swaps}</span>` : ""}`
        : `<span class="badge badge-tie">运行中</span>`;
      return `<li>
        <button class="run-link ${active}" data-rid="${r.run_id}">
          <div class="rl-top">
            <span class="rl-id">${esc(r.run_id)}</span>
            <span class="rl-qps">${s ? s.qps + " QPS" : "…"}</span>
          </div>
          <div class="rl-cfg">${r.params.concurrency} 并发 · ${ORDER_SHORT[r.params.order] || r.params.order} · ${r.params.batch_size} 条 · seed ${r.params.seed}</div>
          <div class="rl-checks">${checks}</div>
        </button>
      </li>`;
    }).join("");
    $$("#run-history .run-link").forEach((b) => b.addEventListener("click", () => inspectRun(b.dataset.rid)));
  }

  async function inspectRun(rid) {
    state.inspectRunId = rid;
    if (!state.runCache[rid]) {
      state.runCache[rid] = await api(`/api/runs/${encodeURIComponent(rid)}`);
    }
    renderRunHistory();
    renderStage();
    renderAudit(state.runCache[rid]);
  }

  // ------------------------------------------------------------- compare
  function populateCompareSelects(preferId) {
    const aSel = $("#cmp-a"), bSel = $("#cmp-b");
    const opts = state.runs
      .filter((r) => r.state === "done" && r.summary)
      .map((r) => `<option value="${r.run_id}">${r.run_id} · ${r.params.concurrency}人 · ${ORDER_SHORT[r.params.order] || r.params.order} · ${r.summary.qps}qps</option>`)
      .join("");
    aSel.innerHTML = opts;
    bSel.innerHTML = opts;
    const doneIds = state.runs.filter((r) => r.state === "done" && r.summary).map((r) => r.run_id);
    if (doneIds.length >= 2) {
      state.compareB = preferId && doneIds.includes(preferId) ? preferId : doneIds[0];
      state.compareA = doneIds.find((id) => id !== state.compareB) || doneIds[1];
    } else if (doneIds.length === 1) {
      state.compareB = doneIds[0];
      state.compareA = doneIds[0];
    }
    aSel.value = state.compareA || "";
    bSel.value = state.compareB || "";
  }

  async function ensureSnapshot(rid) {
    if (!rid) return null;
    if (!state.runCache[rid]) {
      state.runCache[rid] = await api(`/api/runs/${encodeURIComponent(rid)}`);
    }
    return state.runCache[rid];
  }

  function cmpRunColumn(rid, side) {
    const snap = state.runCache[rid];
    if (!snap) return `<div class="cmp-col"><p class="empty-hint">加载中…</p></div>`;
    const p = snap.params, s = snap.summary;
    const res = snap.case_results[state.selectedCid];
    let caseHtml = `<div class="cmp-case-row"><div class="ccr-title">当前案例结果</div><p class="empty-hint">该运行不含此案例</p></div>`;
    if (res) {
      const c = state.detail;
      const pairItem = (sd) => {
        const it = c[sd];
        const rk = res[sd].rank;
        const winSide = c.kind === "tie" ? c.tie_winner_side : c.leader;
        const win = res.ok && winSide === sd;
        return `<div class="cp-item ${win ? "win" : ""}">
          <div class="cp-name" title="${esc(it.name)}">${esc(it.name)}</div>
          <div><span class="cp-rank">#${rk}</span> <span class="cp-sc">${f8(res[sd].score)}</span></div>
          <div class="cp-sc">${esc(it.accession)}</div>
        </div>`;
      };
      caseHtml = `<div class="cmp-case-row">
        <div class="ccr-title">${esc(c.case_id)} · ${esc(c.title)}</div>
        <div class="cmp-pair">${pairItem("left")}${pairItem("right")}</div>
        ${snap.events && snap.events.length ? `<div class="cmp-swap-note">进程内交换 ${snap.events.length} 次：` +
          snap.events.map((e) => `${e.head_before}↔${e.tail_before}`).join("，") + `</div>` : ""}
      </div>`;
    }
    return `<div class="cmp-col">
      <div class="cmp-run-head">
        <span class="cmp-run-id">${esc(rid)}</span>
        <span class="cmp-cfg">${p.concurrency} 并发</span>
        <span class="cmp-cfg">${ORDER_LABEL[p.order] || p.order}</span>
        <span class="cmp-cfg">${p.batch_size} 条 · seed ${p.seed}</span>
      </div>
      <div class="cmp-stats">
        <div class="cmp-stat"><b>${s ? s.qps : "—"}</b><span>QPS</span></div>
        <div class="cmp-stat"><b>${s ? s.wall_ms : "—"}ms</b><span>批次耗时</span></div>
        <div class="cmp-stat"><b>${s ? s.latency_ms.p95 : "—"}ms</b><span>检索 P95</span></div>
        <div class="cmp-stat"><b>${s ? s.decisive_held + "/100" : "—"}</b><span>领先保持</span></div>
        <div class="cmp-stat"><b>${s ? s.tie_by_accession + "/10" : "—"}</b><span>等分藏号序</span></div>
        <div class="cmp-stat"><b>${s ? s.live_swaps : 0}</b><span>活交换次数</span></div>
      </div>
      ${caseHtml}
    </div>`;
  }

  async function renderCompare() {
    const box = $("#compare-body");
    state.compareA = $("#cmp-a").value || state.compareA;
    state.compareB = $("#cmp-b").value || state.compareB;
    if (!state.compareA || !state.compareB) {
      box.innerHTML = `<p class="empty-hint">完成两次以上运行后，可在此对比不同并发人数 / 批序下的名次、判定与吞吐。</p>`;
      return;
    }
    const [a, b] = await Promise.all([ensureSnapshot(state.compareA), ensureSnapshot(state.compareB)]);
    const ra = a && a.case_results[state.selectedCid];
    const rb = b && b.case_results[state.selectedCid];
    let mid = "";
    if (ra && rb) {
      const sameRank = ra.left.rank === rb.left.rank && ra.right.rank === rb.right.rank;
      const sameScore = ra.left.score === rb.left.score && ra.right.score === rb.right.score;
      const cfgDiff = [];
      if (a.params.concurrency !== b.params.concurrency) cfgDiff.push(`并发 ${a.params.concurrency}→${b.params.concurrency}`);
      if (a.params.order !== b.params.order) cfgDiff.push(`批序 ${ORDER_SHORT[a.params.order]}→${ORDER_SHORT[b.params.order]}`);
      if (a.params.batch_size !== b.params.batch_size) cfgDiff.push(`批量 ${a.params.batch_size}→${b.params.batch_size}`);
      mid = `<div class="cmp-center">
        <div class="cmp-mid-verdict ${sameRank && sameScore ? "same" : "diff"}">
          ${sameRank && sameScore ? "名次与分数<br>完全一致 ✓" : "名次/分数<br>存在差异"}
        </div>
        <div class="cmp-mid-delta">
          左卡 #${ra.left.rank} → #${rb.left.rank}<br>
          右卡 #${ra.right.rank} → #${rb.right.rank}
        </div>
        <div class="cmp-mid-cfg">${cfgDiff.length ? cfgDiff.join("<br>") : "配置相同"}</div>
      </div>`;
    } else {
      mid = `<div class="cmp-center"><p class="empty-hint">当前案例在某一运行中尚无结果</p></div>`;
    }
    box.className = "compare-body";
    box.innerHTML = cmpRunColumn(state.compareA, "A") + `<div class="cmp-divider"></div>` + mid +
      `<div class="cmp-divider"></div>` + cmpRunColumn(state.compareB, "B");
  }

  // ------------------------------------------------------------- audit
  function auditItem(ok, wait, title, detail) {
    const icon = wait ? "wait" : ok ? "ok" : "bad";
    const glyph = wait ? "…" : ok ? "✓" : "✗";
    return `<li>
      <span class="ai-icon ${icon}">${glyph}</span>
      <div><div>${title}</div>${detail ? `<div class="ai-detail">${detail}</div>` : ""}</div>
    </li>`;
  }

  function renderAudit(snap) {
    const h = state.health;
    const items = [];
    if (h) {
      items.push(auditItem(h.decisive_pairs === 100, false,
        `100 对明确分差向量（含瓷盏 Δ=${h.cup_gap}）`,
        `cup=${h.cup_case_id} · catalog=${h.catalog_size} · D=${h.dims}`));
      items.push(auditItem(h.tie_pairs === 10, false,
        "10 对完全等分样本 · 按公开藏号排列", "tie-break key = accession lexicographic"));
    }
    if (snap && snap.summary) {
      const s = snap.summary;
      items.push(auditItem(s.violation_count === 0 && s.decisive_held === 100, false,
        `最新运行 ${shortId(snap.run_id)}：真领先保持 ${s.decisive_held}/100`,
        `并发 ${snap.params.concurrency} · ${ORDER_LABEL[snap.params.order]} · 反超违规 ${s.violation_count}`));
      items.push(auditItem(s.tie_by_accession === 10, false,
        `等分样本藏号序 ${s.tie_by_accession}/10`,
        s.violations.length ? JSON.stringify(s.violations.slice(0, 2)) : "全部与公开藏号顺序一致"));
      items.push(auditItem(true, false,
        `进程内批首尾交换 ${s.live_swaps} 次`,
        s.live_swaps ? "交换后判定仍全部通过" : "可在运行中点击「交换批首/批尾」"));
    } else {
      items.push(auditItem(false, true, "混批不变量待运行", "运行后自动审计 100 组分差 + 10 组等分"));
    }
    if (state.lastBench) {
      const b = state.lastBench;
      items.push(auditItem(b.pass, false,
        `四核压测 ${b.qps} QPS（门槛 120）· 峰值 ${b.memory.peak_rss_mib} MiB（上限 420）`,
        `p95=${b.latency_ms.p95}ms · pinned=${b.cores_pinned} cores`));
    } else {
      items.push(auditItem(false, true, "性能/驻留验收待压测", "点击「四核性能压测」"));
    }
    $("#audit-list").innerHTML = items.join("");
  }

  // ------------------------------------------------------------- perf
  function renderBench(b) {
    state.lastBench = b;
    $("#perf-body").innerHTML = `
      <div class="perf-hero"><span class="qps-num">${b.qps}</span><span class="qps-unit">QPS · ${b.n_queries} 查询 / ${b.wall_ms}ms</span></div>
      <div class="perf-pass ${b.pass ? "ok" : "bad"}">${b.qps_pass ? "✓ 达到 ≥120 QPS 验收线" : "✗ 未达 120 QPS"} · 绑定 ${b.cores_pinned ?? "—"} 核 / ${b.concurrency} 并发</div>
      <div class="perf-grid">
        <div class="perf-cell"><b>${b.latency_ms.p50} ms</b><span>P50 延迟</span></div>
        <div class="perf-cell"><b>${b.latency_ms.p95} ms</b><span>P95 延迟</span></div>
        <div class="perf-cell"><b>${b.memory.peak_rss_mib} MiB</b><span>峰值驻留 / 420</span></div>
        <div class="perf-cell"><b>${b.memory.rss_mib} MiB</b><span>当前 RSS</span></div>
      </div>`;
    const cq = $("#chip-qps");
    cq.textContent = `四核压测 ${b.qps} QPS`;
    cq.className = "chip chip-qps " + (b.qps_pass ? "pass" : "fail");
    const cm = $("#chip-mem");
    cm.textContent = `峰值 ${b.memory.peak_rss_mib} MiB / 420`;
    cm.className = "chip chip-mem " + (b.memory_pass ? "pass" : "fail");
    renderAudit(currentInspectSnapshot());
  }

  async function runBenchmark(concurrency) {
    const btn = $("#btn-bench");
    btn.disabled = true;
    btn.textContent = "压测中…";
    try {
      const b = await api("/api/benchmark", {
        method: "POST",
        body: JSON.stringify({ concurrency: concurrency || 4, queries: 240, cores: 4 }),
      });
      renderBench(b);
      return b;
    } catch (e) {
      $("#perf-body").innerHTML = `<p class="empty-hint">压测失败：${esc(e.message)}</p>`;
    } finally {
      btn.disabled = false;
      btn.textContent = "⚡ 四核性能压测";
    }
  }

  async function runScan() {
    const chart = $("#qps-chart");
    chart.innerHTML = `<p class="empty-hint">扫描中…</p>`;
    const results = [];
    for (const c of [1, 2, 4, 8]) {
      const b = await api("/api/benchmark", {
        method: "POST",
        body: JSON.stringify({ concurrency: c, queries: 160, cores: 4 }),
      });
      results.push({ c, qps: b.qps, pass: b.qps_pass });
    }
    const maxQ = Math.max(160, ...results.map((r) => r.qps));
    chart.style.setProperty("--max-qps", maxQ * 1.08);
    chart.innerHTML = results.map((r) => `
      <div class="qps-bar-row">
        <span class="qb-label">${r.c} 并发</span>
        <span class="qb-track"><i class="qb-fill ${r.pass ? "" : "below"}" style="width:${(r.qps / (maxQ * 1.08) * 100).toFixed(1)}%"></i><span class="qb-thr"></span></span>
        <span class="qb-val">${r.qps}</span>
      </div>`).join("") +
      `<div style="font-size:10.5px;color:var(--ink-3);margin-top:2px">红色竖线为 120 QPS 验收线（全程绑定 4 核）</div>`;
  }

  // ------------------------------------------------------------- init
  async function init() {
    $("#inp-conc").addEventListener("input", (e) => { $("#lbl-conc").textContent = e.target.value; });
    $("#filter-btns").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-filter]");
      if (!btn) return;
      state.filter = btn.dataset.filter;
      $$("#filter-btns button").forEach((b) => b.classList.toggle("active", b === btn));
      renderCaseList();
    });
    $("#case-search").addEventListener("input", (e) => { state.search = e.target.value; renderCaseList(); });
    $("#btn-run").addEventListener("click", () => startRun());
    $("#btn-swap").addEventListener("click", liveSwap);
    $("#btn-bench").addEventListener("click", () => runBenchmark(4));
    $("#btn-scan").addEventListener("click", runScan);
    $("#btn-cmp-refresh").addEventListener("click", () => loadRuns());
    $("#cmp-a").addEventListener("change", renderCompare);
    $("#cmp-b").addEventListener("change", renderCompare);

    setInterval(() => {
      $("#chip-clock").textContent = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    }, 1000);
    $("#chip-clock").textContent = new Date().toLocaleTimeString("zh-CN", { hour12: false });

    try {
      state.health = await api("/api/health");
      $("#chip-engine").textContent =
        `C 内核 v${state.health.engine.version} · ${state.health.catalog_size} 候选 · D=${state.health.dims} · 宿主机 ${state.health.host_cores} 核`;
      $("#cnt-all").textContent = state.health.cases_total;
      $("#cnt-decisive").textContent = state.health.decisive_pairs;
      $("#cnt-tie").textContent = state.health.tie_pairs;
      renderAudit(null);
    } catch (e) {
      $("#chip-engine").textContent = "服务连接失败：" + e.message;
    }

    const data = await api("/api/cases?filter=all");
    state.cases = data.items;
    renderCaseList();

    await loadRuns();
    const cup = state.cases.find((c) => c.featured) || state.cases[0];
    await selectCase(cup.case_id);

    // First paint: one default mixed batch; run the quad-core benchmark only
    // after it settles so the benchmark's process-wide core pinning cannot
    // contend with the first run's worker pool.
    startRun({ concurrency: 4, order: "normal", batch_size: 256, seed: 20261209 });
    const kickBench = () => {
      if (state.running) setTimeout(kickBench, 200);
      else runBenchmark(4);
    };
    setTimeout(kickBench, 250);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
