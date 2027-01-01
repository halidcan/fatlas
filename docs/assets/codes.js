/* FATLAS design checks to EN 1993-1-9:2025 and the IIW recommendations.
 * Pure functions (usable in node for tests) plus small form bindings. */
(function (root) {
  "use strict";

  const IIW_FAT = [36, 40, 45, 50, 56, 63, 71, 80, 90, 100, 112, 125, 140, 160, 180, 200, 225, 250];
  const EC3_CAT = [36, 40, 45, 50, 56, 63, 71, 80, 90, 100, 112, 125, 140, 160];

  // ------------------------------------------------------------ EN 1993-1-9:2025
  /** Stress range used in the check. For non-welded or stress-relieved welded
   *  details the compressive part of the range is reduced to 60 % (7.2.1). */
  function ec3Range(smax, smin, relieved) {
    const d = smax - smin;
    if (!relieved) return d;
    const tens = Math.max(smax, 0) - Math.max(smin, 0);
    const comp = Math.min(smax, 0) - Math.min(smin, 0);
    return tens + 0.6 * comp;
  }
  /** Size factor ks = (25/t)^0.2 for the details of Table 8.3 that require it. */
  function ec3ks(t) { return t > 25 ? (25 / t) ** 0.2 : 1; }

  /** Cycles to failure on the EN 1993-1-9:2025 direct stress curve with design
   *  resistance Sc (= ks ΔσC / γMf) at stress range S. */
  function ec3LifeNormal(S, Sc) {
    const SD = 0.737 * Sc, SL = 0.405 * Sc;
    if (S >= SD) return 2e6 * (Sc / S) ** 3;
    if (S > SL) return 5e6 * (SD / S) ** 5;
    return Infinity;
  }
  /** Shear stress curve: m = 5 down to the cut-off at 10^8 (ΔτL = 0.457 ΔτC). */
  function ec3LifeShear(T, Tc) {
    return T > 0.457 * Tc ? 2e6 * (Tc / T) ** 5 : Infinity;
  }

  function ec3Check(o) {
    const S = o.gFf * ec3Range(o.smax, o.smin, o.relieved);
    const ks = o.useKs ? ec3ks(o.t) : 1;
    const Sc = ks * o.cat / o.gMf;
    const N = ec3LifeNormal(S, Sc);
    const out = { S, ks, Sc, SD: 0.737 * Sc, SL: 0.405 * Sc, N, D: o.n / N };
    out.SE2 = S * (o.n / 2e6) ** (1 / 3);
    out.uSigma = out.SE2 / Sc;
    if (o.dtau > 0) {
      const T = o.gFf * o.dtau, Tc = o.catTau / o.gMf;
      out.T = T; out.Tc = Tc; out.NT = ec3LifeShear(T, Tc); out.DT = o.n / out.NT;
      out.TE2 = T * (o.n / 2e6) ** (1 / 5);
      out.uTau = out.TE2 / Tc;
      out.interaction = out.uSigma ** 3 + out.uTau ** 5;
    }
    return out;
  }

  // ---------------------------------------------------------------- IIW
  // Hobbacher and Baumgartner (2024), IIW recommendations, 3rd edition.
  /** Mean stress enhancement f(R), Sect. 3.5.1, cases I, II, III. */
  function iiwfR(R, kase) {
    if (kase === 1) return R < -1 ? 1.6 : R <= 0.5 ? 1.2 - 0.4 * R : 1;
    if (kase === 2) return R < -1 ? 1.3 : R <= 0.25 ? 0.9 - 0.4 * R : 1;
    return 1;
  }
  /** Thickness factor, Sect. 3.5.2. Eq. 3.7: f = (25/t)^n. Eq. 3.9 (joints
   *  with transverse attachments, toe distance L known): f = (25/t)^n (2t/L)^0.1,
   *  with t_attach/t <= 2, i.e. 2t/L >= 0.5. Always f <= 1. */
  function iiwft(t, L, n, eq = 7) {
    if (!(n > 0) || !(t > 0)) return { f: 1 };
    let f = (25 / t) ** n;
    if (eq === 8 && L > 0) f *= Math.max(0.5, 2 * t / L) ** 0.1;
    return { f: Math.min(1, f) };
  }
  /** HFMI gain in FAT classes (Tables 3.24 and 3.25). */
  function hfmiClasses(fy, R) {
    const up = fy <= 355 ? 4 : fy < 550 ? 5 : fy < 750 ? 6 : fy < 950 ? 7 : 8;
    let pen;
    if (R < 0.15) pen = 0; else if (R <= 0.28) pen = 1; else if (R <= 0.40) pen = 2;
    else if (R <= 0.52) pen = 3; else pen = null;
    return { up, pen, net: pen == null ? null : up - pen };
  }
  function stepFAT(fat, k) {
    const i = IIW_FAT.indexOf(fat);
    return i < 0 ? fat * 1.125 ** k : IIW_FAT[Math.min(IIW_FAT.length - 1, i + k)];
  }
  /** Improvement of the weld toe, nominal stress (Tables 3.7, 3.10, 3.13, 3.16, 3.19). */
  const IMPROVE = {
    grind: { name: "weld toe grinding", f: () => 1.3, fatMax: 80, cap: () => 112, m: 4 },
    profile: { name: "weld profiling", f: () => 1.4, fatMax: 80, cap: () => 125, m: 4 },
    tig: { name: "TIG dressing", f: () => 1.3, fatMax: 80, cap: () => 112, m: 4 },
    peen: { name: "hammer or needle peening", f: fy => fy < 355 ? 1.3 : 1.5, fatMax: 90, cap: fy => fy < 355 ? 112 : 125, m: 3 },
  };
  /** Life on an IIW curve. app: "standard" (fatigue limit at the knee),
   *  "high" (m2 = 22 beyond the knee), "va" (m3 = 2 m1 - 1, or 9 for HFMI). */
  function iiwLife(S, FATd, m, app, knee = 1e7, m3 = 2 * m - 1) {
    const Sk = FATd * (2e6 / knee) ** (1 / m);
    if (S >= Sk) return 2e6 * (FATd / S) ** m;
    if (app === "standard") return Infinity;
    return knee * (Sk / S) ** (app === "va" ? m3 : 22);
  }
  function resistAt(n, FATd, m, app, knee = 1e7, m3 = 2 * m - 1) {
    const Sk = FATd * (2e6 / knee) ** (1 / m);
    if (n <= knee) return FATd * (2e6 / n) ** (1 / m);
    if (app === "standard") return Sk;
    return Sk * (knee / n) ** (1 / (app === "va" ? m3 : 22));
  }

  // ------------------------------------------ grade-dependent classes (Yıldırım)
  // Nominal stress FAT classes depending on detail and yield strength band:
  // 235-355, 355-550, 550-750, 750-950, > 950 MPa (null: no class proposed).
  // TIG dressing: Yıldırım (2015) Table 6, m = 4, status from the 2026 reassessment.
  // HFMI: Yıldırım and Marquis (2012) Table 6, m = 5 (adopted in the IIW HFMI
  // guideline 2016 and the IIW recommendations 2024, Table 3.26).
  const AW_FAT = { long: 71, trans: 80, tjoint: 80, butt: 90 };
  const HCY = {
    tig: {
      ref: "Yıldırım 2015", m: 4,
      classes: { long: [90, 100, 112, 125, 140], trans: [100, 112, 125, 140, null],
        tjoint: [100, 112, 125, null, null], butt: [112, 125, 140, null, null] },
      status: { long: ["insufficient", "supported", "validated", "validated", "retained"],
        trans: ["retained", "supported", "insufficient", "insufficient", null],
        tjoint: ["qualified", "validated", "qualified", null, null],
        butt: ["retained", "insufficient", "insufficient", null, null] },
    },
    hfmi: {
      ref: "Yıldırım and Marquis 2012", m: 5,
      classes: { long: [112, 125, 140, 160, 180], trans: [125, 140, 160, 180, null],
        butt: [140, 160, 180, null, null] },
    },
  };
  function fyBand(fy) { return fy <= 355 ? 0 : fy <= 550 ? 1 : fy <= 750 ? 2 : fy <= 950 ? 3 : 4; }
  const FY_BANDS = ["≤ 355", "355–550", "550–750", "750–950", "> 950"];
  /** Detail key from the database's detail text. */
  function detailKey(txt) {
    const t = String(txt || "").toLowerCase();
    if (t.includes("load-carrying") || t.includes("overlap")) return null;
    if (t.startsWith("longitudinal")) return "long";
    if (t.startsWith("transverse")) return "trans";
    if (t.startsWith("t-joint")) return "tjoint";
    if (t.startsWith("butt")) return "butt";
    return null;
  }
  function hcyClass(treat, detail, fy) {
    const T = HCY[treat]; if (!T || !T.classes[detail] || !(fy > 0)) return null;
    const b = fyBand(fy), fat = T.classes[detail][b];
    return fat ? { fat, m: T.m, band: FY_BANDS[b], ref: T.ref, status: T.status ? T.status[detail][b] : null } : null;
  }

  function iiwCheck(o) {
    const out = { notes: [] };
    const app = o.app || "standard";
    let fat = o.fat, m = 3, fR = iiwfR(o.R, o.rcase), S = o.ds, m3 = 5;
    const imp = IMPROVE[o.imp];
    if (imp) {
      fR = 1;
      if (o.fat > imp.fatMax) out.notes.push(`No benefit from ${imp.name} is given for as-welded FAT above ${imp.fatMax}.`);
      else {
        fat = Math.min(imp.cap(o.fy), o.fat * imp.f(o.fy)); m = imp.m; m3 = 2 * m - 1;
        out.cap = imp.cap(o.fy);
      }
      if (o.imp === "peen") {
        if (o.R > 0.4) { fat = o.fat; m = 3; m3 = 5; out.notes.push("No peening benefit for R > 0.4."); }
        else if (o.R > 0) { S = o.ds / (1 - o.R); out.notes.push("For 0 < R ≤ 0.4 the peened curve is entered with σmax."); }
      }
      if (o.imp === "tig" && o.t < 10) out.notes.push("TIG dressing recommendations apply to t ≥ 10 mm.");
    }
    if (o.imp === "tigy") {
      fR = 1;
      const c = hcyClass("tig", o.detail, o.fy);
      out.tigy = c;
      if (o.R < 0 || o.R > 0.15) out.notes.push("The grade-dependent TIG classes are for 0 ≤ R ≤ 0.15.");
      if (!c) out.notes.push("No grade-dependent TIG class for this detail and yield strength.");
      else { fat = c.fat; m = 4; m3 = 7; o = { ...o, fat: AW_FAT[o.detail] }; out.notes.push(`As-welded reference FAT ${o.fat} for this detail.`); }
    }
    if (o.imp === "hfmi") {
      fR = 1;
      const h = hfmiClasses(o.fy, o.R);
      out.hfmi = h;
      if (h.net == null) out.notes.push("HFMI benefit for R > 0.52 must be verified by testing.");
      else { fat = Math.min(180, stepFAT(o.fat, h.net)); m = 5; m3 = 9; }
    }
    const ft = iiwft(o.t, o.L, o.nThk, o.eqThk);
    out.fR = fR; out.ft = ft.f; out.m = m; out.S = S;
    out.FATd = fat * fR * ft.f / o.gM;
    let N = iiwLife(S, out.FATd, m, app, 1e7, m3);
    if (o.imp && o.imp !== "none") {
      // below the intersection with the as-welded curve the as-welded curve applies
      const FATaw = o.fat * ft.f / o.gM;
      const Naw = iiwLife(o.ds, FATaw, 3, app, 1e7, 5);
      if (Naw > N) { N = Naw; out.notes.push("Above the intersection point the as-welded curve governs."); }
    }
    out.N = N; out.D = o.n / N; out.Dspec = app === "va" ? 0.5 : 1;
    if (o.fy > 0 && o.ds > 1.5 * o.fy) out.notes.push("Stress range exceeds 1.5 fy: outside the scope of the S-N curves.");
    if (o.dtau > 0) {
      out.FATtd = o.fatTau / o.gM;
      out.NT = iiwLife(o.dtau, out.FATtd, 5, app, 1e8, 9); out.DT = o.n / out.NT;
      const SR = resistAt(o.n, out.FATd, m, app, 1e7, m3), TR = resistAt(o.n, out.FATtd, 5, app, 1e8, 9);
      out.SR = SR; out.TR = TR;
      out.gp = (S / SR) ** 2 + (o.dtau / TR) ** 2;
      out.CV = o.prop ? 1.0 : 0.5;
    }
    return out;
  }

  const api = { IIW_FAT, EC3_CAT, ec3Range, ec3ks, ec3LifeNormal, ec3LifeShear, ec3Check,
    iiwfR, iiwft, hfmiClasses, stepFAT, iiwLife, resistAt, iiwCheck, IMPROVE,
    HCY, AW_FAT, FY_BANDS, fyBand, detailKey, hcyClass };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  root.FatCodes = api;

  // ------------------------------------------------------------ form wiring
  const SUP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
  const fmtN = v => {
    if (!isFinite(v)) return "infinite (below the limit)";
    if (v < 1e5) return v.toFixed(0);
    const [mant, ex] = v.toExponential(2).split("e+");
    return `${mant}·10${[...ex].map(c => SUP[c]).join("")}`;
  };
  const f2 = v => (v == null || !isFinite(v)) ? "–" : v.toFixed(2);
  const f0 = v => v.toFixed(0);
  const ok = (u, lim = 1) => `<b style="color:${u <= lim ? "#0a7d32" : "#c0182b"}">${u <= lim ? "OK" : "not OK"}</b>`;
  function val(form, id) { const e = form.querySelector(`[name=${id}]`); return e.type === "checkbox" ? e.checked : e.tagName === "SELECT" && isNaN(+e.value) ? e.value : +e.value; }

  function wireEC3(form, outEl) {
    const run = () => {
      const o = {};
      ["cat", "smax", "smin", "n", "gFf", "gMf", "t", "dtau", "catTau"].forEach(k => o[k] = val(form, k));
      o.relieved = val(form, "relieved"); o.useKs = val(form, "useKs");
      const r = ec3Check(o);
      let h = `<table class="res"><tr><th>Quantity</th><th>Value</th></tr>
        <tr><td>Design stress range γ<sub>Ff</sub>·Δσ</td><td class="num">${f0(r.S)} MPa</td></tr>
        <tr><td>k<sub>s</sub></td><td class="num">${f2(r.ks)}</td></tr>
        <tr><td>Design resistance k<sub>s</sub>Δσ<sub>C</sub>/γ<sub>Mf</sub></td><td class="num">${f0(r.Sc)} MPa</td></tr>
        <tr><td>Constant amplitude limit Δσ<sub>D</sub>/γ<sub>Mf</sub> (5·10⁶)</td><td class="num">${f0(r.SD)} MPa</td></tr>
        <tr><td>Cut-off Δσ<sub>L</sub>/γ<sub>Mf</sub> (10⁸)</td><td class="num">${f0(r.SL)} MPa</td></tr>
        <tr><td>Endurance N<sub>R</sub></td><td class="num">${fmtN(r.N)}</td></tr>
        <tr><td>Damage n/N<sub>R</sub></td><td class="num">${f2(r.D)} ${ok(r.D)}</td></tr>
        <tr><td>Δσ<sub>E,2</sub> = γ<sub>Ff</sub>Δσ (n/2·10⁶)<sup>1/3</sup> and ratio to resistance</td><td class="num">${f0(r.SE2)} MPa · ${f2(r.uSigma)} ${ok(r.uSigma)}</td></tr>`;
      if (r.T != null) h += `
        <tr><td>Shear: γ<sub>Ff</sub>Δτ / (Δτ<sub>C</sub>/γ<sub>Mf</sub>)</td><td class="num">${f0(r.T)} / ${f0(r.Tc)} MPa</td></tr>
        <tr><td>Shear endurance and damage</td><td class="num">${fmtN(r.NT)} · ${f2(r.DT)} ${ok(r.DT)}</td></tr>
        <tr><td>Interaction (Δσ<sub>E,2</sub> ratio)³ + (Δτ<sub>E,2</sub> ratio)⁵</td><td class="num">${f2(r.interaction)} ${ok(r.interaction)}</td></tr>`;
      outEl.innerHTML = h + "</table>";
    };
    form.addEventListener("input", run); run();
  }

  function wireIIW(form, outEl) {
    const run = () => {
      const o = {};
      ["fat", "ds", "n", "R", "rcase", "t", "L", "fy", "gM", "dtau", "fatTau"].forEach(k => o[k] = val(form, k));
      const th = String(form.querySelector("[name=thk]").value).split("|");
      o.nThk = +th[0]; o.eqThk = +th[1];
      o.imp = val(form, "imp"); o.app = val(form, "app"); o.prop = val(form, "prop"); o.detail = val(form, "detail");
      const res = iiwCheck(o);
      let h = `<table class="res"><tr><th>Quantity</th><th>Value</th></tr>
        <tr><td>f(R)</td><td class="num">${f2(res.fR)}</td></tr>
        <tr><td>f(t)</td><td class="num">${f2(res.ft)}</td></tr>`;
      if (res.tigy) h += `<tr><td>TIG class (${res.tigy.ref}, f<sub>y</sub> ${res.tigy.band} MPa, status ${res.tigy.status})</td><td class="num">FAT ${res.tigy.fat}</td></tr>`;
      if (res.hfmi) h += `<tr><td>HFMI classes: + ${res.hfmi.up} for f<sub>y</sub>, − ${res.hfmi.pen ?? "–"} for R</td><td class="num">${res.hfmi.net ?? "none"}</td></tr>`;
      h += `<tr><td>Design FAT (slope m = ${res.m})</td><td class="num">${f0(res.FATd)} MPa</td></tr>
        <tr><td>Endurance N<sub>R</sub></td><td class="num">${fmtN(res.N)}</td></tr>
        <tr><td>Damage n/N<sub>R</sub> (limit ${res.Dspec})</td><td class="num">${f2(res.D)} ${ok(res.D, res.Dspec)}</td></tr>`;
      if (res.gp != null) h += `
        <tr><td>Shear design FAT (m = 5)</td><td class="num">${f0(res.FATtd)} MPa</td></tr>
        <tr><td>Shear endurance and damage</td><td class="num">${fmtN(res.NT)} · ${f2(res.DT)} ${ok(res.DT, res.Dspec)}</td></tr>
        <tr><td>Gough-Pollard (Δσ/Δσ<sub>R</sub>)² + (Δτ/Δτ<sub>R</sub>)² ≤ CV = ${res.CV}</td><td class="num">${f2(res.gp)} ${ok(res.gp, res.CV)}</td></tr>`;
      h += "</table>";
      if (res.notes.length) h += `<p class="note">${res.notes.join(" ")}</p>`;
      outEl.innerHTML = h;
    };
    form.addEventListener("input", run); run();
  }
  root.FatCodes.wireEC3 = wireEC3; root.FatCodes.wireIIW = wireIIW;
})(typeof window !== "undefined" ? window : globalThis);
