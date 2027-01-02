/* Calculation report of the local stress page: a clean view to print or to save as PDF. */
(function (root) {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const row = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
  const REF = 'Hobbacher, A.F. and Baumgartner, J. (2024). <i>Recommendations for Fatigue Design of Welded Joints and Components</i>, 3rd ed. IIW Collection, Springer. doi:10.1007/978-3-031-57667-6';
  let back = null;

  async function image(id, w, h, title) {
    const e = document.getElementById(id);
    if (!e || !e.data || !e.data.length) return "";
    const src = await Plotly.toImage(e, { format: "png", width: w, height: h, scale: 2 });
    return `<figure><img src="${src}" alt="${esc(title)}"><figcaption>${title}</figcaption></figure>`;
  }

  async function open(c) {
    if (!c.res) return;
    const { st, D, L, res: { fe, a }, study } = c, d = D[st.detail], g = st.geo[st.detail], al = st.mat === "al", is3d = !fe.tri;
    const view = document.getElementById("ls-report-view"), load = d.loads.includes(st.load) ? st.load : "axial";
    back = document.activeElement;
    view.innerHTML = '<p class="note">Preparing the report.</p>'; view.hidden = false; document.body.classList.add("reporting"); view.scrollTop = 0;

    const line = (title, K, r) => { const q = r.usesAw ? r.aw : r.cls; return `<tr><td>${title}</td><td>${K.toFixed(2)}</td><td>${L.sig(r.range)}</td>` +
      `<td>${r.fat == null && q.fat == null ? "none" : L.fatText(r.fat ?? q.fat)}${(q.f || 1) < 1 ? ` (${q.base} × ${q.f.toFixed(3)})` : ""}${r.usesAw ? ", as-welded" : ""}</td><td>${r.m ?? r.cls.m}</td><td>${q.table || "–"}</td><td>${L.lifeText(r)}</td><td>${r.util == null ? "–" : r.util.toFixed(2)}</td></tr>`; };
    const lives = [["Hot spot stress, weld toe", a.hs], ["Notch stress, weld toe", a.notch], ["Notch stress, weld root", a.root]].filter(q => q[1] && q[1].N != null);
    const low = lives.length ? lives.reduce((x, y) => y[1].N < x[1].N ? y : x) : null;
    const figs = [];
    figs.push(is3d ? await image("ls-solid-plot", 900, 520, "Maximum principal stress range on the 3D model") : await image("ls-near", 760, 420, "Maximum principal stress range near the weld"));
    if (!is3d) figs.push(await image("ls-toe", 460, 340, "Weld toe"));
    if (a.root) figs.push(await image("ls-root-plot", 460, 340, "Weld root"));
    figs.push(await image("ls-sn-hs", 480, 420, "S-N curve, hot spot stress"), await image("ls-sn-notch", 480, 420, "S-N curve, notch stress"));
    const studyFigs = study ? [await image("ls-study-k-plot", 480, 360, "Stress factors"), await image("ls-study-s-plot", 480, 360, "Nominal stress range at 2·10⁶ cycles")] : [];
    const tests = ["ls-tests-info", "ls-sn-hs-note", "ls-sn-notch-note"].map(i => document.getElementById(i).innerHTML).filter(Boolean);
    const day = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }), v = fe.versions;

    view.innerHTML = `<div class="rp-bar"><button type="button" class="btn small" id="rp-print">Print or save as PDF</button>
      <button type="button" class="btn small light" id="rp-close">Close</button><span class="note">Fill in the first lines if you need them. Empty lines are not printed.</span></div>
    <article class="rp">
      <header><div><h1>Local stress calculation</h1><p>${esc(L.MATERIALS[st.mat])}, ${esc(d.name)}</p></div><div class="rp-meta">FATLAS ${esc(c.version)}<br>${day}</div></header>
      <div class="rp-fields">${[["Project", "project"], ["Joint", "joint"], ["Prepared by", "by"]].map(([n, k]) => `<label><span>${n}</span><input type="text" id="rp-${k}" autocomplete="off"></label>`).join("")}</div>
      <section><h2>1. Inputs</h2><div class="rp-two"><table>${d.fields.map(k => row(L.fieldName(st.detail, k), `${g[k]} ${L.FIELDS[k].unit}`)).join("")}
        ${row("Reference radius", "1 mm")}${row("Load", load)}${row("Nominal stress range", `${st.dS} MPa`)}${row("Stress ratio R", st.R)}${row("Material", L.MATERIALS[st.mat])}
        ${al || !Number.isFinite(st.fy) ? "" : row("Yield strength f<sub>y</sub>", `${st.fy} MPa`)}${row("Weld condition", L.CONDITIONS[st.cond])}</table>
        <div>${c.sketch(st.detail, load, g.gap > 0)}</div></div></section>
      <section><h2>2. Results</h2>
        ${low ? `<p><b>Shortest life: ${L.lifeText(low[1])}</b> (${low[0].toLowerCase()}).</p>` : ""}
        <table class="rp-res"><tr><th>Method</th><th>Stress factor</th><th>Stress range [MPa]</th><th>FAT [MPa]</th><th>m</th><th>IIW table</th><th>Life, constant amplitude</th><th>Stress range / FAT</th></tr>
        ${line("Hot spot stress, weld toe", a.Khs, a.hs)}${line("Notch stress, weld toe", a.raised ? 1.6 * a.Khs : a.Kn, a.notch)}${a.root ? line("Notch stress, weld root", a.root.K, a.root) : ""}</table>
        <p>The stress factor is the local stress divided by the nominal stress. ${a.raised ? "For HFMI the notch stress is taken as 1.6 times the hot spot stress. " : ""}K<sub>w</sub> = K<sub>n</sub>/K<sub>hs</sub> = ${a.kw.toFixed(2)}. Life: N = 2·10⁶ (FAT/Δσ)<sup>m</sup>, knee point at 10⁷ cycles.</p>
        ${a.msgs.length ? `<h3>Notes and limits</h3><ul>${a.msgs.map(m => `<li${m.level === "limit" ? ' class="limit"' : ""}>${m.text}</li>`).join("")}</ul>` : ""}</section>
      <section><h2>3. Figures</h2><div class="rp-figs">${figs.join("")}</div>${tests.length ? `<p>${tests.join(" ")}</p>` : ""}</section>
      ${study ? `<section><h2>4. Parameter study</h2><p>Varied dimension: ${study.name}. ${document.getElementById("ls-study-text").innerHTML}</p><div class="rp-figs">${studyFigs.join("")}</div></section>` : ""}
      <section><h2>${study ? 5 : 4}. Method and references</h2>
        <p>Linear elastic finite element model without misalignment, as-welded shape, reference radius 1 mm, ${fe.dofs.toLocaleString("en")} degrees of freedom. Hot spot stress by linear extrapolation from 0.4 t and 1.0 t. Notch stress is the maximum principal stress at the weld toe${a.root ? " and at the root" : ""}.
          Stresses from misalignment are not included and have to be added by the user.${is3d ? " Weld root failure is not covered." : ""}</p>
        <ul><li>${REF}</li><li>Yildirim, H.C. FATLAS: fatigue atlas of metallic structures${c.version ? `, version ${esc(c.version)}` : ""}. Zenodo. doi:10.5281/zenodo.25418534</li>
          <li>Software: scikit-fem ${v.scikit_fem}, numpy ${v.numpy}, scipy ${v.scipy}, Python ${v.python}, Pyodide ${v.pyodide}.</li></ul>
        <p class="rp-link">Link to this calculation: <a href="${esc(c.url)}">open in FATLAS</a></p>
        <p><b>Results are for research use and do not replace a design check.</b></p></section>
    </article>`;
    view.querySelectorAll(".rp-fields input").forEach(e => { const f = () => e.parentNode.classList.toggle("empty", !e.value.trim()); e.addEventListener("input", f); f(); });
    document.getElementById("rp-print").addEventListener("click", () => {
      const t = document.title; document.title = "FATLAS local stress calculation"; window.print(); document.title = t;      // the title is the name of the PDF file
    });
    document.getElementById("rp-close").addEventListener("click", close);
    document.getElementById("rp-print").focus();
  }
  function close() { const v = document.getElementById("ls-report-view"); v.hidden = true; v.innerHTML = ""; document.body.classList.remove("reporting"); if (back && back.focus) back.focus(); }
  document.addEventListener("keydown", e => { if (e.key === "Escape" && document.body.classList.contains("reporting")) close(); });
  root.FatLocalReport = { open, close };
})(window);
