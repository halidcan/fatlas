/* FATLAS variable amplitude page: damage calculator and check against the VA test database. */
(function () {
  "use strict";
  const V = window.FatVA, M = window.FatMethods;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const fmt = (v, d = 2) => v == null || !isFinite(v) ? "–" : Math.abs(v) >= 1e5 || (Math.abs(v) < 1e-3 && v !== 0) ? Number(v).toExponential(d) : Number(v).toFixed(d);
  const PAL = ["#1f77b4", "#d62728", "#2ca02c", "#ff7f0e", "#9467bd", "#8c564b", "#e377c2", "#17becf", "#bcbd22", "#7f7f7f", "#393b79", "#637939"];
  const PLOT_CFG = { responsive: true, displaylogo: false, toImageButtonOptions: { format: "png", scale: 2 } };

  // ---------------------------------------------------------------- examples
  function randomSeries(n = 400) {
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
    const out = []; let x = 0;
    for (let i = 0; i < n; i++) { x = 0.6 * x + g(); out.push(Math.round(40 + 28 * x)); }
    return out.join("\n");
  }
  const EXAMPLES = [
    ["Gaussian block, 8 steps", "# Δσ [MPa]  cycles per block (Gaussian spectrum, 10^6 cycles, max 160 MPa)\n" +
      [[1, 2], [0.95, 16], [0.85, 280], [0.725, 2720], [0.575, 20000], [0.425, 92000], [0.275, 280000], [0.125, 604982]]
        .map(([f, n]) => `${(160 * f).toFixed(1)}  ${n}`).join("\n"), 2],
    ["Three-step block", "# Δσ [MPa]  cycles per block\n150  1000\n100  10000\n60  100000", 10],
    ["Stress time series", "# stress [MPa], one value per line (counted by rainflow)\n" + randomSeries(), 10000],
  ];

  // ---------------------------------------------------------------- state
  const st = { rule: "iiw", cat: 71, fat: 71, m1: 3, dspec: 0.5, s2e6: 100, cm1: 3, cknee: 1e7, cm2: 5, ccut: "" };
  let VA = null, CAL = {};

  function curve() {
    if (st.rule === "ec3") return V.ec3Curve(+st.cat);
    if (st.rule === "iiw") return V.iiwCurve(+st.fat, +st.m1);
    return V.customCurve(+st.s2e6, +st.cm1, +st.cknee, +st.cm2, st.ccut === "" ? Infinity : +st.ccut);
  }
  const dspec = () => st.rule === "ec3" ? 1 : +st.dspec;

  function buildCurveOpts() {
    const host = $("#va-curve-opts");
    const sel = (id, list, v) => `<select id="${id}">${list.map(x => `<option ${+x === +v ? "selected" : ""}>${x}</option>`).join("")}</select>`;
    const num = (id, v, step = "any") => `<input type="number" id="${id}" value="${v}" step="${step}">`;
    if (st.rule === "ec3") host.innerHTML = `<label class="va-row"><span>Detail category Δσ<sub>C</sub></span>${sel("c-cat", M.EC3_CAT, st.cat)}</label>
      <p class="note">Damage sum D ≤ 1.</p>`;
    else if (st.rule === "iiw") host.innerHTML = `<label class="va-row"><span>FAT class</span>${sel("c-fat", M.IIW_FAT, st.fat)}</label>
      <label class="va-row"><span>Slope m<sub>1</sub></span><select id="c-m1"><option value="3" ${st.m1 == 3 ? "selected" : ""}>3 (welded joints, normal stress)</option><option value="5" ${st.m1 == 5 ? "selected" : ""}>5 (shear stress)</option></select></label>
      <label class="va-row"><span>Damage sum D<sub>spec</sub></span><select id="c-dspec">
        <option value="0.5" ${st.dspec == 0.5 ? "selected" : ""}>0.5 (IIW recommendation)</option>
        <option value="0.2" ${st.dspec == 0.2 ? "selected" : ""}>0.2 (strongly fluctuating mean stress)</option>
        <option value="1" ${st.dspec == 1 ? "selected" : ""}>1.0</option></select></label>`;
    else host.innerHTML = `<label class="va-row"><span>Δσ at 2·10⁶ [MPa]</span>${num("c-s2e6", st.s2e6)}</label>
      <label class="va-row"><span>Slope m<sub>1</sub></span>${num("c-cm1", st.cm1, "0.1")}</label>
      <label class="va-row"><span>Knee at N</span>${num("c-cknee", st.cknee)}</label>
      <label class="va-row"><span>Slope after knee</span>${num("c-cm2", st.cm2, "0.1")}</label>
      <label class="va-row"><span>Cut-off at N (empty: none)</span>${num("c-ccut", st.ccut)}</label>
      <label class="va-row"><span>Damage sum D<sub>spec</sub></span>${num("c-dspec", st.dspec, "0.1")}</label>
      <p class="note">Take Δσ at 2·10⁶ and m from a fit in the <a href="explorer.html">data explorer</a>, for example the characteristic value of the Bayesian fit.</p>`;
    const bind = (id, key) => { const e = $("#" + id); if (e) e.addEventListener("input", () => { st[key] = e.value; calc(); }); };
    bind("c-cat", "cat"); bind("c-fat", "fat"); bind("c-m1", "m1"); bind("c-dspec", "dspec"); bind("c-s2e6", "s2e6");
    bind("c-cm1", "cm1"); bind("c-cknee", "cknee"); bind("c-cm2", "cm2"); bind("c-ccut", "ccut");
  }

  // ---------------------------------------------------------------- calculator
  function calc() {
    const P = V.parseSpectrum($("#va-text").value);
    const scale = +$("#va-scale").value || 1, gamma = +$("#va-gamma").value || 1, repeats = +$("#va-repeats").value || 1;
    const levels = P.levels;
    const nTot = levels.reduce((a, l) => a + l.n, 0);
    $("#va-parse").textContent = P.kind === "series" ? `Time series of ${P.series.length} values: ${levels.length} rainflow ranges, ${fmt(nTot, 1)} cycles per block.`
      : P.kind === "histogram" ? `${levels.length} levels, ${fmt(nTot, 0)} cycles per block.` : "No spectrum read yet.";
    if (!levels.length) { $("#va-kpis").innerHTML = ""; $("#va-calib").innerHTML = ""; return; }
    const c = curve(), Ds = dspec();
    const a = V.assess(levels, c, { Dspec: Ds, repeats, scale: scale * gamma });
    const ok = a.utilisation <= 1;
    const kpi = (v, l, cls = "") => `<div class="va-kpi ${cls}"><b>${v}</b><span>${l}</span></div>`;
    $("#va-kpis").innerHTML =
      kpi(fmt(a.D, 3), "damage per block") +
      kpi(fmt(a.Dlife, 3), `damage over ${fmt(repeats, 0)} blocks`) +
      kpi(fmt(a.utilisation, 2), `utilisation D / D<sub>spec</sub> (D<sub>spec</sub> = ${Ds})`, ok ? "ok" : "bad") +
      kpi(fmt(a.blocks, 1), `blocks to D<sub>spec</sub> (${fmt(a.lifeCycles, 2)} cycles)`) +
      kpi(`${fmt(a.dsEq2e6, 1)} MPa`, `Δσ<sub>E,2·10⁶</sub> against ${st.rule === "ec3" ? "Δσ<sub>C</sub>" : st.rule === "iiw" ? "FAT" : "Δσ(2·10⁶)"} = ${c.ref}`, ok ? "ok" : "bad");
    // test-based range of lives (unfactored stresses)
    const key = st.rule === "ec3" ? "ec3" : st.rule === "iiw" && +st.m1 === 3 ? "iiw" : null;
    const host = $("#va-calib");
    if (key && CAL[key]) {
      const s = CAL[key], d0 = V.assess(levels, c, { Dspec: 1, repeats: 1, scale }).D;
      const life = q => d0 > 0 ? q / d0 : Infinity;
      host.innerHTML = `<b>What the tests say.</b> With this rule and the detail category of each joint, the ${s.n} failed variable amplitude tests
        of steel welded joints (Deul et al. 2025) reached Miner sums between <b>${fmt(s.q05, 2)}</b> (5 %) and <b>${fmt(s.q95, 1)}</b> (95 %), median <b>${fmt(s.median, 2)}</b>;
        ${(100 * s.below).toFixed(0)} % failed before D = 1. For your spectrum (without γ<sub>Mf</sub>) that is a life of
        <b>${fmt(life(s.q05), 1)}</b> to <b>${fmt(life(s.q95), 1)}</b> blocks, median <b>${fmt(life(s.median), 1)}</b>.
        <a href="#" id="go-valid" style="text-decoration:underline">See the tests</a>.`;
      $("#go-valid").addEventListener("click", e => { e.preventDefault(); showTab("valid"); });
    } else host.innerHTML = `<span class="note">The comparison with test results is given for the EN 1993-1-9 and IIW (m = 3) rules.</span>`;
    drawCalc(levels, a, c, repeats, scale * gamma);
  }

  function drawCalc(levels, a, c, repeats, f) {
    const L = [...a.parts].sort((x, y) => y.ds - x.ds);
    let cum = 0; const xs = [], ys = [];
    for (const p of L) { xs.push(Math.max(cum * repeats, 1)); ys.push(p.ds); cum += p.n; xs.push(cum * repeats); ys.push(p.ds); }
    const smax = Math.max(...L.map(p => p.ds)), smin = Math.min(...L.map(p => p.ds));
    const sc = [], nc = [];
    for (let i = 0; i <= 80; i++) {
      const s = Math.max(smin, (c.cutoff || 0) * 0.98, 1e-3) * 0.6 * (smax * 1.6 / (Math.max(smin, 1e-3) * 0.6)) ** (i / 80);
      const n = c.N(s); if (isFinite(n) && n < 1e12) { sc.push(s); nc.push(n); }
    }
    const lay = (x, y) => ({ margin: { l: 64, r: 12, t: 10, b: 50 }, xaxis: { type: "log", title: x, exponentformat: "power", gridcolor: "#eceff3" },
      yaxis: { type: "log", title: y, exponentformat: "power", gridcolor: "#eceff3" }, legend: { x: 0.99, xanchor: "right", y: 0.99, font: { size: 11 } }, plot_bgcolor: "#fff" });
    Plotly.react("va-plot", [
      { type: "scatter", mode: "lines", name: `Spectrum × ${fmt(repeats, 0)} blocks`, x: xs, y: ys, line: { color: "#c2185b", width: 2.5 } },
      { type: "scatter", mode: "lines", name: c.name, x: nc, y: sc, line: { color: "#12161c", width: 2 } },
    ], lay("Cycles N", "Stress range Δσ [MPa]"), PLOT_CFG);
    const tot = a.D || 1;
    Plotly.react("va-dmg", [{ type: "bar", x: L.map(p => p.ds), y: L.map(p => 100 * p.d / tot), marker: { color: "#4a7bb7" },
      hovertemplate: "Δσ %{x:.4g} MPa: %{y:.2f} % of the damage<extra></extra>" }],
      { margin: { l: 56, r: 12, t: 10, b: 50 }, xaxis: { title: "Stress range Δσ [MPa]", gridcolor: "#eceff3" },
        yaxis: { title: "Share of damage [%]", gridcolor: "#eceff3" }, bargap: 0.15, plot_bgcolor: "#fff" }, PLOT_CFG);
    $("#va-table").innerHTML = `<thead><tr><th>Δσ design [MPa]</th><th>n per block</th><th>N from curve</th><th>n/N</th><th>share</th></tr></thead><tbody>` +
      L.slice(0, 300).map(p => `<tr><td class="num">${fmt(p.ds, 1)}</td><td class="num">${fmt(p.n, 1)}</td><td class="num">${isFinite(p.N) ? fmt(p.N, 3) : "∞ (below cut-off)"}</td><td class="num">${fmt(p.d, 3)}</td><td class="num">${fmt(100 * p.d / tot, 1)} %</td></tr>`).join("") +
      (L.length > 300 ? `<tr><td colspan="5" class="note">${L.length - 300} more levels not listed</td></tr>` : "") + "</tbody>";
  }

  // ---------------------------------------------------------------- validation
  // Rörup & Petershagen (2000) at R = −1 and −3: the listed levels go down to 0 and −40 MPa, so they are
  // not stress ranges; these two series are shown but left out of the statistics.
  const excluded = s => /Rörup/.test(s.source) && /R = -(1|3)$/.test(s.spectrum.trim());
  const ruleCurve = (rule, ref) => rule === "ec3" ? V.ec3Curve(ref) : rule === "iiw" ? V.iiwCurve(ref) : V.singleCurve(ref, 3);
  function minerSums(rule, level) {
    const out = [];
    for (const s of VA) for (const t of s.tests) out.push({ s, t, D: V.testMinerSum(t, ruleCurve(rule, s[level])), ex: excluded(s) });
    return out;
  }
  function calibrate() {
    for (const k of ["ec3", "iiw"]) CAL[k] = V.minerStats(minerSums(k, "ec3").filter(x => !x.ex && !x.t.ro).map(x => x.D), 1);
  }

  function drawValid() {
    const rule = $("#vv-rule").value, level = $("#vv-level").value, by = $("#vv-color").value;
    const rows = minerSums(rule, level);
    const used = rows.filter(x => !x.ex && !x.t.ro && x.D > 0 && isFinite(x.D));
    const S = V.minerStats(used.map(x => x.D), 1);
    const nBelowHalf = used.filter(x => x.D < 0.5).length;
    $("#vv-summary").innerHTML = `<b>${S.n} failures</b> (${rows.filter(x => x.ex).length} tests of the two Rörup &amp; Petershagen series at R = −1 and −3, whose levels are not stress ranges, and ${rows.filter(x => x.t.ro).length} run-outs left out):
      Miner sum at failure median <b>${fmt(S.median, 2)}</b>, 5 %–95 % range <b>${fmt(S.q05, 2)}</b>–<b>${fmt(S.q95, 1)}</b>, scatter s<sub>log D</sub> = ${fmt(S.sdLog, 2)}.
      <b>${(100 * S.below).toFixed(0)} %</b> of the tests failed before D = 1 and ${(100 * nBelowHalf / (S.n || 1)).toFixed(0)} % before D = 0.5.`;
    const key = x => by === "source" ? x.s.source : by === "spectrum" ? x.s.spectrum.replace(/\s*\(.*\)|\s*-\s*constant.*| sequence [ABC].*/i, "") : x.s.detail;
    const groups = new Map();
    for (const x of rows) { const k = key(x); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
    const traces = []; let i = 0;
    for (const [k, g] of groups) {
      const col = PAL[i++ % PAL.length];
      for (const ro of [false, true]) {
        const pts = g.filter(x => x.t.ro === (ro ? 1 : 0) && x.D > 0 && isFinite(x.D));
        if (!pts.length) continue;
        traces.push({ type: "scatter", mode: "markers", name: ro ? `${k} run-outs` : k, legendgroup: k, showlegend: !ro,
          x: pts.map(x => x.t.N / x.D), y: pts.map(x => x.t.N),
          text: pts.map(x => `${esc(x.s.source)} · ${esc(x.s.detail)}<br>${esc(x.s.spectrum)}<br>Δσc ${x.s.ec3} (mean ${x.s.ec3m}) · D = ${fmt(x.D, 2)}${x.ex ? "<br><i>left out of the statistics</i>" : ""}`),
          hovertemplate: "%{text}<extra></extra>",
          marker: { size: 8, symbol: ro ? "triangle-right-open" : pts[0].ex ? "x" : "circle", color: col, opacity: pts[0].ex ? 0.45 : 0.85, line: { width: ro ? 1.5 : 0, color: col } } });
      }
    }
    const lo = 1e4, hi = 1e9, line = (f, dash, name) => ({ type: "scatter", mode: "lines", x: [lo, hi], y: [lo * f, hi * f], name, showlegend: false, hoverinfo: "name", line: { color: "#555", dash, width: dash === "solid" ? 1.5 : 1 } });
    traces.push(line(1, "solid", "D = 1"), line(0.5, "dot", "D = 0.5"), line(2, "dot", "D = 2"));
    Plotly.react("vv-plot", traces, {
      margin: { l: 70, r: 10, t: 10, b: 55 }, plot_bgcolor: "#fff",
      xaxis: { type: "log", title: "Predicted life, Palmgren-Miner with D = 1 [cycles]", exponentformat: "power", range: [4, 9], gridcolor: "#eceff3" },
      yaxis: { type: "log", title: "Test life [cycles]", exponentformat: "power", range: [4, 9], gridcolor: "#eceff3" },
      legend: { font: { size: 11 } },
    }, PLOT_CFG);
    // table by series
    const bySeries = new Map();
    for (const x of rows) { if (!bySeries.has(x.s.series)) bySeries.set(x.s.series, { s: x.s, D: [], ro: 0, ex: x.ex }); const e = bySeries.get(x.s.series); x.t.ro ? e.ro++ : e.D.push(x.D); }
    $("#vv-table").innerHTML = "<thead><tr><th>Source</th><th>Detail</th><th>Material</th><th>Spectrum</th><th>Δσc (mean)</th><th>Failures</th><th>Run-outs</th><th>Median D</th><th>Min D</th><th>Max D</th></tr></thead><tbody>" +
      [...bySeries.values()].map(e => {
        const D = e.D.filter(v => v > 0 && isFinite(v));
        return `<tr${e.ex ? ' class="muted"' : ""}><td>${esc(e.s.source)}</td><td>${esc(e.s.detail)}</td><td>${esc(e.s.material)}</td><td>${esc(e.s.spectrum)}${e.ex ? " <i>(left out)</i>" : ""}</td>` +
          `<td class="num">${e.s.ec3} (${e.s.ec3m})</td><td class="num">${e.D.length}</td><td class="num">${e.ro}</td><td class="num">${fmt(V.quantile(D, 0.5), 2)}</td><td class="num">${fmt(Math.min(...D), 2)}</td><td class="num">${fmt(Math.max(...D), 2)}</td></tr>`;
      }).join("") + "</tbody>";
  }

  // ---------------------------------------------------------------- wiring
  function showTab(t) {
    document.querySelectorAll("#va-tabs .tab").forEach(b => b.classList.toggle("active", b.dataset.tab === t));
    $("#tab-calc").style.display = t === "calc" ? "" : "none";
    $("#tab-valid").style.display = t === "valid" ? "" : "none";
    if (t === "valid") drawValid(); else calc();
    history.replaceState(null, "", "#" + t);
  }

  function init() {
    const ex = $("#va-examples");
    EXAMPLES.forEach(([name, text, rep], i) => {
      const b = document.createElement("button"); b.textContent = name;
      b.addEventListener("click", () => { $("#va-text").value = text; $("#va-repeats").value = rep; calc(); });
      ex.appendChild(b);
      if (i === 0) { $("#va-text").value = text; }
    });
    $("#va-rule").addEventListener("change", e => { st.rule = e.target.value; buildCurveOpts(); calc(); });
    for (const id of ["#va-text", "#va-scale", "#va-repeats", "#va-gamma"]) $(id).addEventListener("input", calc);
    document.querySelectorAll("#va-tabs .tab").forEach(b => b.addEventListener("click", () => showTab(b.dataset.tab)));
    for (const id of ["#vv-rule", "#vv-level", "#vv-color"]) $(id).addEventListener("change", drawValid);
    buildCurveOpts();
    fetch("data/va.json").then(r => r.json()).then(d => { VA = d; calibrate(); showTab(location.hash === "#valid" ? "valid" : "calc"); })
      .catch(() => { VA = []; calc(); });
  }
  init();
})();
