/* Machine learning page: life prediction, comparable tests, data checks. Uses FatML (ml.js) and Plotly. */
(function () {
  "use strict";
  const ML = window.FatML;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (v, d = 0) => (v == null || !isFinite(v) ? "–" : (+v).toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d }));
  const sci = (v) => (!isFinite(v) ? "–" : v >= 1e9 ? "> 10⁹" : v.toExponential(2).replace("e+", "·10^").replace(/\^(\d+)/, (_, e) => toSup(e)));
  const toSup = (e) => e.split("").map((d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[d]).join("");

  const LABEL = {
    "AM powder bed": "Additive, powder bed (L-PBF, E-PBF)", "AM directed energy": "Additive, directed energy deposition",
    "AM other": "Additive, other", conventional: "Wrought, cast or other", welded: "Welded", "mooring chain": "Mooring chain",
  };
  const PRESETS = [
    ["S355 transverse attachment, as-welded", { cls: "steel", route: "welded", weld: "as-welded", detail: "transverse attachment", R: 0.1, fy: 355, t: 10 }],
    ["S700 longitudinal attachment, HFMI", { cls: "steel", route: "welded", weld: "HFMI", detail: "longitudinal attachment", R: 0.1, fy: 700, t: 8 }],
    ["S960 butt weld, TIG dressed", { cls: "steel", route: "welded", weld: "TIG dressed", detail: "butt weld", R: 0.1, fy: 960, t: 6 }],
    ["Aluminium butt weld, as-welded", { cls: "aluminium", route: "welded", weld: "as-welded", detail: "butt weld", R: 0.1, t: 6 }],
    ["L-PBF Ti-6Al-4V, HIP, machined", { cls: "titanium", route: "AM powder bed", flags: ["HIP", "machined or polished"], R: -1 }],
    ["L-PBF AlSi10Mg, as-built", { cls: "aluminium", route: "AM powder bed", flags: ["as-built surface"], R: 0.1 }],
    ["L-PBF 316L, machined", { cls: "steel", route: "AM powder bed", flags: ["machined or polished"], R: -1 }],
  ];
  const NICE = { R: "stress ratio R", fy_MPa: "yield strength", uts_MPa: "tensile strength", thickness_mm: "thickness",
    kt: "Kt", temp_C: "temperature" };
  const st = { model: null, series: null, flags: null, sn: null, snPromise: null, tab: "pred", sim: [] };

  async function json(u) { const r = await fetch(u); if (!r.ok) throw new Error(u + ": " + r.status); return r.json(); }
  const rowsOf = (t) => t.rows.map((r) => Object.fromEntries(t.cols.map((k, i) => [k, r[i]])));

  // ------------------------------------------------------------------ form
  function fillSelect(sel, values, labels = {}) {
    sel.innerHTML = values.map((v) => `<option value="${esc(v)}">${esc(labels[v] || v)}</option>`).join("");
  }
  function buildForm() {
    const g = st.model.groups;
    fillSelect($("ml-cls"), g.class);
    fillSelect($("ml-route"), g.route, LABEL);
    fillSelect($("ml-weld"), g.weld.filter((v) => v !== "not welded"));
    fillSelect($("ml-detail"), g.detail.filter((v) => v !== "not welded"));
    $("ml-flags").innerHTML = g.flag.map((f, i) => `<label><input type="checkbox" data-flag="${esc(f)}" id="ml-f${i}"> ${esc(f)}</label>`).join("");
    $("ml-presets").innerHTML = PRESETS.map((p, i) => `<button type="button" data-i="${i}">${esc(p[0])}</button>`).join("");
    $("ml-presets").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { setCase(PRESETS[+b.dataset.i][1]); update(); } });
    document.querySelectorAll(".side input, .side select").forEach((el) => el.addEventListener("input", () => { clearTimeout(st.deb); st.deb = setTimeout(update, 200); }));
  }
  function setCase(c) {
    $("ml-cls").value = c.cls; $("ml-route").value = c.route;
    if (c.weld) $("ml-weld").value = c.weld;
    if (c.detail) $("ml-detail").value = c.detail;
    for (const [k, id] of [["R", "ml-R"], ["fy", "ml-fy"], ["uts", "ml-uts"], ["t", "ml-t"], ["kt", "ml-kt"], ["temp", "ml-temp"]]) $(id).value = c[k] ?? "";
    document.querySelectorAll("#ml-flags input").forEach((el) => { el.checked = (c.flags || []).includes(el.dataset.flag); });
  }
  function getCase() {
    const v = (id) => $(id).value.trim();
    return {
      cls: v("ml-cls"), route: v("ml-route"), weld: v("ml-weld"), detail: v("ml-detail"),
      flags: [...document.querySelectorAll("#ml-flags input:checked")].map((el) => el.dataset.flag),
      R: v("ml-R"), fy: v("ml-fy"), uts: v("ml-uts"), t: v("ml-t"), kt: v("ml-kt"), temp: v("ml-temp"),
    };
  }

  // ------------------------------------------------------------------ prediction
  function warnings(c, top) {
    const out = [];
    const rng = st.model.ranges, map = { R: "R", fy: "fy_MPa", uts: "uts_MPa", t: "thickness_mm", kt: "kt", temp: "temp_C" };
    const names = { R: "R", fy: "yield strength", uts: "tensile strength", t: "thickness", kt: "Kt", temp: "temperature" };
    for (const [k, f] of Object.entries(map)) {
      const x = parseFloat(c[k]);
      if (isFinite(x) && rng[f] && (x < rng[f][0] || x > rng[f][1])) out.push(`The ${names[k]} (${x}) is outside the range of 98 % of the training data (${rng[f][0]}–${rng[f][1]}).`);
    }
    const close = top.filter((t) => t.d < 1).reduce((a, t) => a + t.s.nf, 0);
    if (!top.length || top[0].d >= 2) out.push("No published series matches the material class, process and condition of this case: the prediction is an extrapolation.");
    else if (close < 30) out.push(`Only ${close} failures in closely matching series: treat the prediction with care.`);
    return out;
  }

  async function update() {
    if (!st.model) return;
    const c = getCase();
    $("ml-weld-box").hidden = c.route !== "welded";
    const k = ML.curve(st.model, c);
    st.sim = ML.similar(st.series, c, 20);
    const S = parseFloat($("ml-S").value);
    const kpis = [
      [fmt(k.s2e6[1]) + " MPa", "Δσ at 2·10⁶ cycles, median prediction"],
      [fmt(k.s2e6[0]) + " MPa", "5 % lower bound (90 % band)"],
      [fmt(k.s2e6[2]) + " MPa", "95 % upper bound"],
      ["m = " + fmt(k.m, k.m % 1 ? 2 : 0), "S-N slope used"],
    ];
    if (isFinite(S) && S > 0) {
      const L = k.life(S);
      kpis.push([sci(L[1]), `cycles at Δσ = ${fmt(S)} MPa (5–95 %: ${sci(L[0])} – ${sci(L[2])})`]);
    } else kpis.push(["–", "enter a stress range Δσ in the panel to get a life"]);
    $("ml-kpis").innerHTML = kpis.map(([b, s], i) => `<div class="va-kpi${i === 0 ? " ok" : ""}"><b>${b}</b><span>${s}</span></div>`).join("");
    const w = warnings(c, st.sim);
    const near = st.sim.slice(0, 5).filter((t) => t.s.s2e6);
    const nearTxt = near.length ? ` The five closest series give ${near.map((t) => fmt(t.s.s2e6)).join(", ")} MPa at 2·10⁶ cycles.` : "";
    $("ml-warn").innerHTML = (w.length ? `<b>Check:</b> ${w.map(esc).join(" ")}<br>` : "") +
      `The band is the range in which 90 % of the tests of a publication that the model has not seen fall (validated by holding out whole publications).${nearTxt}`;
    renderSim();
    await plot(c, k, S);
  }

  async function loadSN() {
    if (!st.snPromise) st.snPromise = json("data/sn.json").then((t) => {
      const keys = Object.keys(t.cols), rows = new Map();
      const sid = t.cols.series_id, L = t.lookup.series_id;
      for (let i = 0; i < t.n; i++) {
        const s = L ? L[sid[i]] : sid[i];
        if (!rows.has(s)) rows.set(s, []);
        rows.get(s).push([t.cols.stress_range_MPa[i], t.cols.N[i], t.cols.runout[i]]);
      }
      st.sn = rows; return rows;
    });
    return st.snPromise;
  }

  async function plot(c, k, S) {
    const xs = [], lo = [], md = [], hi = [];
    for (let e = 0; e <= 60; e++) {
      const N = 10 ** (4 + e * 0.05);
      xs.push(N);
      const sAt = k.s2e6.map((s) => s * (2e6 / N) ** (1 / k.m));
      lo.push(sAt[0]); md.push(sAt[1]); hi.push(sAt[2]);
    }
    const traces = [
      { x: xs, y: hi, mode: "lines", line: { width: 0 }, showlegend: false, hoverinfo: "skip" },
      { x: xs, y: lo, mode: "lines", fill: "tonexty", fillcolor: "rgba(179,18,46,0.13)", line: { width: 1, color: "rgba(179,18,46,0.5)", dash: "dot" }, name: "90 % band" },
      { x: xs, y: md, mode: "lines", line: { width: 2.5, color: "#b3122e" }, name: `median, m = ${fmt(k.m, k.m % 1 ? 2 : 0)}` },
    ];
    const pal = ["#1f77b4", "#2ca02c", "#9467bd", "#ff7f0e", "#17becf"];
    let note = "";
    try {
      const sn = st.sn || (await loadSN());
      st.sim.slice(0, 5).forEach((t, i) => {
        const p = sn.get(t.s.series) || [];
        const f = p.filter((q) => !q[2]), r = p.filter((q) => q[2]);
        const nm = `${t.s.citation}: ${t.s.material}`.slice(0, 60);
        traces.push({ x: f.map((q) => q[1]), y: f.map((q) => q[0]), mode: "markers", type: "scatter", name: nm, legendgroup: "s" + i,
          marker: { size: 6, color: pal[i], opacity: 0.8 } });
        if (r.length) traces.push({ x: r.map((q) => q[1]), y: r.map((q) => q[0]), mode: "markers", type: "scatter", name: nm + " (run-out)",
          legendgroup: "s" + i, showlegend: false, marker: { size: 7, color: pal[i], symbol: "triangle-right-open" } });
      });
      note = "Points: the five closest series (Comparable tests tab); open triangles are run-outs.";
    } catch (e) { note = "The test points could not be loaded."; }
    if (isFinite(S) && S > 0) traces.push({ x: k.life(S), y: [S, S, S], mode: "lines+markers", line: { color: "#12161c", width: 1.5 },
      marker: { size: 7, color: "#12161c" }, name: `Δσ = ${fmt(S)} MPa` });
    const small = innerWidth < 700;
    Plotly.react("ml-plot", traces, {
      margin: small ? { l: 56, r: 8, t: 10, b: 40 } : { l: 70, r: 20, t: 16, b: 55 },
      xaxis: { type: "log", title: "Cycles N", exponentformat: "power", gridcolor: "#eceff3", range: [4, 7.3] },
      yaxis: { type: "log", title: "Stress range Δσ [MPa]", exponentformat: "power", gridcolor: "#eceff3" },
      legend: small ? { orientation: "h", y: -0.25, yanchor: "top", font: { size: 10 } } : { font: { size: 11 } },
      plot_bgcolor: "#fff", paper_bgcolor: "#fff",
    }, { responsive: true, displaylogo: false, toImageButtonOptions: { format: "png", filename: "fatlas-ml-prediction", scale: 2 } });
    $("ml-plot-note").textContent = note + " The band is drawn from 10⁴ to 2·10⁷ cycles, the range of the training data.";
  }

  // ------------------------------------------------------------------ comparable tests
  function explorerLink(s) {
    const v = { t: "sn", qs: s.citation.slice(0, 40), qm: s.material.slice(0, 40), c: "source" };
    const b = btoa(unescape(encodeURIComponent(JSON.stringify(v)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return `explorer.html?s=${b}#sn`;
  }
  function renderSim() {
    const rows = st.sim.map((t) => {
      const s = t.s;
      return `<tr><td><span class="ml-score" style="width:${Math.round(60 * t.score)}px"></span> ${fmt(100 * t.score)}</td>
        <td style="white-space:normal;min-width:200px">${esc(s.citation)}<div class="ml-why">matches: ${esc(t.reasons.join(" · "))}</div></td>
        <td>${esc(s.material)}</td><td>${esc(s.route === "welded" ? `${s.weld}, ${s.detail}` : s.condition)}</td>
        <td>${fmt(s.R, 2)}</td><td>${fmt(s.fy)}</td><td>${fmt(s.t, 1)}</td><td>${s.nf} / ${s.n}</td>
        <td>${s.s2e6 ? fmt(s.s2e6) + (s.m ? ` <span class="ml-why">m ${fmt(s.m, 1)}</span>` : "") : "–"}</td>
        <td><a href="${explorerLink(s)}">explorer</a></td></tr>`;
    }).join("");
    $("ml-sim").innerHTML = `<thead><tr><th>Match</th><th>Source</th><th>Material</th><th>Condition</th><th>R</th><th>f<sub>y</sub></th>
      <th>t</th><th>Failures / tests</th><th>Δσ at 2·10⁶</th><th></th></tr></thead><tbody>${rows}</tbody>`;
  }

  // ------------------------------------------------------------------ data checks
  function table(el, t, map, limit = 60) {
    const rows = rowsOf(t);
    const box = $(el);
    const draw = (q) => {
      const f = q ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q)) : rows;
      box.querySelector("tbody").innerHTML = f.slice(0, limit).map((r) => "<tr>" + map.map(([, fn]) => `<td>${fn(r)}</td>`).join("") + "</tr>").join("");
      box.querySelector(".cnt").textContent = `${f.length} listed${f.length > limit ? `, first ${limit} shown` : ""}`;
    };
    box.innerHTML = `<p><input type="text" class="facet-search" placeholder="Filter, e.g. a material or author" aria-label="Filter the list">
      <span class="note cnt"></span> <button class="btn small light">Download (CSV)</button></p>
      <div style="overflow-x:auto"><table class="res"><thead><tr>${map.map(([h]) => `<th>${h}</th>`).join("")}</tr></thead><tbody></tbody></table></div>`;
    box.querySelector("input").addEventListener("input", (e) => draw(e.target.value.trim().toLowerCase()));
    box.querySelector("button").addEventListener("click", () => {
      const q = (v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const text = [t.cols.join(","), ...t.rows.map((r) => r.map(q).join(","))].join("\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" })); a.download = `fatlas-check-${el.replace("ml-chk-", "")}.csv`; a.click();
    });
    draw("");
  }
  function renderChecks() {
    const F = st.flags, src = {};
    for (const s of st.series) src[s.series] = s;
    const cite = (sid) => esc((src[sid] || {}).citation || "");
    table("ml-chk-points", F.points, [
      ["Source", (r) => cite(r.series)], ["Material", (r) => esc(r.material)], ["Δσ [MPa]", (r) => fmt(r.S, 1)],
      ["N", (r) => sci(r.N)], ["Robust z", (r) => fmt(r.z, 1)], ["Record", (r) => esc(r.record_id)],
    ]);
    table("ml-chk-series", F.series, [
      ["Source", (r) => cite(r.series)], ["Data set", (r) => esc(r.dataset)], ["Material", (r) => esc(r.material)],
      ["Condition", (r) => esc(r.condition)], ["Detail", (r) => esc(r.detail === "nan" ? "" : r.detail)], ["Failures", (r) => r.n],
      ["Strength / model", (r) => "× " + fmt(10 ** r.strength_ratio_log10, 2)], ["Outside 90 % band", (r) => fmt(100 * r.outside90) + " %"],
    ]);
    table("ml-chk-pairs", F.pairs, [
      ["Publication A", (r) => esc(r.citation_a)], ["Publication B", (r) => esc(r.citation_b)],
      ["Shared points", (r) => r.shared], ["Failures A / B", (r) => `${r.n_a} / ${r.n_b}`],
    ]);
  }

  // ------------------------------------------------------------------ how it works
  function renderHow() {
    const M = st.model, v = M.validation;
    const rows = Object.entries(v).map(([k, r]) => `<tr><td>${esc(k)}</td><td>${r.n.toLocaleString("en-GB")}</td><td>${fmt(r.rmse_logS, 3)}</td>
      <td>${fmt(r.rmse, 2)}</td><td>${fmt(r.rmse_baseline, 2)}</td><td>${fmt(100 * r.coverage90)} %</td><td>× ${fmt(r.band90_factor, 1)}</td></tr>`).join("");
    const imp = M.importance.slice(0, 10), top = imp[0][1];
    $("ml-how").innerHTML = `
      <h3>What the model does</h3>
      <p>Each failure between 10⁴ and 2·10⁷ cycles is converted to its stress range at 2·10⁶ cycles with the S-N slope of
        its group: m = 3 for welded joints and m = 5 for HFMI-treated and peened welds, as in the IIW recommendations, and
        for non-welded material the slope within test series, pooled over material class and process. Gradient-boosted
        decision trees then learn this strength from the attributes of the test: material class, process, weld condition,
        joint detail, surface and heat treatment, environment, stress ratio, yield and tensile strength, thickness,
        K<sub>t</sub> and temperature. Three models give the 5 %, 50 % and 95 % quantiles. Missing attributes are allowed;
        the trees learned where to send a missing value.</p>
      <p>Trained on ${M.trained_on.rows.toLocaleString("en-GB")} failures from ${M.trained_on.publications.toLocaleString("en-GB")} publications.
        Each publication has about the same weight, so a large test programme does not dominate. The trees (${M.models[0].trees.length}
        per quantile) are stored in a JSON file and evaluated in your browser; nothing is sent to a server.</p>
      <h3>How well it works</h3>
      <p>Validation holds out whole publications (five folds): the model never sees any test of the publication it predicts.
        This is the honest question for a new joint or material. Quantiles fitted to individual points cover only
        ${fmt(100 * M.raw_coverage90)} % of the tests of unseen publications, because laboratories differ, so the band is widened by a
        factor ${fmt(M.interval_scale, 2)} to cover 90 %.</p>
      <div style="overflow-x:auto"><table class="res"><thead><tr><th>Subset</th><th>Failures</th><th>RMSE log Δσ</th>
        <th>RMSE log N</th><th>Reference log N</th><th>Coverage of 90 % band</th><th>Band width (Δσ)</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="note">RMSE: root mean square error in log₁₀; an error of 0.1 in log Δσ is a factor 1.26 in stress. Reference: mean
        strength of the material class, process and weld condition, on the same folds. Band width: ratio of the 95 % to the 5 %
        bound of the strength at 2·10⁶ cycles.</p>
      <h3>What the model relies on</h3>
      ${imp.map(([f, g]) => `<div class="ml-bar"><span>${esc(NICE[f] || f.replace("=", ": "))}</span><div style="width:${Math.round(100 * g / top)}%"></div><span>${fmt(100 * g, 1)} %</span></div>`).join("")}
      <p class="note">Share of the split gain of the median model.</p>
      <h3>Limitations</h3>
      <ul>
        <li>The band reflects the scatter between publications: test set-ups, specimen sizes, stress definitions and
          reporting differ. For welded joints from the large literature compilation, nominal, structural and local stresses
          are mixed; filter the data explorer by data set and detail before you use a prediction for design.</li>
        <li>The slope is fixed by group, so the curve shape is that of the design rules, not learned. Run-outs are not used
          for training.</li>
        <li>A prediction is not a design value. Use it to plan tests, to check whether a result is typical, or to find
          comparable data, and design with EN 1993-1-9, the IIW recommendations or a test evaluation.</li>
      </ul>
      <h3>References</h3>
      <ul class="note">
        <li>Friedman JH (2001). Greedy function approximation: a gradient boosting machine. Annals of Statistics 29: 1189–1232.</li>
        <li>Koenker R, Bassett G (1978). Regression quantiles. Econometrica 46: 33–50.</li>
        <li>Pedregosa F et al. (2011). Scikit-learn: machine learning in Python. Journal of Machine Learning Research 12: 2825–2830.</li>
        <li>Hobbacher AF, Baumgartner J (2024). Recommendations for fatigue design of welded joints and components, 3rd ed. IIW Collection, Springer.</li>
      </ul>`;
  }

  // ------------------------------------------------------------------ tabs and start
  document.querySelectorAll("#ml-tabs .tab").forEach((b) => b.addEventListener("click", () => {
    st.tab = b.dataset.tab;
    document.querySelectorAll("#ml-tabs .tab").forEach((x) => x.classList.toggle("active", x === b));
    for (const t of ["pred", "sim", "checks", "how"]) $("tab-" + t).hidden = t !== st.tab;
    if (st.tab === "pred") Plotly.Plots.resize("ml-plot");
    history.replaceState(null, "", "#" + st.tab);
  }));

  (async function init() {
    try {
      $("ml-kpis").innerHTML = `<div class="va-kpi"><b>…</b><span>Loading the model</span></div>`;
      const [m, s, f] = await Promise.all(["data/ml_model.json", "data/ml_series.json", "data/ml_flags.json"].map(json));
      st.model = m; st.series = rowsOf(s); st.flags = f;
      buildForm(); setCase(PRESETS[0][1]);
      renderChecks(); renderHow();
      await update();
      const h = location.hash.slice(1);
      if (["sim", "checks", "how"].includes(h)) document.querySelector(`#ml-tabs .tab[data-tab=${h}]`).click();
    } catch (e) {
      $("ml-kpis").innerHTML = `<div class="va-kpi bad"><b>Error</b><span>${esc(e.message)}</span></div>`;
    }
  })();
})();
