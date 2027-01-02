/* FATLAS local stress page: input checks, IIW classes and lives. Pure functions, usable in node for tests.
 * The stress factors Khs and Kn come from the FE model (assets/fe/weldfe.py, weldfe3d.py) for a nominal stress of 1 MPa. */
(function (root) {
  "use strict";
  const C = typeof module !== "undefined" && module.exports ? require("./local-classes.js") : root.FatLocalClasses;
  const R_REF = 1;                                 // reference radius, mm
  const GAP_MIN = 5 * R_REF;                       // shortest root face that takes the root hole of 2 mm at each end

  const FIELDS = {
    t: { name: "Plate thickness t", unit: "mm" },
    W: { name: "Plate width W", unit: "mm" },
    La: { name: "Attachment length L<sub>a</sub>", unit: "mm" },
    s: { name: "Attachment thickness s", unit: "mm" },
    H: { name: "Attachment height H", unit: "mm" },
    lh: { name: "Weld leg length on the plate l<sub>h</sub>", unit: "mm" },
    h: { name: "Weld cap height h", unit: "mm" },
    theta: { name: "Flank angle θ", unit: "°" },
    gap: { name: "Unfused root face 2a (0 = full penetration)", unit: "mm" },
  };
  const DETAILS = {
    trans: { name: "Transverse attachment, both sides, axial", fields: ["t", "s", "H", "lh", "theta", "gap"], kind: "under",
      defaults: { t: 12, s: 12, H: 50, lh: 5.66, theta: 45, gap: 0 }, fixed: { joint: "fillet", sides: 2 }, loads: ["axial"] },
    cross: { name: "Cruciform joint, load-carrying welds, axial", fields: ["t", "s", "H", "lh", "theta", "gap"], kind: "across",
      label: { t: "Thickness of the loaded plate t", s: "Thickness of the cross plate s", H: "Height of the cross plate H", lh: "Weld leg length on the loaded plate l<sub>h</sub>", gap: "Unfused root face 2a" },
      defaults: { t: 12, s: 12, H: 50, lh: 8.49, theta: 45, gap: 12 }, fixed: { joint: "fillet", sides: 2 }, loads: ["axial"] },
    tjoint: { name: "T-joint, one side, axial or bending", fields: ["t", "s", "H", "lh", "theta", "gap"], kind: "under",
      defaults: { t: 12, s: 12, H: 50, lh: 5.66, theta: 45, gap: 0 }, fixed: { joint: "fillet", sides: 1 }, loads: ["axial", "bending"] },
    butt: { name: "Butt joint, both sides, axial", fields: ["t", "s", "h", "theta", "gap"], kind: "butt", label: { s: "Width of the weld cap s" },
      defaults: { t: 12, s: 14, h: 1.5, theta: 30, gap: 0 }, fixed: { joint: "butt", sides: 2 }, loads: ["axial"] },
    long: { name: "Longitudinal attachment, both sides, axial", fields: ["t", "W", "La", "s", "H", "lh", "theta"],
      defaults: { t: 12, W: 80, La: 140, s: 12, H: 40, lh: 7.07, theta: 45 }, model: "3d", loads: ["axial"] },
  };
  const CONDITIONS = { aw: C.aw.name, tig: C.tig.name, hfmi: C.hfmi.name };
  const MATERIALS = { steel: "Steel", al: "Aluminium" };
  const classSet = mat => mat === "al" ? C.al : C;             // as-welded, TIG and root classes of the material
  const fieldName = (detail, k) => (DETAILS[detail].label || {})[k] || FIELDS[k].name;

  // ------------------------------------------------------------------ inputs
  /** Problems of the geometry: list of { field, text }. Empty when the model can be built. */
  function checkGeometry(detail, g) {
    const D = DETAILS[detail], out = [];
    for (const k of D.fields)
      if (k !== "gap" && !(Number.isFinite(g[k]) && g[k] > 0)) out.push({ field: k, text: `${fieldName(detail, k)} must be larger than zero.` });
    if (out.length) return out;
    if (g.theta >= 90) return [{ field: "theta", text: "The flank angle θ must be below 90°." }];
    const th = g.theta * Math.PI / 180, arcTop = R_REF * (1 - Math.cos(th));
    if (detail === "butt") {
      if (arcTop >= g.h) out.push({ field: "h", text: "The weld cap height h is too small for the 1 mm reference radius. Increase h or reduce θ." });
      if (g.s / 2 - g.h / Math.tan(th) < 0) out.push({ field: "s", text: "The weld cap width s is too small for this cap height and flank angle. Increase s or θ, or reduce h." });
    } else if (arcTop >= g.lh * Math.tan(th)) {
      out.push({ field: "lh", text: "The weld leg length l<sub>h</sub> is too small for the 1 mm reference radius. Increase l<sub>h</sub>." });
    }
    if (detail === "long" && g.W <= g.s + 2 * g.lh)
      out.push({ field: "W", text: "The plate width W must be larger than s + 2 l<sub>h</sub>, so that the weld fits on the plate." });
    if (D.kind) {
      const c = g.gap, max = { under: [g.s, "attachment thickness s"], across: [g.t, "plate thickness t"], butt: [g.t - 2 * R_REF, "plate thickness t minus 2 mm"] }[D.kind];
      if (!(Number.isFinite(c) && c >= 0)) out.push({ field: "gap", text: "The unfused root face 2a must be zero or larger." });
      else if (D.kind === "across" && c === 0) out.push({ field: "gap", text: "This detail needs a root face of at least 5 mm. With full penetration, use the transverse attachment: the model is the same." });
      else if (c > 0 && c < GAP_MIN) out.push({ field: "gap", text: "The unfused root face 2a must be at least 5 mm, so that the 1 mm root radius fits at both ends." });
      else if (c > max[0]) out.push({ field: "gap", text: `The unfused root face 2a must not be larger than the ${max[1]} (${sig(max[0])} mm).` });
    }
    return out;
  }
  function checkLoading(o) {
    const out = [];
    if (!(Number.isFinite(o.dS) && o.dS > 0)) out.push({ field: "dS", text: "The nominal stress range must be larger than zero." });
    if (!(Number.isFinite(o.R) && o.R < 1)) out.push({ field: "R", text: "The stress ratio R must be below 1." });
    if (o.cond === "hfmi" && o.mat === "al") out.push({ field: "cond", text: "IIW gives HFMI classes for steel only. Choose as-welded or TIG-dressed for aluminium." });
    else if (o.cond === "hfmi" && !(Number.isFinite(o.fy) && o.fy > 0)) out.push({ field: "fy", text: "HFMI classes need the yield strength f<sub>y</sub>." });
    return out;
  }
  /** Input dictionary of the FE function. Condition, stress range, R and fy are not part of it. */
  function feInput(detail, load, g) {
    const D = DETAILS[detail], p = Object.assign({}, D.fixed);
    if (D.model !== "3d") p.load = D.loads.includes(load) ? load : "axial";
    for (const k of D.fields) if (k !== "gap") p[k] = g[k];
    if (g.gap > 0) { p.kind = D.kind; p.gap = g.gap; }
    return { fn: D.model === "3d" ? "weldfe3d.assess3d" : p.kind ? "weldroot.assess" : "weldfe.assess", input: p };
  }
  /** Readable text for an error raised by the FE code. */
  function readableError(type, msg) {
    const m = String(msg || "");
    if (/toe radius too large/.test(m)) return "The weld is too small for the 1 mm reference radius. Increase the weld leg length or the flank angle.";
    if (/cap too small/.test(m)) return "The weld cap is too small for the 1 mm reference radius. Check cap height, cap width and flank angle.";
    if (/must be positive/.test(m)) return "All dimensions must be larger than zero.";
    if (/root gap (longer|too short)/.test(m)) return "The unfused root face does not fit this geometry. Check its length.";
    if (/does not (fill the outline|follow the root gap)/.test(m)) return "No valid mesh was found for this geometry. Change the dimensions slightly and try again.";
    if (/did not converge/.test(m)) return "The equation solver did not converge for this geometry. Change the dimensions slightly and try again.";
    if (/outside the model/.test(m)) return "A stress read-out point lies outside the model for this geometry.";
    if (type === "MemoryError" || /memory/i.test(m)) return "The model needs more memory than the browser allows. Use a smaller plate or attachment.";
    return `The FE model could not be solved for this geometry (${type || "error"}${m ? ": " + m.slice(0, 160) : ""}).`;
  }

  // ----------------------------------------------------------------- classes
  const hfmiRow = fy => C.hfmi.rows.find(r => fy > r.fyMin && fy <= r.fyMax) || null;
  /** Band of the R tables: 0 to 4; 4 means that testing is needed. */
  function bandR(R) {
    const b = C.hfmi.Rbounds;
    return R < b[0] ? 0 : R <= b[1] ? 1 : R <= b[2] ? 2 : R <= b[3] ? 3 : 4;
  }
  /** Thickness factor of the hot spot class, Eq. 3.7. */
  function thicknessFactor(cond, detail, t) {
    const T = C.thickness, n = T.n[cond][detail];
    return n == null || t <= T.tRef ? { n, f: 1 } : { n, f: Math.min(1, (T.tRef / t) ** n) };
  }
  /** Fatigue class of one method. fat is null when no class may be used; reason says why. */
  function classFor(method, o) {
    const hs = method === "hs", load = o.detail === "cross", set = classSet(o.mat);
    let c;
    if (o.cond === "hfmi") {
      const H = C.hfmi, tab = hs ? H.hsTable : H.notchTable, tabR = hs ? H.hsTableR : H.notchTableR;
      const none = reason => ({ fat: null, m: H.m, table: tab, reason });
      if (hs && o.detail === "butt") return none(`No hot spot class is given for HFMI-treated butt joints: ${tab} covers fillet welds only. Use the notch stress result.`);
      const row = hfmiRow(o.fy);
      if (!row) return none(`No HFMI class for f<sub>y</sub> = ${o.fy} MPa: ${tab} starts above 235 MPa.`);
      const hsFat = load ? row.hsLoad : row.hs, ks = load ? row.ksLoad : row.ksMin;
      if (hs && ks && o.Khs < ks)
        return none(`FAT ${hsFat} may not be used for the hot spot stress: ${tab} asks for k<sub>s</sub> ≥ ${ks.toFixed(2)} at this yield strength, and here k<sub>s</sub> = K<sub>hs</sub> = ${o.Khs.toFixed(2)}. No life is given.`);
      const b = bandR(o.R), base = hs ? hsFat : row.notch, fat = (hs ? H.hsR : H.notchR)[base][b];
      if (fat == null) return none(`R = ${o.R} is above 0.52. ${tabR} asks for testing, so no class is given.`);
      c = { fat, base, m: H.m, table: b ? `${tab} and ${tabR}` : tab, band: b };
    } else if (o.cond === "tig") {
      const T = hs ? (load ? set.tig.hsLoad : set.tig.hs) : set.tig.notch; c = { fat: T.fat, base: T.fat, m: T.m, table: T.table };
    } else {
      const A = hs ? (load ? set.aw.hsLoad : set.aw.hs) : set.aw.notch; c = { fat: A.fat, base: A.fat, m: A.mThin && o.t < A.tThin ? A.mThin : A.m, table: A.table };
    }
    c.f = 1;
    if (hs) { const { n, f } = thicknessFactor(o.cond, o.detail, o.t); c.f = f; c.n = n; c.fat *= f; }
    return c;
  }
  const life = (S, fat, m) => 2e6 * (fat / S) ** m;
  /** Intersection of the HFMI curve with the as-welded curve: stress range and life, null for equal slopes. */
  function crossing(h, a) {
    if (h.m === a.m) return null;
    const S = (h.fat ** h.m / a.fat ** a.m) ** (1 / (h.m - a.m));
    return { S, N: life(S, a.fat, a.m) };
  }

  // -------------------------------------------------------------- assessment
  /** o: { mat, detail, load, t, cond, dS, R, fy, Khs, Kn, Kroot, geo }. Kroot and geo are optional. Returns both methods and the messages. */
  function assess(o) {
    const kw = o.Kn / o.Khs, dHs = o.Khs * o.dS, low = kw < C.kwMin, set = classSet(o.mat), al = o.mat === "al", msgs = [];
    const raised = o.cond === "hfmi" && low;
    const dNotch = raised ? C.kwMin * dHs : o.Kn * o.dS;
    const say = (level, text, method) => msgs.push({ level, text, method: method || "both" });

    const one = (method, range) => {
      const c = classFor(method, o), r = { range, cls: c, fat: null, m: null, N: null, above: false, util: null };
      if (c.fat == null) { say("limit", c.reason, method); return r; }
      let use = { fat: c.fat, m: c.m };
      if (o.cond === "hfmi") {
        const a = classFor(method, Object.assign({}, o, { cond: "aw" })), x = crossing(c, a);
        r.aw = a; r.cross = x;
        if (x && range > x.S) {
          use = { fat: a.fat, m: a.m }; r.usesAw = true;
          say("info", `The life is below the intersection of the HFMI curve and the as-welded curve (${fmtN(x.N)} cycles), so the as-welded curve is used (${C.hfmi.crossing}).`, method);
        }
      }
      if (method === "notch" && low && !raised) {
        say("limit", `K<sub>w</sub> = K<sub>n</sub>/K<sub>hs</sub> = ${kw.toFixed(2)} is below 1.6. The notch stress method does not apply (Eq. 2.19). Use the structural hot spot stress.`, method);
        return r;
      }
      r.fat = use.fat; r.m = use.m; r.N = life(range, use.fat, use.m); r.above = r.N > C.kneeN; r.util = range / use.fat;
      return r;
    };
    const hs = one("hs", dHs), notch = one("notch", dNotch);

    let root = null;
    if (o.Kroot != null) {
      const T = set.root, m = o.t < T.tThin ? T.mThin : T.m, range = o.Kroot * o.dS, N = life(range, T.fat, m);
      root = { K: o.Kroot, range, cls: { fat: T.fat, base: T.fat, m, f: 1, table: T.table }, fat: T.fat, m, N, above: N > C.kneeN, util: range / T.fat };
      const toes = [hs, notch].filter(r => r.N != null), first = toes.length && toes.every(r => N < r.N);
      if (first && !root.above) say("limit", "The weld root has the shortest life. Failure from the root is expected before failure from the weld toe.", "root");
      if (o.cond !== "aw") say("info", `The treatment acts on the weld toe only, so the root keeps the as-welded class (${T.treat}).`, "root");
      if (DETAILS[o.detail].kind === "under") say("info", "The weld is not load-carrying. Contact between the faces of the root gap is not modelled.", "root");
    }
    if (o.detail === "cross" && o.geo && o.geo.lh * Math.sin(o.geo.theta * Math.PI / 180) < o.t / 3 - 1e-6)
      say("limit", "The throat thickness is below t/3. IIW recommends one more FAT class down for the hot spot stress (Table 3.3, note 3). This is not included here.", "hs");
    if (raised) say("info", `K<sub>w</sub> = K<sub>n</sub>/K<sub>hs</sub> = ${kw.toFixed(2)} is below 1.6. For HFMI the notch stress range is taken as 1.6 times the hot spot stress range (text below Table 3.28).`, "notch");
    if (hs.cls.fat != null && hs.cls.f < 1) say("info", `t is above 25 mm: the hot spot class is reduced by f(t) = (25/t)<sup>${hs.cls.n}</sup> = ${hs.cls.f.toFixed(3)} (${C.thickness.eq}, ${C.thickness.table}).`, "hs");
    if (o.cond === "aw" && o.t < set.aw.notch.tThin) say("info", `t is below 7 mm: the notch stress curve has the slope m = 5 (${set.aw.notch.table}).`, "notch");
    if (o.cond === "tig") {
      if (o.t < C.tig.tMin) say("limit", `The TIG classes are given for t ≥ 10 mm (${C.tig.limits}). Here t = ${o.t} mm.`);
      if (!al && o.fy > C.tig.fyMax) say("limit", `The TIG classes are given for f<sub>y</sub> ≤ 960 MPa (${C.tig.limits}). Here f<sub>y</sub> = ${o.fy} MPa.`);
      const base = set.tig.baseFat;
      say(o.dS > base ? "limit" : "info", `Check the base material as well, with the nominal stress and FAT ${base}${al ? " (80 for AA 7000 alloys)" : ""}. Here ${sig(o.dS)}/${base} = ${(o.dS / base).toFixed(2)} at 2·10⁶ cycles.`);
    }
    if (o.cond === "hfmi") {
      if (o.t < C.hfmi.tMin) say("limit", `The HFMI classes are given for t ≥ 5 mm. Here t = ${o.t} mm.`);
      if (![hs, notch].some(r => r.usesAw)) say("info", `HFMI curves cross the as-welded curve at short lives. Below the intersection the as-welded curve applies (${C.hfmi.crossing}).`);
    }
    if (o.t < C.smallRadius.tMin) say("limit", `t is below 5 mm. IIW recommends a smaller reference radius for thin plates (${C.smallRadius.fig}). It is not included on this page.`, "notch");
    msgs.sort((a, b) => (a.level === "limit" ? 0 : 1) - (b.level === "limit" ? 0 : 1));
    return { Khs: o.Khs, Kn: o.Kn, kw, dHs, dNotch, raised, hs, notch, root, msgs };
  }

  /** Stress range of the design curve at N cycles for a method result of assess(); constant above the knee point. */
  function curveAt(r, N) {
    if (r.cls.fat == null) return null;
    const n = Math.min(N, C.kneeN), at = c => c.fat * (2e6 / n) ** (1 / c.m);
    return r.cross && n < r.cross.N ? at(r.aw) : at(r.cls);
  }

  // ------------------------------------------------------------- fatigue tests
  const TEST_FILTER = { t: "50", R: "0.1", fy: "auto" };
  /** Tests of data/local_tests.json that match the detail, load and condition of o and the filter f.
   *  f.t: "25", "50" (percent) or "any"; f.R: "0.1", "0.2" or "any"; f.fy: "auto" (same IIW band for HFMI), "band" or "any". */
  function pickTests(db, o, f) {
    const load = DETAILS[o.detail].loads.includes(o.load) ? o.load : "axial", k = f.t === "any" ? 0 : 1 + f.t / 100;
    const row = o.mat === "al" ? null : f.fy === "band" || (f.fy === "auto" && o.cond === "hfmi") ? hfmiRow(o.fy) : null, dR = f.R === "any" ? null : +f.R + 1e-9;
    return (db.groups[`${o.mat === "al" ? "al|" : ""}${o.detail}|${load}|${o.cond}`] || [])
      .map(([S, N, runout, t, R, fy, source, material, dataset]) => ({ S, N, runout, t, R, fy, source, material, dataset }))
      .filter(q => (!k || (q.t != null && q.t >= o.t / k && q.t <= o.t * k)) && (dR == null || (q.R != null && Math.abs(q.R - o.R) <= dR)) &&
        (!row || (q.fy != null && q.fy > row.fyMin && q.fy <= row.fyMax)));
  }
  /** Weld root failures of data/local_root_tests.json for the load-carrying cruciform joint. S is the notch stress range at the root
   *  of the weld of each specimen, so no factor of the entered geometry is needed. */
  function pickRootTests(db, o, f) {
    if (o.detail !== "cross" || o.mat === "al") return [];
    const k = f.t === "any" ? 0 : 1 + f.t / 100, dR = f.R === "any" ? null : +f.R + 1e-9;
    return db.tests.map(([S, N, runout, t, R, fy, source, material, weld, a, K]) => ({ S, N, runout, t, R, fy, source, material, weld, a, K }))
      .filter(q => (!k || (q.t >= o.t / k && q.t <= o.t * k)) && (dR == null || (q.R != null && Math.abs(q.R - o.R) <= dR)));
  }
  /** Failures up to the knee point and how many lie on or above the design curve; factor turns the nominal range into the local one. */
  function aboveCurve(tests, r, factor) {
    const fail = tests.filter(q => !q.runout && q.N <= C.kneeN);
    return { n: fail.length, above: r.cls.fat == null ? null : fail.filter(q => q.S * factor >= curveAt(r, q.N)).length };
  }

  // --------------------------------------------------------- parameter study
  const STUDY = { n: 9, nMax: 21 };
  const round3 = v => +v.toPrecision(3);
  /** The root face of a fillet weld without penetration is as long as the plate it covers. It follows that thickness in a study. */
  const followsGap = (detail, g, k) => ({ across: "t", under: "s" })[DETAILS[detail].kind] === k && g.gap === g[k];
  /** Range proposed for dimension k: half to twice its value, inside the limits of the model. */
  function studyRange(detail, g, k) {
    if (k === "theta") return [30, 60];
    if (k === "gap") return [GAP_MIN, round3({ under: g.s, across: g.t, butt: 0.6 * g.t }[DETAILS[detail].kind])];
    const ok = v => !checkGeometry(detail, studyGeometry(detail, g, k, v)).length;
    let a = 0.5 * g[k], b = detail === "cross" && k === "lh" ? 2 * g.t : 2 * g[k];   // wide enough to reach toe failure
    for (let i = 0; i < 20 && !ok(round3(a)); i++) a += 0.025 * g[k];
    for (let i = 0; i < 20 && !ok(round3(b)); i++) b -= 0.05 * g[k];
    return [round3(a), round3(b)];
  }
  const studyGeometry = (detail, g, k, v) => ({ ...g, [k]: v, ...(followsGap(detail, g, k) ? { gap: v } : {}) });
  /** Values of a study and their geometries. Values that cannot be modelled are returned in skipped. */
  function studyPoints(detail, g, k, a, b, n) {
    const all = Array.from({ length: n }, (_, i) => round3(a + (b - a) * i / (n - 1))), points = [], skipped = [];
    for (const v of new Set(all)) { const q = studyGeometry(detail, g, k, v); if (checkGeometry(detail, q).length) skipped.push(v); else points.push({ v, g: q }); }
    return { points, skipped };
  }
  /** Nominal stress range that reaches the fatigue class at 2·10⁶ cycles, for the hot spot stress, the notch stress at the toe and at the root. */
  function strengthAt2e6(o) {
    const a = assess(o), d = o.dS, of = r => r && r.cls.fat != null && r.N != null ? r.cls.fat / (r.range / d) : null;
    return { hs: of(a.hs), notch: of(a.notch), root: of(a.root) };
  }
  /** Values of the parameter at which the toe and the root (both notch stress) have the same strength. rows: { v, notch, root } in order. */
  function changeOfSite(rows) {
    const out = [], q = rows.filter(r => r.notch != null && r.root != null).map(r => [r.v, Math.log(r.root / r.notch)]);
    for (let i = 1; i < q.length; i++) {
      const [x0, y0] = q[i - 1], [x1, y1] = q[i];
      if (y0 * y1 < 0 || (y1 === 0 && y0 !== 0)) out.push({ v: x0 + (x1 - x0) * y0 / (y0 - y1), to: y1 >= 0 ? "toe" : "root" });
    }
    return out;
  }

  // -------------------------------------------------------------------- link
  const b64 = { enc: o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
    dec: t => JSON.parse(decodeURIComponent(escape(atob(t.replace(/-/g, "+").replace(/_/g, "/"))))) };
  /** State of the page as the value of ?s= in a link. */
  const linkState = s => b64.enc({ mt: s.mat, d: s.detail, l: s.load, g: s.geo, c: s.cond, ds: s.dS, r: s.R, fy: s.fy, m: s.mesh, e: s.tests, p: s.study });

  // ----------------------------------------------------------------- contour
  /** Linear interpolation of nodal values v on a regular grid inside win = [x0, x1, y0, y1]; null outside the model. */
  function raster(x, y, tri, v, win, nx, ny) {
    const [x0, x1, y0, y1] = win, dx = (x1 - x0) / (nx - 1), dy = (y1 - y0) / (ny - 1);
    const z = Array.from({ length: ny }, () => new Array(nx).fill(null));
    for (let k = 0; k < tri.length; k += 3) {
      const a = tri[k], b = tri[k + 1], c = tri[k + 2], xa = x[a], xb = x[b], xc = x[c], ya = y[a], yb = y[b], yc = y[c];
      const i0 = Math.max(0, Math.ceil((Math.min(xa, xb, xc) - x0) / dx - 1e-6)), i1 = Math.min(nx - 1, Math.floor((Math.max(xa, xb, xc) - x0) / dx + 1e-6));
      const j0 = Math.max(0, Math.ceil((Math.min(ya, yb, yc) - y0) / dy - 1e-6)), j1 = Math.min(ny - 1, Math.floor((Math.max(ya, yb, yc) - y0) / dy + 1e-6));
      if (i0 > i1 || j0 > j1) continue;
      const D = (xb - xa) * (yc - ya) - (xc - xa) * (yb - ya);
      if (!D) continue;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = x0 + i * dx, py = y0 + j * dy;
        const lb = ((px - xa) * (yc - ya) - (xc - xa) * (py - ya)) / D, lc = ((xb - xa) * (py - ya) - (px - xa) * (yb - ya)) / D, la = 1 - lb - lc;
        if (la > -1e-6 && lb > -1e-6 && lc > -1e-6) z[j][i] = la * v[a] + lb * v[b] + lc * v[c];
      }
    }
    return { x: Array.from({ length: nx }, (_, i) => x0 + i * dx), y: Array.from({ length: ny }, (_, j) => y0 + j * dy), z };
  }
  /** Outline of the model: edges that belong to one triangle only, as x and y lists separated by null. */
  function outline(x, y, tri) {
    const m = new Map(), n = x.length;
    for (let k = 0; k < tri.length; k += 3) for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) {
      const a = tri[k + i], b = tri[k + j], key = Math.min(a, b) * n + Math.max(a, b);
      if (m.has(key)) m.set(key, null); else m.set(key, [a, b]);
    }
    const X = [], Y = [];
    for (const e of m.values()) if (e) { X.push(x[e[0]], x[e[1]], null); Y.push(y[e[0]], y[e[1]], null); }
    return { x: X, y: Y };
  }

  /** Element edges of the 2D mesh inside win. tri holds the four parts of each 6-node triangle, group by group as the FE code writes them. */
  function meshEdges(x, y, tri, win) {
    const n = tri.length / 12, seen = new Set(), X = [], Y = [], N = x.length;
    const add = (a, m, b) => {                     // corner, mid-side node, corner
      const key = Math.min(a, b) * N + Math.max(a, b);
      if (seen.has(key)) return; seen.add(key);
      if (Math.max(x[a], x[b]) < win[0] || Math.min(x[a], x[b]) > win[1] || Math.max(y[a], y[b]) < win[2] || Math.min(y[a], y[b]) > win[3]) return;
      X.push(x[a], x[m], x[b], null); Y.push(y[a], y[m], y[b], null);
    };
    for (let e = 0; e < n; e++) {
      const a = tri[3 * e], ab = tri[3 * e + 1], ca = tri[3 * e + 2], b = tri[3 * (n + e) + 1], bc = tri[3 * (n + e) + 2], c = tri[3 * (2 * n + e) + 2];
      add(a, ab, b); add(b, bc, c); add(c, ca, a);
    }
    return { x: X, y: Y, elements: n };
  }

  /** Points of a closed surface moved outwards by d, so that the element edges are drawn in front of the faces. */
  function lift(x, y, z, tri, d) {
    const n = x.length, A = new Float64Array(n), B = new Float64Array(n), C = new Float64Array(n);
    for (let e = 0; e < tri.length; e += 3) {
      const [a, b, c] = tri.slice(e, e + 3), ux = x[b] - x[a], uy = y[b] - y[a], uz = z[b] - z[a], vx = x[c] - x[a], vy = y[c] - y[a], vz = z[c] - z[a];
      let p = uy * vz - uz * vy, q = uz * vx - ux * vz, r = ux * vy - uy * vx; const l = Math.hypot(p, q, r) || 1; p /= l; q /= l; r /= l;
      for (const i of [a, b, c]) { A[i] += p; B[i] += q; C[i] += r; }
    }
    const move = (v, N) => Array.from(v, (q, i) => q + d * N[i] / (Math.hypot(A[i], B[i], C[i]) || 1));
    return { x: move(x, A), y: move(y, B), z: move(z, C) };
  }

  // -------------------------------------------------------------- formatting
  const SUP = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
  function fmtN(N) {
    if (N == null) return "–";
    if (N < 1000) return N.toFixed(0);
    const [a, b] = N.toExponential(2).split("e+");
    return `${a}·10${[...b].map(c => SUP[c]).join("")}`;
  }
  const sig = v => v == null || !isFinite(v) ? "–" : v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
  const fatText = v => Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : sig(v);
  const lifeText = r => r.N == null ? "not given" : r.above ? "above 10⁷ cycles (knee point)" : `${fmtN(r.N)} cycles`;
  const plain = s => String(s).replace(/<sub>(.*?)<\/sub>/g, "$1").replace(/<sup>(.*?)<\/sup>/g, "^$1").replace(/<[^>]+>/g, "");

  const api = { FIELDS, DETAILS, CONDITIONS, MATERIALS, classSet, pickRootTests, STUDY, followsGap, studyRange, studyGeometry, studyPoints, strengthAt2e6, changeOfSite, linkState, readLink: b64.dec, CLASSES: C, fieldName, checkGeometry, checkLoading, feInput, readableError,
    hfmiRow, bandR, thicknessFactor, classFor, crossing, life, assess, curveAt, TEST_FILTER, pickTests, aboveCurve, raster, outline, meshEdges, lift, fmtN, sig, fatText, lifeText, plain };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.FatLocal = api;
})(typeof window !== "undefined" ? window : globalThis);
