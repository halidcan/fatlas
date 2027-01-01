/* FATLAS data explorer */
(function () {
  "use strict";
  const M = window.FatMethods;
  const $ = s => document.querySelector(s);

  const PALETTE = ["#1f77b4", "#d62728", "#2ca02c", "#ff7f0e", "#9467bd", "#8c564b", "#e377c2",
    "#17becf", "#bcbd22", "#7f7f7f"];
  const OTHER = "#b9c0c8";
  const MAX_GROUPS = 10;
  const LINE_STYLE = {
    iiw: { mean: "solid", char: "dash", w: 2.5 },
    ec3: { char: "dashdot" },
    e739: { mean: "solid", w: 1.2 },
    bayes: { mean: "longdash", char: "dash", w: 2 },
    hcy: { char: "solid", w: 2 },
  };
  const BAYES_MAX = 2500;

  const TABS = {
    sn: {
      file: "data/sn.json", x: "N", y: "stress_range_MPa",
      facets: ["dataset", "material_class", "process", "condition", "detail", "failure_location"],
      colorBy: ["material_class", "dataset", "process", "condition", "detail", "failure_location", "fy_band", "loading", "material", "al_alloy", "route", "surface", "post", "source", "R", "R_band"],
      defaultColor: "material_class",
    },
    en: {
      file: "data/en.json", x: "N", y: "strain_amp",
      facets: ["dataset", "material_class", "process", "condition"],
      colorBy: ["material_class", "dataset", "process", "condition", "material", "route", "surface", "post", "source", "R"],
      defaultColor: "material_class",
    },
    dadn: {
      file: "data/dadn.json", x: "dK_MPa_sqrtm", y: "dadN_m_per_cycle",
      facets: ["dataset", "material_class", "process", "condition"],
      colorBy: ["material_class", "dataset", "process", "material", "route", "surface", "post", "specimen", "source", "series", "R"],
      defaultColor: "material_class",
    },
  };

  const LABELS = {
    dataset: "Dataset", material_class: "Material class", process: "Process", condition: "Condition / post-treatment",
    detail: "Welded detail", material: "Material", source: "Source", series: "Test series", R: "R ratio", fy_band: "Yield strength band", loading: "Specimen loading", failure_location: "Failure location",
    R_band: "R ratio range", al_alloy: "Aluminium alloy", route: "Processing route", surface: "Surface", post: "Heat treatment", specimen: "Specimen",
  };

  const PRESETS = [
    { tab: "sn", name: "Welded: as-welded", narrow: ["detail", "fy_band", "R_band", "material", "source"], facets: { dataset: v => v === "HCY-welded", condition: v => v === "AW" }, color: "detail", methods: ["iiw", "ec3", "bayes"] },
    { tab: "sn", name: "Welded: TIG dressed", narrow: ["detail", "fy_band", "R_band", "condition", "material", "source"], facets: { dataset: v => v === "HCY-welded", condition: v => /^TIG/.test(v) }, color: "detail", methods: ["iiw", "hcy"] },
    { tab: "sn", name: "Welded: HFMI / UIT", narrow: ["detail", "fy_band", "R_band", "condition", "material", "source"], facets: { dataset: v => v === "HCY-welded", condition: v => !/^(AW|TIG)/.test(v) }, color: "detail", methods: ["iiw", "hcy"] },
    { tab: "sn", name: "TIG classes (Yıldırım 2015)", narrow: ["detail", "fy_band", "material", "source"], ptw: { treat: "tig" }, R: [0, 0.15], color: "fy_band", methods: ["hcy"] },
    { tab: "sn", name: "HFMI classes (Yıldırım and Marquis 2012)", narrow: ["detail", "fy_band", "material", "source"], ptw: { treat: "hfmi" }, R: [0, 0.15], color: "fy_band", methods: ["hcy"] },
    { tab: "sn", name: "FSW aluminium butt joints", narrow: ["material", "condition", "R", "source"], facets: { dataset: v => v === "Kowalski2026-FSW" }, color: "condition", methods: ["iiw", "bayes"] },
    { tab: "sn", name: "S460NL cruciform joints", narrow: ["condition", "R"], facets: { dataset: v => v === "Seitl2025-S460", process: v => v === "welded" }, color: "condition", methods: ["iiw", "ec3", "bayes"] },
    { tab: "sn", name: "Longitudinal gussets, as-welded (Ono et al. 2021)", narrow: ["loading", "fy_band", "R_band", "condition", "source"], facets: { dataset: v => v === "Ono2021-gusset" }, color: "fy_band",
      sketches: [["g_ax", "g_fl", "g_pl", "g_beam"], ["wd_fn", "wd_fr", "wd_p", "wd_g"]],
      sketchNote: "Specimen types and weld end details in this set (not to scale). Colour by specimen loading to compare them; L, W, T and the weld end type of each test are in the notes column of the CSV download. Stress ranges are nominal stress ranges as reported in the original publications, even though the applied load cases may differ.", methods: ["iiw", "ec3", "bayes"] },
    { tab: "sn", name: "Deng 2025: as-welded steel", narrow: ["detail", "fy_band", "R_band", "material", "source"], facets: { dataset: v => v === "Deng2025-welded", material_class: v => v === "steel", condition: v => v === "AW" }, color: "detail", methods: ["iiw", "ec3", "bayes"] },
    { tab: "sn", name: "Deng 2025: welded aluminium", narrow: ["al_alloy", "detail", "condition", "R_band", "source"], facets: { dataset: v => v === "Deng2025-welded", material_class: v => v === "aluminium" }, color: "condition", methods: ["iiw", "bayes"] },
    { tab: "sn", name: "Mooring chains", narrow: ["material", "condition", ["detail", "Test series"], "source"], facets: { dataset: v => v === "HCY-mooring" }, color: "detail", methods: ["ec3", "e739"] },
    { tab: "sn", name: "AM Ti-6Al-4V, R = −1", narrow: ["process", "surface", "post", "source"], facets: { process: v => /^AM/.test(v) }, material: "Ti-6Al-4V", R: [-1, -1], yaxis: "amp", color: "dataset", methods: ["e739", "bayes"] },
    { tab: "sn", name: "AM AlSi10Mg, R = −1", narrow: ["surface", "post", "source"], facets: { process: v => /^AM/.test(v) }, material: "AlSi10Mg", R: [-1, -1], yaxis: "amp", color: "surface", methods: ["e739", "bayes"] },
    { tab: "sn", name: "AM 316L, R = −1", narrow: ["process", "surface", "post", "source"], facets: { process: v => /^AM/.test(v) }, material: "316L", R: [-1, -1], yaxis: "amp", color: "process", methods: ["e739", "bayes"] },
    { tab: "sn", name: "AM framework: 4 alloys", narrow: ["material", "process", "surface", "post", "R", "source"], facets: { dataset: v => v === "FatigueData-AM2022" }, materials: ["Ti-6Al-4V", "AlSi10Mg", "316L", "IN718"], yaxis: "amp", color: "material", scope: "groups", methods: ["amf"] },
    { tab: "sn", name: "High-entropy alloys", narrow: ["material", "route", "surface", "R", "source"], facets: { material_class: v => v === "high-entropy / MPEA" }, color: "material", methods: ["e739"] },
    { tab: "en", name: "AM steels (ε-N)", narrow: ["material", "process", "surface", "post", "source"], facets: { dataset: v => v === "FatigueData-AM2022", material_class: v => v === "steel" }, color: "material", methods: ["e739"] },
    { tab: "en", name: "Wrought metals, axial (Chen 2024)", narrow: ["material", "material_class", "source"], facets: { dataset: v => v === "Chen2024" }, color: "material", methods: ["e739", "bayes"] },
    { tab: "dadn", name: "Virkler 2024-T3", narrow: ["specimen"], facets: { dataset: v => v === "Virkler1979" }, color: "material", methods: ["paris", "pref"] },
    { tab: "dadn", name: "AM Ti-6Al-4V crack growth", narrow: ["process", "R", "surface", "post", "source"], material: "Ti-6Al-4V", color: "source", methods: ["paris"] },
  ];

  // without a quick view the row offers the material and its main attributes
  const NARROW_DEFAULT = ["material", "process", "R_band", "source"];
  const NARROW_CHIPS = 10;

  const USER_COLOR = "#c2185b";
  const USER_KEY = "fatlas.userSeries";
  const state = {
    user: [], userCfg: { label: "Your data", cond: "AW", detail: "transverse attachment", measure: "range", R: "", t: "", fy: "" }, userText: "",
    tab: "sn", data: {}, rows: [], filtered: [], facets: {}, colorBy: "material_class",
    sources: {}, results: [], fitTraces: [], methods: new Set(), opts: {}, edited: new Set(), ptw: { treat: "", det: "", band: "" },
    preset: null, narrow: {}, colorBefore: null,
  };

  // ------------------------------------------------------------- loading
  async function loadJSON(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  }

  function decode(tbl) {
    const { n, cols, lookup } = tbl;
    const keys = Object.keys(cols);
    const rows = new Array(n);
    for (let i = 0; i < n; i++) {
      const o = {};
      for (const k of keys) {
        const v = cols[k][i];
        o[k] = lookup[k] ? lookup[k][v] : v;
      }
      rows[i] = o;
    }
    return rows;
  }

  // ------------------------------------------------------------- derived attributes
  // Atomic percentages of a formula such as CoCrFeMnNi or Co20Cr20Fe20Mn20Ni20, elements in alphabetical order.
  function composition(name) {
    if (!/^(?:[A-Z][a-z]?(?:\d+(?:\.\d+)?)?){3,}$/.test(name)) return null;
    const parts = [...name.matchAll(/([A-Z][a-z]?)(\d+(?:\.\d+)?)?/g)].map(m => [m[1], m[2] ? +m[2] : 1]);
    const sum = parts.reduce((a, [, x]) => a + x, 0);
    return parts.map(([e, x]) => `${e}${(100 * x / sum).toFixed(1)}`).sort().join(" ");
  }
  // One name per material: spaces trimmed, and multi-principal element alloys of the same composition
  // written in another order (CoCrFeNiMn, CrMnFeCoNi, ...) share the most frequent spelling.
  function materialNames(rows) {
    const count = new Map(), best = new Map(), out = new Map();
    for (const r of rows) if (/high-entropy/.test(r.material_class)) count.set(r.material, (count.get(r.material) || 0) + 1);
    for (const [name, n] of count) {
      const c = composition(name);
      if (c && (!best.has(c) || n > best.get(c)[1])) best.set(c, [name, n]);
    }
    for (const name of count.keys()) { const c = composition(name); if (c) out.set(name, best.get(c)[0]); }
    return out;
  }
  function alAlloy(r) {
    if (r.material_class !== "aluminium") return "";
    const m = String(r.material), ids = new Set(m.match(/(?<!\d)[1-8](?:\d{3}|[NA]\d\d)(?!\d)/g) || []);
    if (ids.size > 1 || (ids.size && /steel|copper|bronze/i.test(m))) return "dissimilar or several alloys";
    return ids.size ? [...ids][0] : m;
  }
  function surfaceOf(r) {
    const t = [...String(r.condition).matchAll(/SURF:([^;]+)/g)].map(m => m[1].toLowerCase());
    if (!t.length) return "not stated";
    const s = t.join(" ");
    if (/peen|blast/.test(s)) return "peened or blasted";
    if (/polish/.test(s)) return "polished";
    if (/machin|grind|edm|cut|erosion/.test(s)) return "machined or ground";
    if (/as-built/.test(s)) return "as-built";
    return "other finish";
  }
  function postOf(r) {
    const t = String(r.condition).split(";").map(x => x.trim());
    return t.includes("HIP") ? (t.includes("HT") ? "HIP and heat treated" : "HIP") : t.includes("HT") ? "heat treated" : "none stated";
  }
  function routeOf(r) {
    const s = `${r.process}; ${r.condition}`.toLowerCase();
    if (/laser beam weld|friction stir/.test(s)) return "welded or friction stir processed";
    if (/^am |lpbf/.test(s)) return "additively manufactured";
    if (/sinter/.test(s)) return "sintered";
    if (/roll|swag|forg|extru/.test(s)) return "melted and worked";
    if (/melt|cast|synthesis/.test(s)) return "melted or cast";
    return r.process || "not stated";
  }
  const R_BANDS = ["R < 0", "R = 0 to 0.15", "R = 0.15 to 0.5", "R above 0.5", "R > 1 (compression)", "R unknown"];
  const rBand = R => R_BANDS[R == null ? 5 : R < 0 ? 0 : R <= 0.15 ? 1 : R <= 0.5 ? 2 : R <= 1 ? 3 : 4];

  async function ensureTab(tab) {
    if (!state.data[tab]) {
      $("#count").textContent = "Loading data…";
      const rows = decode(await loadJSON(TABS[tab].file));
      for (const r of rows) {
        r.source = (state.sources[r.source_id] || {}).citation || r.source_id;
        r.series = r.series_id;
      }
      const names = materialNames(rows);
      for (const r of rows) r.alloy = names.get(r.material) || String(r.material).trim();
      state.data[tab] = rows;
    }
    return state.data[tab];
  }

  // ------------------------------------------------------------- facets
  function buildFacets() {
    const cfg = TABS[state.tab], rows = state.rows;
    const host = $("#facets");
    host.innerHTML = "";
    for (const f of cfg.facets) {
      const counts = new Map();
      for (const r of rows) counts.set(r[f], (counts.get(r[f]) || 0) + 1);
      const values = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
      if (!state.facets[f]) state.facets[f] = new Set();
      const sel = state.facets[f];
      const box = document.createElement("div");
      box.innerHTML = `<h3>${LABELS[f]}</h3>`;
      if (values.length > 8) {
        const s = document.createElement("input");
        s.className = "facet-search"; s.placeholder = `Filter ${values.length} values…`;
        s.addEventListener("input", () => {
          const q = s.value.toLowerCase();
          list.querySelectorAll("label").forEach(l => {
            l.style.display = l.dataset.v.toLowerCase().includes(q) ? "" : "none";
          });
        });
        box.appendChild(s);
      }
      const list = document.createElement("div");
      list.className = "facet";
      for (const v of values) {
        const lab = document.createElement("label");
        lab.dataset.v = v;
        const cb = document.createElement("input");
        cb.type = "checkbox"; cb.checked = sel.has(v);
        cb.addEventListener("change", () => { cb.checked ? sel.add(v) : sel.delete(v); refresh(); });
        lab.appendChild(cb);
        const t = document.createElement("span"); t.textContent = v || "(blank)";
        lab.appendChild(t);
        const c = document.createElement("span"); c.className = "c"; c.textContent = counts.get(v);
        lab.appendChild(c);
        list.appendChild(lab);
      }
      box.appendChild(list);
      const act = document.createElement("div");
      act.className = "facet-actions";
      act.innerHTML = `<a>clear</a><span class="note">${sel.size ? sel.size + " selected" : "all"}</span>`;
      act.querySelector("a").addEventListener("click", () => { sel.clear(); buildFacets(); refresh(); });
      box.appendChild(act);
      host.appendChild(box);
    }
  }

  function applyFilters() {
    const qm = $("#q-material").value.trim().toLowerCase();
    const qs = $("#q-source").value.trim().toLowerCase();
    const rmin = parseFloat($("#r-min").value), rmax = parseFloat($("#r-max").value);
    const fs = TABS[state.tab].facets.filter(f => state.facets[f] && state.facets[f].size);
    state.base = state.rows.filter(r => {
      for (const f of fs) if (!state.facets[f].has(r[f])) return false;
      if (qm && !String(r.material).toLowerCase().includes(qm)) return false;
      if (state.materialSet && !state.materialSet.has(r.material)) return false;
      if (qs && !String(r.source).toLowerCase().includes(qs)) return false;
      if (!isNaN(rmin) && !(r.R != null && r.R >= rmin)) return false;
      if (!isNaN(rmax) && !(r.R != null && r.R <= rmax)) return false;
      if (state.tab === "sn" && !ptwPass(r)) return false;
      return true;
    });
    state.filtered = state.base.filter(r => narrowPass(r));
  }

  // ------------------------------------------------------------- narrow down the current view
  // A row above the plot with the parameters that matter most in the current quick view: the first as
  // buttons (several can be on), the others as lists. Counts follow the other choices.
  const narrowKeys = () => ((state.preset && state.preset.narrow) || NARROW_DEFAULT).map(k => (Array.isArray(k) ? k : [k, LABELS[k]]));
  function narrowPass(r, except) {
    for (const [k, set] of Object.entries(state.narrow)) if (k !== except && set.size && !set.has(valueOf(k, r))) return false;
    return true;
  }
  const FIXED_ORDER = { R_band: R_BANDS, fy_band: window.FatCodes ? [...window.FatCodes.FY_BANDS.map(b => `fy ${b} MPa`), "fy unknown"] : [] };
  function narrowCounts(k) {
    const m = new Map();
    for (const r of state.base) if (narrowPass(r, k)) { const v = valueOf(k, r); m.set(v, (m.get(v) || 0) + 1); }
    for (const v of state.narrow[k] || []) if (!m.has(v)) m.set(v, 0);
    const e = [...m.entries()], ord = FIXED_ORDER[k];
    if (ord) return e.sort((a, b) => ord.indexOf(a[0]) - ord.indexOf(b[0]));
    if (k === "R") return e.sort((a, b) => (parseFloat(a[0].slice(4)) || 0) - (parseFloat(b[0].slice(4)) || 0));
    return e.sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), undefined, { numeric: true }));
  }
  function setNarrow(k, values) {
    if (values.length) state.narrow[k] = new Set(values); else delete state.narrow[k];
    // one value left in the colour parameter: colour by the next parameter that still varies
    const own = state.colorBefore || state.colorBy, one = state.narrow[own] && state.narrow[own].size === 1;
    const pooled = document.querySelector("input[name=scope]:checked").value === "pooled";
    applyFilters();
    const next = one && pooled && narrowKeys().map(x => x[0]).find(x => x !== own && TABS[state.tab].colorBy.includes(x)
      && new Set(state.filtered.map(r => valueOf(x, r))).size > 1);
    state.colorBefore = next ? own : null;
    state.colorBy = next || own;
    $("#color-by").value = state.colorBy;
    refresh();
  }
  function buildNarrow() {
    const host = $("#narrow"), focus = document.activeElement && host.contains(document.activeElement) ? document.activeElement.dataset.nk : null;
    const items = narrowKeys().map(([k, label]) => ({ k, label, vals: narrowCounts(k) })).filter(x => x.vals.length > 1 || state.narrow[x.k]);
    host.style.display = items.length ? "" : "none";
    host.innerHTML = "";
    if (!items.length) return;
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const nf = n => n.toLocaleString("en-US");
    const [first, ...rest] = items, sel = state.narrow[first.k] || new Set();
    const row = el("div", "narrow-row"); row.setAttribute("role", "group"); row.setAttribute("aria-label", first.label);
    row.appendChild(el("b", "", first.label));
    const chip = (text, n, on, fn, id) => {
      const b = el("button", "chip" + (on ? " on" : ""), text);
      b.type = "button"; b.setAttribute("aria-pressed", on); b.dataset.nk = id;
      if (n != null) b.appendChild(el("span", "", nf(n)));
      b.addEventListener("click", fn); row.appendChild(b);
    };
    chip("All", null, !sel.size, () => setNarrow(first.k, []), "all");
    const shown = first.vals.filter(([v], i) => i < NARROW_CHIPS || sel.has(v));
    for (const [v, n] of shown) chip(v, n, sel.has(v), () => setNarrow(first.k, sel.has(v) ? [...sel].filter(x => x !== v) : [...sel, v]), "c:" + v);
    const option = (s, v, text, on) => { const o = el("option", "", text); o.value = v; o.selected = !!on; s.appendChild(o); };
    const more = first.vals.filter(([v]) => !shown.some(x => x[0] === v));
    if (more.length) {
      const s = el("select"); s.setAttribute("aria-label", `More: ${first.label}`); s.dataset.nk = "more";
      option(s, "", `${more.length} more…`, true);
      more.sort((a, b) => String(a[0]).localeCompare(String(b[0]), undefined, { numeric: true })).forEach(([v, n], i) => option(s, i + 1, `${v} (${nf(n)})`));
      s.addEventListener("change", () => { if (s.value) setNarrow(first.k, [...sel, more[s.value - 1][0]]); });
      row.appendChild(s);
    }
    host.appendChild(row);
    const line = el("div", "narrow-row");
    for (const { k, label, vals } of rest) {
      const cur = state.narrow[k], lab = el("label", "", label), s = el("select", cur ? "on" : ""); s.dataset.nk = k;
      option(s, "", "all", !cur);
      vals.forEach(([v, n], i) => option(s, i + 1, `${v} (${nf(n)})`, cur && cur.has(v)));
      s.addEventListener("change", () => setNarrow(k, s.value ? [vals[s.value - 1][0]] : []));
      lab.appendChild(s); line.appendChild(lab);
    }
    if (Object.keys(state.narrow).length) {
      const b = el("button", "btn light small", "Clear"); b.type = "button"; b.dataset.nk = "clear";
      b.addEventListener("click", () => { state.narrow = {}; setNarrow(first.k, []); });
      line.appendChild(b);
    }
    if (line.children.length) host.appendChild(line);
    if (focus) { const f = [...host.querySelectorAll("[data-nk]")].find(e => e.dataset.nk === focus); if (f) f.focus(); }
  }

  // ----------------------------------- post-weld treatment class filter
  // Filters matching the grade-dependent classes: treatment (TIG dressing as in
  // Yıldırım 2015, HFMI as in Yıldırım and Marquis 2012), detail and yield band.
  function ptwPass(r) {
    const p = state.ptw, C = window.FatCodes;
    if (!p.treat && !p.det && p.band === "") return true;
    const t = treatOf(r);
    if (p.treat && (p.treat === "any" ? !t : t !== p.treat)) return false;
    if (p.det && C.detailKey(r.detail) !== p.det) return false;
    if (p.band !== "" && !(r.fy_MPa > 0 && C.fyBand(r.fy_MPa) === +p.band)) return false;
    return true;
  }
  function buildPtw() {
    const host = $("#ptw-box");
    if (state.tab !== "sn" || !window.FatCodes) { host.innerHTML = ""; return; }
    const p = state.ptw, C = window.FatCodes;
    const sel = (id, opts, v) => `<select id="${id}">` + opts.map(([k, l]) => `<option value="${k}" ${String(v) === String(k) ? "selected" : ""}>${l}</option>`).join("") + "</select>";
    host.innerHTML = `<h3>Post-weld treatment classes</h3>
      <div class="ptw">
        <label><span>Treatment</span> ${sel("ptw-treat", [["", "all data"], ["tig", "TIG dressing (Yıldırım 2015)"], ["hfmi", "HFMI (Yıldırım and Marquis 2012)"], ["any", "TIG or HFMI"]], p.treat)}</label>
        <label><span>Detail</span> ${sel("ptw-det", [["", "all"], ["long", "longitudinal attachment"], ["trans", "transverse non-load-carrying"], ["tjoint", "T-joint"], ["butt", "butt weld"]], p.det)}</label>
        <label><span>Yield strength f<sub>y</sub> (MPa)</span> ${sel("ptw-band", [["", "all"], ...C.FY_BANDS.map((b, i) => [i, b])], p.band)}</label>
        <p class="note">Selecting a treatment keeps TIG dressing (plain and robotised) or HFMI points, sets R to 0–0.15 and switches on the grade-dependent class curves.</p>
        <div id="ptw-sketch"></div>
      </div>`;
    const on = () => {
      const was = !!(p.treat || p.det || p.band !== "");
      p.treat = $("#ptw-treat").value; p.det = $("#ptw-det").value; p.band = $("#ptw-band").value;
      const now = !!(p.treat || p.det || p.band !== "");
      if (now && !was) {
        if ($("#r-min").value === "") $("#r-min").value = 0;
        if ($("#r-max").value === "") $("#r-max").value = 0.15;
        state.methods.add("hcy");
        if (state.colorBy === "material_class") { state.colorBy = "fy_band"; $("#color-by").value = "fy_band"; }
      }
      refresh();
    };
    const sketch = () => {
      if (window.FatSketch) $("#ptw-sketch").innerHTML = p.det ? FatSketch.figure(p.det)
        : `<div class="sketch-row small">${["long", "trans", "tjoint", "butt"].map((t) => FatSketch.figure(t)).join("")}</div>`;
    };
    sketch();
    for (const id of ["#ptw-treat", "#ptw-det", "#ptw-band"]) $(id).addEventListener("change", () => { on(); sketch(); });
  }

  // ------------------------------------------------------------- your own test series
  const COND = [["AW", "as-welded"], ["stress relieved", "welded, stress relieved"], ["TIG", "TIG dressed"], ["HFMI", "HFMI treated"], ["NW", "non-welded (base metal)"]];
  const DETAILS = ["transverse attachment", "transverse attachment (load-carrying)", "longitudinal attachment", "butt weld", "T-joint", "other"];
  const TEMPLATE = "stress_range_MPa,N,runout,R,thickness_mm,fy_MPa\n220,412000,0,0.1,10,700\n180,1050000,0,0.1,10,700\n150,2310000,0,0.1,10,700\n120,10000000,1,0.1,10,700\n";

  function userRows() {
    const c = state.userCfg, P = M.parseSeries(state.userText);
    const nw = c.cond === "NW", k = c.measure === "amp" ? 2 : 1;
    const num = v => (v === "" || v == null || isNaN(+v) ? null : +v);
    state.user = P.rows.map(r => ({
      dataset: "Your data", source_id: "user", source: "your data", series_id: "user", material: c.label || "Your data",
      material_class: "", process: nw ? "non-welded" : "welded", condition: nw ? "" : c.cond, detail: nw || c.detail === "other" ? "" : c.detail,
      R: r.R != null ? r.R : num(c.R), stress_range_MPa: r.S * k, N: r.N, runout: r.runout,
      thickness_mm: r.t != null ? r.t : num(c.t), fy_MPa: r.fy != null ? r.fy : num(c.fy), user: true,
    }));
    return P;
  }

  function saveUser() {
    try {
      if (state.userText.trim()) localStorage.setItem(USER_KEY, JSON.stringify({ text: state.userText, cfg: state.userCfg }));
      else localStorage.removeItem(USER_KEY);
    } catch (e) { /* storage blocked: keep in memory only */ }
  }

  function buildUser() {
    const host = $("#user-box");
    if (state.tab !== "sn") { host.innerHTML = ""; return; }
    const c = state.userCfg, open = !!state.user.length || state.userOpen;
    const opt = (list, v) => list.map(o => { const [k, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(k)}" ${k === v ? "selected" : ""}>${esc(l)}</option>`; }).join("");
    host.innerHTML = `<h3>Your test data</h3>
      <button class="btn small user-toggle" id="u-toggle">${state.user.length ? `★ ${state.user.length} of your tests plotted` : "Compare your own tests"}</button>
      <div class="user-form" style="display:${open ? "" : "none"}">
        <p class="note">Paste or open a CSV with stress, cycles and (optionally) run-out flag, R, thickness and yield strength. A header row may name the columns. <a id="u-tpl">Download a template</a>.</p>
        <textarea id="u-text" rows="6" placeholder="stress_range_MPa,N,runout\n220,412000,0\n150,2310000,0\n120,10000000,1">${esc(state.userText)}</textarea>
        <input type="file" id="u-file" accept=".csv,.txt,.tsv">
        <label><span>Name</span><input type="text" id="u-label" value="${esc(c.label)}"></label>
        <label><span>Condition</span><select id="u-cond">${opt(COND, c.cond)}</select></label>
        <label><span>Detail</span><select id="u-detail">${opt(DETAILS, c.detail)}</select></label>
        <label><span>Stress given as</span><select id="u-measure">${opt([["range", "range Δσ"], ["amp", "amplitude σa"]], c.measure)}</select></label>
        <div class="row3">
          <label><span>R</span><input type="number" step="0.1" id="u-R" value="${esc(c.R)}" placeholder="if not in file"></label>
          <label><span>t [mm]</span><input type="number" id="u-t" value="${esc(c.t)}" placeholder="—"></label>
          <label><span>f<sub>y</sub> [MPa]</span><input type="number" id="u-fy" value="${esc(c.fy)}" placeholder="—"></label>
        </div>
        <div class="row"><button class="btn small" id="u-plot">Plot and compare</button><button class="btn light small" id="u-clear">Clear</button></div>
        <p class="note" id="u-status"></p>
        <p class="note">Your data stay in this browser and are not uploaded or included in shared links.</p>
      </div>`;
    const form = host.querySelector(".user-form");
    $("#u-toggle").addEventListener("click", () => { state.userOpen = form.style.display === "none"; form.style.display = state.userOpen ? "" : "none"; });
    $("#u-tpl").addEventListener("click", () => download("fatlas-your-tests-template.csv", TEMPLATE));
    $("#u-file").addEventListener("change", async e => {
      const f = e.target.files[0]; if (!f) return;
      $("#u-text").value = await f.text();
    });
    const apply = () => {
      state.userText = $("#u-text").value;
      Object.assign(c, { label: $("#u-label").value.trim() || "Your data", cond: $("#u-cond").value, detail: $("#u-detail").value,
        measure: $("#u-measure").value, R: $("#u-R").value, t: $("#u-t").value, fy: $("#u-fy").value });
      const P = userRows();
      saveUser();
      if (state.user.length) {
        for (const id of ["iiw", "bayes"]) state.methods.add(id);
        if (c.cond !== "NW" || state.filtered.some(r => r.material_class === "steel")) state.methods.add("ec3");
      }
      buildUser();
      $("#u-status").textContent = state.user.length
        ? `${state.user.length} tests read (${state.user.filter(r => r.runout).length} run-outs)${P.skipped ? `, ${P.skipped} lines skipped` : ""}. Columns: ${P.columns.join(", ")}. Narrow the selection on the left to comparable tests.`
        : `No tests read${P.skipped ? ` (${P.skipped} lines without a positive stress and life)` : ""}.`;
      buildMethods(); runMethods();
    };
    $("#u-plot").addEventListener("click", apply);
    $("#u-clear").addEventListener("click", () => { state.userText = ""; state.user = []; saveUser(); state.userOpen = true; buildUser(); buildMethods(); runMethods(); });
  }

  // ------------------------------------------------------------- grouping
  const groupKey = r => valueOf(state.colorBy, r);
  function valueOf(k, r) {
    if (k === "material") return r.alloy || r.material || "(blank)";
    if (k === "R_band") return rBand(r.R);
    if (k === "al_alloy") return alAlloy(r) || "not aluminium";
    if (k === "surface") return surfaceOf(r);
    if (k === "post") return postOf(r);
    if (k === "route") return routeOf(r);
    if (k === "fy_band") return r.fy_MPa > 0 && window.FatCodes ? `fy ${window.FatCodes.FY_BANDS[window.FatCodes.fyBand(r.fy_MPa)]} MPa` : "fy unknown";
    if (k === "R") return r.R == null ? "R unknown" : `R = ${r.R}`;
    return r[k] || "(blank)";
  }

  function groups(rows) {
    const m = new Map();
    for (const r of rows) {
      const k = groupKey(r);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    }
    const sorted = [...m.entries()].sort((a, b) => b[1].length - a[1].length);
    const top = sorted.slice(0, MAX_GROUPS).map(([k, v], i) => ({ key: k, rows: v, color: PALETTE[i] }));
    const rest = sorted.slice(MAX_GROUPS).flatMap(([, v]) => v);
    if (rest.length) top.push({ key: `other (${sorted.length - MAX_GROUPS} groups)`, rows: rest, color: OTHER, other: true });
    return top;
  }

  // ------------------------------------------------------------- plotting
  const ampDiv = () => (state.tab === "sn" && $("#yaxis").value === "amp" ? 2 : 1);

  function hover(r) {
    const parts = [
      `<b>${esc(r.material)}</b> · ${esc(r.material_class)}`,
      [r.process, r.condition, r.detail].filter(Boolean).map(esc).join(" · "),
      r.R != null ? `R = ${r.R}` : "",
      esc(r.source),
    ];
    return parts.filter(Boolean).join("<br>");
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  }

  function axisTitles() {
    if (state.tab === "sn") return { x: "Cycles to failure N", y: ampDiv() === 2 ? "Stress amplitude σa [MPa]" : "Stress range Δσ [MPa]" };
    if (state.tab === "en") return { x: "Cycles to failure N", y: "Strain amplitude εa [–]" };
    return { x: "Stress intensity factor range ΔK [MPa·m^0.5]", y: "Crack growth rate da/dN [m/cycle]" };
  }

  function draw() {
    const cfg = TABS[state.tab];
    const showRO = $("#show-runouts").checked;
    const div = ampDiv();
    const traces = [];
    for (const g of groups(state.filtered)) {
      const fail = g.rows.filter(r => !r.runout), ro = g.rows.filter(r => r.runout);
      const mk = (rs, symbol, name, show) => ({
        type: "scattergl", mode: "markers", name, legendgroup: g.key, showlegend: show,
        x: rs.map(r => r[cfg.x]), y: rs.map(r => r[cfg.y] / div),
        text: rs.map(hover), hovertemplate: "%{text}<br>(%{x:.4g}, %{y:.4g})<extra></extra>",
        marker: { color: g.color, size: state.tab === "dadn" ? 4 : 6, symbol, opacity: 0.75,
          line: { width: symbol.includes("open") ? 1.5 : 0, color: g.color } },
      });
      traces.push(mk(fail, "circle", `${g.key} (${g.rows.length})`, true));
      if (showRO && ro.length) traces.push(mk(ro, "triangle-right-open", `${g.key} run-outs`, false));
    }
    if (state.tab === "sn" && state.user.length) {
      const u = state.user, lab = state.userCfg.label || "Your data";
      const mk = (rs, symbol, name, show) => ({
        type: "scatter", mode: "markers", name, legendgroup: "user", showlegend: show,
        x: rs.map(r => r.N), y: rs.map(r => r.stress_range_MPa / div),
        hovertemplate: `<b>${esc(lab)}</b><br>(%{x:.4g}, %{y:.4g})<extra></extra>`,
        marker: { color: USER_COLOR, size: 11, symbol, line: { width: 1.5, color: symbol.includes("open") ? USER_COLOR : "#fff" } },
      });
      const f = u.filter(r => !r.runout), ro = u.filter(r => r.runout);
      traces.push(mk(f, "star", `${lab} (${u.length})`, true));
      if (ro.length) traces.push(mk(ro, "triangle-right-open", `${lab} run-outs`, false));
    }
    // keep the axes on the data: steep fitted lines must not stretch the view
    let ylo = Infinity, yhi = -Infinity;
    for (const tr of traces) for (const v of tr.y) if (v > 0) { if (v < ylo) ylo = v; if (v > yhi) yhi = v; }
    traces.push(...state.fitTraces);
    const t = axisTitles();
    const layout = {
      margin: innerWidth < 700 ? { l: 56, r: 8, t: 24, b: 40 } : { l: 70, r: 20, t: 36, b: 55 },
      xaxis: { type: "log", title: t.x, exponentformat: "power", gridcolor: "#eceff3" },
      yaxis: { type: "log", title: t.y, exponentformat: "power", gridcolor: "#eceff3",
        ...(isFinite(ylo) ? { range: [Math.log10(ylo) - 0.15, Math.log10(yhi) + 0.15] } : {}) },
      legend: innerWidth < 700 ? { font: { size: 10 }, itemsizing: "constant", orientation: "h", x: 0, y: -0.22, yanchor: "top" }
        : { font: { size: 11 }, itemsizing: "constant" },
      hoverlabel: { align: "left" }, plot_bgcolor: "#fff", paper_bgcolor: "#fff",
    };
    Plotly.react("plot", traces, layout, { responsive: true, displaylogo: false,
      toImageButtonOptions: { format: "png", filename: "fatlas-plot", scale: 2 } });
    const nro = state.filtered.filter(r => r.runout).length;
    $("#count").textContent = `${state.filtered.length.toLocaleString()} points` +
      (state.tab !== "dadn" ? ` (${nro.toLocaleString()} run-outs)` : "") +
      ` · ${new Set(state.filtered.map(r => r.source_id)).size} sources`;
  }

  // ------------------------------------------------------------- methods
  function selectionFacts(rows) {
    const n = rows.length || 1;
    const share = pred => rows.filter(pred).length / n;
    return {
      n: rows.length,
      welded: share(r => r.process === "welded"),
      steel: share(r => r.material_class === "steel"),
      alu: share(r => r.material_class === "aluminium"),
      am: share(r => /^AM/.test(r.process)),
      fy: share(r => r.fy_MPa > 0 && r.R != null),
      treated: share(r => treatOf(r) != null),
      runouts: rows.filter(r => r.runout).length,
      lowRaw: share(r => r.process === "welded" && r.condition === "AW" && r.R != null && r.R < 0.5),
    };
  }

  /** Post-weld treatment covered by the grade-dependent classes. TIG welded
   *  joints, TIG after cracking and combined treatments are left out. */
  function treatOf(r) {
    const c = String(r.condition || "");
    if (/^TIG( \(Robotized\))?$/.test(c)) return "tig";
    if (/^(HFMI|UIT|UP|UIT \/ UP|UIT S1|HiFIT S1|HFIP C\d)$/.test(c)) return "hfmi";
    return null;
  }

  function methodDefs() {
    const f = selectionFacts(state.filtered);
    const welded = f.welded > 0.999, someWelded = f.welded > 0;
    const steel = f.steel > 0.999;
    if (state.tab === "sn") {
      const weldPrior = welded;
      const rsNote = f.lowRaw > 0.5 ? " Small as-welded specimens tested at R < 0.5 carry lower residual stresses than real structures; IIW asks to lower FAT from R = 0 tests by about 20 % (tick \"mean stress correction\")." : "";
      return [
        {
          id: "iiw", name: "IIW recommendations",
          status: welded && (steel || f.alu > 0.999) ? ["ok", "Welded joints, nominal stress range. Slope m = 3, 95 % survival at 75 % confidence, FAT class. Failures between 10⁴ and 10⁷ cycles and below yield." + rsNote]
            : someWelded ? ["warn", "Selection mixes welded and non-welded data; filter to welded joints for a valid FAT class."]
              : ["na", "IIW nominal-stress FAT classes apply to welded joints."],
          opts: [["free", "free slope", "checkbox"], ["ro", "include run-outs (censored)", "checkbox"],
            ["mean", "mean stress correction (R)", "checkbox"], ["thick", "thickness correction", "checkbox"]],
        },
        {
          id: "ec3", name: "Eurocode 3, EN 1993-1-9:2025",
          status: steel && f.am === 0 ? ["ok", "Steel constructional details. Characteristic Δσc at 2·10⁶ (m = 3), detail category; curve with m = 5 above 5·10⁶. Failures between 10⁴ and 10⁷ cycles and below yield." + rsNote.replace(/ \(tick[^)]*\)/, "")]
            : steel ? ["warn", "Additively manufactured steel is outside the scope of EN 1993-1-9:2025."]
              : ["na", "EN 1993-1-9:2025 covers structural steel details."],
          opts: [["ro", "include run-outs (censored)", "checkbox"], ["mean", "mean stress correction (R)", "checkbox"],
            ["thick", "thickness correction", "checkbox"]],
        },
        {
          id: "e739", name: "ASTM E739 regression",
          status: ["ok", `Linear log N – log S fit with 95 % confidence band. Run-outs are excluded${f.runouts ? ` (${f.runouts} here)` : ""}.`],
        },
        {
          id: "amf", name: "Yıldırım AM framework: SWT + yield correction + Bayesian",
          status: f.am > 0.999 && f.fy > 0.2 ? ["ok", `From the AM paper: life and yield filters, SWT load-ratio correction, yield strength correction (optimised α), Bayesian model with epistemic and aleatoric bands. Fit per material. ${Math.round(100 * f.fy)} % of points have yield strength and R; the rest are skipped.`]
            : f.fy > 0.2 ? ["warn", "Developed for additively manufactured alloys; other data can be run but are outside the paper's validation."]
              : ["na", "Needs yield strength and R for most points (the AM database has them)."],
          opts: [["exro", "exclude run-outs", "checkbox"]],
        },
        {
          id: "hcy", name: "Grade-dependent FAT classes for TIG and HFMI (Yıldırım 2015; Yıldırım and Marquis 2012)",
          status: f.treated > 0 ? ["ok", `Design curve of each detail and yield strength band (TIG m = 4, HFMI m = 5, 0 ≤ R ≤ 0.15) with the share of failures on or above it. ${Math.round(100 * f.treated)} % of the selection is TIG dressed or HFMI treated.`]
            : ["na", "Applies to TIG dressed and HFMI treated steel joints with known detail and yield strength."],
        },
        {
          id: "bayes", name: "Bayesian, censored run-outs",
          status: ["ok", "Run-outs enter as censored data. Prior on the slope m; 95 % survival at 75 % credibility."],
          opts: [["m0", "prior m", "number", weldPrior ? 3 : 6], ["sm", "± sd", "number", weldPrior ? 0.5 : 4]],
        },
      ];
    }
    if (state.tab === "en") {
      return [
        { id: "e739", name: "ASTM E739 regression", status: ["ok", "Linear log N – log εa fit with 95 % confidence band; run-outs excluded."] },
        { id: "bayes", name: "Bayesian, censored run-outs", status: ["ok", "Censored log-normal regression of log N on log εa."],
          opts: [["m0", "prior slope", "number", 2], ["sm", "± sd", "number", 5]] },
      ];
    }
    return [
      { id: "paris", name: "Paris law fit", status: ["ok", "Least-squares fit of log da/dN on log ΔK over the selection."] },
      {
        id: "pref", name: "IIW reference crack growth law",
        status: steel ? ["ok", "Steel: C = 1.65·10⁻¹¹, m = 3 (da/dN in m/cycle, ΔK in MPa√m)."] : f.alu > 0.999 ? ["ok", "Aluminium: C = 4.46·10⁻¹⁰, m = 3 (m/cycle, MPa√m)."]
          : ["na", "Reference laws are given for steel and aluminium."],
      },
    ];
  }

  // short plain-language description of each method, with the page that explains it
  const TIPS = {
    iiw: ["Fits log N against log Δσ with the slope fixed at m = 3 (or free), shifts the line down to 95 % survival at 75 % confidence and reads the stress range at 2·10⁶ cycles. That value is the FAT class.", "methods-iiw.html"],
    ec3: ["The Eurocode 3 version of the same idea: the characteristic stress range Δσc at 2·10⁶ cycles, rounded down to a detail category, with the design curve m = 3 up to 5·10⁶ cycles and m = 5 beyond.", "methods-ec3.html"],
    e739: ["Least-squares line through log N and log S with the confidence band of the mean curve. It describes the data; it is not a design curve. Run-outs are left out.", "methods-astm.html"],
    amf: ["The method of the AM paper: SWT correction brings all R ratios onto one curve, a yield strength correction removes part of the scatter between builds, and a Bayesian model gives the median curve with its uncertainty bands.", "methods-am.html"],
    hcy: ["Draws the FAT class proposed for each treatment (TIG, HFMI), detail and steel grade, and counts how many failures lie on or above it. Points above the curve mean the class is on the safe side for those tests.", "methods-iiw.html#grade"],
    bayes: ["Fits the S-N line by Bayesian inference. Run-outs count as 'life longer than tested' instead of being dropped, and a prior on the slope keeps small data sets from giving unrealistic slopes.", "methods-bayes.html"],
    paris: ["Straight line through log da/dN and log ΔK, giving the Paris constants C and m of the selection.", "methods-crack.html"],
    pref: ["The IIW design crack growth law (m = 3) for steel or aluminium, drawn for comparison with the data.", "methods-crack.html"],
  };

  function buildMethods() {
    const host = $("#methods");
    host.innerHTML = "";
    for (const d of methodDefs()) {
      const [st, why] = d.status;
      const el = document.createElement("div");
      el.className = "method" + (st === "na" ? " na" : "");
      const checked = state.methods.has(d.id) && st !== "na";
      const tip = TIPS[d.id];
      el.innerHTML = `<label><input type="checkbox" ${checked ? "checked" : ""} ${st === "na" ? "disabled" : ""}> ${d.name}${tip ? ` <span class="tip" tabindex="0" aria-label="${tip[0]}">?<span class="tip-box">${tip[0]} <a href="${tip[1]}">Read more</a></span></span>` : ""}</label>
        <div class="why ${st}">${why}</div>`;
      const cb = el.querySelector("input");
      cb.addEventListener("change", () => { cb.checked ? state.methods.add(d.id) : state.methods.delete(d.id); runMethods(); });
      if (d.opts) {
        const o = document.createElement("div");
        o.className = "opts";
        for (const [key, lab, type, def] of d.opts) {
          const id = `${d.id}.${key}`;
          if (state.opts[id] === undefined || !state.edited.has(id)) state.opts[id] = type === "checkbox" ? (state.opts[id] || false) : def;
          const inp = document.createElement("input");
          inp.type = type;
          if (type === "checkbox") inp.checked = state.opts[id]; else { inp.value = state.opts[id]; inp.step = "0.1"; }
          inp.addEventListener("change", () => {
            state.opts[id] = type === "checkbox" ? inp.checked : parseFloat(inp.value);
            state.edited.add(id);
            runMethods();
          });
          const l = document.createElement("label");
          l.style.fontWeight = "400";
          l.append(inp, " " + lab);
          o.appendChild(l);
        }
        el.appendChild(o);
      }
      host.appendChild(el);
    }
    buildOverlay();
  }

  function buildOverlay() {
    const host = $("#overlay-wrap");
    if (state.tab !== "sn") { host.innerHTML = ""; return; }
    const opt = list => `<option value="">none</option>` + list.map(v => `<option ${state.opts["ov." + (list === M.IIW_FAT ? "iiw" : "ec3")] == v ? "selected" : ""}>${v}</option>`).join("");
    host.innerHTML = `<b>Design curve overlay</b>
      <label>IIW FAT <select id="ov-iiw">${opt(M.IIW_FAT)}</select></label>
      <label>EN 1993-1-9:2025 category <select id="ov-ec3">${opt(M.EC3_CAT)}</select></label>`;
    $("#ov-iiw").addEventListener("change", e => { state.opts["ov.iiw"] = e.target.value; runMethods(); });
    $("#ov-ec3").addEventListener("change", e => { state.opts["ov.ec3"] = e.target.value; runMethods(); });
  }

  function fitGroups() {
    const user = state.tab === "sn" && state.user.length
      ? [{ key: state.userCfg.label || "Your data", rows: state.user, color: USER_COLOR, user: true }] : [];
    if (document.querySelector("input[name=scope]:checked").value === "pooled") {
      return [{ key: "Selection", rows: state.filtered, color: "#12161c" }, ...user];
    }
    return [...groups(state.filtered).filter(g => !g.other), ...user];
  }

  function thin(rows, max) {
    if (rows.length <= max) return { rows, thinned: false };
    const step = rows.length / max, out = [];
    for (let i = 0; i < max; i++) out.push(rows[Math.floor(i * step)]);
    return { rows: out, thinned: true };
  }

  let runToken = 0;
  function runMethods() {
    const token = ++runToken;
    state.results = []; state.fitTraces = [];
    const div = ampDiv();
    const tab = state.tab;
    const active = methodDefs().filter(d => state.methods.has(d.id) && d.status[0] !== "na");
    const jobs = [];
    const curveTrace = (c, g, name, dash, width = 2) => ({
      type: "scatter", mode: "lines", name, legendgroup: "fit-" + g.key, showlegend: false,
      x: c.N || c.dadN && c.dK, y: c.S ? c.S.map(v => v / div) : c.dadN,
      line: { color: g.color, dash, width }, hoverinfo: "name",
    });

    for (const g of fitGroups()) {
      if (tab === "sn") {
        const pts = g.rows.map(r => ({ S: r.stress_range_MPa, N: r.N, runout: r.runout, R: r.R, fy: r.fy_MPa,
          thickness: r.thickness_mm, detail: r.detail, condition: r.condition, process: r.process }))
          .filter(p => p.S > 0 && p.N > 0);
        // code fits: optional run-outs, mean stress and thickness corrections of the test stresses
        const codeFit = (code) => {
          const o = k => !!state.opts[code + "." + k];
          const c = M.correctTests(pts, { code, meanStress: o("mean"), thickness: o("thick") });
          const r = code === "iiw" ? M.iiw(c.points, { free: o("free"), runouts: o("ro") }) : M.ec3(c.points, { runouts: o("ro") });
          if (r.ok) {
            const notes = [];
            if (o("mean")) notes.push(c.nMean ? `mean stress correction on ${c.nMean} points (${code === "iiw" ? "as-welded, IIW Eq. 3.4" : "stress-relieved or non-welded at R < 0, EN 1993-1-9 7.2.1"})` : "mean stress correction applies to none of these points");
            if (o("thick")) notes.push(c.nThick ? `thickness correction on ${c.nThick} points thicker than 25 mm (${code === "iiw" ? "IIW Eq. 3.7, Table 3.6" : "k_s, transverse butt welds"})` : "thickness correction applies to none of these points");
            if (notes.length) r.note = [r.note, notes.join("; ")].filter(Boolean).join("; ");
          }
          return r;
        };
        for (const d of active) {
          if (d.id === "hcy") { jobs.push(() => runHcy(d, g, div)); continue; }
          jobs.push(() => {
            let r;
            if (d.id === "iiw") r = codeFit("iiw");
            if (d.id === "ec3") r = codeFit("ec3");
            if (d.id === "e739") r = M.astmE739(pts);
            if (d.id === "bayes") {
              const t = thin(pts, BAYES_MAX);
              r = M.bayesCensored(t.rows, { m0: state.opts["bayes.m0"], sm: state.opts["bayes.sm"] });
              if (r.ok && t.thinned) r.note = `fitted to ${BAYES_MAX} of ${pts.length} points`;
            }
            if (d.id === "amf") {
              const ap = g.rows.map(x => ({ Sa: x.stress_range_MPa / 2, N: x.N, R: x.R, fy: x.fy_MPa, runout: x.runout }))
                .filter(x => x.fy > 0 && x.R != null && x.R < 1 && x.Sa > 0 && x.N > 0);
              const t = thin(ap, 3000);
              r = M.amFramework(t.rows, { iters: t.rows.length > 1500 ? 4000 : 8000, excludeRunouts: !!state.opts["amf.exro"] });
              if (r.ok && t.thinned) r.note = `fitted to 3000 of ${ap.length} points`;
              record(d, g, r);
              if (!r.ok) return;
              const k = div === 2 ? 1 : 2;        // curves are amplitudes; plot in the displayed measure
              const tr = (c, name, dash, w = 2) => ({ type: "scatter", mode: "lines", name, showlegend: false,
                x: c.N, y: c.S.map(v => v * k), line: { color: g.color, dash, width: w }, hoverinfo: "name" });
              state.fitTraces.push({ type: "scattergl", mode: "markers", name: r.alpha >= 5e-4 ? `${g.key}: corrected (SWT + yield)` : `${g.key}: corrected (SWT; yield correction off, α = 0)`,
                x: r.corrected.map(p => p.N), y: r.corrected.map(p => p.Sc * k), showlegend: true,
                marker: { color: g.color, symbol: "x", size: 5, opacity: 0.6 }, hoverinfo: "name" });
              state.fitTraces.push(tr(r.curves.mean, `AM framework: ${g.key} posterior mean`, "solid", 3));
              state.fitTraces.push(tr(r.curves.elo, `AM framework: ${g.key} epistemic 95 %`, "dot", 1.5));
              state.fitTraces.push(tr(r.curves.ehi, `AM framework: ${g.key} epistemic 95 %`, "dot", 1.5));
              state.fitTraces.push(tr(r.curves.plo, `AM framework: ${g.key} predictive 95 % (aleatoric + epistemic)`, "dash", 1.5));
              state.fitTraces.push(tr(r.curves.phi, `AM framework: ${g.key} predictive 95 % (aleatoric + epistemic)`, "dash", 1.5));
              state.fitTraces.push(tr(r.curves.ref, `AM framework: ${g.key} reference S-N (SWT, robust fit)`, "longdashdot", 1.5));
              r.S2e6 *= 2; r.S2e6k *= 2;          // table shows ranges; renderResults divides for amplitude view
              r.m = r.ref.m;
              r.s = null;
              r.nFail = r.nUsed; r.nRunout = 0;
              r.note = `${r.note ? r.note + "; " : ""}${r.alpha >= 5e-4 ? `α = ${r.alpha.toFixed(4)}` : "yield strength correction gives no improvement for this selection (α = 0) and is switched off"}, ref. σa,50 = ${r.ref.S50.toFixed(0)} MPa, ` +
                `${(100 * r.coverage).toFixed(0)} % of points inside the 95 % band, BLR benchmark σa = ${r.blrS2e6.toFixed(0)} MPa`;
              return;
            }
            if (d.id === "bayes" && r.ok && methodDefs()[0].status[0] !== "na" && r.S2e6k) {
              r.cls = M.classBelow(r.S2e6k, M.IIW_FAT); r.approx = true;
            }
            record(d, g, r);
            if (!r.ok) return;
            const st = LINE_STYLE[d.id];
            if (d.id === "ec3") {
              // draw the resulting EN 1993-1-9:2025 design curve for the evaluated category
              const cat = r.cls || 36, Ns = [];
              for (let i = 0; i <= 60; i++) Ns.push(10 ** (3.5 + 5.5 * i / 60));
              state.fitTraces.push({ type: "scatter", mode: "lines", name: `${d.name}: ${g.key} Δσc ${cat}`, showlegend: false,
                x: Ns, y: Ns.map(n => M.ec3CurveS(cat, n) / div), line: { color: g.color, dash: st.char, width: 2 }, hoverinfo: "name" });
              return;
            }
            state.fitTraces.push(curveTrace(r.curves.mean, g, `${d.name}: ${g.key} mean`, st.mean, st.w));
            if (r.curves.char) state.fitTraces.push(curveTrace(r.curves.char, g, `${d.name}: ${g.key} characteristic`, st.char));
            if (r.curves.lower) {
              state.fitTraces.push(curveTrace(r.curves.lower, g, `${d.name}: ${g.key} 95 % band`, "dot", 1));
              state.fitTraces.push(curveTrace(r.curves.upper, g, `${d.name}: ${g.key} 95 % band`, "dot", 1));
            }
          });
        }
      } else if (tab === "en") {
        const pts = g.rows.map(r => ({ E: r.strain_amp, N: r.N, runout: r.runout })).filter(p => p.E > 0 && p.N > 0);
        for (const d of active) {
          jobs.push(() => {
            const r = d.id === "e739" ? M.astmE739(pts, { xKey: "E" })
              : M.bayesCensored(thin(pts, BAYES_MAX).rows, { xKey: "E", m0: state.opts["bayes.m0"], sm: state.opts["bayes.sm"] });
            record(d, g, r);
            if (!r.ok) return;
            const toE = c => ({ N: c.N, S: c.S });   // S holds the x quantity (strain) here
            state.fitTraces.push(curveTrace(toE(r.curves.mean), g, `${d.name}: ${g.key}`, "solid"));
            if (r.curves.lower) {
              state.fitTraces.push(curveTrace(toE(r.curves.lower), g, `${d.name}: band`, "dot", 1));
              state.fitTraces.push(curveTrace(toE(r.curves.upper), g, `${d.name}: band`, "dot", 1));
            }
          });
        }
      } else {
        const pts = g.rows.map(r => ({ dK: r.dK_MPa_sqrtm, dadN: r.dadN_m_per_cycle }));
        for (const d of active) {
          if (d.id !== "paris") continue;
          jobs.push(() => {
            const r = M.paris(pts);
            record(d, g, r);
            if (r.ok) state.fitTraces.push({ type: "scatter", mode: "lines", name: `Paris fit: ${g.key}`, showlegend: false,
              x: r.curves.mean.dK, y: r.curves.mean.dadN, line: { color: g.color, width: 2 }, hoverinfo: "name" });
          });
        }
      }
    }

    // reference / design curves
    jobs.push(() => {
      if (tab === "sn") {
        const Ns = []; for (let i = 0; i <= 60; i++) Ns.push(10 ** (3.5 + 5.5 * i / 60));
        const fat = state.opts["ov.iiw"], cat = state.opts["ov.ec3"];
        if (fat) state.fitTraces.push({ type: "scatter", mode: "lines", name: `IIW FAT ${fat}`, x: Ns,
          y: Ns.map(n => M.iiwCurveS(+fat, n) / div), line: { color: "#000", width: 2.5 } });
        if (cat) state.fitTraces.push({ type: "scatter", mode: "lines", name: `EN 1993-1-9:2025 Δσc = ${cat}`, x: Ns,
          y: Ns.map(n => M.ec3CurveS(+cat, n) / div), line: { color: "#555", width: 2.5, dash: "dashdot" } });
      }
      if (tab === "dadn" && state.methods.has("pref")) {
        const f = selectionFacts(state.filtered);
        const ref = M.parisRef(f.steel > 0.999 ? "steel" : f.alu > 0.999 ? "aluminium" : "");
        if (ref) state.fitTraces.push({ type: "scatter", mode: "lines", name: `${ref.ref}: C = ${ref.C}, m = ${ref.m}`,
          x: ref.curve.dK, y: ref.curve.dadN, line: { color: "#000", width: 2.5 } });
      }
    });

    $("#busy").textContent = jobs.length > 1 ? "Computing…" : "";
    let i = 0;
    (function next() {
      if (token !== runToken) return;
      if (i < jobs.length) { jobs[i++](); setTimeout(next, 0); return; }
      $("#busy").textContent = "";
      renderResults(); renderUserCompare(); draw(); saveView();
    })();
  }

  /** Grade-dependent classes: one curve per treatment, detail and yield band. */
  function runHcy(d, g, div) {
    const C = window.FatCodes, parts = new Map();
    for (const r of g.rows) {
      const t = treatOf(r), det = C.detailKey(r.detail);
      if (!t || !det || !(r.fy_MPa > 0) || !(r.stress_range_MPa > 0) || !(r.N > 0)) continue;
      if (r.R == null || r.R < 0 || r.R > 0.15) continue;
      const c = C.hcyClass(t, det, r.fy_MPa);
      const key = `${t}|${det}|${C.fyBand(r.fy_MPa)}`;
      if (!parts.has(key)) parts.set(key, { t, det, c, band: C.FY_BANDS[C.fyBand(r.fy_MPa)], rows: [] });
      parts.get(key).rows.push(r);
    }
    if (!parts.size) { record(d, g, { ok: false, reason: "no TIG or HFMI points with detail, yield strength and 0 ≤ R ≤ 0.15" }); return; }
    const names = { long: "longitudinal", trans: "transverse", tjoint: "T-joint", butt: "butt" };
    for (const p of parts.values()) {
      const label = `${g.key} · ${p.t === "tig" ? "TIG" : "HFMI"} ${names[p.det]}, fy ${p.band}`;
      const fails = p.rows.filter(r => !r.runout);
      if (!p.c) { record(d, { ...g, key: label }, { ok: false, reason: `no class proposed (${p.rows.length} points)` }); continue; }
      const { fat, m } = p.c, Sk = fat * (2e6 / 1e7) ** (1 / m);
      const curveS = n => n <= 1e7 ? fat * (2e6 / n) ** (1 / m) : Sk;
      const above = fails.filter(r => r.stress_range_MPa >= curveS(r.N)).length;
      const Ns = []; for (let i = 0; i <= 60; i++) Ns.push(10 ** (3.5 + 5.5 * i / 60));
      state.fitTraces.push({ type: "scatter", mode: "lines", name: `${label}: FAT ${fat}, m = ${m}`, showlegend: false,
        x: Ns, y: Ns.map(n => curveS(n) / div), line: { color: g.color, dash: p.t === "tig" ? "solid" : "dot", width: 2 }, hoverinfo: "name" });
      record(d, { ...g, key: label }, { ok: true, nFail: fails.length, nRunout: p.rows.length - fails.length, m,
        S2e6: undefined, S2e6k: fat, cls: fat, clsLabel: "FAT " + fat,
        note: `${above} of ${fails.length} failures on or above the curve` + (p.c.status ? `; status ${p.c.status}` : "") + ` (${p.c.ref})` });
    }
  }

  /** Your series against the pooled selection: share of your failures on or above the selection's
   *  characteristic (IIW, Bayesian) or design (EC3) curve, and the class your own series gives. */
  function renderUserCompare() {
    const host = $("#user-compare");
    if (state.tab !== "sn" || !state.user.length) { host.innerHTML = ""; return; }
    const lab = esc(state.userCfg.label || "Your data");
    const pooled = document.querySelector("input[name=scope]:checked").value === "pooled";
    const fails = state.user.filter(r => !r.runout && r.N >= 1e4 && r.N <= 1e7);
    const lines = [];
    for (const id of ["iiw", "ec3", "bayes"]) {
      const sel = state.results.find(x => x.id === id && !x.user && x.group === "Selection");
      const own = state.results.find(x => x.id === id && x.user);
      if (!sel && !own) continue;
      const name = { iiw: "IIW", ec3: "EN 1993-1-9:2025", bayes: "Bayesian" }[id];
      let txt = `<b>${name}</b>: `;
      if (sel && sel.r.ok && pooled) {
        const r = sel.r;
        const curve = id === "ec3" ? (n => M.ec3CurveS(r.cls || 36, n)) : (n => r.S2e6k * (2e6 / n) ** (1 / r.m));
        const above = fails.filter(p => p.stress_range_MPa >= curve(p.N)).length;
        const ref = id === "ec3" ? `design curve of the selection (Δσc ${r.cls || "below 36"})` : `characteristic curve of the selection (${fmt(r.S2e6k, 0)} MPa at 2·10⁶)`;
        txt += `${above} of ${fails.length} of your failures (10⁴–10⁷ cycles) lie on or above the ${ref}. `;
      }
      if (own) txt += own.r.ok
        ? `Your series alone gives ${id === "ec3" ? "Δσc " + (own.r.cls || "below 36") : (id === "iiw" ? "FAT " + (own.r.cls || "below lowest") : fmt(own.r.S2e6k, 0) + " MPa characteristic at 2·10⁶")} from ${own.r.nFail} failures.`
        : `Your series alone: ${esc(own.r.reason)}.`;
      lines.push(`<li>${txt}</li>`);
    }
    host.innerHTML = `<div class="user-compare"><b style="color:${USER_COLOR}">★ ${lab} compared with the selection</b>` +
      (lines.length ? `<ul>${lines.join("")}</ul>` : `<p class="note">Tick IIW, Eurocode 3 or Bayesian above to compare your series with the selected tests.</p>`) +
      (!pooled && lines.length ? `<p class="note">Switch to "Fit pooled selection" to count your points against the selection's curve.</p>` : "") + `</div>`;
  }

  function record(def, g, r) {
    state.results.push({ method: def.name, id: def.id, group: g.key, color: g.color, user: !!g.user, r });
  }

  const fmt = (v, d = 1) => (v == null || !isFinite(v) ? "–" : Number(v).toFixed(d));

  function renderResults() {
    const tab = state.tab, div = ampDiv();
    const tbl = $("#results");
    if (!state.results.length) {
      tbl.innerHTML = "";
      $("#res-note").textContent = "Tick one or more methods above to fit the current selection.";
      return;
    }
    const sLab = div === 2 ? "σa" : "Δσ";
    let head, rows;
    if (tab === "sn") {
      head = ["Method", "Group", "Failures", "Run-outs", "m", `${sLab} at 2·10⁶, mean [MPa]`, `${sLab} at 2·10⁶, characteristic [MPa]`, "Class", "s (log N)", "Note"];
      rows = state.results.map(({ method, group, color, r }) => r.ok ? [
        method, `<span class="swatch" style="background:${color}"></span>${esc(group)}`, r.nFail, r.nRunout,
        fmt(r.m, 2) + (r.mCI ? ` [${fmt(r.mCI[0], 2)}, ${fmt(r.mCI[1], 2)}]` : ""),
        fmt(r.S2e6 / div), fmt(r.S2e6k != null ? r.S2e6k / div : null),
        r.clsLabel ? r.clsLabel : r.cls ? (r.approx ? "≈ FAT " : method.startsWith("IIW") ? "FAT " : "Δσc ") + r.cls : (r.cls === null ? "below lowest" : "–"),
        fmt(r.s, 3), esc(r.note || (r.r2 != null ? `R² = ${r.r2.toFixed(3)}` : "")),
      ] : [method, esc(group), "–", "–", "–", "–", "–", "–", "–", esc(r.reason)]);
    } else if (tab === "en") {
      head = ["Method", "Group", "Failures", "Run-outs", "Slope (log N per log ε)", "s (log N)", "Note"];
      rows = state.results.map(({ method, group, color, r }) => r.ok ? [
        method, `<span class="swatch" style="background:${color}"></span>${esc(group)}`, r.nFail, r.nRunout,
        fmt(-r.m, 2) + (r.mCI ? ` [${fmt(-r.mCI[1], 2)}, ${fmt(-r.mCI[0], 2)}]` : ""), fmt(r.s, 3),
        r.r2 != null ? `R² = ${r.r2.toFixed(3)}` : "",
      ] : [method, esc(group), "–", "–", "–", "–", esc(r.reason)]);
    } else {
      head = ["Method", "Group", "Points", "C [m/cycle, MPa√m]", "m", "s (log da/dN)", "R²"];
      rows = state.results.map(({ method, group, color, r }) => r.ok ? [
        method, `<span class="swatch" style="background:${color}"></span>${esc(group)}`, r.n,
        r.C.toExponential(3), fmt(r.m, 3), fmt(r.s, 3), fmt(r.r2, 3),
      ] : [method, esc(group), "–", "–", "–", "–", esc(r.reason)]);
    }
    tbl.innerHTML = `<thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>` +
      rows.map(r => `<tr>${r.map((c, i) => `<td class="${i >= 2 && i < r.length - 1 ? "num" : ""}">${c}</td>`).join("")}</tr>`).join("") + "</tbody>";
    $("#res-note").textContent = tab === "sn"
      ? "Characteristic values: 95 % survival probability at 75 % confidence (IIW, EN 1993-1-9:2025) or 75 % posterior credibility (Bayesian). Lines: IIW mean solid, characteristic dashed; EN 1993-1-9:2025 design curve dash-dot; ASTM E739 thin solid with dotted 95 % band; Bayesian median long-dash. Hover a line for its name."
      : "";
  }

  // ------------------------------------------------------------- downloads
  function csv(rows, cols) {
    const q = v => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [cols.join(","), ...rows.map(r => cols.map(c => q(r[c])).join(","))].join("\n");
  }

  function download(name, text) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  $("#dl-data").addEventListener("click", async () => {
    // every row carries its publication (citation, DOI) and the licence of its data set
    if (!state.datasetsMeta) { try { state.datasetsMeta = await loadJSON("data/datasets.json"); } catch (e) { state.datasetsMeta = {}; } }
    const rows = state.filtered.map(r => {
      const s = state.sources[r.source_id] || {}, d = state.datasetsMeta[r.dataset] || {};
      return { ...r, citation: s.citation || r.source || "", doi: s.doi || "", dataset_licence: d.licence || (r.dataset === "Your data" ? "your own data" : "") };
    });
    const cols = Object.keys(rows[0] || {}).filter(c => c !== "series" && c !== "source" && c !== "alloy");
    download(`fatlas-${state.tab}-selection.csv`, csv(rows, cols));
  });
  $("#dl-res").addEventListener("click", () => {
    const rows = state.results.map(({ method, group, r }) => ({
      method, group, ok: r.ok, n_fail: r.nFail ?? r.n, n_runout: r.nRunout, m: r.m, C: r.C,
      S2e6_mean: r.S2e6, S2e6_char: r.S2e6k, class: r.cls, s_log: r.s, note: r.note || r.reason || "",
    }));
    download(`fatlas-${state.tab}-results.csv`, csv(rows, Object.keys(rows[0] || { method: 1 })));
  });

  // ------------------------------------------------------------- wiring
  function refresh() {
    applyFilters();
    buildNarrow();
    buildMethods();
    runMethods();
  }

  function buildColorBy() {
    const s = $("#color-by");
    s.innerHTML = TABS[state.tab].colorBy.map(k => `<option value="${k}">${LABELS[k]}</option>`).join("");
    if (!TABS[state.tab].colorBy.includes(state.colorBy)) state.colorBy = TABS[state.tab].defaultColor;
    s.value = state.colorBy;
  }

  function resetFilters() {
    showPresetSketch(null);
    state.preset = null; state.narrow = {}; state.colorBefore = null;
    state.facets = {};
    state.ptw = { treat: "", det: "", band: "" };
    state.edited.clear();
    state.materialSet = null;
    $("#q-material").value = ""; $("#q-source").value = "";
    $("#r-min").value = ""; $("#r-max").value = "";
  }

  async function setTab(tab, keep) {
    state.tab = tab;
    document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
    $("#yaxis-wrap").style.display = tab === "sn" ? "" : "none";
    if (!keep) { resetFilters(); state.methods.clear(); }
    state.rows = await ensureTab(tab);
    if (location.hash.slice(1) !== tab) history.replaceState(null, "", location.search + "#" + tab);
    buildColorBy();
    buildFacets();
    buildPtw();
    buildUser();
    buildPresets();
    refresh();
  }

  function showPresetSketch(p) {
    const host = $("#preset-sketch");
    if (!host) return;
    host.innerHTML = p && p.sketches && window.FatSketch
      ? p.sketches.map(row => `<div class="sketch-row">${row.map(t => FatSketch.figure(t)).join("")}</div>`).join("") +
        (p.sketchNote ? `<p class="small muted">${p.sketchNote}</p>` : "")
      : "";
  }

  async function applyPreset(p) {
    resetFilters();
    showPresetSketch(p);
    state.preset = p;
    state.methods = new Set(p.methods || []);
    if (p.color) state.colorBy = p.color;
    if (state.tab !== p.tab) { state.tab = p.tab; }
    state.rows = await ensureTab(p.tab);
    for (const [f, pred] of Object.entries(p.facets || {})) {
      state.facets[f] = new Set(state.rows.map(r => r[f]).filter(pred));
    }
    if (p.material) $("#q-material").value = p.material;
    if (p.R) { $("#r-min").value = p.R[0]; $("#r-max").value = p.R[1]; }
    if (p.materials) state.materialSet = new Set(p.materials);
    if (p.ptw) Object.assign(state.ptw, p.ptw);
    document.querySelector(`input[name=scope][value=${p.scope || "pooled"}]`).checked = true;
    $("#yaxis").value = p.yaxis || "range";
    await setTab(p.tab, true);
  }

  // ------------------------------------------------------------- shareable links
  // The view (tab, filters, colours, methods and options) is kept in ?s= so a copied link reopens it.
  // Your own test series are never written to the link.
  const b64 = { enc: o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
    dec: t => JSON.parse(decodeURIComponent(escape(atob(t.replace(/-/g, "+").replace(/_/g, "/"))))) };
  function viewState() {
    const v = { t: state.tab };
    const f = {};
    for (const [k, set] of Object.entries(state.facets)) if (set && set.size && TABS[state.tab].facets.includes(k)) f[k] = [...set];
    if (Object.keys(f).length) v.f = f;
    if ($("#q-material").value) v.qm = $("#q-material").value;
    if ($("#q-source").value) v.qs = $("#q-source").value;
    if ($("#r-min").value !== "" || $("#r-max").value !== "") v.r = [$("#r-min").value, $("#r-max").value];
    if (state.ptw.treat || state.ptw.det || state.ptw.band !== "") v.p = state.ptw;
    if (state.materialSet) v.ms = [...state.materialSet];
    if (state.preset) v.q = slugOf(state.preset.name);
    if (Object.keys(state.narrow).length) v.n = Object.fromEntries(Object.entries(state.narrow).map(([k, x]) => [k, [...x]]));
    v.c = state.colorBy;
    if (state.colorBefore) v.cb = state.colorBefore;
    if ($("#yaxis").value !== "range") v.y = $("#yaxis").value;
    const sc = document.querySelector("input[name=scope]:checked").value;
    if (sc !== "pooled") v.sc = sc;
    if (state.methods.size) v.m = [...state.methods];
    const o = {};
    for (const [k, val] of Object.entries(state.opts)) if ((state.edited.has(k) || k.startsWith("ov.")) && val !== "" && val != null) o[k] = val;
    if (Object.keys(o).length) v.o = o;
    if (!$("#show-runouts").checked) v.ro = 0;
    return v;
  }
  function viewURL() {
    const u = new URL(location.href);
    u.search = ""; u.hash = state.tab;
    const v = viewState();
    if (Object.keys(v).length > 2 || v.c !== TABS[state.tab].defaultColor) u.searchParams.set("s", b64.enc(v));
    return u.toString();
  }
  function saveView() {
    const u = viewURL();
    if (u !== location.href) history.replaceState(null, "", u);
  }
  async function restoreView(v) {
    resetFilters();
    const tab = TABS[v.t] ? v.t : "sn";
    state.rows = await ensureTab(tab);
    for (const [k, vals] of Object.entries(v.f || {})) state.facets[k] = new Set(vals);
    $("#q-material").value = v.qm || ""; $("#q-source").value = v.qs || "";
    if (v.r) { $("#r-min").value = v.r[0]; $("#r-max").value = v.r[1]; }
    if (v.p) Object.assign(state.ptw, v.p);
    if (v.ms) state.materialSet = new Set(v.ms);
    state.preset = PRESETS.find(p => p.tab === tab && slugOf(p.name) === v.q) || null;
    showPresetSketch(state.preset);
    for (const [k, vals] of Object.entries(v.n || {})) if (LABELS[k] && Array.isArray(vals)) state.narrow[k] = new Set(vals);
    if (v.c) state.colorBy = v.c;
    if (TABS[tab].colorBy.includes(v.cb)) state.colorBefore = v.cb;
    $("#yaxis").value = v.y || "range";
    document.querySelector(`input[name=scope][value=${v.sc === "groups" ? "groups" : "pooled"}]`).checked = true;
    state.methods = new Set(v.m || []);
    for (const [k, val] of Object.entries(v.o || {})) { state.opts[k] = val; if (!k.startsWith("ov.")) state.edited.add(k); }
    $("#show-runouts").checked = v.ro !== 0;
    await setTab(tab, true);
  }
  $("#copy-link").addEventListener("click", async () => {
    const u = viewURL(), b = $("#copy-link");
    try { await navigator.clipboard.writeText(u); b.textContent = "Link copied"; }
    catch (e) { b.textContent = "Link is in the address bar"; }
    history.replaceState(null, "", u);
    setTimeout(() => { b.textContent = "Copy link to this view"; }, 2000);
  });

  const slugOf = s => s.toLowerCase().replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  function buildPresets() {
    const host = $("#presets");
    host.innerHTML = "";
    for (const p of PRESETS.filter(p => p.tab === state.tab)) {
      const b = document.createElement("button");
      b.textContent = p.name;
      if (p === state.preset) { b.className = "on"; b.setAttribute("aria-pressed", "true"); }
      b.addEventListener("click", () => applyPreset(p));
      host.appendChild(b);
    }
  }

  document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => setTab(b.dataset.tab)));
  $("#color-by").addEventListener("change", e => { state.colorBy = e.target.value; state.colorBefore = null; refresh(); });
  $("#yaxis").addEventListener("change", () => { renderResults(); runMethods(); });
  $("#show-runouts").addEventListener("change", draw);
  document.querySelectorAll("input[name=scope]").forEach(r => r.addEventListener("change", runMethods));
  let deb;
  for (const id of ["#q-material", "#q-source", "#r-min", "#r-max"]) {
    $(id).addEventListener("input", () => { clearTimeout(deb); deb = setTimeout(refresh, 250); });
  }
  $("#reset").addEventListener("click", () => { resetFilters(); state.methods.clear(); buildFacets(); buildPtw(); buildPresets(); refresh(); });

  (async function init() {
    try {
      const src = await loadJSON("data/sources.json");
      for (const s of src) state.sources[s.source_id] = s;
      try {
        const saved = JSON.parse(localStorage.getItem(USER_KEY) || "null");
        if (saved && saved.text) { state.userText = saved.text; Object.assign(state.userCfg, saved.cfg || {}); userRows(); }
      } catch (e) { /* ignore unreadable storage */ }
      const qp = new URLSearchParams(location.search);
      let shared = null;
      try { shared = qp.get("s") ? b64.dec(qp.get("s")) : null; } catch (e) { shared = null; }
      if (shared) { await restoreView(shared); return; }
      const tab = TABS[location.hash.slice(1)] ? location.hash.slice(1) : "sn";
      await setTab(tab);
      const view = qp.get("view");
      const pv = view && PRESETS.find(p => p.tab === tab && slugOf(p.name) === view);
      if (pv) applyPreset(pv);
    } catch (e) {
      $("#count").textContent = "Could not load data: " + e.message;
      console.error(e);
    }
  })();
})();
