/* FATLAS multiaxial page: data, criteria comparison, single load-case calculator. */
(function () {
  "use strict";
  const M = window.FatMulti;
  const $ = (id) => document.getElementById(id);
  const PALETTE = ["#1f77b4", "#d62728", "#2ca02c", "#ff7f0e", "#9467bd", "#8c564b", "#e377c2",
    "#7f7f7f", "#bcbd22", "#17becf", "#393b79", "#ad494a", "#637939"];
  const LOADS = ["primary only", "secondary only", "proportional", "non-proportional"];
  const SYMBOL = { "primary only": "square", "secondary only": "triangle-up", proportional: "circle", "non-proportional": "diamond" };
  const PEDERSEN = {   // Pedersen (2016) Table 2 and Fig. 10, P_NC in %
    normal: { u: 4.5 }, shear: { u: 1.7 },
    principal: { p: 13.6, np: 45.6 }, vonmises: { p: 12.8, np: 27.1 }, ec3: { p: 10.8, np: 20.4 },
    iiw: { p: 14.9, np: 3.6 }, eesh: { p: 8.6, np: 0.1 }, cs: { p: 13.9, np: 27.9 },
    findley: { p: 5.4, np: 17.8 }, mwcm: { p: 10.7, np: 36.7 }
  };
  const SYSTEM_NOTE = {
    notch: "Local notch stress tensor from FE analysis of each specimen (Pedersen 2016, Table A.4), rotated to the notch surface.",
    hotspot: "Hot-spot factors at unit nominal stress from the specimen sheet (0.4t/1.0t extrapolation). Only σx and τxy (σy for the Takahashi series).",
    nominal: "Nominal stresses as reported. The reference curves depend on the detail; edit them to match the FAT class of the joint."
  };
  const PARAMS = ["dsR", "mS", "dtR", "mT", "findleyK", "cvNP", "rm", "mu"];
  const DATASET_NOTE = {
    "HCY-multiaxial-welded": "Welded steel joints under bending or tension combined with torsion or shear, compiled after Pedersen (2016). Non-proportional tests are 90° out of phase (180° for Takahashi; Archer series 5 to 8 at a 2:1 frequency ratio).",
    "COST-CA23109": "Morettini, Chiocca & Janssens (2026), Multiaxial Fatigue Dataset for Benchmark and Verification of Multiaxial Criteria, COST Action CA23109 WG4.3, Zenodo, doi 10.5281/zenodo.23083493 (CC BY 4.0). Non-welded steels, cast irons and Ti-6Al-4V, plain and notched bars and tubes, nominal (net section) stresses. Each series is assessed with its own reference curves: mean curves fitted to its fully reversed axial-only and torsion-only failures, or the fatigue limits for series that report fatigue-limit combinations (p is then the fatigue limit over the equivalent stress). Series without such reference tests are listed but not assessed; tests with internal pressure are in the download only.",
    FatLim: "FatLim database of multiaxial fatigue limits of metals (FatLim4Metals21), J. Papuga, www.pragtic.com. Fatigue limits of plain specimens (steels, cast irons, aluminium and copper alloys) under combined tension or bending, torsion and, for some groups, a second normal stress from internal pressure; mean stresses and phase shifts as reported. Each test group is assessed with its own uniaxial fatigue limits (bending or push-pull, and torsion) at the group's limit life, so p is the fatigue limit over the equivalent stress. Test groups that are also in the COST CA23109 data set are left out here. Load cases with a cyclic second normal stress are assessed only with the criteria that use the full stress tensor.",
    Chen2024: "Chen, Bai, Zhou & Yang (2024), A deep learning dataset for metal multiaxial fatigue life prediction, Materials Cloud Archive, doi 10.24435/materialscloud:wt-98 (CC BY 4.0), compiled from the papers listed with each series. Stress-controlled tension (or bending) and torsion tests on plain bars and tubes of aluminium alloys and steels. Amplitudes, means and phase are taken from the load path of each test (first harmonic); two paths that are not sinusoidal are marked in the notes. Each material is assessed with mean curves fitted to its own fully reversed axial-only and torsion-only failures; materials without both are listed but not assessed. The 910 strain-controlled tests of the same data set are in the download (mx_strain.csv).",
    "Karolczuk2025-18Ni300": "Karolczuk & Kurek (2025), Int J Fatigue 198, 109023; data on Mendeley Data, doi 10.17632/sfkgmjnf37.1 (CC BY 4.0). Thin-walled tubes of LPBF 18Ni300 maraging steel, aged, as-built surface, tested to fracture under 22 axial-torsional stress paths: in phase, 90° out of phase, and with static axial or shear mean stresses. Reference curves are fitted to the fully reversed axial-only (path 1) and torsion-only (path 2) failures. Tests without a crack are run-outs.",
    Winther2026: "Winther et al., Int J Fatigue 209 (2026) 109580, Table A.8 (CC BY 4.0). E355 tubes, 2.9 mm wall, tension-torsion with Δσ = Δτ, R = −1. Nominal stresses only; default curves are the paper's mean curves of the pure tension and pure torsion tests. Lives in normal stress cycles N_σ as in the paper."
  };

  const state = {
    all: [], rows: [], geo: {}, allGeo: {}, cat: [], results: null, crit: "asme", view: "sn", dataset: "HCY-multiaxial-welded",
    loads: new Set(LOADS), specs: new Set(), runouts: true
  };

  function opts() {
    const o = {};
    PARAMS.forEach((k) => { const v = parseFloat($(k).value); if (isFinite(v)) o[k] = v; });
    return o;
  }
  const perSeries = () => ["COST-CA23109", "FatLim", "Chen2024", "Karolczuk2025-18Ni300"].includes(state.dataset);
  // options for one row: the series' own reference curves where the data set provides them
  function rowOpts(geo, o) {
    if (!perSeries() || !geo || !geo.nominal_curves) return o;
    const c = geo.nominal_curves;
    return Object.assign({}, o, { dsR: c.dsR, mS: c.mS, dtR: c.dtR, mT: c.mT }, geo.uts_MPa ? { rm: geo.uts_MPa } : {});
  }
  function setCurves(sys) {
    ["dsR", "mS", "dtR", "mT"].forEach((k) => { $(k).disabled = perSeries(); });
    if (perSeries()) {
      $("system-note").textContent = "Nominal stresses. Each specimen series uses its own reference curves (hover a series in the list to see them); the curve fields are not used.";
      return;
    }
    const nc = Object.values(state.geo).map((g) => g.nominal_curves).find((x) => x);
    const c = (sys === "nominal" && nc) ? nc : M.SYSTEM_CURVES[sys];
    ["dsR", "mS", "dtR", "mT"].forEach((k) => { $(k).value = c[k]; });
    $("system-note").textContent = (sys === "nominal" && nc) ? "Nominal stresses at the weld; " + nc.note + "." : SYSTEM_NOTE[sys];
  }
  function fmt(x, d) {
    if (x === undefined || x === null || !isFinite(x)) return "–";
    if (Math.abs(x) >= 1e5) return x.toExponential(2);
    return x.toFixed(d === undefined ? 0 : d);
  }

  // ------------------------------------------------------------------ data
  async function load() {
    const [mx, geo, cat] = await Promise.all(["data/mx.json", "data/mx_geometry.json", "data/mx_catalogue.json"]
      .map((u) => fetch(u).then((r) => r.json())));
    const L = mx.lookup, C = mx.cols;
    for (let i = 0; i < mx.n; i++) {
      const r = {};
      Object.keys(C).forEach((k) => { r[k] = L[k] ? L[k][C[k][i]] : C[k][i]; });
      state.all.push(r);
    }
    state.allGeo = geo;
    state.cat = cat;
    useDataset(state.dataset);
  }
  function useDataset(ds) {
    state.dataset = ds;
    state.rows = state.all.filter((r) => r.dataset === ds);
    const keys = new Set(state.rows.map((r) => r.specimen_type));
    state.geo = {};
    Object.keys(state.allGeo).filter((k) => keys.has(k)).forEach((k) => { state.geo[k] = state.allGeo[k]; });
    state.specs = new Set(Object.keys(state.geo));
    const nominalOnly = Object.values(state.geo).every((g) => !g.notch);
    Array.from($("system").options).forEach((o) => { o.disabled = nominalOnly && o.value !== "nominal"; });
    $("system").value = nominalOnly ? "nominal" : ($("system").value === "nominal" && state.prevSystem ? state.prevSystem : $("system").value);
    $("dataset-note").textContent = DATASET_NOTE[ds] || "";
    setCurves($("system").value);
    ["recommend", "bz-panel"].forEach((id) => { if ($(id)) $(id).style.display = perSeries() ? "none" : ""; });
    $("bh-panel").style.display = perSeries() ? "" : "none";
    if (perSeries() && state.view === "sn") { state.view = "life"; $("view").value = "life"; }
  }

  function selected() {
    return state.rows.map((r, i) => i).filter((i) => {
      const r = state.rows[i];
      return state.loads.has(r.load_case) && state.specs.has(r.specimen_type) && (state.runouts || !r.runout) &&
        (!perSeries() || !!(state.geo[r.specimen_type] || {}).nominal_curves);
    });
  }

  function compute() {
    const sys = $("system").value, o = opts();
    state.results = state.rows.map((r) => M.assessRow(r, state.geo[r.specimen_type], sys, rowOpts(state.geo[r.specimen_type], o)));
  }

  // ------------------------------------------------------------------ facets
  function facet(el, values, set, counts, onChange, colors) {
    el.innerHTML = "";
    values.forEach((v, i) => {
      const lab = document.createElement("label");
      const cb = document.createElement("input");
      cb.type = "checkbox"; cb.checked = set.has(v);
      cb.onchange = () => { cb.checked ? set.add(v) : set.delete(v); onChange(); };
      lab.appendChild(cb);
      if (colors) { const s = document.createElement("span"); s.className = "swatch"; s.style.background = colors[i]; lab.appendChild(s); }
      lab.appendChild(document.createTextNode(v));
      const c = document.createElement("span"); c.className = "c"; c.textContent = counts[v] || 0; lab.appendChild(c);
      el.appendChild(lab);
    });
  }
  function buildFacets() {
    const cl = {}, cs = {};
    state.rows.forEach((r) => { cl[r.load_case] = (cl[r.load_case] || 0) + 1; cs[r.specimen_type] = (cs[r.specimen_type] || 0) + 1; });
    facet($("f-load"), LOADS, state.loads, cl, refresh);
    const specs = Object.keys(state.geo);
    facet($("f-spec"), specs.map((s) => s), state.specs, cs, refresh, specs.map((s, i) => PALETTE[i % PALETTE.length]));
    // label each series with its citation
    Array.from($("f-spec").querySelectorAll("label")).forEach((lab, i) => {
      const g = state.geo[specs[i]], c = g.nominal_curves;
      lab.title = g.citation + ", " + g.joint + (perSeries() ? (c ? `. Reference: ΔσR ${c.dsR}/${c.mS}, ΔτR ${c.dtR}/${c.mT} at 2·10⁶ cycles; ${c.note}.` : ". No axial-only and torsion-only reference tests: not assessed.") : "");
      if (perSeries() && !c) lab.style.opacity = 0.5;
    });
  }

  function buildCriteria() {
    const el = $("criteria"); el.innerHTML = "";
    M.CRITERIA.forEach((c) => {
      const d = document.createElement("div"); d.className = "method";
      d.innerHTML = `<label><input type="radio" name="crit" value="${c.id}" ${c.id === state.crit ? "checked" : ""}> ${c.name}${c.id === "asme" && !perSeries() ? " <b>(recommended)</b>" : ""}</label>
        <div class="why">${c.group}: ${c.note}</div>`;
      d.querySelector("input").onchange = () => { state.crit = c.id; draw(); scheduleBayes(); scheduleHier(); };
      el.appendChild(d);
    });
  }

  // ------------------------------------------------------------------ plots
  function colorOf(spec) { const k = Object.keys(state.geo).indexOf(spec); return PALETTE[k % PALETTE.length]; }

  function draw() {
    const idx = selected(), crit = state.crit, o = Object.assign({}, M.DEFAULTS, opts());
    $("count").textContent = `${idx.length} tests selected (${idx.filter((i) => state.rows[i].runout).length} run-outs)`;
    const cdef = M.CRITERIA.find((c) => c.id === crit);
    const traces = [];
    const byKey = {};
    idx.forEach((i) => {
      const r = state.rows[i], res = state.results[i][crit];
      if (!res || !(res.eq > 0)) return;
      const key = r.specimen_type + "|" + r.load_case + "|" + (r.runout ? 1 : 0);
      (byKey[key] = byKey[key] || []).push(i);
    });
    const shown = new Set();
    const layout = {
      margin: { l: 70, r: 20, t: 30, b: 55 }, hovermode: "closest",
      legend: { font: { size: 11 } }, plot_bgcolor: "#fff", paper_bgcolor: "#fff"
    };
    let note = "";

    if (state.view === "hist") {
      const groups = { "primary only": [], "secondary only": [], proportional: [], "non-proportional": [] };
      idx.forEach((i) => {
        const r = state.rows[i], res = state.results[i][crit];
        if (r.runout || !res || !isFinite(res.p) || res.p <= 0) return;
        if ((crit === "normal" && r.load_case !== "primary only") || (crit === "shear" && r.load_case !== "secondary only")) return;
        groups[r.load_case].push(res.p);
      });
      const col = { "primary only": "#8fb3d9", "secondary only": "#b5cf9b", proportional: "#f4a3a8", "non-proportional": "#8b1a2b" };
      Object.keys(groups).forEach((g) => {
        if (!groups[g].length) return;
        const s = M.summarise(groups[g]);
        traces.push({ type: "histogram", x: groups[g], name: `${g}: ${s.median.toFixed(2)} ± ${s.sd.toFixed(2)} (n=${s.n})`,
          xbins: { start: 0, end: 6, size: 0.1 }, opacity: 0.65, marker: { color: col[g] } });
      });
      Object.assign(layout, {
        barmode: "overlay",
        xaxis: { title: "Prediction ratio p = (N_exp / N_pred)^(1/m)", range: [0, 4] },
        yaxis: { title: "Specimens" },
        shapes: [{ type: "line", x0: 1, x1: 1, yref: "paper", y0: 0, y1: 1, line: { color: "#000", dash: "dash" } }]
      });
      note = `${cdef.name}: legend shows median ± standard deviation of p for failures. Run-outs are left out.`;
    } else {
      Object.keys(byKey).sort().forEach((key) => {
        const [spec, lc, ro] = key.split("|");
        const ids = byKey[key];
        const showLeg = !shown.has(spec); shown.add(spec);
        const x = [], y = [], text = [];
        ids.forEach((i) => {
          const r = state.rows[i], res = state.results[i][crit];
          if (state.view === "sn") { x.push(r.N); y.push(res.eq); }
          else { x.push(res.Npred); y.push(r.N); }
          text.push(`${r.specimen_type} #${r.test_id}<br>${r.load_case}${r.phase_deg ? ", δ = " + r.phase_deg + "°" : ""}` +
            `<br>Δσ_nom ${fmt(r.d1_nom_MPa)} MPa, Δτ_nom ${fmt(r.d2_nom_MPa)} MPa<br>R ${fmt(r.R1, 1)} / ${fmt(r.R2, 1)}` +
            `<br>N_exp ${fmt(r.N)}${r.runout ? " (run-out)" : ""}<br>Δσ_eq ${fmt(res.eq)} MPa, N_pred ${fmt(res.Npred)}<br>p = ${fmt(res.p, 2)}`);
        });
        const filled = SYMBOL[lc];
        traces.push({
          type: "scattergl", mode: "markers", x, y, text, hoverinfo: "text",
          name: spec, legendgroup: spec, showlegend: showLeg,
          marker: {
            color: colorOf(spec), size: 8, symbol: ro === "1" ? filled + "-open" : filled,
            line: { width: lc === "non-proportional" ? 1.2 : 0.5, color: lc === "non-proportional" ? "#000" : "#fff" }
          }
        });
      });
      if (state.view === "sn" && perSeries()) {
        Object.assign(layout, {
          xaxis: { type: "log", title: "Cycles to failure N", exponentformat: "power" },
          yaxis: { type: "log", title: `Equivalent stress range Δσ_eq (MPa), ${cdef.name}` }
        });
        note = "Each series has its own reference curve, so no common design line is drawn; use the life or histogram view to compare criteria.";
      } else if (state.view === "sn") {
        const Ns = [1e3, 1e8];
        traces.push({ type: "scatter", mode: "lines", x: Ns, y: Ns.map((n) => M.sFromCurve(n, o.dsR, o.mS)),
          name: `FAT${o.dsR}/${o.mS}`, line: { color: "#000", width: 2 } });
        Object.assign(layout, {
          xaxis: { type: "log", title: "Cycles to failure N", exponentformat: "power" },
          yaxis: { type: "log", title: `Equivalent stress range Δσ_eq (MPa), ${cdef.name}`,
            tickvals: [10, 20, 50, 100, 200, 500, 1000, 2000, 5000], ticktext: ["10", "20", "50", "100", "200", "500", "1000", "2000", "5000"] }
        });
        note = `Markers: ■ normal stress only, ▲ shear only, ● proportional, ◆ non-proportional; open markers are run-outs. ` +
          `Δσ_eq is the normal stress range that gives the predicted life on the FAT${o.dsR}/${o.mS} curve.`;
      } else {
        const Ns = [1e2, 1e9];
        traces.push({ type: "scatter", mode: "lines", x: Ns, y: Ns, name: "N_exp = N_pred", line: { color: "#000", width: 1.5 } });
        traces.push({ type: "scatter", mode: "lines", x: Ns, y: Ns.map((n) => n * 10), name: "factor 10", line: { color: "#888", dash: "dash", width: 1 } });
        traces.push({ type: "scatter", mode: "lines", x: Ns, y: Ns.map((n) => n / 10), showlegend: false, line: { color: "#888", dash: "dash", width: 1 } });
        Object.assign(layout, {
          xaxis: { type: "log", title: `Predicted life N_pred, ${cdef.name}`, range: [3, 8.5], exponentformat: "power" },
          yaxis: { type: "log", title: "Experimental life N_exp", range: [3, 8.5], exponentformat: "power" }
        });
        note = "Points above the 1:1 line lived longer than predicted (conservative).";
      }
    }
    Plotly.react("plot", traces, layout, { responsive: true, displaylogo: false });
    $("plot-note").textContent = note;
    table(idx);
  }

  // ------------------------------------------------------------------ table
  function statsFor(idx, crit) {
    const g = { u: [], p: [], np: [] };
    idx.forEach((i) => {
      const r = state.rows[i], res = state.results[i][crit];
      if (r.runout || !res || !isFinite(res.p) || res.p <= 0) return;
      const ref = crit === "normal" || crit === "shear";
      if (r.load_case === "proportional") { if (!ref) g.p.push(res.p); }
      else if (r.load_case === "non-proportional") { if (!ref) g.np.push(res.p); }
      else if ((crit === "normal" && r.load_case === "primary only") || (crit === "shear" && r.load_case === "secondary only") ||
        (crit !== "normal" && crit !== "shear")) g.u.push(res.p);
    });
    return { u: M.summarise(g.u), p: M.summarise(g.p), np: M.summarise(g.np) };
  }
  function cell(s) {
    if (!s || !s.n) return `<td class="num">–</td><td class="num">–</td><td class="num">–</td>`;
    return `<td class="num">${s.n}</td><td class="num">${s.median.toFixed(2)} ± ${s.sd.toFixed(2)}</td>` +
      `<td class="num">${(100 * s.pncLogn).toFixed(1)} % <span class="note">(${(100 * s.pncEmp).toFixed(0)} %)</span></td>`;
  }
  let lastTable = [];
  function table(idx) {
    const sys = $("system").value;
    let h = `<tr><th rowspan="2">Criterion</th><th colspan="3">Uniaxial reference tests</th><th colspan="3">Proportional</th>
      <th colspan="3">Non-proportional</th><th rowspan="2">Pedersen 2016<br>P<sub>NC</sub> P / NP</th></tr>
      <tr>${"<th>n</th><th>median p ± sd</th><th>P<sub>NC</sub></th>".repeat(3)}</tr>`;
    lastTable = [];
    M.CRITERIA.forEach((c) => {
      const s = statsFor(idx, c.id), ped = PEDERSEN[c.id];
      const pedTxt = (sys !== "notch" || !ped) ? "" : ped.u !== undefined ? `${ped.u} % (uniaxial)` : `${ped.p} % / ${ped.np} %`;
      h += `<tr${c.id === state.crit ? ' style="background:#fdf2f3"' : ""}><td>${c.name}</td>${cell(s.u)}${cell(s.p)}${cell(s.np)}<td>${pedTxt}</td></tr>`;
      lastTable.push({ criterion: c.name, system: sys, u: s.u, p: s.p, np: s.np });
    });
    $("results").innerHTML = h;
    npBreak(idx);
  }

  // non-proportional tests by phase angle and frequency ratio
  function npKey(r) {
    if (r.load_case === "proportional") return "proportional";
    if (r.load_case !== "non-proportional") return null;
    if (r.freq_ratio && Math.abs(r.freq_ratio - 1) > 1e-6) return "frequency shift";
    return `δ = ${Math.round(r.phase_deg || 0)}°`;
  }
  function npBreak(idx) {
    const keys = [];
    idx.forEach((i) => { const k = npKey(state.rows[i]); if (k && !keys.includes(k)) keys.push(k); });
    const order = (k) => k === "proportional" ? -1 : k === "frequency shift" ? 999 : parseFloat(k.slice(4));
    keys.sort((a, b) => order(a) - order(b));
    const crits = [state.crit, "iiw", "dnv", "asme", "fkm", "iiwq", "asmef", "knp", "mwcm", "findley"]
      .filter((c, i, a) => a.indexOf(c) === i);
    let h = `<tr><th>Criterion</th>${keys.map((k) => `<th>${k}</th>`).join("")}</tr>`;
    crits.forEach((c) => {
      const cdef = M.CRITERIA.find((x) => x.id === c);
      h += `<tr${c === state.crit ? ' style="background:#fdf2f3"' : ""}><td>${cdef.name}</td>`;
      keys.forEach((k) => {
        const ps = idx.filter((i) => !state.rows[i].runout && npKey(state.rows[i]) === k)
          .map((i) => state.results[i][c]).filter((x) => x && isFinite(x.p) && x.p > 0).map((x) => x.p);
        const s = M.summarise(ps);
        h += ps.length ? `<td class="num">${s.median.toFixed(2)} <span class="note">(${s.n})</span></td>` : `<td class="num note">not evaluated</td>`;
      });
      h += "</tr>";
    });
    $("np-break").innerHTML = h;
  }

  // ------------------------------------------------------------------ Bayesian S-N of the equivalent stress
  // (no yield strength correction: alpha is zero for all criteria and selections of the welded data)
  // tests whose peak nominal stress stays below yield (von Mises of the nominal maxima); the notch or
  // hot-spot equivalent stress itself is elastic and may exceed fy, so it is not used for this screen
  function nominalBelowYield(r) {
    const s = (r.d1_nom_MPa || 0) / (1 - (isFinite(r.R1) ? r.R1 : -1));
    const t = (r.d2_nom_MPa || 0) / (1 - (isFinite(r.R2) ? r.R2 : -1));
    return Math.sqrt(s * s + 3 * t * t) <= r.fy_MPa;
  }
  function bayesPoints(crit) {
    return selected().filter((i) => !state.rows[i].runout && state.rows[i].fy_MPa > 0 && nominalBelowYield(state.rows[i]))
      .map((i) => ({ r: state.rows[i], res: state.results[i][crit] }))
      .filter((x) => x.res && x.res.eq > 0 && isFinite(x.res.eq))
      .map((x) => ({ Sa: x.res.eq / 2, N: x.r.N, R: -1, fy: x.r.fy_MPa, runout: 0 }));
  }
  let bzTimer = null;
  function scheduleBayes() {
    if (perSeries()) { clearTimeout(bzTimer); $("bz-busy").textContent = ""; state.rec = null; return; } clearTimeout(bzTimer); $("bz-busy").textContent = "Sampling…"; bzTimer = setTimeout(bayesFit, 500); }
  function bayesFit() {
    const F = window.FatMethods, crit = state.crit, cdef = M.CRITERIA.find((c) => c.id === crit);
    const pts = bayesPoints(crit);
    $("bz-busy").textContent = "Sampling…";
    setTimeout(() => {
      const fit = (p) => F.amFramework(p, { iters: 6000, alpha: 0, maxSaFy: null });
      const a = fit(pts);
      // the recommended pipeline always uses the ASME equivalent stress
      state.rec = crit === "asme" ? a : fit(bayesPoints("asme"));
      calc();
      $("bz-busy").textContent = "";
      if (!a.ok) { $("bz-res").innerHTML = `<tr><td>${a.reason}</td></tr>`; Plotly.purge("bz-plot"); return; }
      const k = 2;   // plot ranges
      const line = (c, name, dash, col, w) => ({ type: "scatter", mode: "lines", x: c.N, y: c.S.map((v) => v * k), name,
        line: { color: col, dash, width: w } });
      const tr = [
        { type: "scattergl", mode: "markers", x: a.corrected.map((p) => p.N), y: a.corrected.map((p) => p.Sc * k),
          name: "equivalent stress", marker: { color: "#8b1a2b", size: 6, opacity: 0.7 } },
        line(a.curves.mean, "posterior median", "solid", "#8b1a2b", 3),
        line(a.curves.elo, "epistemic 95 %", "dot", "#8b1a2b", 1.5), Object.assign(line(a.curves.ehi, "", "dot", "#8b1a2b", 1.5), { showlegend: false }),
        line(a.curves.plo, "predictive 95 %", "dash", "#8b1a2b", 1.5), Object.assign(line(a.curves.phi, "", "dash", "#8b1a2b", 1.5), { showlegend: false })
      ];
      Plotly.react("bz-plot", tr, {
        margin: { l: 70, r: 20, t: 20, b: 55 }, legend: { font: { size: 11 } },
        xaxis: { type: "log", title: "Cycles to failure N", exponentformat: "power" },
        yaxis: { type: "log", title: `Equivalent stress range (MPa), ${cdef.name}` }
      }, { responsive: true, displaylogo: false });
      const row = (label, r) => r && r.ok ? `<tr><td>${label}</td><td class="num">${r.nUsed}</td>` +
        `<td class="num">${(2 * r.S2e6).toFixed(0)}</td><td class="num">${(2 * r.S2e6k).toFixed(0)}</td><td class="num">× ${r.band2e6.toFixed(2)}</td>` +
        `<td class="num">${(100 * r.coverage).toFixed(0)} %</td></tr>` : "";
      $("bz-res").innerHTML = `<tr><th>Model</th><th>n</th><th>Δσ<sub>eq</sub> at 2·10⁶, median (MPa)</th>` +
        `<th>characteristic, 95 %/75 % (MPa)</th><th>95 % predictive band at 2·10⁶</th><th>points inside band</th></tr>` +
        row("Bayesian, " + cdef.name, a);
    }, 20);
  }

  // ------------------------------------------------------------------ calculator
  const PLAIN = { citation: "", joint: "plain (local = nominal)", primary: "normal", secondary: "shear",
    notch: { primary: [1, 0, 0, 0, 0, 0], secondary: [0, 0, 0, 1, 0, 0] }, hotspot: { primary: 1, secondary: 1 }, km: 1 };
  function buildCalc() {
    const sel = $("c-geo");
    sel.innerHTML = `<option value="">Plain: nominal = local stress</option>` +
      Object.keys(state.geo).map((k) => `<option value="${k}">${k} (${state.geo[k].joint})</option>`).join("");
    ["c-geo", "c-d1", "c-r1", "c-d2", "c-r2", "c-ph"].forEach((id) => { $(id).oninput = calc; });
  }
  function calc() {
    const key = $("c-geo").value, geo = key ? state.geo[key] : PLAIN;
    const sys = key ? $("system").value : "notch";
    if (window.FatSketch) {
      const t = FatSketch.typeOfJoint(geo.joint);
      $("c-sketch").innerHTML = t ? FatSketch.figure(t, { primary: geo.primary, secondary: geo.secondary },
        `${key}: ${geo.joint}, ${geo.primary} + ${geo.secondary}${geo.dimensions ? ", " + geo.dimensions : ""} (sketch, not to scale)`) : "";
    }
    const ph = parseFloat($("c-ph").value) || 0;
    const row = {
      d1_nom_MPa: parseFloat($("c-d1").value) || 0, d2_nom_MPa: parseFloat($("c-d2").value) || 0,
      R1: parseFloat($("c-r1").value), R2: parseFloat($("c-r2").value), phase_deg: ph,
      load_case: Math.abs(Math.sin(ph * Math.PI / 180)) > 1e-6 ? "non-proportional" : "proportional",
      secondary_load: geo.secondary, N: 2e6
    };
    const res = M.assessRow(row, geo, sys, rowOpts(key ? geo : null, opts()));
    const o = Object.assign({}, M.DEFAULTS, rowOpts(key ? geo : null, opts()));
    let h = "<tr><th>Criterion</th><th>Δσ_eq (MPa)</th><th>Predicted life N</th><th>Utilisation at 2·10⁶ (Δσ_eq/ΔσR)</th></tr>";
    M.CRITERIA.forEach((c) => {
      const r = res[c.id];
      if (!r) { h += `<tr><td>${c.name}</td><td colspan="3" class="note">not applicable to this loading</td></tr>`; return; }
      h += `<tr><td>${c.name}</td><td class="num">${fmt(r.eq, 1)}</td><td class="num">${fmt(r.Npred)}</td>` +
        `<td class="num">${fmt(r.eq / o.dsR, 2)}</td></tr>`;
    });
    // recommended pipeline: ASME equivalent stress on the Bayesian curve fitted to the selected tests
    const rec = perSeries() ? null : state.rec, ra = res.asme;
    let recTxt = "";
    if (rec && rec.ok && ra && ra.eq > 0) {
      const Sa = ra.eq / 2;
      const life = (c) => {          // first crossing of the curve (stress amplitudes, decreasing in N)
        for (let i = 0; i < c.N.length - 1; i++) {
          const s0 = c.S[i], s1 = c.S[i + 1];
          if ((s0 - Sa) * (s1 - Sa) <= 0 && s0 !== s1) {
            const t = Math.log(Sa / s0) / Math.log(s1 / s0);
            return Math.pow(10, Math.log10(c.N[i]) + t * (Math.log10(c.N[i + 1]) - Math.log10(c.N[i])));
          }
        }
        return null;
      };
      const nMed = life(rec.curves.mean), nLow = life(rec.curves.plo);
      const lo = rec.curves.mean.N[0], hi = rec.curves.mean.N[rec.curves.mean.N.length - 1];
      h = `<tr style="background:#fdf2f3"><td><b>Recommended: ASME + Bayesian curve</b></td>` +
        `<td class="num">${fmt(ra.eq, 1)}</td><td class="num">${nMed ? fmt(nMed) : "outside fitted range"}` +
        `${nLow ? ` <span class="note">(lower 2.5 %: ${fmt(nLow)})</span>` : ""}</td>` +
        `<td class="num">${fmt(ra.eq / (2 * rec.S2e6), 2)} <span class="note">of the Bayesian median</span></td></tr>` + h;
      recTxt = ` Recommended row: Bayesian curve fitted to the ${rec.nUsed} selected tests of the data set in the current stress system, valid between ${fmt(lo)} and ${fmt(hi)} cycles; the geometry and stress system of the load case should match those tests.`;
    } else if (ra && ra.eq > 0) {
      recTxt = " The recommended row appears once the Bayesian curve has been fitted.";
    }
    $("c-res").innerHTML = h;
    $("c-note").textContent = key
      ? `${key}: ${geo.citation}, ${geo.joint}. Stresses in the ${sys} system${geo.km > 1 ? ", km = " + geo.km : ""}.`
      : "Plain case: Δσ is σx across the weld and Δτ is τxy along it, both used directly as local stresses.";
    $("c-note").textContent += recTxt;
  }

  // ------------------------------------------------------------------ catalogue
  function catalogue() {
    const q = $("cat-q").value.trim().toLowerCase(), miss = $("cat-missing").checked;
    const rows = state.cat.filter((r) => (!miss || !r.in_fatlas) &&
      (!q || Object.values(r).join(" ").toLowerCase().includes(q)));
    $("cat-count").textContent = `${rows.length} of ${state.cat.length} series`;
    const lt = (a, b) => [a, b].filter((x) => x !== "" && x !== undefined).join(" R=");
    let h = "<tr><th>In FATLAS</th><th>Author</th><th>Year</th><th>Specimen</th><th>Condition</th><th>Load 1</th><th>Load 2</th><th>Phase</th><th>Ratio</th><th>Material</th></tr>";
    rows.forEach((r) => {
      h += `<tr><td>${r.in_fatlas ? "✓" : ""}</td><td title="${(r.title || "").replace(/"/g, "&quot;")}">${r.author}</td><td>${r.year}</td>` +
        `<td>${r.specimen}</td><td>${r.condition}</td><td>${lt(r.load_1, r.R_1)}</td><td>${lt(r.load_2, r.R_2)}</td>` +
        `<td>${r.phase}</td><td>${r.load_ratio}</td><td>${r.material}</td></tr>`;
    });
    $("cat").innerHTML = h;
  }

  // ------------------------------------------------------------------ downloads
  function download(name, text) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = name; a.click();
  }
  function csvVal(v) { const s = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
  async function dlData() {
    // each row carries its publication and the licence of its data set
    if (!state.meta) {
      try {
        const [src, ds] = await Promise.all(["data/sources.json", "data/datasets.json"].map((u) => fetch(u).then((r) => r.json())));
        state.meta = { src: Object.fromEntries(src.map((x) => [x.source_id, x])), ds };
      } catch (e) { state.meta = { src: {}, ds: {} }; }
    }
    const cite = (r) => { const x = state.meta.src[r.source_id] || {}, d = state.meta.ds[r.dataset] || {}; return [x.citation || "", x.doi || "", d.licence || ""]; };
    const idx = selected(), cols = Object.keys(state.rows[0]);
    const head = cols.concat("citation", "doi", "dataset_licence", ...M.CRITERIA.map((c) => [`${c.id}_eq_MPa`, `${c.id}_Npred`, `${c.id}_p`]));
    const lines = [head.join(",")];
    idx.forEach((i) => {
      const r = state.rows[i], res = state.results[i];
      lines.push(cols.map((c) => csvVal(r[c])).concat(cite(r).map(csvVal), ...M.CRITERIA.map((c) => {
        const x = res[c.id]; return x ? [x.eq, x.Npred, x.p].map((v) => isFinite(v) ? +v.toPrecision(5) : "") : ["", "", ""];
      })).join(","));
    });
    lines.push(`# stress system: ${$("system").value}; parameters: ${JSON.stringify(opts())}`);
    download("fatlas_multiaxial.csv", lines.join("\n"));
  }
  function dlRes() {
    const lines = ["criterion,system,group,n,median_p,sd_p,PNC_lognormal,PNC_observed"];
    lastTable.forEach((t) => ["u", "p", "np"].forEach((g) => {
      const s = t[g]; if (!s.n) return;
      lines.push([t.criterion, t.system, { u: "uniaxial", p: "proportional", np: "non-proportional" }[g], s.n,
        s.median.toFixed(3), s.sd.toFixed(3), s.pncLogn.toFixed(4), s.pncEmp.toFixed(4)].join(","));
    }));
    download("fatlas_multiaxial_criteria.csv", lines.join("\n"));
  }


  // ------------------------------------------------------------------ hierarchical error model (per-series data sets)
  let bhTimer = null, bhLast = [];
  function scheduleHier() {
    clearTimeout(bhTimer);
    if (!perSeries()) return;
    $("bh-busy").textContent = "Sampling…";
    bhTimer = setTimeout(hierFit, 300);
  }
  function hierFit() {
    const idx = selected().filter((i) => ["proportional", "non-proportional"].includes(state.rows[i].load_case));
    const q = (x) => x ? `${x.med.toFixed(2)} <span class="note">[${x.lo.toFixed(2)}, ${x.hi.toFixed(2)}]</span>` : "–";
    const pc = (x) => x === null || x === undefined ? "–" : (100 * x).toFixed(0) + " %";
    bhLast = [];
    M.CRITERIA.forEach((c) => {
      const obs = [];
      idx.forEach((i) => {
        const x = state.results[i][c.id], r = state.rows[i];
        if (x && isFinite(x.p) && x.p > 0) obs.push({ y: Math.log(x.p), g: r.specimen_type, np: r.load_case === "non-proportional", cens: !!r.runout });
      });
      const h = obs.length >= 5 ? M.hierError(obs) : null;
      if (h) bhLast.push({ c, h });
    });
    let t = `<tr><th>Criterion</th><th>tests (series)</th><th>p, proportional</th><th>p, non-proportional</th><th>NP / P, exp(β)</th>
      <th>τ between series</th><th>σ within series</th><th>P<sub>NC</sub> new series P / NP</th></tr>`;
    bhLast.forEach(({ c, h }) => {
      t += `<tr${c.id === state.crit ? ' style="background:#fdf2f3"' : ""}><td>${c.name}</td><td class="num">${h.n} (${h.J})</td>
        <td class="num">${q(h.pP)}</td><td class="num">${q(h.pNP)}</td><td class="num">${q(h.ratio)}</td>
        <td class="num">${h.tau.med.toFixed(2)}</td><td class="num">${h.sigma.med.toFixed(2)}</td>
        <td class="num">${pc(h.pncP)} / ${pc(h.pncNP)}</td></tr>`;
    });
    $("bh-res").innerHTML = t;
    // summary: smallest total scatter among criteria whose phase effect is credibly near 1
    const cand = bhLast.filter(({ c }) => !["normal", "shear"].includes(c.id));
    const best = cand.slice().sort((a, b) => a.h.total.med - b.h.total.med)[0];
    const phaseOk = cand.filter(({ h }) => h.ratio && h.ratio.lo <= 1 && h.ratio.hi >= 1).map(({ c }) => c.name);
    $("bh-summary").innerHTML = best ? `Smallest total scatter √(τ² + σ²) of ln p: <b>${best.c.name}</b> (${best.h.total.med.toFixed(2)}, median p ${best.h.pP ? best.h.pP.med.toFixed(2) : "–"} proportional, ${best.h.pNP ? best.h.pNP.med.toFixed(2) : "–"} non-proportional). ` +
      (phaseOk.length ? `No credible change between proportional and non-proportional tests (95 % interval of exp(β) includes 1): ${phaseOk.join(", ")}.` : "Every criterion shows a credible change between proportional and non-proportional tests.") : "Too few multiaxial tests in the selection.";
    $("bh-busy").textContent = "";
  }
  function dlHier() {
    const f = (x) => x ? [x.med, x.lo, x.hi].map((v) => v.toFixed(4)).join(",") : ",,";
    const lines = ["criterion,dataset,n_tests,n_series,n_censored,p_P_med,p_P_lo,p_P_hi,p_NP_med,p_NP_lo,p_NP_hi,ratio_med,ratio_lo,ratio_hi,tau_med,sigma_med,pnc_new_P,pnc_new_NP"];
    bhLast.forEach(({ c, h }) => lines.push([c.name, state.dataset, h.n, h.J, h.nCens, f(h.pP), f(h.pNP), f(h.ratio),
      h.tau.med.toFixed(4), h.sigma.med.toFixed(4), h.pncP === null ? "" : h.pncP.toFixed(4), h.pncNP === null ? "" : h.pncNP.toFixed(4)].join(",")));
    download("fatlas_multiaxial_bayes_errors.csv", lines.join("\n"));
  }

  // ------------------------------------------------------------------ wiring
  let timer = null;
  function refresh() { draw(); scheduleBayes(); scheduleHier(); }
  function recompute() {
    $("busy").textContent = "Calculating…";
    clearTimeout(timer);
    timer = setTimeout(() => { compute(); draw(); calc(); $("busy").textContent = ""; scheduleBayes(); scheduleHier(); }, 30);
  }

  async function init() {
    PARAMS.slice(4).forEach((k) => { $(k).value = M.DEFAULTS[k]; });
    await load();
    buildFacets(); buildCriteria(); buildCalc();
    $("system").onchange = () => { state.prevSystem = $("system").value; setCurves($("system").value); recompute(); };
    $("dataset").onchange = () => { useDataset($("dataset").value); buildFacets(); buildCriteria(); buildCalc(); recompute(); };
    $("bz-run").onclick = bayesFit;
    PARAMS.forEach((k) => { $(k).oninput = recompute; });
    $("view").onchange = () => { state.view = $("view").value; draw(); };
    $("show-runouts").onchange = () => { state.runouts = $("show-runouts").checked; draw(); };
    $("spec-all").onclick = () => { state.specs = new Set(Object.keys(state.geo)); buildFacets(); refresh(); };
    $("spec-none").onclick = () => { state.specs = new Set(); buildFacets(); refresh(); };
    $("dl-data").onclick = dlData; $("bh-dl").onclick = dlHier; $("dl-res").onclick = dlRes;
    $("cat-q").oninput = catalogue; $("cat-missing").onchange = catalogue;
    catalogue();
    recompute();
  }
  init().catch((e) => { $("count").textContent = "Could not load the multiaxial data: " + e.message; console.error(e); });
})();
