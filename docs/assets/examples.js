/* Guided examples: stress factors from data/examples.json (FE models), classes and lives from local.js, tests from the database. */
(async function () {
  "use strict";
  const L = window.FatLocal, $ = s => document.querySelector(s), get = f => fetch(f).then(r => r.json());
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const GRID = "#eceff3", CFG = { responsive: true, displaylogo: false }, KNEE = L.CLASSES.kneeN, INK = "#12161c", BLUE = "#1f4e9c", RED = "#b3122e", BROWN = "#7b3f00";
  const [FE, TESTS, ROOT] = await Promise.all([get("data/examples.json"), get("data/local_tests.json"), get("data/local_root_tests.json")]);
  const ANY = { t: "50", R: "0.1", fy: "auto" };
  const fill = o => { for (const [k, v] of Object.entries(o)) document.querySelectorAll(`[data-v="${k}"]`).forEach(e => { e.innerHTML = v; }); };
  const dims = (detail, g, skip = []) => "Dimensions: " + L.DETAILS[detail].fields.filter(k => !skip.includes(k)).map(k => `${L.fieldName(detail, k).replace(/^./, c => c.toLowerCase())} = ${g[k]} ${L.FIELDS[k].unit}`).join(", ") + ".";
  const link = (id, s) => { $(id).href = "local-stress.html?s=" + L.linkState({ mat: "steel", load: "axial", mesh: true, tests: { on: true, ...ANY }, ...s }); };
  const table = (id, head, rows) => { $(id).innerHTML = `<tr>${head.map(h => `<th>${h}</th>`).join("")}</tr>` + rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join(""); };
  const TICKS = [10, 20, 50, 100, 200, 500, 1000, 2000];
  const sn = (id, tr, title) => Plotly.react(id, tr, { margin: { l: 62, r: 12, t: 10, b: 50 }, plot_bgcolor: "#fff", hoverlabel: { align: "left" },
    xaxis: { type: "log", title: "Cycles to failure N", exponentformat: "power", dtick: 1, gridcolor: GRID, range: [4, 8] },
    yaxis: { type: "log", title, gridcolor: GRID, tickvals: TICKS, ticktext: TICKS.map(String) }, legend: { orientation: "h", y: -0.2, yanchor: "top", font: { size: 11 } } }, CFG);
  const curve = (fat, m, name, color, dash) => { const at = N => fat * (2e6 / N) ** (1 / m); return { type: "scatter", mode: "lines", name, x: [1e4, KNEE, 1e8], y: [at(1e4), at(KNEE), at(KNEE)], line: { color, width: 2.2, dash }, hovertemplate: `${name}<br>(%{x:.3g}, %{y:.4g} MPa)<extra></extra>` }; };
  const dots = (l, name, color, y, txt) => [0, 1].map(ro => { const q = l.filter(x => !!x.runout === !!ro); return { type: "scattergl", mode: "markers", name: `${name}${ro ? ", run-out" : ""} (${q.length})`, x: q.map(x => x.N), y: q.map(y), text: q.map(txt),
    hovertemplate: "%{text}<br>(%{x:.4g}, %{y:.4g} MPa)<extra></extra>", marker: { color, size: 6, opacity: 0.5, symbol: ro ? "circle-open" : "circle", line: { width: ro ? 1.3 : 0, color } } }; }).filter(t => t.x.length);
  const src = q => `${esc(TESTS.sources[q.source][0].slice(0, 80))}<br>t = ${q.t} mm, R = ${q.R}`;
  const pubs = l => new Set(l.map(q => q.source)).size;
  const life = (S, fat, m) => L.lifeText({ N: L.life(S, fat, m), above: L.life(S, fat, m) > KNEE });
  const share = (l, fat, m) => { const f = l.filter(q => !q.runout && q.N <= KNEE), n = f.filter(q => q.S >= fat * (2e6 / q.N) ** (1 / m)).length; return `${n} of ${f.length} failures (${(100 * n / f.length).toFixed(0)} %)`; };

  { // 1. three methods
    const { geo, Khs, Kn } = FE.attachment[0], s = { detail: "trans", cond: "aw", dS: 100, R: 0.1, fy: 355 }, r = L.assess({ ...s, t: geo.t, Khs, Kn });
    fill({ "a.dS": s.dS, "a.geo": dims("trans", geo, ["gap"]), "a.Khs": Khs.toFixed(2), "a.Kn": Kn.toFixed(2) });
    $("#ex-a-sketch").innerHTML = window.FatLocalSketch("trans", "axial", false); link("#ex-a-link", { ...s, geo });
    table("#ex-a-table", ["Method", "Stress factor", "Stress range [MPa]", "FAT", "FAT / stress factor", "Life"], [
      ["Nominal stress", "1", s.dS, 80, 80, life(s.dS, 80, 3)],
      ["Hot spot stress", Khs.toFixed(2), L.sig(r.dHs), 100, (100 / Khs).toFixed(0), L.lifeText(r.hs)],
      ["Notch stress", Kn.toFixed(2), L.sig(r.dNotch), 225, (225 / Kn).toFixed(0), L.lifeText(r.notch)]]);
    const t = L.pickTests(TESTS, { ...s, t: geo.t, load: "axial" }, ANY);
    sn("ex-a-plot", [...dots(t, "Tests", "#1f77b4", q => q.S, src), curve(80, 3, "Nominal stress, FAT 80", INK), curve(100 / Khs, 3, "Hot spot stress, FAT 100/K<sub>hs</sub>", BLUE, "dash"), curve(225 / Kn, 3, "Notch stress, FAT 225/K<sub>n</sub>", RED, "dashdot")], "Nominal stress range [MPa]");
    $("#ex-a-note").innerHTML = `${t.length} tests of transverse attachments in steel, as-welded, t within 50 % of ${geo.t} mm and R within 0.1 of ${s.R}, from ${pubs(t)} publications. On or above the curves: nominal ${share(t, 80, 3)}, hot spot ${share(t, 100 / Khs, 3)}, notch ${share(t, 225 / Kn, 3)}. A design curve aims at a survival probability of about 97.7 %. Misalignment in the specimens is not removed, which lowers many of the points.`;
  }

  { // 2. root or toe
    const dS = 60, base = FE.cruciform.find(q => q.geo.lh === 8.49), s = { detail: "cross", cond: "aw", dS, R: 0.1, fy: 355 }, g = base.geo;
    const strength = q => ({ ...q, ...L.strengthAt2e6({ ...s, t: q.geo.t, geo: q.geo, Khs: q.Khs, Kn: q.Kn, Kroot: q.Kroot }) });
    const A = FE.cruciform.map(strength).map(q => ({ ...q, v: q.geo.lh })), B = FE.penetration.map(strength).map(q => ({ ...q, v: q.geo.gap })).reverse();
    const nomRoot = lh => { const a = lh * Math.SQRT1_2; return (a / g.t <= 1 / 3 ? 40 : 36) * 2 * a / g.t; };
    fill({ "b.dS": dS, "b.geo": dims("cross", g) });
    $("#ex-b-sketch").innerHTML = window.FatLocalSketch("cross", "axial", true);
    link("#ex-b-link", { ...s, geo: g, study: { k: "lh", a: 6, b: 24, n: 10 } });
    const draw = (id, R, axis, extra) => { const ch = L.changeOfSite(R), ln = (v, h) => h ? { type: "line", xref: "paper", x0: 0, x1: 1, y0: v, y1: v, line: { color: "#8a94a3", dash: "dot", width: 1.3 } } : { type: "line", x0: v, x1: v, yref: "paper", y0: 0, y1: 1, line: { color: "#2e7d32", dash: "dash", width: 1.3 } };
      const tr = (k, name, color, symbol) => ({ type: "scatter", mode: "lines+markers", name, x: R.map(q => q.v), y: R.map(q => q[k]), line: { color, width: 2 }, marker: { symbol, size: 7 }, hovertemplate: "%{x} mm: %{y:.1f} MPa<extra>" + name + "</extra>" });
      Plotly.react(id, [tr("notch", "Notch stress, toe", RED, "square"), tr("root", "Notch stress, root", BROWN, "diamond"), ...extra], { margin: { l: 56, r: 10, t: 22, b: 48 }, plot_bgcolor: "#fff", shapes: [ln(dS, true), ...ch.map(z => ln(z.v))],
        annotations: ch.map(z => ({ x: z.v, y: 1, yref: "paper", yanchor: "bottom", showarrow: false, text: "toe = root", font: { size: 11 } })),
        xaxis: { title: axis, gridcolor: GRID, zeroline: false }, yaxis: { title: "Stress range at 2·10⁶ cycles [MPa]", gridcolor: GRID, range: [0, 105] }, legend: { orientation: "h", y: -0.22, yanchor: "top", font: { size: 11 } } }, CFG);
      return ch; };
    const lhs = A.map(q => q.v), nom = { type: "scatter", mode: "lines", name: "Nominal stress, root (FAT 36 or 40)", x: lhs, y: lhs.map(nomRoot), line: { color: INK, width: 1.6, dash: "dash" }, hovertemplate: "%{x} mm: %{y:.1f} MPa<extra>nominal, root</extra>" };
    const ca = draw("ex-b-plot", A, "Weld leg length l<sub>h</sub> [mm]", [nom]); draw("ex-b-pen", B, "Unfused root face 2a [mm]", []);
    const reach = R => { for (let i = 1; i < R.length; i++) { const p = R[i - 1], q = R[i], lo = Math.min(p.notch, p.root), hi = Math.min(q.notch, q.root); if ((lo - dS) * (hi - dS) <= 0) return p.v + (q.v - p.v) * (dS - lo) / (hi - lo); } return null; };
    const need = reach(A), pen = reach(B), a = dS * g.t / (2 * 36), me = strength(base);
    $("#ex-b-text").innerHTML = `<b>Result.</b> With l<sub>h</sub> = ${g.lh} mm (throat ${(g.lh * Math.SQRT1_2).toFixed(0)} mm) the joint reaches ${me.root.toFixed(0)} MPa at the root and ${me.notch.toFixed(0)} MPa at the toe, so the root governs. ` +
      `For ${dS} MPa the notch stress asks for a leg length of about ${need.toFixed(1)} mm. The nominal check asks for a throat of ${a.toFixed(1)} mm, which is a leg length of ${(a * Math.SQRT2).toFixed(1)} mm. ` +
      `The other way is penetration: with the same leg length, a root face of about ${pen.toFixed(1)} mm instead of ${g.gap} mm is enough. ` + (ca.length ? `The failure site changes from the root to the toe at a leg length of about ${ca[0].v.toFixed(0)} mm.` : "");
    const t = L.pickRootTests(ROOT, { detail: "cross", t: g.t, R: 0.1 }, { t: "any", R: "any" }), r = L.assess({ ...s, t: g.t, geo: g, Khs: base.Khs, Kn: base.Kn, Kroot: base.Kroot });
    sn("ex-b-tests", [...dots(t, "Root failures", "#b8722c", q => q.S, q => `${esc(ROOT.sources[q.source][0])}<br>t = ${q.t} mm, throat with penetration ${q.a} mm, R = ${q.R}`), curve(225, 3, "Weld root, FAT 225", INK),
      { type: "scatter", mode: "markers", name: "This joint, root", x: [r.root.N], y: [r.root.range], marker: { symbol: "star", size: 14, color: "#c2185b" }, hovertemplate: "This joint, root<br>(%{x:.4g}, %{y:.4g} MPa)<extra></extra>" }], "Notch stress range at the root [MPa]");
    const c = L.aboveCurve(t, r.root, 1);
    $("#ex-b-note").innerHTML = `${t.length} tests of load-carrying cruciform joints that failed from the root, from ${pubs(t)} publications with a known stress definition and weld size. Their notch stress is calculated for their own weld. ${c.above} of ${c.n} failures (${(100 * c.above / c.n).toFixed(0)} %) lie on or above the curve. In this small group the differences between the publications are larger than the scatter within each of them.`;
  }

  { // 3. HFMI
    const { geo, Khs, Kn } = FE.longitudinal[0], s = { detail: "long", dS: 120, R: 0.1, fy: 700, t: geo.t, Khs, Kn, load: "axial" }, aw = L.assess({ ...s, cond: "aw" }), hf = L.assess({ ...s, cond: "hfmi" });
    fill({ "c.fy": s.fy, "c.dS": s.dS, "c.geo": dims("long", geo), "c.Khs": Khs.toFixed(2) });
    $("#ex-c-sketch").innerHTML = window.FatLocalSketch("long", "axial", false); link("#ex-c-link", { ...s, cond: "hfmi", geo });
    const ratio = (x, y) => x > KNEE ? "–" : `${(y / x).toFixed(0)} ×`, N = [L.life(s.dS, 71, 3), L.life(s.dS, 140, 5)];
    const row = (n, K, S, f1, f2, a, b) => [n, K, S, `FAT ${f1}: ${L.lifeText({ N: a, above: a > KNEE })}`, `FAT ${f2}: ${L.lifeText({ N: b, above: b > KNEE })}`, b > KNEE ? `more than ${(KNEE / a).toFixed(0)} ×` : ratio(a, b)];
    table("#ex-c-table", ["Method", "Stress factor", "Stress range [MPa]", "As-welded, m = 3", "HFMI, m = 5", "Gain in life"], [
      row("Nominal stress", "1", s.dS, 71, 140, N[0], N[1]),
      row("Hot spot stress", Khs.toFixed(2), L.sig(aw.dHs), 100, hf.hs.cls.fat, aw.hs.N, hf.hs.N),
      row("Notch stress", Kn.toFixed(2), L.sig(aw.dNotch), 225, hf.notch.cls.fat, aw.notch.N, hf.notch.N)]);
    const ta = L.pickTests(TESTS, { ...s, cond: "aw" }, { ...ANY, fy: "band" }), th = L.pickTests(TESTS, { ...s, cond: "hfmi" }, ANY);
    sn("ex-c-plot", [...dots(ta, "As-welded", "#7f8895", q => q.S, src), ...dots(th, "HFMI", "#1f77b4", q => q.S, src), curve(71, 3, "As-welded, FAT 71, m = 3", "#4a5260"), curve(140, 5, "HFMI, FAT 140, m = 5", BLUE)], "Nominal stress range [MPa]");
    $("#ex-c-note").innerHTML = `Tests of longitudinal attachments with 550 < f<sub>y</sub> ≤ 750 MPa, t within 50 % of ${geo.t} mm and R within 0.1 of ${s.R}: ${ta.length} as-welded from ${pubs(ta)} publications and ${th.length} with HFMI from ${pubs(th)}. On or above the curves: as-welded ${share(ta, 71, 3)}, HFMI ${share(th, 140, 5)}. The attachment length of the specimens differs, and a longer attachment has a lower strength.`;
  }
})();
