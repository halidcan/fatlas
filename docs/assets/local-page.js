/* FATLAS local stress page: inputs, FE runs in a Web Worker, results. */
(function () {
  "use strict";
  const L = window.FatLocal, sketch = window.FatLocalSketch, D = L.DETAILS;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const PLOT_CFG = { responsive: true, displaylogo: false, toImageButtonOptions: { format: "png", filename: "fatlas-local-stress", scale: 2 } };
  const GRID = "#eceff3", TICKS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];

  // ------------------------------------------------------------------- state
  const st = { mat: "steel", detail: "trans", load: "axial", cond: "aw", dS: 100, R: 0.1, fy: 355, mesh: true, tests: { on: true, ...L.TEST_FILTER },
    geo: Object.fromEntries(Object.entries(D).map(([k, d]) => [k, { ...d.defaults }])) };
  const cache = new Map();                          // FE results of this session, by FE input
  let worker = null, task = null, job = null, jobs = 0, timer = 0, problem = null, version = "", TESTS = null, ROOT_TESTS = null;

  const current = () => L.feInput(st.detail, st.load, st.geo[st.detail]);
  const keyOf = fe => JSON.stringify(fe);
  const num = v => v === "" ? NaN : Number(v);

  // ------------------------------------------------------------------ inputs
  function buildInputs() {
    const d = D[st.detail], g = st.geo[st.detail];
    $("#ls-detail").value = st.detail; $("#ls-mat").value = st.mat;
    $("#ls-load-row").style.display = d.loads.length > 1 ? "" : "none";
    $("#ls-load").value = st.load;
    $("#ls-fields").innerHTML = d.fields.map(k => `<label class="va-row"><span>${L.fieldName(st.detail, k)} [${L.FIELDS[k].unit}]</span>` +
      `<input type="number" step="any" min="0" inputmode="decimal" data-k="${k}" value="${Number.isFinite(g[k]) ? g[k] : ""}"></label>`).join("");
    $("#ls-leg").style.display = d.fields.includes("lh") ? "" : "none";
    $("#ls-angle").textContent = st.detail === "butt" ? "IIW recommends a flank angle of 30° for butt welds when the profile is unknown."
      : "IIW recommends a flank angle of 45° for fillet welds when the profile is unknown.";
    $("#ls-root-hint").style.display = d.kind ? "" : "none";
    $("#ls-root-hint").textContent = d.kind === "butt" ? "A root face above zero adds a notch of 1 mm radius at both ends of the gap."
      : "A fillet weld without penetration has 2a = " + (d.kind === "across" ? "t" : "s") + ". The root gets a keyhole notch of 1 mm radius.";
    $("#ls-long").style.display = d.model === "3d" ? "" : "none";
    drawSketch(); showMaterial(); study.inputs();
    $("#ls-fields").querySelectorAll("input").forEach(e => {
      e.addEventListener("input", () => { g[e.dataset.k] = num(e.value); problem = null; if (e.dataset.k === "gap") { drawSketch(); mark("gap"); } update(); });
      e.addEventListener("focus", () => mark(e.dataset.k));
      e.addEventListener("blur", () => mark(null));
    });
    for (const [id, k] of [["#ls-cond", "cond"], ["#ls-dS", "dS"], ["#ls-R", "R"], ["#ls-fy", "fy"]]) $(id).value = Number.isNaN(st[k]) ? "" : st[k];
  }
  /** IIW gives HFMI classes and yield strength bands for steel only. */
  function showMaterial() {
    const al = st.mat === "al";
    if (al && st.cond === "hfmi") st.cond = "aw";
    $("#ls-cond").value = st.cond;
    $('#ls-cond option[value="hfmi"]').disabled = al;
    $("#ls-fy-row").style.display = $("#ls-tests-fy-row").style.display = al ? "none" : "";
    $("#ls-al-hint").style.display = al ? "" : "none";
  }
  const drawSketch = () => { $("#ls-sketch").innerHTML = sketch(st.detail, st.load, st.geo[st.detail].gap > 0); };
  const mark = k => document.querySelectorAll("#ls-sketch .ls-dim").forEach(e => e.classList.toggle("on", e.dataset.k === k));

  function showProblems(list) {
    const fields = new Set(list.map(p => p.field));
    document.querySelectorAll("#side-local input").forEach(e => {
      const bad = fields.has(e.dataset.k || e.id.replace("ls-", ""));
      if (bad) { e.setAttribute("aria-invalid", "true"); e.setAttribute("aria-describedby", "ls-error"); }
      else { e.removeAttribute("aria-invalid"); e.removeAttribute("aria-describedby"); }
    });
    const html = list.map(p => `<p>${p.text}</p>`).join("");
    if ($("#ls-error").innerHTML !== html) $("#ls-error").innerHTML = html;
  }

  // ----------------------------------------------------------------- FE runs
  function newWorker() {
    worker = new Worker("assets/local-worker.js?v=e24", { type: "module" });
    worker.onmessage = ({ data: m }) => {
      if (!task || m.id !== task.id) return;
      if (m.state === "loading" || m.state === "solving") { task.onState(m.state); return; }
      const q = task; task = null;
      if (m.state !== "done") { q.reject({ type: m.type, message: m.message }); return; }
      cache.set(q.key, { ...m.result, versions: m.versions, wall: (performance.now() - q.t0) / 1000 });
      q.resolve(cache.get(q.key));
    };
    worker.onerror = e => {
      e.preventDefault && e.preventDefault();
      const q = task; dropWorker();
      if (q) q.reject({ type: "WorkerError" });
    };
  }
  function dropWorker() { if (worker) worker.terminate(); worker = null; task = null; }
  /** Runs one FE model, or returns it from the results of this session. One model at a time. */
  function solve(fe, onState) {
    const key = keyOf(fe);
    if (cache.has(key)) return Promise.resolve(cache.get(key));
    if (!worker) newWorker();
    return new Promise((resolve, reject) => {
      task = { id: ++jobs, key, t0: performance.now(), onState, resolve, reject };
      worker.postMessage({ id: task.id, ...fe });
    });
  }
  const errorText = e => e.type === "LoadError" ? "The Python runtime could not be loaded. Check the connection and press Calculate again."
    : e.type === "WorkerError" ? "The calculation could not be started in this browser, or it ran out of memory. Try again, or use a current version of Chrome, Edge, Firefox or Safari."
    : L.readableError(e.type, e.message);
  function calculate() {
    if (job || study.running()) return;
    const list = L.checkGeometry(st.detail, st.geo[st.detail]);
    if (list.length) { update(); $("#ls-fields").querySelector(`[data-k="${list[0].field}"]`)?.focus(); return; }
    const fe = current(), key = keyOf(fe);
    problem = null;
    if (cache.has(key)) { status("Already calculated in this session."); update(); return; }
    const j = job = { key, t0: performance.now(), state: "loading" };
    solve(fe, s => { j.state = s; tick(); }).then(r => { if (job !== j) return; stop(); status(`Done in ${r.wall.toFixed(1)} s.`); update(); },
      e => { if (job !== j) return; stop(); problem = { key, text: errorText(e) }; status(""); update(); });
    timer = setInterval(tick, 200); tick(); update();
  }
  function stop() { clearInterval(timer); job = null; $("#ls-time").textContent = ""; }
  function cancel() {
    if (!job) return;
    dropWorker(); stop(); status("Cancelled.");
    newWorker();                                    // a fresh worker; Python loads again at the next run
    update(); $("#ls-run").focus();
  }
  const status = t => { if ($("#ls-status").textContent !== t) $("#ls-status").textContent = t; };
  function tick() {
    if (!job) return;
    status(job.state === "loading" ? "Loading Python and the FE code" : "Meshing and solving");
    $("#ls-time").textContent = ` ${((performance.now() - job.t0) / 1000).toFixed(0)} s`;
  }

  // ----------------------------------------------------------------- results
  function assessNow() {
    const r = cache.get(keyOf(current()));
    if (!r || L.checkGeometry(st.detail, st.geo[st.detail]).length || L.checkLoading(st).length) return null;
    return { fe: r, a: L.assess({ ...st, t: st.geo[st.detail].t, Khs: r.Khs, Kn: r.Kn, Kroot: r.root ? r.root.Kn : null, geo: st.geo[st.detail] }) };
  }
  function update() {
    const list = [...L.checkGeometry(st.detail, st.geo[st.detail]), ...L.checkLoading(st)], key = keyOf(current());
    if (problem && problem.key === key) list.push({ field: "", text: esc(problem.text) });
    showProblems(list);
    $("#ls-run").disabled = !!job || study.running(); $("#ls-cancel").hidden = !job;
    const res = assessNow();
    study.show(); $("#ls-report").disabled = !res;
    $("#ls-empty").style.display = res ? "none" : "";
    $("#ls-results").style.display = res ? "" : "none";
    if (!res) {
      $("#ls-empty").textContent = job && job.key === key ? "The model is being calculated. The results will appear here."
        : list.length ? "Correct the inputs marked in the input panel."
        : cache.size ? "The geometry has changed. Press Calculate to run the model for these dimensions."
        : "Enter the dimensions and press Calculate. The finite element model runs in your browser, and no data leaves it. The first run loads about 30 MB.";
      return;
    }
    show(res);
  }

  function show({ fe, a }) {
    const kpi = (v, l) => `<div class="va-kpi"><b>${v}</b><span>${l}</span></div>`;
    $("#ls-kpis").innerHTML =
      kpi(a.Khs.toFixed(2), "K<sub>hs</sub> [–], hot spot stress / nominal stress") +
      kpi(a.Kn.toFixed(2), "K<sub>n</sub> [–], notch stress / nominal stress") +
      kpi(`${L.sig(a.dHs)} MPa`, "hot spot stress range Δσ<sub>hs</sub>") +
      kpi(`${L.sig(a.dNotch)} MPa`, `notch stress range Δσ<sub>n</sub>${a.raised ? " (1.6 Δσ<sub>hs</sub>)" : ""}`);
    const row = (k, v) => `<tr><td>${k}</td><td class="num">${v}</td></tr>`;
    const table = r => {
      const c = r.cls, used = r.usesAw ? r.aw : c;
      return `<table class="res">` +
        row("Fatigue class", r.fat == null && c.fat == null ? "none" : `FAT ${L.fatText(r.fat ?? c.fat)}${(used.f || 1) < 1 ? ` (${used.base} × ${used.f.toFixed(3)})` : ""}${r.usesAw ? ", as-welded" : ""}`) +
        row("Slope m", r.m ?? c.m) + row("IIW table", used.table) + row("Stress range", `${L.sig(r.range)} MPa`) +
        row("Life N, constant amplitude", L.lifeText(r)) +
        row("Stress range / FAT at 2·10⁶", r.util == null ? "–" : r.util.toFixed(2)) + "</table>";
    };
    const notes = m => {
      const l = a.msgs.filter(x => x.method === m);
      return l.length ? `<ul class="ls-msgs">${l.map(x => `<li class="${x.level}">${x.text}</li>`).join("")}</ul>` : "";
    };
    $("#ls-hs").innerHTML = table(a.hs) + notes("hs");
    $("#ls-notch").innerHTML = table(a.notch) + notes("notch");
    $("#ls-root-panel").style.display = a.root ? "" : "none";
    if (a.root) $("#ls-root").innerHTML = table(a.root).replace("<tr>", `<tr><td>Stress factor K<sub>n,root</sub> = notch stress at the root / nominal stress</td><td class="num">${a.root.K.toFixed(2)}</td></tr><tr>`) + notes("root");
    $("#ls-both").innerHTML = notes("both");
    $("#ls-both").style.display = $("#ls-both").innerHTML ? "" : "none";
    const v = fe.versions;
    $("#ls-model").textContent = `Model: ${fe.dofs.toLocaleString("en")} degrees of freedom, ${fe.wall.toFixed(1)} s including loading. scikit-fem ${v.scikit_fem}, numpy ${v.numpy}, scipy ${v.scipy}, Python ${v.python}, Pyodide ${v.pyodide}.`;
    const is3d = !fe.tri;
    $("#ls-contours").style.display = is3d ? "none" : "";
    $("#ls-solid").style.display = is3d ? "" : "none";
        if (is3d) drawSolid(fe); else drawContours(fe);
    drawPath(fe);
    const tests = showTests(a), roots = showRootTests(a);
    drawSN("ls-sn-hs", a.hs, "Hot spot stress range Δσ<sub>hs</sub> [MPa]", tests, a.dHs / st.dS);
    drawSN("ls-sn-notch", a.notch, "Notch stress range Δσ<sub>n</sub> [MPa]", tests, a.dNotch / st.dS, a.root, roots);
    fitPlots();
  }

  // light to dark, in 12 steps so that the bands read like a contour plot
  const STEPS = ["#eef2f7", "#dbe6f0", "#c3dbe6", "#b2d3cf", "#c5d9a4", "#e6dd86", "#f7cd6b", "#f8ae55", "#f08a47", "#dd5f3f", "#b8303a", "#7d1230"];
  const SCALE = STEPS.flatMap((c, i) => [[i / STEPS.length, c], [(i + 1) / STEPS.length, c]]);
  function drawContours(fe) {
    const g = st.geo[st.detail], S = st.dS, v = fe.s1.map(q => q * S), top = Math.max(...v);
    const xt = g.s / 2 + (st.detail === "butt" ? 0 : g.lh), yb = Math.min(...fe.y), rise = st.detail === "butt" ? g.h : Math.min(Math.max(...fe.y), g.lh * Math.tan(g.theta * Math.PI / 180) + 0.5 * g.t);
    fe.edge ||= L.outline(fe.x, fe.y, fe.tri);
    const m = fe.s1.indexOf(fe.Kn), mx = fe.x[m], my = fe.y[m], root = fe.root;
    const surface = { type: "scatter", mode: "markers", x: [xt + 0.4 * g.t, xt + g.t], y: [0, 0], hovertemplate: "%{text}<extra></extra>",
      text: ["Read-out point 0.4 t of the hot spot stress", "Read-out point 1.0 t of the hot spot stress"], marker: { size: 8, color: "#fff", line: { color: "#12161c", width: 1.6 } } };
    const meshTrace = (win, width) => { const e = L.meshEdges(fe.x, fe.y, fe.tri, win); return { type: "scatter", mode: "lines", x: e.x, y: e.y, line: { color: "rgba(18,22,28,.55)", width, simplify: false }, hoverinfo: "skip" }; };
    const spot = (x, y, v) => ({ type: "scatter", mode: "markers", x: [x], y: [y], marker: { size: 9, color: "#fff", line: { color: "#12161c", width: 1.6 } }, hovertemplate: `Highest stress: ${L.sig(v * S)} MPa<extra></extra>` });
    const plot = (id, win, nx, bar, extra) => {
      const ny = Math.max(20, Math.round(nx * (win[3] - win[2]) / (win[1] - win[0])));
      const box = document.getElementById(id), wide = (win[1] - win[0]) / (win[3] - win[2]) > (box.clientWidth - (bar ? 130 : 56)) / (box.clientHeight - 50);
      const r = L.raster(fe.x, fe.y, fe.tri, v, win, nx, ny);
      Plotly.react(id, [
        { type: "heatmap", x: r.x, y: r.y, z: r.z, zmin: 0, zmax: top, colorscale: SCALE, hoverongaps: false, showscale: bar,
          colorbar: { title: { text: "σ₁ range [MPa]", side: "right" }, thickness: 12, tickfont: { size: 11 } },
          hovertemplate: "x = %{x:.2f} mm, y = %{y:.2f} mm<br>%{z:.4g} MPa<extra></extra>" },
        { type: "scatter", mode: "lines", x: fe.edge.x, y: fe.edge.y, line: { color: "#12161c", width: 1.2 }, hoverinfo: "skip" }, ...(st.mesh ? [meshTrace(win, id === "ls-near" ? 0.35 : 0.6)] : []), ...extra,
      ], { margin: { l: 48, r: 8, t: 8, b: 42 }, showlegend: false, plot_bgcolor: "#fff", hoverlabel: { align: "left" },
        xaxis: { title: "x [mm]", range: [win[0], win[1]], showgrid: false, zeroline: false, constrain: "domain", ...(wide ? { scaleanchor: "y" } : {}) },
        yaxis: { title: "y [mm]", range: [win[2], win[3]], showgrid: false, zeroline: false, constrain: "domain", ...(wide ? {} : { scaleanchor: "x" }) } }, PLOT_CFG);
    };
    const pad = 0.02 * (rise - yb);
    plot("ls-near", [0, xt + 1.2 * g.t, yb - pad, rise + pad], 420, true, [surface]);
    plot("ls-toe", [mx - 1.6, mx + 1.6, my - 1.5, my + 0.9], 360, false, [spot(mx, my, fe.Kn)]);
    if (root) plot("ls-root-plot", [root.x - 2.6, root.x + 2.6, root.y - 2.2, root.y + 2.2], 360, false, [spot(root.x, root.y, root.Kn)]);
    $("#ls-contour-note").textContent = `Maximum principal stress range for a nominal stress range of ${L.sig(S)} MPa. ` +
      (st.detail === "tjoint" ? "Half model, symmetry at x = 0. " : "Quarter model, symmetry at x = 0 and at the mid-plane of the plate. ") +
      "Open circles: read-out points of the hot spot stress (left) and the highest notch stress at the toe (right).";
  }
  /** Surface of the 3D model with the stress and, if chosen, the element edges. */
  function drawSolid(fe) {
    const q = fe.surface, n = q.tri.length / 3, col = k => Array.from({ length: n }, (_, i) => q.tri[3 * i + k]), v = q.s1.map(x => x * st.dS);
    const tr = [{ type: "mesh3d", x: q.x, y: q.y, z: q.z, i: col(0), j: col(1), k: col(2), intensity: v, colorscale: SCALE, cmin: 0, cmax: fe.Kn * st.dS, flatshading: true,
      lighting: { ambient: 0.85, diffuse: 0.25, specular: 0 }, colorbar: { title: { text: "σ₁ range [MPa]", side: "right" }, thickness: 12, len: 0.8, tickfont: { size: 11 } },
      hovertemplate: "x = %{x:.1f}, y = %{y:.1f}, z = %{z:.1f} mm<br>%{intensity:.4g} MPa<extra></extra>" }];
    if (st.mesh) {
      const seen = new Set(), X = [], Y = [], Z = [], N = q.x.length, P = L.lift(q.x, q.y, q.z, q.tri, 0.004 * Math.max(...q.x));
      for (let e = 0; e < q.tri.length; e += 3) for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) {
        const a = q.tri[e + i], b = q.tri[e + j], key = Math.min(a, b) * N + Math.max(a, b);
        if (seen.has(key)) continue; seen.add(key);
        X.push(P.x[a], P.x[b], null); Y.push(P.y[a], P.y[b], null); Z.push(P.z[a], P.z[b], null);
      }
      tr.push({ type: "scatter3d", mode: "lines", x: X, y: Y, z: Z, line: { color: "#3a4250", width: 1.5 }, opacity: 0.7, hoverinfo: "skip" });
    }
    const ax = t => ({ title: t, showbackground: false, gridcolor: GRID, zeroline: false });
    Plotly.react("ls-solid-plot", tr, { margin: { l: 0, r: 0, t: 0, b: 0 }, showlegend: false, uirevision: "solid",
      scene: { aspectmode: "data", xaxis: ax("x [mm]"), yaxis: { ...ax("y [mm]"), nticks: 4 }, zaxis: ax("z [mm]"), camera: { projection: { type: "orthographic" }, eye: { x: 0.55, y: -0.8, z: 0.45 }, center: { x: 0.12, y: 0, z: -0.04 } } } }, PLOT_CFG);
  }
  /** A plot keeps the size of its first drawing. Fit it when its panel has another size, for example after a change from a 2D to a 3D detail. */
  function fitPlots() {
    document.querySelectorAll("#ls-results .va-plot").forEach(e => {
      const f = e._fullLayout;
      if (f && e.clientWidth && (Math.abs(f.width - e.clientWidth) > 1 || Math.abs(f.height - e.clientHeight) > 1)) Plotly.Plots.resize(e);
    });
  }
  function drawPath(fe) {
    const y = fe.path.map(q => q == null ? null : q * st.dS);
    Plotly.react("ls-path", [
      { type: "scatter", mode: "lines", name: "FE model", x: fe.depth, y, line: { color: "#b3122e", width: 2.5 }, hovertemplate: "%{x:.2f} mm: %{y:.4g} MPa<extra></extra>" },
      { type: "scatter", mode: "lines", name: "nominal stress range", x: [0, fe.depth[fe.depth.length - 1]], y: [st.dS, st.dS], line: { color: "#555", width: 1.2, dash: "dot" }, hovertemplate: "nominal: %{y:.4g} MPa<extra></extra>" },
    ], { margin: { l: 64, r: 12, t: 10, b: 50 }, plot_bgcolor: "#fff", legend: { x: 0.99, xanchor: "right", y: 0.99, font: { size: 11 } },
      xaxis: { title: "Depth below the notch [mm]", gridcolor: GRID, rangemode: "tozero", zeroline: false },
      yaxis: { title: "Maximum principal stress range [MPa]", gridcolor: GRID, rangemode: "tozero", zeroline: false } }, PLOT_CFG);
  }
  // Tests of the database that match the detail; their nominal stress ranges are multiplied by Khs or Kn of this geometry.
  function showTests(a) {
    const f = st.tests, info = $("#ls-tests-info"), tests = TESTS && f.on ? L.pickTests(TESTS, { ...st, t: st.geo[st.detail].t }, f) : [];
    $("#ls-tests-csv").disabled = !tests.length;
    for (const m of ["hs", "notch"]) $(`#ls-sn-${m}-note`).innerHTML = "";
    if (!f.on) { info.textContent = "Tests are hidden."; return tests; }
    if (!TESTS) { info.textContent = "Loading the tests."; return tests; }
    if (st.detail === "cross") { info.textContent = "No tests are shown for the weld toe of this detail, because most publications do not say whether load-carrying welds failed from the toe or from the root."; return tests; }
    if (!tests.length) { info.textContent = "No test in the database matches this detail, condition and selection. Widen the selection."; return tests; }
    const ro = tests.filter(q => q.runout).length, n = new Set(tests.map(q => q.source)).size;
    info.innerHTML = `<b>${tests.length.toLocaleString("en")} tests</b> (${ro} run-outs) from ${n} publication${n > 1 ? "s" : ""} match the detail, the load, the weld condition and the selection.`;
    const k = (sym, v) => `Tests: nominal stress range × ${sym} = ${v.toFixed(2)} of your geometry. `;
    const share = (r, q) => { const c = L.aboveCurve(tests, r, q); return c.above == null || !c.n || r.N == null ? "" : `${c.above} of ${c.n} failures up to 10⁷ cycles (${(100 * c.above / c.n).toFixed(0)} %) lie on or above the design curve.`; };
    $("#ls-sn-hs-note").innerHTML = k("K<sub>hs</sub>", a.Khs) + share(a.hs, a.Khs);
    const kn = a.dNotch / st.dS;
    $("#ls-sn-notch-note").innerHTML = k(a.raised ? "1.6 K<sub>hs</sub>" : "K<sub>n</sub>", kn) + share(a.notch, kn);
    return tests;
  }
  // Weld root failures. Their notch stress comes from the weld of each specimen, so the entered geometry does not move them.
  function showRootTests(a) {
    const f = st.tests, tests = ROOT_TESTS && f.on && a.root ? L.pickRootTests(ROOT_TESTS, { ...st, t: st.geo[st.detail].t }, f) : [];
    if (st.detail !== "cross" || !f.on) return [];
    const info = $("#ls-tests-info"), note = $("#ls-sn-notch-note");
    $("#ls-tests-csv").disabled = !tests.length;
    if (st.mat === "al") { info.innerHTML += " For aluminium there are no root failures with a known stress definition and weld size."; return []; }
    if (!tests.length) { info.innerHTML += " No root failure matches the selection. Widen the selection."; return []; }
    const c = L.aboveCurve(tests, a.root, 1), n = new Set(tests.map(q => q.source)).size;
    info.innerHTML = `<b>${tests.length} tests that failed from the weld root</b> (${tests.filter(q => q.runout).length} run-outs) from ${n} publication${n > 1 ? "s" : ""} match the selection. ` + info.innerHTML;
    note.innerHTML = `Tests: notch stress at the root, calculated for the weld size and penetration of each specimen or series. ${c.above} of ${c.n} failures (${(100 * c.above / c.n).toFixed(0)} %) lie on or above the curve of the weld root.`;
    return tests;
  }
  function rootTraces(tests) {
    const hover = q => [`<b>${esc(q.material)}</b>`, esc(ROOT_TESTS.sources[q.source][0]), `t = ${q.t} mm, throat with penetration ${q.a} mm`, `R = ${q.R ?? "–"}, f<sub>y</sub> = ${q.fy ?? "–"} MPa`, `weld stress ${q.weld} MPa × ${q.K}`].join("<br>");
    const mk = (l, name, symbol) => ({ type: "scatter", mode: "markers", name: `${name} (${l.length})`, x: l.map(q => q.N), y: l.map(q => q.S), text: l.map(hover),
      hovertemplate: "%{text}<br>(%{x:.4g}, %{y:.4g} MPa)<extra></extra>", marker: { color: "#b8722c", size: 7, symbol, opacity: 0.75, line: { width: 1.2, color: "#7b3f00" } } });
    const fail = tests.filter(q => !q.runout), ro = tests.filter(q => q.runout);
    return [...(fail.length ? [mk(fail, "Tests, root failure", "diamond")] : []), ...(ro.length ? [mk(ro, "Tests, root, run-out", "diamond-open")] : [])];
  }
  function testTraces(tests, factor) {
    const hover = q => [`<b>${esc(TESTS.materials[q.material] || "steel")}</b>`, esc(TESTS.sources[q.source][0].slice(0, 90)),
      [q.t != null ? `t = ${q.t} mm` : "", q.R != null ? `R = ${q.R}` : "", q.fy != null ? `f<sub>y</sub> = ${q.fy} MPa` : ""].filter(Boolean).join(", "), `nominal ${q.S} MPa`].join("<br>");
    const mk = (l, name, symbol) => ({ type: "scattergl", mode: "markers", name: `${name} (${l.length})`, x: l.map(q => q.N), y: l.map(q => q.S * factor), text: l.map(hover),
      hovertemplate: "%{text}<br>(%{x:.4g}, %{y:.4g} MPa)<extra></extra>", marker: { color: "#1f77b4", size: 6, symbol, opacity: 0.55, line: { width: symbol.includes("open") ? 1.3 : 0, color: "#1f77b4" } } });
    const fail = tests.filter(q => !q.runout), ro = tests.filter(q => q.runout);
    return [...(fail.length ? [mk(fail, "Tests, failure", "circle")] : []), ...(ro.length ? [mk(ro, "Tests, run-out", "triangle-right-open")] : [])];
  }
  function drawSN(id, r, title, tests, factor, root, rootTests = []) {
    const host = document.getElementById(id), curve = r.N != null;
    if (!curve && !tests.length && !root) { if (host.data) Plotly.purge(host); host.innerHTML = '<p class="note ls-none">No design curve and no life for this method. See the message above.</p>'; return; }
    if (!host.data) host.innerHTML = "";
    const knee = L.CLASSES.kneeN, tr = [...testTraces(tests, factor), ...rootTraces(rootTests)], Ns = [...tests, ...rootTests].map(q => q.N), Ss = [...tests.map(q => q.S * factor), ...rootTests.map(q => q.S)];
    if (curve) { Ns.push(r.N); Ss.push(r.range); }
    if (root) Ns.push(root.N);
    const n0 = Math.min(1e4, 10 ** Math.floor(Math.log10(Math.max(Math.min(...Ns), 1)))), n1 = Math.max(1e8, Math.min(1e10, Math.max(...tests.map(q => q.N), ...rootTests.map(q => q.N), 0) * 1.3));
    if (curve) {
      const main = { color: "#12161c", width: 2 }, x = r.cross && r.cross.N > n0 && r.cross.N < knee ? r.cross : null;
      const N = [n0, ...(x ? [x.N] : []), knee], y = N.map(n => L.curveAt(r, n)), ht = "(%{x:.4g}, %{y:.4g} MPa)<extra></extra>", own = r.cls;
      tr.push({ type: "scatter", mode: "lines", name: `Design curve, FAT ${L.fatText(own.fat)}, m = ${own.m}`, x: N, y, line: main, hovertemplate: ht });
      if (x) tr.push({ type: "scatter", mode: "lines", name: `as-welded, FAT ${L.fatText(r.aw.fat)}, m = ${r.aw.m}`, x: [x.N, knee], y: [x.S, L.curveAt({ cls: r.aw }, knee)], line: { color: "#7f7f7f", width: 1.2, dash: "dot" }, hovertemplate: ht });
      const Sk = L.curveAt(r, knee);
      tr.push({ type: "scatter", mode: "lines", x: [knee, n1], y: [Sk, Sk], showlegend: false, line: { ...main, dash: "dash" }, hovertemplate: "above the knee point<extra></extra>" });
      tr.push({ type: "scatter", mode: "markers", name: "Your joint", x: [r.above ? knee : r.N], y: [r.range],
        marker: { color: "#c2185b", size: 13, symbol: r.above ? "triangle-right-open" : "star", line: { width: 1.5, color: r.above ? "#c2185b" : "#fff" } },
        hovertemplate: `<b>Your joint</b><br>%{y:.4g} MPa, ${L.lifeText(r)}<extra></extra>` });
      Ss.push(Sk, y[0]);
    }
    if (root) {
      const N = [n0, knee, n1], y = N.map(n => L.curveAt(root, n));
      if (r.cls.fat !== root.fat || r.cls.m !== root.m) tr.push({ type: "scatter", mode: "lines", name: `Weld root, FAT ${root.fat}, m = ${root.m}`, x: N, y, line: { color: "#7b3f00", width: 1.4, dash: "dashdot" }, hovertemplate: "(%{x:.4g}, %{y:.4g} MPa)<extra></extra>" });
      tr.push({ type: "scatter", mode: "markers", name: "Your joint, weld root", x: [root.above ? knee : root.N], y: [root.range],
        marker: { color: "#7b3f00", size: 11, symbol: root.above ? "triangle-right-open" : "diamond", line: { width: 1.5, color: root.above ? "#7b3f00" : "#fff" } },
        hovertemplate: `<b>Your joint, weld root</b><br>%{y:.4g} MPa, ${L.lifeText(root)}<extra></extra>` });
      Ss.push(root.range);
    }
    const lo = Math.min(...Ss), hi = Math.max(...Ss), small = innerWidth < 700;
    Plotly.react(id, tr, { margin: { l: 64, r: 12, t: 10, b: 50 }, plot_bgcolor: "#fff", hoverlabel: { align: "left" },
      xaxis: { type: "log", title: "Cycles to failure N", exponentformat: "power", gridcolor: GRID, dtick: 1, range: [Math.log10(n0), Math.log10(n1)] },
      yaxis: { type: "log", title, gridcolor: GRID, tickvals: TICKS, ticktext: TICKS.map(String), range: [Math.log10(lo) - 0.1, Math.log10(hi) + 0.1] },
      legend: { orientation: "h", x: 0, y: small ? -0.3 : -0.2, yanchor: "top", font: { size: small ? 10 : 11 } } }, PLOT_CFG);
  }

  // ------------------------------------------------------ link and downloads
  function pageURL() {
    const u = new URL(location.href); u.hash = "";
    u.searchParams.set("s", L.linkState({ ...st, geo: st.geo[st.detail], study: study.state() }));
    return u.toString();
  }
  function restore() {
    let v; try { v = L.readLink(new URLSearchParams(location.search).get("s") || ""); } catch (e) { return; }
    if (!v || !Object.hasOwn(D, v.d)) return;
    const n = (x, d) => typeof x === "number" && isFinite(x) ? x : d;
    if (Object.hasOwn(L.MATERIALS, v.mt)) st.mat = v.mt;
    study.restore(v.p);
    st.detail = v.d; if (D[v.d].loads.includes(v.l)) st.load = v.l;
    for (const k of D[v.d].fields) st.geo[v.d][k] = n(v.g && v.g[k], st.geo[v.d][k]);
    if (Object.hasOwn(L.CONDITIONS, v.c)) st.cond = v.c;
    st.dS = n(v.ds, st.dS); st.R = n(v.r, st.R); st.fy = n(v.fy, st.fy);
    st.mesh = v.m !== false;
    if (v.e && typeof v.e === "object") {
      st.tests.on = v.e.on !== false;
      for (const k of ["t", "R", "fy"]) if ([...$(`#ls-tests-${k}`).options].some(q => q.value === v.e[k])) st.tests[k] = v.e[k];
    }
  }
  function download(name, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function report() {
    const res = assessNow(); if (!res) return null;
    const { fe, a } = res, d = D[st.detail];
    const method = r => ({ stress_range_MPa: r.range, FAT_MPa: r.fat, slope_m: r.m, table: (r.usesAw ? r.aw : r.cls).table, life_cycles: r.above ? null : r.N,
      life: L.lifeText(r), utilisation_2e6: r.util, thickness_factor: (r.usesAw ? r.aw : r.cls).f ?? null });
    return {
      inputs: { material: L.MATERIALS[st.mat], detail: d.name, load: d.loads.includes(st.load) ? st.load : "axial", ...Object.fromEntries(d.fields.map(k => [k + (k === "theta" ? "_deg" : "_mm"), st.geo[st.detail][k]])),
        reference_radius_mm: 1, condition: L.CONDITIONS[st.cond], nominal_stress_range_MPa: st.dS, R: st.R, fy_MPa: st.mat === "steel" && Number.isFinite(st.fy) ? st.fy : null },
      results: { Khs: a.Khs, Kn: a.Kn, Kw: a.kw, hot_spot: method(a.hs), notch: method(a.notch), ...(a.root ? { Kn_root: a.root.K, weld_root: method(a.root) } : {}), messages: a.msgs.map(m => L.plain(m.text)) },
      stress_below_notch: { depth_mm: fe.depth, stress_range_MPa: fe.path.map(q => q == null ? null : q * st.dS) },
      model: { degrees_of_freedom: fe.dofs, run_time_s: +fe.wall.toFixed(1) },
      versions: { FATLAS: version, ...fe.versions }, rules: L.CLASSES.source, link: pageURL(),
    };
  }
  const q = v => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  function testsCSV() {
    const res = assessNow(); if (!res || !TESTS) return;
    if (st.detail === "cross") {
      const rows = [["material", "weld_stress_range_MPa", "notch_stress_range_root_MPa", "N", "runout", "thickness_mm", "throat_with_penetration_mm", "R", "fy_MPa", "citation", "doi"]];
      for (const x of showRootTests(res.a)) rows.push([x.material, x.weld, x.S, x.N, x.runout, x.t, x.a, x.R, x.fy, ...ROOT_TESTS.sources[x.source]]);
      update(); download("fatlas-weld-root-tests.csv", rows.map(r => r.map(q).join(",")).join("\n"), "text/csv"); return;
    }
    const kn = res.a.dNotch / st.dS, rows = [["material", "nominal_stress_range_MPa", "hot_spot_stress_range_MPa", "notch_stress_range_MPa", "N", "runout", "thickness_mm", "R", "fy_MPa", "citation", "doi", "dataset", "dataset_licence"]];
    for (const x of L.pickTests(TESTS, { ...st, t: st.geo[st.detail].t }, st.tests))
      rows.push([TESTS.materials[x.material], x.S, +(x.S * res.a.Khs).toFixed(1), +(x.S * kn).toFixed(1), x.N, x.runout, x.t, x.R, x.fy, ...TESTS.sources[x.source], ...TESTS.datasets[x.dataset]]);
    download("fatlas-local-stress-tests.csv", rows.map(r => r.map(q).join(",")).join("\n"), "text/csv");
  }
  function toCSV(o) {
    const rows = [["group", "quantity", "value"]];
    const walk = (g, x, pre) => { for (const [k, v] of Object.entries(x))
      Array.isArray(v) ? v.forEach((e, i) => rows.push([g, `${pre}${k}_${i + 1}`, e])) : v && typeof v === "object" ? walk(g, v, `${pre}${k}_`) : rows.push([g, pre + k, v]); };
    for (const [g, v] of Object.entries(o)) typeof v === "object" ? walk(g, v, "") : rows.push(["file", g, v]);
    return rows.map(r => r.map(q).join(",")).join("\n");
  }

  // ------------------------------------------------------------------ wiring
  function init() {
    $("#ls-detail").innerHTML = Object.entries(D).map(([k, d]) => `<option value="${k}">${d.name}</option>`).join("");
    $("#ls-mat").innerHTML = Object.entries(L.MATERIALS).map(([k, n]) => `<option value="${k}">${n}</option>`).join("");
    $("#ls-cond").innerHTML = Object.entries(L.CONDITIONS).map(([k, n]) => `<option value="${k}">${n}</option>`).join("");
    restore(); buildInputs();
    $("#ls-detail").addEventListener("change", e => { st.detail = e.target.value; problem = null; if (!job) status(""); buildInputs(); update(); });
    $("#ls-mat").addEventListener("change", e => { st.mat = e.target.value; showMaterial(); update(); });
    $("#ls-load").addEventListener("change", e => { st.load = e.target.value; problem = null; drawSketch(); update(); });
    $("#ls-cond").addEventListener("change", e => { st.cond = e.target.value; update(); });
    for (const [id, k] of [["#ls-dS", "dS"], ["#ls-R", "R"], ["#ls-fy", "fy"]]) $(id).addEventListener("input", e => { st[k] = num(e.target.value); update(); });
    $("#ls-form").addEventListener("submit", e => { e.preventDefault(); calculate(); });
    $("#ls-cancel").addEventListener("click", cancel);
    $("#ls-copy").addEventListener("click", async () => {
      const u = pageURL(), b = $("#ls-copy");
      history.replaceState(null, "", u);
      try { await navigator.clipboard.writeText(u); b.textContent = "Link copied"; } catch (e) { b.textContent = "Link is in the address bar"; }
      setTimeout(() => { b.textContent = "Copy link"; }, 2000);
    });
    $("#ls-csv").addEventListener("click", () => { const r = report(); if (r) download("fatlas-local-stress.csv", toCSV(r), "text/csv"); });
    $("#ls-json").addEventListener("click", () => { const r = report(); if (r) download("fatlas-local-stress.json", JSON.stringify(r, null, 1), "application/json"); });
    $("#ls-mesh-on").checked = st.mesh;
    $("#ls-mesh-on").addEventListener("change", e => { st.mesh = e.target.checked; const r = assessNow(); if (r) { if (r.fe.tri) drawContours(r.fe); else drawSolid(r.fe); } });
    $("#ls-tests-on").checked = st.tests.on;
    $("#ls-tests-on").addEventListener("change", e => { st.tests.on = e.target.checked; update(); });
    for (const k of ["t", "R", "fy"]) { const e = $(`#ls-tests-${k}`); e.value = st.tests[k]; e.addEventListener("change", () => { st.tests[k] = e.value; update(); }); }
    $("#ls-tests-csv").addEventListener("click", testsCSV);
    $("#ls-report").addEventListener("click", () => window.FatLocalReport.open({ st, D, L, res: assessNow(), sketch, version, url: pageURL(), tests: TESTS, study: study.current(), SCALE }));
    fetch("data/local_root_tests.json").then(r => r.json()).then(d => { ROOT_TESTS = d; update(); }).catch(() => {});
    fetch("data/local_tests.json").then(r => r.json()).then(d => { TESTS = d; update(); }).catch(() => { TESTS = { groups: {} }; update(); });
    fetch("data/summary.json").then(r => r.json()).then(s => { version = s.version || ""; }).catch(() => {});
    if (window.ResizeObserver) new ResizeObserver(fitPlots).observe($("#ls-results"));
    update();
  }
  const study = window.FatLocalStudy({ st, L, D, solve, feOf: g => L.feInput(st.detail, st.load, g), cached: g => cache.get(keyOf(L.feInput(st.detail, st.load, g))), errorText, busy: () => !!job,
    changed: () => update(), dropWorker, download, csvCell: q, PLOT_CFG, GRID,
    use: g => { st.geo[st.detail] = { ...g }; buildInputs(); update(); scrollTo({ top: 0, behavior: "smooth" }); } });
  init();
})();
