/* Parameter study of the local stress page: one dimension is varied and the stress factors and strengths are plotted. */
(function (root) {
  "use strict";
  root.FatLocalStudy = function (c) {
    const { st, L, D } = c, $ = s => document.querySelector(s);
    const KEYS = [["hs", "Hot spot stress, toe", "#1f4e9c", "circle"], ["notch", "Notch stress, toe", "#b3122e", "square"], ["root", "Notch stress, root", "#7b3f00", "diamond"]];
    let run = null, asked = null, rows = [], sig = "";
    const possible = () => D[st.detail].model !== "3d";
    const params = () => D[st.detail].fields.filter(k => k !== "gap" || st.geo[st.detail].gap > 0);
    const name = k => L.plain(L.fieldName(st.detail, k)), label = k => L.fieldName(st.detail, k), unit = k => L.FIELDS[k].unit;
    const num = id => { const v = $(id).value; return v === "" ? NaN : Number(v); };
    const input = () => ({ k: $("#ls-study-k").value, a: num("#ls-study-a"), b: num("#ls-study-b"), n: num("#ls-study-n") });
    // everything except the varied dimension; a change makes the shown study outdated
    const signature = (k, g) => { const q = { ...g }; delete q[k]; if (L.followsGap(st.detail, g, k)) q.gap = "follows"; return JSON.stringify([st.detail, st.load, k, q]); };

    function inputs() {
      const box = $("#ls-study"); if (!box) return;
      box.style.display = possible() ? "" : "none";
      if (!possible()) return;
      const list = params(), want = asked && list.includes(asked.k) ? asked.k : list.includes($("#ls-study-k").value) ? $("#ls-study-k").value : list.includes("lh") ? "lh" : list[0];
      $("#ls-study-k").innerHTML = list.map(k => `<option value="${k}">${name(k)}</option>`).join("");
      $("#ls-study-k").value = want;
      if (asked && asked.k === want) { $("#ls-study-a").value = asked.a; $("#ls-study-b").value = asked.b; $("#ls-study-n").value = asked.n; } else range();
      asked = null;
    }
    function range() {
      const g = st.geo[st.detail]; if (L.checkGeometry(st.detail, g).length) return;
      const [a, b] = L.studyRange(st.detail, g, $("#ls-study-k").value);
      $("#ls-study-a").value = a; $("#ls-study-b").value = b;
    }
    const say = t => { const e = $("#ls-study-status"); if (e.textContent !== t) e.textContent = t; };

    async function start() {
      if (run || c.busy()) return;
      const q = input(), g = { ...st.geo[st.detail] }, d = st.detail;
      if (!(Number.isFinite(q.a) && Number.isFinite(q.b) && q.a < q.b)) { say("The first value must be smaller than the last value."); return; }
      if (!(Number.isInteger(q.n) && q.n >= 2 && q.n <= L.STUDY.nMax)) { say(`The number of models must be between 2 and ${L.STUDY.nMax}.`); return; }
      if (L.checkGeometry(d, g).length) { say("Correct the inputs marked in the input panel."); return; }
      const { points, skipped } = L.studyPoints(d, g, q.k, q.a, q.b, q.n);
      if (points.length < 2) { say("Fewer than two values in this range can be modelled. Change the range."); return; }
      const me = run = { k: q.k }, load = st.load; let failed = 0;
      rows = []; sig = signature(q.k, g); me.detail = d; c.changed();
      for (let i = 0; i < points.length; i++) {
        say(`Model ${i + 1} of ${points.length}`);
        try {
          const r = await c.solve(L.feInput(d, load, points[i].g), s => { if (run === me) say(s === "loading" ? "Loading Python and the FE code" : `Model ${i + 1} of ${points.length}`); });
          if (run !== me) return;
          rows.push({ v: points[i].v, g: points[i].g, Khs: r.Khs, Kn: r.Kn, Kroot: r.root ? r.root.Kn : null });
          draw();
        } catch (e) {
          if (run !== me) return;
          failed++;
          if (e.type === "LoadError" || e.type === "WorkerError") { run = null; say(c.errorText(e)); c.changed(); return; }
        }
      }
      run = null;
      const left = skipped;
      say(`${rows.length} models calculated.` + (left.length ? ` Not modelled, because the geometry is not valid: ${left.join(", ")} ${unit(q.k)}.` : "") + (failed ? ` ${failed} could not be solved.` : ""));
      c.changed();
    }
    function cancel() { if (!run) return; run = null; c.dropWorker(); say("Cancelled."); c.changed(); }

    /** Strengths for the class inputs of the page, which can change without a new model. */
    const withStrength = () => rows.map(r => ({ ...r, ...L.strengthAt2e6({ ...st, t: r.g.t, geo: r.g, Khs: r.Khs, Kn: r.Kn, Kroot: r.Kroot }) }));
    function current() {
      if (!rows.length || !possible()) return null;
      const k = $("#ls-study-k").value;
      return signature(k, st.geo[st.detail]) === sig && !L.checkLoading(st).length ? { k, name: label(k), unit: unit(k), rows: withStrength() } : null;
    }
    function show() {
      const box = $("#ls-study"); if (!box || !possible()) return;
      $("#ls-study-run").disabled = !!run || c.busy(); $("#ls-study-cancel").hidden = !run;
      $("#ls-study-follow").textContent = L.followsGap(st.detail, st.geo[st.detail], $("#ls-study-k").value)
        ? "The root face 2a is as long as this thickness now, so it changes together with it." : "";
      draw();
    }
    function draw() {
      const q = current(), host = $("#ls-study-plots");
      host.style.display = q ? "" : "none"; $("#ls-study-csv").disabled = !q;
      if (!q) { $("#ls-study-text").textContent = rows.length && !run ? "The geometry has changed. Run the study again." : ""; return; }
      const axis = `${q.name} [${q.unit}]`, x = q.rows.map(r => r.v), now = st.geo[st.detail][q.k], change = L.changeOfSite(q.rows);
      const trace = (key, label, color, symbol, y, text) => ({ type: "scatter", mode: "lines+markers", name: label, x, y, line: { color, width: 2 }, marker: { color, size: 7, symbol }, hovertemplate: `%{x} ${q.unit}<br>${text}<extra>${label}</extra>` });
      const has = y => y.some(v => v != null);
      const K = { hs: "Khs", notch: "Kn", root: "Kroot" }, left = [], right = [];
      for (const [key, label, color, symbol] of KEYS) {
        const a = q.rows.map(r => r[K[key]]), b = q.rows.map(r => r[key]);
        if (has(a)) left.push(trace(key, label, color, symbol, a, "factor %{y:.2f}"));
        if (has(b)) right.push(trace(key, label, color, symbol, b, "%{y:.1f} MPa"));
      }
      const line = (v, color, dash) => ({ type: "line", x0: v, x1: v, yref: "paper", y0: 0, y1: 1, line: { color, width: 1.3, dash } });
      const inside = now >= x[0] && now <= x[x.length - 1];
      const lay = (title, shapes, notes) => ({ margin: { l: 58, r: 12, t: 24, b: 48 }, plot_bgcolor: "#fff", shapes, annotations: notes, hoverlabel: { align: "left" },
        xaxis: { title: axis, gridcolor: c.GRID, zeroline: false }, yaxis: { title, gridcolor: c.GRID, rangemode: "tozero", zeroline: false }, legend: { orientation: "h", y: -0.24, yanchor: "top", font: { size: 11 } } });
      const mark = inside ? [line(now, "#8a94a3", "dot")] : [], tag = (v, t) => ({ x: v, y: 1, yref: "paper", yanchor: "bottom", text: t, showarrow: false, font: { size: 11 } });
      const tags = inside ? [tag(now, "your joint")] : [];
      Plotly.react("ls-study-k-plot", left, lay("Stress factor [–]", mark, tags), c.PLOT_CFG);
      Plotly.react("ls-study-s-plot", right, lay("Nominal stress range at 2·10⁶ cycles [MPa]", [...mark, ...change.map(z => line(z.v, "#2e7d32", "dash"))],
        [...(change.some(z => Math.abs(z.v - now) < 0.12 * (x[x.length - 1] - x[0])) ? [] : tags), ...change.map(z => tag(z.v, "change"))]), c.PLOT_CFG);
      $("#ls-study-text").innerHTML = text(q, change);
    }
    /** Plain result: where the failure site changes, or which site is weaker over the whole range. */
    function text(q, change) {
      const both = q.rows.filter(r => r.notch != null && r.root != null);
      if (!both.length) return q.rows.some(r => r.root != null) ? "" : "This joint has no root gap, so only the weld toe is assessed.";
      if (!change.length) return `By notch stress, the weld ${both[0].root < both[0].notch ? "root" : "toe"} is weaker in the whole range.`;
      return change.map(z => `By notch stress, the expected failure site changes from the weld ${z.to === "toe" ? "root to the toe" : "toe to the root"} at ${q.name[0].toLowerCase() + q.name.slice(1)} ≈ ${L.sig(z.v)} ${q.unit}.`).join(" ");
    }
    function csv() {
      const q = current(); if (!q) return;
      const f = D[st.detail].fields, head = [...f.map(k => k + (k === "theta" ? "_deg" : "_mm")), "Khs", "Kn_toe", "Kn_root", "S_hot_spot_2e6_MPa", "S_notch_toe_2e6_MPa", "S_notch_root_2e6_MPa"];
      const data = q.rows.map(r => [...f.map(k => r.g[k]), r.Khs, r.Kn, r.Kroot, r.hs, r.notch, r.root].map(v => typeof v === "number" ? +v.toPrecision(6) : ""));
      c.download("fatlas-parameter-study.csv", [head, ...data].map(r => r.map(c.csvCell).join(",")).join("\n"), "text/csv");
    }

    $("#ls-study-k").addEventListener("change", () => { range(); say(""); show(); });
    $("#ls-study-run").addEventListener("click", start);
    $("#ls-study-cancel").addEventListener("click", cancel);
    $("#ls-study-csv").addEventListener("click", csv);
    return { inputs, show, current, running: () => !!run, text: () => { const q = current(); return q ? L.plain(text(q, L.changeOfSite(q.rows))) : ""; },
      state: () => { if (!possible()) return undefined; const q = input(); return Number.isFinite(q.a) && Number.isFinite(q.b) ? q : undefined; },
      restore: p => { if (p && typeof p === "object" && typeof p.k === "string" && [p.a, p.b, p.n].every(v => typeof v === "number" && isFinite(v))) asked = { k: p.k, a: p.a, b: p.b, n: p.n }; } };
  };
})(window);
