/* FATLAS machine learning: evaluation of the exported gradient-boosted quantile trees, the feature encoding
   used in training (scripts/train_ml.py), and the similarity search over S-N series. No dependencies. */
(function (root) {
  "use strict";

  // ---------------------------------------------------------------- encoding (mirrors train_ml.py)
  const HFMI = /HFMI|UIT|UP\b|HiFIT|PIT|hammer peen|needle/i;
  const AIR = /^(lab(oratory)?\s*)?(air|ambient|ambient air|laboratory|room)/i;

  function route(p) {
    p = String(p ?? "");
    if (p === "welded") return "welded";
    if (p === "mooring chain") return "mooring chain";
    if (p.startsWith("AM") || p.startsWith("LPBF")) {
      if (p.includes("PBF")) return "AM powder bed";
      if (p.includes("DED")) return "AM directed energy";
      return "AM other";
    }
    return "conventional";
  }
  function weldCondition(process, condition) {
    if (process !== "welded") return "not welded";
    const c = String(condition ?? "");
    if (c === "AW") return "as-welded";
    if (HFMI.test(c)) return "HFMI";
    if (c.startsWith("TIG")) return "TIG dressed";
    if (/grind|ground/i.test(c)) return "ground";
    if (/peen/i.test(c)) return "peened";
    if (c.includes("PWHT") || c.toLowerCase().includes("stress reliev")) return "PWHT";
    return "other treatment";
  }
  function detail(process, d, DETAILS) {
    if (process !== "welded") return "not welded";
    return DETAILS.includes(d) ? d : "other weld";
  }
  function flags(condition, env) {
    const c = String(condition ?? "").toLowerCase();
    const e = typeof env === "string" ? env.trim() : "";
    const corrosive = e !== "" && !AIR.test(e) && /water|salt|nacl|sea|corros|solution|hydrogen|h2|vacuum/i.test(e);
    return [/(^|; )ht\b|heat treat|aged|anneal|solution/.test(c), c.includes("hip"), /machine|polish|grind|edm/.test(c),
      c.includes("as-built"), c.includes("shot peen"), corrosive].map(Number);
  }
  const num = (v) => (v === null || v === undefined || v === "" || !isFinite(+v)) ? NaN : +v;

  /** Encode a raw S-N record (column names of sn.csv) into the model's feature vector. */
  function encodeRaw(model, r) {
    const g = model.groups;
    const rt = route(r.process), wc = weldCondition(r.process, r.condition), dt = detail(r.process, r.detail, g.detail);
    const fl = flags(r.condition, r.environment);
    let kt = num(r.kt); if (!(kt >= 1)) kt = NaN;
    return [num(r.R), num(r.fy_MPa), num(r.uts_MPa), num(r.thickness_mm), kt, num(r.temp_C),
      ...g.class.map((v) => +(r.material_class === v)), ...g.route.map((v) => +(rt === v)),
      ...g.weld.map((v) => +(wc === v)), ...g.detail.map((v) => +(dt === v)), ...fl];
  }

  /** Encode a case from the form: {cls, route, weld, detail, flags:[names], R, fy, uts, t, kt, temp}. */
  function encodeCase(model, c) {
    const g = model.groups;
    const welded = c.route === "welded";
    const weld = welded ? c.weld : "not welded", det = welded ? c.detail : "not welded";
    let kt = num(c.kt); if (!(kt >= 1)) kt = NaN;
    return [num(c.R), num(c.fy), num(c.uts), num(c.t), kt, num(c.temp),
      ...g.class.map((v) => +(c.cls === v)), ...g.route.map((v) => +(c.route === v)),
      ...g.weld.map((v) => +(weld === v)), ...g.detail.map((v) => +(det === v)),
      ...g.flag.map((v) => +((c.flags || []).includes(v)))];
  }

  // ---------------------------------------------------------------- trees
  function tree(t, x) {
    let i = 0;
    while (t.f[i] !== -1) {
      const v = x[t.f[i]];
      i = (Number.isNaN(v) ? t.m[i] === 1 : v <= t.t[i]) ? t.l[i] : t.r[i];
    }
    return t.v[i];
  }
  function predictOne(m, x) { let s = m.base; for (const t of m.trees) s += tree(t, x); return s; }

  /** [lo, median, hi] of log10 of the stress range at 2e6 cycles; the band is widened by the calibration factor. */
  function predict(model, x, calibrated = true) {
    const q = model.models.map((m) => predictOne(m, x)).sort((a, b) => a - b);
    if (!calibrated) return q;
    const k = model.interval_scale || 1;
    return [q[1] - k * (q[1] - q[0]), q[1], q[1] + k * (q[2] - q[1])];
  }

  /** S-N slope used for the case: 3 welded, 5 HFMI/peened, pooled within-series slope otherwise. */
  function slope(model, c) {
    const S = model.slopes;
    if (c.route === "welded") return S["welded|" + c.weld] ?? S.welded;
    return S[c.route + "|" + c.cls] ?? S[c.route] ?? S.default;
  }

  /** Prediction for a case: strengths at 2e6 (MPa) and a life function N(S) for each quantile. */
  function curve(model, c) {
    const q = predict(model, encodeCase(model, c)).map((v) => 10 ** v), m = slope(model, c);
    return { s2e6: q, m, life: (S) => q.map((s) => 2e6 * (s / S) ** m) };
  }

  // ---------------------------------------------------------------- similarity
  const W = { cls: 3, route: 2, weld: 2, detail: 1.5, R: 1, fy: 1, t: 0.7, kt: 0.7 };
  /** Distance between the case and one series row (object with class, route, weld, detail, R, fy, t, kt). */
  function distance(c, s) {
    const welded = c.route === "welded";
    const reasons = [];
    let d = 0;
    const cat = (key, cv, sv, label) => {
      if (cv === sv) reasons.push(label); else d += W[key];
    };
    cat("cls", c.cls, s.class, "class");
    cat("route", c.route, s.route, "process");
    if (welded) { cat("weld", c.weld, s.weld, "condition"); cat("detail", c.detail, s.detail, "detail"); }
    const numd = (key, cv, sv, scale, label, log) => {
      cv = num(cv); sv = num(sv);
      if (Number.isNaN(cv)) return;
      if (Number.isNaN(sv)) { d += 0.4 * W[key]; return; }
      const e = log ? Math.abs(Math.log(sv / cv)) / scale : Math.abs(sv - cv) / scale;
      d += W[key] * Math.min(e, 3);
      if (e < 0.5) reasons.push(label);
    };
    numd("R", c.R, s.R, 0.3, "R", false);
    numd("fy", c.fy, s.fy, 0.15, "fy", true);
    numd("t", c.t, s.t, 0.4, "thickness", true);
    numd("kt", c.kt, s.kt, 0.3, "Kt", true);
    // series with few failures say little: small penalty below five failures
    if (s.nf < 5) d += 0.25 * (5 - s.nf);
    return { d, reasons };
  }
  function similar(series, c, k = 15) {
    const out = [];
    for (const s of series) {
      const { d, reasons } = distance(c, s);
      out.push({ s, d, score: Math.exp(-d / 2), reasons });
    }
    out.sort((a, b) => a.d - b.d || b.s.nf - a.s.nf);
    return out.slice(0, k);
  }

  const API = { route, weldCondition, flags, encodeRaw, encodeCase, predict, predictOne, slope, curve, distance, similar };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.FatML = API;
})(typeof window !== "undefined" ? window : globalThis);
