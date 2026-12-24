/* CMIP7 hackathon archive status + dataset search. Plain JS, no dependencies.
   Data: data/summary.json (aggregates) and data/datasets.json (one row per dataset),
   both written by make_status_page.py (write_site_data). */
(function () {
  "use strict";
  const TB = 1024 ** 4;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtN = (n) => Number(n).toLocaleString("en-US");
  const pct = (a, b) => (b ? (100 * a / b) : 0);
  const fmtPct = (a, b) => { const p = pct(a, b); return (p > 0 && p < 0.1 ? "<0.1" : p.toFixed(p >= 99.95 || p === 0 ? 0 : 1)) + "%"; };
  function fmtSize(b) {
    const u = ["B", "KB", "MB", "GB", "TB", "PB"];
    let i = 0, v = b;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (i === 0 ? v : v.toFixed(v >= 100 ? 0 : 1)) + " " + u[i];
  }
  const fmtTB = (b) => (b / TB).toFixed(1);
  const natural = (a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

  /* ---------- tooltip ---------- */
  const tip = $("#tip");
  function showTip(html, x, y) {
    tip.innerHTML = html; tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let left = x + 14, top = y + 14;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > window.innerHeight - 8) top = y - r.height - 14;
    tip.style.left = Math.max(8, left) + "px"; tip.style.top = Math.max(8, top) + "px";
  }
  const hideTip = () => { tip.hidden = true; };

  /* ---------- load ---------- */
  Promise.all([
    fetch("data/summary.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("data/datasets.json", { cache: "no-cache" }).then((r) => r.json()),
  ]).then(([S, D]) => {
    renderStamp(S);
    renderKpis(S);
    if ($("#histChart")) renderHistory(S);
    renderMatrix(S);
    if ($("#nodeTable")) renderNodes(S);
    initSearch(D);
  }).catch((e) => {
    $("#stamp").textContent = "Failed to load data";
    $("#kpis").innerHTML = `<div class="loading">Could not load data (${esc(e.message)})</div>`;
  });

  function renderStamp(S) {
    $("#stamp").innerHTML = `Updated <b>${esc(S.generated)}</b><br>ESGF catalogue ${esc(S.esgf_time)} (Taipei time, UTC+8)`;
    $("#footStamp").textContent = "updated " + S.generated + " (UTC+8)";
  }

  /* ---------- KPIs ---------- */
  function renderKpis(S) {
    const T = S.total; // ds, dsl, dsp, nf, nl, sz, szl, nreq, nreql, nmem, nmeml
    const H = S.history || [];
    let grow = "";
    if (H.length > 1) {
      const last = H[H.length - 1], tl = new Date(last[0].replace(" ", "T"));
      let ref = null;
      for (let i = H.length - 2; i >= 0; i--) {
        const t = new Date(H[i][0].replace(" ", "T"));
        if (tl - t >= 20 * 3600e3) { ref = H[i]; break; }
      }
      if (ref) {
        const h = (tl - new Date(ref[0].replace(" ", "T"))) / 3600e3;
        grow = `+${fmtTB(last[2] - ref[2])} TB in the last ${Math.round(h)} h`;
      }
    }
    const seg = (a, b, c) => `<div class="bar"><i style="width:${pct(a, c)}%;background:var(--ok)"></i>${b ? `<i style="width:${pct(b, c)}%;background:var(--part)"></i>` : ""}</div>`;
    $("#kpis").innerHTML = [
      kpi("Data volume on site", `${fmtTB(T[6])} <small>/ ${fmtTB(T[5])} TB</small>`, `${fmtPct(T[6], T[5])} · ${grow}`, seg(T[6], 0, T[5])),
      kpi("Complete datasets", `${fmtN(T[1])} <small>/ ${fmtN(T[0])}</small>`, `${fmtPct(T[1], T[0])} · partial ${fmtN(T[2])}`, seg(T[1], T[2], T[0])),
      kpi("Files", `${fmtN(T[4])} <small>/ ${fmtN(T[3])}</small>`, `${fmtPct(T[4], T[3])}`, seg(T[4], 0, T[3])),
      kpi("Branded variables × frequency", `${fmtN(T[8])} <small>/ ${fmtN(T[7])}</small>`, "with at least one complete dataset", seg(T[8], 0, T[7])),
    ].join("");
  }
  function kpi(lab, val, det, bar) {
    return `<div class="kpi"><div class="lab">${lab}</div><div class="val">${val}</div>${bar}<div class="det">${det}</div></div>`;
  }

  /* ---------- history chart (one axis: TB) ---------- */
  function renderHistory(S) {
    const H = (S.history || []).map((h) => ({ t: new Date(h[0].replace(" ", "T")), esgf: h[1] / TB, local: h[2] / TB, raw: h }));
    const box = $("#histChart");
    $("#histLegend").innerHTML = `<span><i style="background:var(--s-esgf)"></i>ESGF total</span><span><i style="background:var(--s-local)"></i>On site</span>`;
    if (H.length < 2) { box.innerHTML = `<div class="loading">Not enough data points</div>`; return; }
    const draw = () => {
      const W = box.clientWidth, Hh = box.clientHeight, m = { l: 52, r: 16, t: 10, b: 28 };
      const iw = W - m.l - m.r, ih = Hh - m.t - m.b;
      const t0 = H[0].t, t1 = H[H.length - 1].t;
      const ymax = niceMax(Math.max(...H.map((d) => d.esgf)));
      const x = (t) => m.l + iw * (t - t0) / (t1 - t0 || 1);
      const y = (v) => m.t + ih * (1 - v / ymax);
      const yt = ticks(ymax, 5);
      const xt = dateTicks(t0, t1, Math.max(2, Math.floor(iw / 90)));
      const path = (k) => H.map((d, i) => (i ? "L" : "M") + x(d.t).toFixed(1) + "," + y(d[k]).toFixed(1)).join("");
      box.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="ESGF total and on-site data volume over time">
        <g class="grid">${yt.map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`).join("")}</g>
        <g class="axis">${yt.map((v) => `<text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${v} TB</text>`).join("")}
          ${xt.map((t) => `<text x="${x(t)}" y="${Hh - 8}" text-anchor="middle">${t.getMonth() + 1}/${t.getDate()}</text>`).join("")}
          <line x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}"/></g>
        <path d="${path("esgf")}" fill="none" stroke="var(--s-esgf)" stroke-width="2" stroke-linejoin="round"/>
        <path d="${path("local")}" fill="none" stroke="var(--s-local)" stroke-width="2" stroke-linejoin="round"/>
        <line id="hx" y1="${m.t}" y2="${m.t + ih}" stroke="var(--muted)" stroke-dasharray="3 3" visibility="hidden"/>
        <circle id="hc1" r="4" fill="var(--s-esgf)" stroke="var(--surface)" stroke-width="2" visibility="hidden"/>
        <circle id="hc2" r="4" fill="var(--s-local)" stroke="var(--surface)" stroke-width="2" visibility="hidden"/>
        <rect x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent" id="hhit"/>
      </svg>`;
      const svg = box.querySelector("svg"), hit = $("#hhit", svg);
      const hx = $("#hx", svg), c1 = $("#hc1", svg), c2 = $("#hc2", svg);
      hit.addEventListener("mousemove", (ev) => {
        const r = svg.getBoundingClientRect(), px = (ev.clientX - r.left) * W / r.width;
        const tt = t0.getTime() + (px - m.l) / iw * (t1 - t0);
        let best = H[0];
        for (const d of H) if (Math.abs(d.t - tt) < Math.abs(best.t - tt)) best = d;
        const bx = x(best.t);
        hx.setAttribute("x1", bx); hx.setAttribute("x2", bx); hx.setAttribute("visibility", "visible");
        c1.setAttribute("cx", bx); c1.setAttribute("cy", y(best.esgf)); c1.setAttribute("visibility", "visible");
        c2.setAttribute("cx", bx); c2.setAttribute("cy", y(best.local)); c2.setAttribute("visibility", "visible");
        const h = best.raw;
        showTip(`<b>${esc(h[0])}</b>
          <div class="row"><span><i class="sw" style="background:var(--s-esgf)"></i>ESGF</span><span>${fmtTB(h[1])} TB</span></div>
          <div class="row"><span><i class="sw" style="background:var(--s-local)"></i>On site</span><span>${fmtTB(h[2])} TB (${fmtPct(h[2], h[1])})</span></div>
          <div class="row"><span>Complete datasets</span><span>${fmtN(h[6])} / ${fmtN(h[5])}</span></div>`, ev.clientX, ev.clientY);
      });
      hit.addEventListener("mouseleave", () => { hideTip(); [hx, c1, c2].forEach((e) => e.setAttribute("visibility", "hidden")); });
    };
    draw();
    let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(draw, 150); });
  }
  function niceMax(v) { const p = 10 ** Math.floor(Math.log10(v)); const n = v / p; return (n <= 1.2 ? 1.2 : n <= 1.5 ? 1.5 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 3 ? 3 : n <= 4 ? 4 : n <= 5 ? 5 : n <= 6 ? 6 : n <= 8 ? 8 : 10) * p; }
  function ticks(max, n) { const s = max / n, out = []; for (let i = 0; i <= n; i++) out.push(Math.round(s * i)); return out; }
  function dateTicks(t0, t1, n) {
    const day = 86400e3, span = (t1 - t0) / day, step = Math.max(1, Math.ceil(span / n));
    const out = [], d = new Date(t0); d.setHours(0, 0, 0, 0); d.setTime(d.getTime() + day);
    for (; d <= t1; d.setTime(d.getTime() + step * day)) out.push(new Date(d));
    return out;
  }

  /* ---------- model x experiment matrix ---------- */
  const RAMP = ["--m0", "--m1", "--m2", "--m3", "--m4", "--m5"];
  function rampIx(p) { return p <= 0 ? 0 : p < 20 ? 1 : p < 40 ? 2 : p < 60 ? 3 : p < 80 ? 4 : 5; }
  function renderMatrix(S) {
    const exps = S.exps; // [exp, act]
    const cells = new Map(S.cells.map((c) => [c[0] + "|" + c[1], c]));
    const models = S.models.slice().sort((a, b) => natural(a[0], b[0]));
    const groups = [];
    for (const [e, act] of exps) {
      const g = groups[groups.length - 1];
      if (g && g.act === act) g.n++; else groups.push({ act, n: 1 });
    }
    let h = `<thead><tr><th></th>${groups.map((g) => `<th class="act" colspan="${g.n}">${esc(g.act)}</th>`).join("")}<th class="act">all</th></tr>
      <tr><th></th>${exps.map(([e]) => `<th><div>${esc(e)}</div></th>`).join("")}<th class="tot"><div>All</div></th></tr></thead><tbody>`;
    for (const m of models) {
      h += `<tr><th>${esc(m[0])}</th>`;
      for (const [e] of exps) {
        const c = cells.get(m[0] + "|" + e);
        if (!c) { h += `<td class="na"></td>`; continue; }
        const p = pct(c[3], c[2]), ix = rampIx(p);
        h += `<td data-m="${esc(m[0])}" data-e="${esc(e)}" style="background:var(${RAMP[ix]});color:var(${ix >= 3 ? "--m-ink-light" : "--m-ink-dark"})">${Math.floor(p)}</td>`;
      }
      h += `<td class="tot">${fmtPct(m[2], m[1])}</td></tr>`;
    }
    $("#matrixTable").innerHTML = h + "</tbody>";
    $("#matrixScale").innerHTML = `<span>0%</span>${RAMP.map((v) => `<i style="background:var(${v})"></i>`).join("")}<span>100%</span>`;
    const tbl = $("#matrixTable");
    tbl.addEventListener("mousemove", (ev) => {
      const td = ev.target.closest("td[data-m]");
      if (!td) return hideTip();
      const c = cells.get(td.dataset.m + "|" + td.dataset.e);
      showTip(`<b>${esc(c[0])} · ${esc(c[1])}</b>
        <div class="row"><span>Complete datasets</span><span>${fmtN(c[3])} / ${fmtN(c[2])} (${fmtPct(c[3], c[2])})</span></div>
        <div class="row"><span>Partial</span><span>${fmtN(c[4])}</span></div>
        <div class="row"><span>Volume</span><span>${fmtTB(c[8])} / ${fmtTB(c[7])} TB</span></div>
        <div class="row"><span>Variants (complete / all)</span><span>${c[12]} / ${c[11]}</span></div>
        <div class="row"><span>Branded variables (complete / all)</span><span>${c[10]} / ${c[9]}</span></div>`, ev.clientX, ev.clientY);
    });
    tbl.addEventListener("mouseleave", hideTip);
    tbl.addEventListener("click", (ev) => {
      const td = ev.target.closest("td[data-m]");
      if (!td || !window.__setFilters) return;
      window.__setFilters({ model: td.dataset.m, exp: td.dataset.e });
      $("#search").scrollIntoView();
    });
  }

  /* ---------- nodes ---------- */
  function renderNodes(S) {
    let h = `<thead><tr><th>Data node</th><th class="num">Files (on site / all)</th><th class="num">Volume (on site / all)</th><th class="num">Share</th><th class="num">Remaining</th></tr></thead><tbody>`;
    for (const [host, nf, nl, sz, szl] of S.hosts) {
      h += `<tr><td class="mono">${esc(host)}</td><td class="num">${fmtN(nl)} / ${fmtN(nf)}</td><td class="num">${fmtTB(szl)} / ${fmtTB(sz)} TB</td><td class="num">${fmtPct(szl, sz)}</td><td class="num">${fmtTB(sz - szl)} TB</td></tr>`;
    }
    $("#nodeTable").innerHTML = h + "</tbody>";
  }

  /* ---------- search ---------- */
  function initSearch(D) {
    const C = {}; D.cols.forEach((c, i) => (C[c] = i));
    const dims = D.dims, rows = D.rows;
    const F = ["model", "exp", "freq", "member", "region"]; // select facets
    const sel = Object.fromEntries(F.map((k) => [k, $("#f-" + k)]));
    const fVar = $("#f-var"), fStatus = $("#f-status");
    const labels = { model: "All sources", exp: "All experiments", freq: "All frequencies", member: "All variants", region: "All regions" };
    const order = Object.fromEntries(F.map((k) => [k, dims[k].map((_, i) => i).sort((a, b) => natural(dims[k][a], dims[k][b]))]));
    // frequency in a sensible order
    const fo = ["yr", "fx", "mon", "day"]; order.freq.sort((a, b) => (fo.indexOf(dims.freq[a]) + 99) % 99 - (fo.indexOf(dims.freq[b]) + 99) % 99);
    $("#varList").innerHTML = dims.var.slice().sort(natural).map((v) => `<option value="${esc(v)}">`).join("");

    const URLK = { member: "variant" }; // URL parameter names (old ?member= links still work)
    const st = { var: "", model: "", exp: "", freq: "", member: "", region: "", status: "", sort: "model", asc: true, page: 0 };
    const PAGE = 50;
    let filtered = [];
    const statusOf = (r) => (r[C.nl] === r[C.nf] ? "complete" : r[C.nl] === 0 ? "missing" : "partial");
    const statusLab = { complete: "Complete", partial: "Partial", missing: "Not yet" };

    // URL -> state
    const qp = new URLSearchParams(location.search);
    for (const k of ["var", "model", "exp", "freq", "member", "region", "status"]) { const v = qp.get(URLK[k] || k) || qp.get(k); if (v) st[k] = v; }

    function varMatcher() {
      const toks = st.var.toLowerCase().split(/[\s,]+/).filter(Boolean);
      if (!toks.length) return null;
      const vHit = dims.var.map((v) => toks.some((t) => v.toLowerCase().includes(t)));
      const bHit = dims.brand.map((b) => toks.some((t) => b.toLowerCase().includes(t)));
      const combo = toks.some((t) => t.includes("_"));
      const cache = new Map();
      return (r) => {
        const v = r[C.var], b = r[C.brand];
        if (vHit[v] || bHit[b]) return true;
        if (!combo) return false;
        const key = v * 1000 + b;
        let ok = cache.get(key);
        if (ok === undefined) { const s = (dims.var[v] + "_" + dims.brand[b]).toLowerCase(); ok = toks.some((t) => s.includes(t)); cache.set(key, ok); }
        return ok;
      };
    }

    function run() {
      const want = Object.fromEntries(F.map((k) => [k, st[k] ? dims[k].indexOf(st[k]) : -1]));
      const vm = varMatcher();
      const counts = Object.fromEntries(F.map((k) => [k, new Array(dims[k].length).fill(0)]));
      const out = [];
      let ds = 0, dsl = 0, dsp = 0, nf = 0, nl = 0, sz = 0, szl = 0;
      for (const r of rows) {
        if (vm && !vm(r)) continue;
        if (st.status) {
          const s = statusOf(r);
          if (st.status === "notcomplete" ? s === "complete" : s !== st.status) continue;
        }
        let fail = null, nfail = 0;
        for (const k of F) if (want[k] >= 0 && r[C[k]] !== want[k]) { fail = k; if (++nfail > 1) break; }
        if (nfail === 0) {
          for (const k of F) counts[k][r[C[k]]]++;
          out.push(r);
          ds++; nf += r[C.nf]; nl += r[C.nl]; sz += r[C.sz]; szl += r[C.szl];
          if (r[C.nl] === r[C.nf]) dsl++; else if (r[C.nl] > 0) dsp++;
        } else if (nfail === 1) counts[fail][r[C[fail]]]++;
      }
      filtered = out;
      // facet selects with counts
      for (const k of F) {
        const s = sel[k], cur = st[k];
        s.innerHTML = `<option value="">${labels[k]}</option>` + order[k]
          .filter((i) => counts[k][i] > 0 || dims[k][i] === cur)
          .map((i) => `<option value="${esc(dims[k][i])}"${dims[k][i] === cur ? " selected" : ""}>${esc(dims[k][i])} (${fmtN(counts[k][i])})</option>`).join("");
        s.classList.toggle("active", !!cur);
      }
      fVar.classList.toggle("active", !!st.var);
      fStatus.classList.toggle("active", !!st.status);
      $("#resultSum").innerHTML = ds ? `<span><b>${fmtN(ds)}</b> datasets</span>
        <span>complete <b>${fmtN(dsl)}</b> (${fmtPct(dsl, ds)}) · partial <b>${fmtN(dsp)}</b> · not yet <b>${fmtN(ds - dsl - dsp)}</b></span>
        <span>files <b>${fmtN(nl)}</b> / ${fmtN(nf)}</span>
        <span>volume <b>${fmtSize(szl)}</b> / ${fmtSize(sz)}</span>
        <div class="bar" title="complete / partial"><i style="width:${pct(dsl, ds)}%;background:var(--ok)"></i><i style="width:${pct(dsp, ds)}%;background:var(--part)"></i></div>`
        : `<span>No matching datasets</span>`;
      sortRows();
      st.page = Math.min(st.page, Math.max(0, Math.ceil(filtered.length / PAGE) - 1));
      renderTable();
      syncUrl();
    }

    const keyFns = {
      model: (r) => dims.model[r[C.model]], exp: (r) => dims.exp[r[C.exp]], member: (r) => dims.member[r[C.member]],
      freq: (r) => dims.freq[r[C.freq]], var: (r) => dims.var[r[C.var]] + "_" + dims.brand[r[C.brand]],
      region: (r) => dims.region[r[C.region]], grid: (r) => dims.grid[r[C.grid]],
      files: (r) => r[C.nf], sz: (r) => r[C.sz], status: (r) => r[C.nl] / r[C.nf],
    };
    function sortRows() {
      const f = keyFns[st.sort], dir = st.asc ? 1 : -1;
      const tie = (a, b) => natural(keyFns.model(a), keyFns.model(b)) || natural(keyFns.exp(a), keyFns.exp(b)) || natural(keyFns.member(a), keyFns.member(b)) || natural(keyFns.var(a), keyFns.var(b));
      filtered.sort((a, b) => {
        const x = f(a), y = f(b);
        const c = typeof x === "number" ? x - y : natural(x, y);
        return c * dir || tie(a, b);
      });
      document.querySelectorAll("#results th[data-k]").forEach((th) => {
        th.classList.toggle("sorted", th.dataset.k === st.sort); th.classList.toggle("asc", th.dataset.k === st.sort && st.asc);
      });
    }

    function renderTable() {
      const tb = $("#results tbody");
      if (!filtered.length) { tb.innerHTML = `<tr><td colspan="10" class="empty">No matching datasets. Try relaxing the filters.</td></tr>`; $("#pager").innerHTML = ""; return; }
      const a = st.page * PAGE, page = filtered.slice(a, a + PAGE);
      tb.innerHTML = page.map((r, j) => {
        const s = statusOf(r);
        return `<tr class="ds" data-i="${a + j}" tabindex="0" aria-expanded="false" title="Show path and files"><td>${esc(dims.model[r[C.model]])}</td><td>${esc(dims.exp[r[C.exp]])}</td><td>${esc(dims.member[r[C.member]])}</td>
          <td>${esc(dims.freq[r[C.freq]])}</td><td class="var"><b>${esc(dims.var[r[C.var]])}</b><span>_${esc(dims.brand[r[C.brand]])}</span></td>
          <td>${esc(dims.region[r[C.region]])}</td><td>${esc(dims.grid[r[C.grid]])}</td>
          <td class="num">${fmtN(r[C.nl])} / ${fmtN(r[C.nf])}</td><td class="num">${fmtSize(r[C.sz])}</td>
          <td><span class="badge ${s}">${statusLab[s]}</span></td></tr>`;
      }).join("");
      const pages = Math.ceil(filtered.length / PAGE);
      $("#pager").innerHTML = `<span>${fmtN(a + 1)}–${fmtN(Math.min(a + PAGE, filtered.length))} of ${fmtN(filtered.length)}</span>
        <span class="btns"><button type="button" data-p="0"${st.page ? "" : " disabled"}>« First</button>
        <button type="button" data-p="${st.page - 1}"${st.page ? "" : " disabled"}>‹ Prev</button>
        <button type="button" data-p="${st.page + 1}"${st.page < pages - 1 ? "" : " disabled"}>Next ›</button>
        <button type="button" data-p="${pages - 1}"${st.page < pages - 1 ? "" : " disabled"}>Last »</button></span>`;
    }

    function syncUrl() {
      const p = new URLSearchParams();
      for (const k of ["var", "model", "exp", "freq", "member", "region", "status"]) if (st[k]) p.set(URLK[k] || k, st[k]);
      const q = p.toString();
      history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + location.hash);
    }

    // events
    for (const k of F) sel[k].addEventListener("change", () => { st[k] = sel[k].value; st.page = 0; run(); });
    fStatus.addEventListener("change", () => { st.status = fStatus.value; st.page = 0; run(); });
    let vt; fVar.addEventListener("input", () => { clearTimeout(vt); vt = setTimeout(() => { st.var = fVar.value.trim(); st.page = 0; run(); }, 200); });
    document.querySelectorAll("#results th[data-k]").forEach((th) => th.addEventListener("click", () => {
      const k = th.dataset.k;
      if (st.sort === k) st.asc = !st.asc; else { st.sort = k; st.asc = !(k === "sz" || k === "files"); }
      sortRows(); renderTable();
    }));
    /* row details: DRS path + file list, loaded per source/experiment on first click */
    const ARCHIVE_ROOT = "/mnt/lama/data/";
    const shardCache = new Map();
    const loadShard = (model, exp) => {
      const k = model + "/" + exp;
      if (!shardCache.has(k)) shardCache.set(k, fetch(`data/files/${encodeURIComponent(model)}/${encodeURIComponent(exp)}.json`, { cache: "no-cache" })
        .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .catch((e) => { shardCache.delete(k); throw e; }));
      return shardCache.get(k);
    };
    function toggleDetail(tr) {
      const open = tr.nextElementSibling && tr.nextElementSibling.classList.contains("detail") ? tr.nextElementSibling : null;
      document.querySelectorAll("#results tr.detail").forEach((x) => { x.previousElementSibling.setAttribute("aria-expanded", "false"); x.previousElementSibling.classList.remove("open"); x.remove(); });
      if (open) return;
      const r = filtered[+tr.dataset.i];
      const v = (k) => dims[k][r[C[k]]];
      const det = document.createElement("tr");
      det.className = "detail";
      det.innerHTML = `<td colspan="10"><div class="det-box"><div class="loading">Loading file list…</div></div></td>`;
      tr.after(det); tr.classList.add("open"); tr.setAttribute("aria-expanded", "true");
      const box = det.querySelector(".det-box");
      loadShard(v("model"), v("exp")).then((sh) => {
        const ent = sh[[v("member"), v("freq"), v("var"), v("brand"), v("region"), v("grid")].join("|")];
        if (!ent) { box.innerHTML = `<div class="loading">No file list for this dataset yet (it appears after the next update).</div>`; return; }
        const [inst, ver, files] = ent;
        const path = ARCHIVE_ROOT + ["CMIP7", v("act"), inst, v("model"), v("exp"), v("member"), v("region"), v("freq"), v("var"), v("brand"), v("grid"), ver].join("/") + "/";
        const pre = [v("var"), v("brand"), v("freq"), v("region"), v("grid"), v("model"), v("exp"), v("member")].join("_");
        const names = files.map((f) => (f[0][0] === "=" ? f[0].slice(1) : pre + f[0] + ".nc"));
        const nOn = files.reduce((n, f) => n + f[1], 0);
        box.innerHTML = `<div class="det-path"><span class="det-lab">Path</span><code id="detPath">${esc(path)}</code>
            <button type="button" class="btn ghost sm" data-copy="path">Copy path</button>
            <button type="button" class="btn ghost sm" data-copy="names">Copy file names</button></div>
          <div class="det-sum">${fmtN(files.length)} file${files.length === 1 ? "" : "s"} · ${fmtN(nOn)} on site · <code>latest</code> links to the newest version</div>
          <div class="det-files"><table><thead><tr><th>File name</th><th class="num">Size</th><th>On site</th></tr></thead><tbody>${files.map((f, i) =>
            `<tr><td class="mono">${esc(names[i])}</td><td class="num">${fmtSize(f[2])}</td><td>${f[1] ? '<span class="badge complete">Yes</span>' : '<span class="badge missing">Not yet</span>'}</td></tr>`).join("")}</tbody></table></div>`;
        box.querySelectorAll("button[data-copy]").forEach((b) => b.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const txt = b.dataset.copy === "path" ? path : names.join("\n") + "\n";
          const done = () => { const t = b.textContent; b.textContent = "Copied"; setTimeout(() => (b.textContent = t), 1200); };
          if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(done, () => {});
          else { const ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); done(); } catch (e) {} ta.remove(); }
        }));
      }).catch((e) => { box.innerHTML = `<div class="loading">Could not load the file list (${esc(e.message)}).</div>`; });
    }
    $("#results tbody").addEventListener("click", (ev) => {
      if (ev.target.closest("tr.detail")) return;
      const tr = ev.target.closest("tr.ds"); if (tr) toggleDetail(tr);
    });
    $("#results tbody").addEventListener("keydown", (ev) => {
      if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches("tr.ds")) { ev.preventDefault(); toggleDetail(ev.target); }
    });
    $("#pager").addEventListener("click", (ev) => { const b = ev.target.closest("button[data-p]"); if (!b || b.disabled) return; st.page = +b.dataset.p; renderTable(); $("#results").scrollIntoView({ block: "nearest" }); });
    $("#resetBtn").addEventListener("click", () => { for (const k of ["var", "model", "exp", "freq", "member", "region", "status"]) st[k] = ""; fVar.value = ""; fStatus.value = ""; st.page = 0; run(); });
    $("#csvBtn").addEventListener("click", () => {
      const head = ["activity_id", "source_id", "experiment_id", "variant_label", "frequency", "variable_id", "branding_suffix", "branded_variable", "region", "grid_label", "data_node", "files", "files_local", "size_bytes", "status"];
      const lines = [head.join(",")];
      for (const r of filtered) lines.push([dims.act[r[C.act]], dims.model[r[C.model]], dims.exp[r[C.exp]], dims.member[r[C.member]], dims.freq[r[C.freq]],
        dims.var[r[C.var]], dims.brand[r[C.brand]], dims.var[r[C.var]] + "_" + dims.brand[r[C.brand]], dims.region[r[C.region]], dims.grid[r[C.grid]], dims.host[r[C.host]],
        r[C.nf], r[C.nl], r[C.sz], statusOf(r)].join(","));
      const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "cmip7_datasets.csv"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    window.__setFilters = (o) => { Object.assign(st, o); st.page = 0; run(); };

    fVar.value = st.var; fStatus.value = st.status;
    run();
  }
})();
