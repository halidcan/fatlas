/* FATLAS assessment methods.
 *
 * Pure functions, no DOM. Loaded in the browser as window.FatMethods and in
 * node (tests) through module.exports.
 *
 * Conventions: x = log10(stress range or strain amplitude or dK),
 *              y = log10(N) (S-N, e-N) or log10(da/dN) (crack growth).
 */
(function (root) {
  "use strict";

  const LOG = Math.log10;

  // ---------------------------------------------------------------- stats
  function mean(a) { let s = 0; for (const v of a) s += v; return s / a.length; }

  function invNorm(p) {
    // Acklam's rational approximation, |error| < 1.2e-9
    const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
      1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
      6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
      -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00,
      3.754408661907416e+00];
    const pl = 0.02425;
    let q, r;
    if (p < pl) {
      q = Math.sqrt(-2 * Math.log(p));
      return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    if (p > 1 - pl) {
      q = Math.sqrt(-2 * Math.log(1 - p));
      return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }

  function normCdf(z) {
    // Abramowitz-Stegun 7.1.26 via erf
    const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t +
      0.254829592) * t * Math.exp(-z * z / 2);
    return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
  }

  function logNormSf(z) {
    // log(1 - Phi(z)), stable for large z
    if (z < 5) return Math.log(Math.max(1 - normCdf(z), 1e-300));
    return -0.5 * z * z - Math.log(z) - 0.5 * Math.log(2 * Math.PI) + Math.log(1 - 1 / (z * z));
  }

  function tInv(p, df) {
    // Cornish-Fisher expansion of Student t quantile (Hill 1970); good for df >= 2
    const z = invNorm(p);
    const g1 = (z ** 3 + z) / 4;
    const g2 = (5 * z ** 5 + 16 * z ** 3 + 3 * z) / 96;
    const g3 = (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / 384;
    const g4 = (79 * z ** 9 + 776 * z ** 7 + 1482 * z ** 5 - 1920 * z ** 3 - 945 * z) / 92160;
    return z + g1 / df + g2 / df ** 2 + g3 / df ** 3 + g4 / df ** 4;
  }

  /** One-sided tolerance factor k for proportion p with confidence gamma
   *  (Natrella approximation; IIW and EN 1993-1-9:2025 use p = 0.95, gamma = 0.75). */
  function lgamma(z) {
    // Lanczos approximation
    const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
      771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012,
      9.9843695780195716e-6, 1.5056327351493116e-7];
    if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
    z -= 1;
    let x = c[0];
    for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
    const t = z + g + 0.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
  }

  /** One-sided tolerance factor k for proportion p with confidence gamma,
   *  exact (non-central t), computed by integrating over the chi-square
   *  distribution of the sample variance. IIW and EN 1993-1-9:2025 use p = 0.95,
   *  gamma = 0.75. */
  function toleranceK(n, p = 0.95, gamma = 0.75) {
    const zp = invNorm(p), nu = n - 1, sn = Math.sqrt(n);
    const lnorm = -(nu / 2) * Math.log(2) - lgamma(nu / 2);
    // integrate over u ~ chi2(nu) on a grid wide enough for small nu
    const hi = nu + 12 * Math.sqrt(2 * nu) + 30, K = 4000, h = hi / K;
    function conf(k) {
      let s = 0;
      for (let i = 1; i <= K; i++) {
        const u = (i - 0.5) * h;
        const pdf = Math.exp(lnorm + (nu / 2 - 1) * Math.log(u) - u / 2);
        s += normCdf(sn * (k * Math.sqrt(u / nu) - zp)) * pdf * h;
      }
      return s;
    }
    let lo = zp, up = zp + 20;
    for (let it = 0; it < 60; it++) {
      const mid = (lo + up) / 2;
      if (conf(mid) < gamma) lo = mid; else up = mid;
    }
    return (lo + up) / 2;
  }

  function linreg(x, y) {
    const n = x.length, xb = mean(x), yb = mean(y);
    let sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) { sxx += (x[i] - xb) ** 2; sxy += (x[i] - xb) * (y[i] - yb); }
    const slope = sxy / sxx, icpt = yb - slope * xb;
    let sse = 0, sst = 0;
    for (let i = 0; i < n; i++) { sse += (y[i] - icpt - slope * x[i]) ** 2; sst += (y[i] - yb) ** 2; }
    return { slope, icpt, n, xb, sxx, s: Math.sqrt(sse / (n - 2)), r2: 1 - sse / sst };
  }

  // ------------------------------------------------------- class catalogues
  const IIW_FAT = [36, 40, 45, 50, 56, 63, 71, 80, 90, 100, 112, 125, 140, 160, 180, 200, 225];
  const EC3_CAT = [36, 40, 45, 50, 56, 63, 71, 80, 90, 100, 112, 125, 140, 160];

  function classBelow(value, list) {
    let best = null;
    for (const c of list) if (c <= value + 1e-9) best = c;
    return best;
  }

  /** IIW S-N curve (Hobbacher and Baumgartner 2024, 3rd ed.) for steel, nominal stress, constant amplitude:
   *  slope 3 to N = 1e7, then slope 22. Returns stress range at N. */
  function iiwCurveS(fat, N, mKnee = 22) {
    const C = fat ** 3 * 2e6;
    const Sk = (C / 1e7) ** (1 / 3);
    if (N <= 1e7) return (C / N) ** (1 / 3);
    return Sk * (1e7 / N) ** (1 / mKnee);
  }

  /** EN 1993-1-9:2025 fatigue strength curve for direct stress ranges. */
  function ec3CurveS(cat, N) {
    const sD = 0.737 * cat, sL = 0.405 * cat;            // ΔσL = 0.549 ΔσD = 0.405 ΔσC
    if (N <= 5e6) return cat * (2e6 / N) ** (1 / 3);
    if (N <= 1e8) return sD * (5e6 / N) ** (1 / 5);
    return sL;
  }

  // ------------------------------------------------------------- helpers
  function split(points) {
    const f = points.filter(p => !p.runout), r = points.filter(p => p.runout);
    return { f, r };
  }

  function linePoints(fn, xmin, xmax, k = 40) {
    const xs = [], ys = [];
    for (let i = 0; i <= k; i++) {
      const x = xmin + (xmax - xmin) * i / k;
      xs.push(x); ys.push(fn(x));
    }
    return { xs, ys };
  }

  function range(points) {
    let lo = Infinity, hi = -Infinity;
    for (const p of points) { lo = Math.min(lo, p.x); hi = Math.max(hi, p.x); }
    const pad = Math.max(0.05, (hi - lo) * 0.15);
    return [lo - pad, hi + pad];
  }

  /** Curves in plotting units: S-N curves as N(S) => arrays of {S, N}. */
  function snCurve(logC, m, xr, shift = 0) {
    // log N = logC - m log S + shift
    const { xs, ys } = linePoints(x => logC - m * x + shift, xr[0], xr[1]);
    return { S: xs.map(x => 10 ** x), N: ys.map(y => 10 ** y) };
  }

  // ------------------------------------------------- IIW / EN 1993-1-9:2025 fit
  /**
   * Statistical evaluation used by IIW (Hobbacher and Baumgartner 2024) and by the
   * background of EN 1993-1-9: regression of log N on log S over failures,
   * slope fixed at m (default 3) or free; characteristic curve at 95 %
   * survival probability with 75 % confidence (two-sided 75 % in IIW is
   * covered by the one-sided tolerance factor here).
   */
  /** IIW 3rd edition (2024), Table 3.35: k for 95 % survival with a two-sided
   *  75 % confidence level of the mean; the tabulated values are reproduced by
   *  k = 1.645 (1 + 1/sqrt(n)) to two decimals. */
  function kIIW(n) { return 1.645 * (1 + 1 / Math.sqrt(n)); }

  /** Failures used for a design class: finite life between 1e4 and the knee at 1e7 cycles, and
   *  maximum stress S/(1 - R) not above the yield strength where R and fy are known. */
  function finiteLife(p) {
    if (!(p.N >= 1e4 && p.N <= 1e7)) return false;
    if (isFinite(p.R) && p.R < 1 && p.fy > 0 && p.S / (1 - p.R) > p.fy) return false;
    return true;
  }

  // ------------------------------------------------- corrections of test data
  /** IIW, Sect. 3.5.1 / 3.7.2.3: small specimens carry low residual stress, so a test at R < 0.5
   *  is brought to the high residual stress of real structures by dividing by f(R) of case I
   *  (Eq. 3.4; 0.83 at R = 0, close to the 20 % reduction of Sect. 3.7.2.3). As-welded joints only. */
  function iiwMeanFactor(p) {
    if (!isFinite(p.R) || p.R >= 1 || !/^AW\b/.test(String(p.condition || ""))) return null;
    const f = p.R < -1 ? 1.6 : p.R <= 0.5 ? 1.2 - 0.4 * p.R : 1;
    return 1 / f;
  }
  /** EN 1993-1-9, 7.2.1(2): for non-welded or stress-relieved welded details the compressive part of
   *  the stress range may be reduced to 60 %, i.e. Δσ_eff = σmax + 0.6|σmin| for R < 0. */
  function ec3MeanFactor(p) {
    if (!isFinite(p.R) || p.R >= 1) return null;
    const relieved = p.process !== "welded" || /stress.reliev|PWHT/i.test(String(p.condition || ""));
    if (!relieved) return null;
    return p.R < 0 ? (1 - 0.6 * p.R) / (1 - p.R) : 1;
  }
  /** IIW Table 3.6 exponent n for the detail and condition (null where no rule applies). */
  function iiwThicknessN(p) {
    const d = String(p.detail || ""), c = String(p.condition || "");
    const aw = /^AW\b/.test(c), hfmi = /HFMI|UIT|UP\b|HiFIT|HFIP|peen/i.test(c), geo = /TIG|grind|ground|profil/i.test(c);
    if (/flush/i.test(d)) return 0;
    if (/cruciform|T-joint|transverse attachment/.test(d)) return aw ? 0.3 : hfmi ? 0.2 : geo ? 0.1 : null;
    if (/longitudinal attachment/.test(d)) return aw ? 0.25 : (hfmi || geo) ? 0.2 : null;
    if (/butt/.test(d)) return aw ? 0.2 : geo ? 0.1 : null;
    return null;
  }
  /** Thickness factor of the test: IIW Eq. 3.7 f(t) = (25/t)^n, or EN 1993-1-9 Table 8.3
   *  k_s = (25/t)^0.2 for transverse butt welds. Only t > 25 mm reduces strength (f <= 1). */
  function thicknessFactor(p, code) {
    if (!(p.thickness > 25)) return p.thickness > 0 ? 1 : null;
    const n = code === "ec3" ? (/butt/.test(String(p.detail || "")) && !/flush/i.test(String(p.detail || "")) ? 0.2 : null) : iiwThicknessN(p);
    if (n == null) return null;
    return Math.min(1, (25 / p.thickness) ** n);
  }
  /** Stresses of the test points brought to the reference conditions of the code:
   *  mean stress (high residual stress, IIW; reduced compressive part, EC3) and thickness
   *  (stress divided by f(t), so a thick specimen is compared with the 25 mm curve). */
  function correctTests(points, { code = "iiw", meanStress = false, thickness = false } = {}) {
    let nM = 0, nT = 0;
    const out = points.map(p => {
      let S = p.S;
      if (meanStress) {
        const f = code === "ec3" ? ec3MeanFactor(p) : iiwMeanFactor(p);
        if (f != null && f !== 1) { S *= f; nM++; }
      }
      if (thickness) {
        const f = thicknessFactor(p, code);
        if (f != null && f < 1) { S /= f; nT++; }
      }
      return S === p.S ? p : Object.assign({}, p, { S });
    });
    return { points: out, nMean: nM, nThick: nT };
  }

  /** Regression of y = a + b x with right-censored y (run-outs), maximum likelihood by EM;
   *  b fixed when slopeFixed is given. Returns a, b, s (ML) and the number of censored points. */
  function censoredLinear(x, y, cens, slopeFixed = null) {
    const n = x.length;
    let a, b, s;
    const ols = (yy) => {
      if (slopeFixed != null) { b = slopeFixed; a = mean(yy.map((v, i) => v - b * x[i])); }
      else { const lr = linreg(x, yy); a = lr.icpt; b = lr.slope; }
    };
    const fx = [], fy = [];
    for (let i = 0; i < n; i++) if (!cens[i]) { fx.push(x[i]); fy.push(y[i]); }
    if (slopeFixed != null) { b = slopeFixed; a = mean(fy.map((v, i) => v - b * fx[i])); }
    else { const lr = linreg(fx, fy); a = lr.icpt; b = lr.slope; }
    s = Math.sqrt(fy.reduce((acc, v, i) => acc + (v - a - b * fx[i]) ** 2, 0) / Math.max(fy.length - 1, 1)) || 0.1;
    for (let it = 0; it < 200; it++) {
      const ey = [], vv = [];
      for (let i = 0; i < n; i++) {
        const mu = a + b * x[i];
        if (!cens[i]) { ey.push(y[i]); vv.push(0); continue; }
        const z = (y[i] - mu) / s, tail = Math.max(1 - normCdf(z), 1e-12);
        const lam = Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI) / tail;
        ey.push(mu + s * lam); vv.push(s * s * Math.max(1 + z * lam - lam * lam, 0));
      }
      const a0 = a, b0 = b, s0 = s;
      ols(ey);
      s = Math.sqrt(ey.reduce((acc, v, i) => acc + (v - a - b * x[i]) ** 2 + vv[i], 0) / n);
      if (Math.abs(a - a0) < 1e-7 && Math.abs(b - b0) < 1e-7 && Math.abs(s - s0) < 1e-7) break;
    }
    // small-sample correction of the ML standard deviation, as for the failures-only fit
    const p = slopeFixed != null ? 1 : 2;
    s *= Math.sqrt(n / Math.max(n - p, 1));
    return { a, b, s };
  }

  function weldedFit(points, { m = 3, free = false, catalogue = IIW_FAT, kFn = toleranceK, runouts = false } = {}) {
    const sp = split(points), f = sp.f.filter(finiteLife);
    // run-outs used as censored values: below yield and beyond 10⁴ cycles
    const r = runouts ? sp.r.filter(p => p.N >= 1e4 && !(isFinite(p.R) && p.R < 1 && p.fy > 0 && p.S / (1 - p.R) > p.fy)) : sp.r;
    const nExcl = sp.f.length - f.length;
    if (f.length < 3) return { ok: false, reason: "needs at least 3 failures between 10⁴ and 10⁷ cycles below yield" };
    const x = f.map(p => LOG(p.S)), y = f.map(p => LOG(p.N));
    let slope, logC, s;
    if (runouts && r.length) {
      const X = x.concat(r.map(p => LOG(p.S))), Y = y.concat(r.map(p => LOG(p.N)));
      const C = f.map(() => false).concat(r.map(() => true));
      const fit = censoredLinear(X, Y, C, free ? null : -m);
      if (!(fit.b < 0)) return { ok: false, reason: "slope with run-outs is not negative" };
      slope = -fit.b; logC = fit.a; s = fit.s;
    } else if (free) {
      const lr = linreg(x, y);
      if (!(lr.slope < 0)) return { ok: false, reason: "free slope is not negative" };
      slope = -lr.slope; logC = lr.icpt; s = lr.s;
    } else {
      slope = m;
      const c = x.map((xi, i) => y[i] + m * xi);
      logC = mean(c);
      s = Math.sqrt(c.reduce((a, v) => a + (v - logC) ** 2, 0) / (c.length - 1));
    }
    const k = kFn(f.length);
    const logCk = logC - k * s;
    const S2e6 = 10 ** ((logC - LOG(2e6)) / slope);
    const S2e6k = 10 ** ((logCk - LOG(2e6)) / slope);
    // for the class, IIW evaluates the characteristic value with m = 3
    let S2e6k3 = S2e6k;
    if (runouts && r.length && free && slope !== 3) {
      const X = x.concat(r.map(p => LOG(p.S))), Y = y.concat(r.map(p => LOG(p.N)));
      const fit3 = censoredLinear(X, Y, f.map(() => false).concat(r.map(() => true)), -3);
      S2e6k3 = 10 ** ((fit3.a - k * fit3.s - LOG(2e6)) / 3);
    } else if (free && slope !== 3) {
      const c3 = x.map((xi, i) => y[i] + 3 * xi), lc3 = mean(c3);
      const s3 = Math.sqrt(c3.reduce((a, v) => a + (v - lc3) ** 2, 0) / (c3.length - 1));
      S2e6k3 = 10 ** ((lc3 - k * s3 - LOG(2e6)) / 3);
    }
    const xr = range(points.map(p => ({ x: LOG(p.S) })));
    return {
      ok: true, nFail: f.length, nRunout: r.length, nExcl, runoutsUsed: runouts && r.length > 0,
      note: [nExcl ? `${nExcl} failure${nExcl > 1 ? "s" : ""} outside 10⁴–10⁷ cycles or above yield left out` : "",
        runouts && r.length ? `${r.length} run-out${r.length > 1 ? "s" : ""} included as censored values (maximum likelihood); k from the number of failures` : ""]
        .filter(Boolean).join("; ") || undefined,
      m: slope, logC, logCk, s, k,
      S2e6, S2e6k, cls: classBelow(S2e6k3, catalogue),
      curves: {
        mean: snCurve(logC, slope, xr),
        char: snCurve(logCk, slope, xr),
      },
    };
  }

  function iiw(points, opts = {}) {
    const r = weldedFit(points, { ...opts, catalogue: IIW_FAT, kFn: kIIW });
    if (r.ok) r.label = "FAT " + (r.cls ?? "< 36");
    return r;
  }

  function ec3(points, opts = {}) {
    const r = weldedFit(points, { ...opts, catalogue: EC3_CAT });
    if (r.ok) r.label = "Detail category " + (r.cls ?? "< 36");
    return r;
  }

  // ------------------------------------------------------------ ASTM E739
  /** Regularised incomplete beta I_x(a, b) (continued fraction, Lentz). */
  function betaInc(x, a, b) {
    if (x <= 0) return 0; if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    const cf = (x, a, b) => {
      const tiny = 1e-300; let c = 1, d = 1 - (a + b) * x / (a + 1);
      d = 1 / (Math.abs(d) < tiny ? tiny : d); let h = d;
      for (let m = 1; m <= 300; m++) {
        const m2 = 2 * m;
        let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
        d = 1 + aa * d; d = 1 / (Math.abs(d) < tiny ? tiny : d); c = 1 + aa / c; c = Math.abs(c) < tiny ? tiny : c; h *= d * c;
        aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
        d = 1 + aa * d; d = 1 / (Math.abs(d) < tiny ? tiny : d); c = 1 + aa / c; c = Math.abs(c) < tiny ? tiny : c;
        const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-12) break;
      }
      return h;
    };
    return x < (a + 1) / (a + b + 2) ? bt * cf(x, a, b) / a : 1 - bt * cf(1 - x, b, a) / b;
  }
  /** Upper tail probability of the F distribution. */
  function fSf(F, d1, d2) { return betaInc(d2 / (d2 + d1 * F), d2 / 2, d1 / 2); }
  /** Quantile of F(2, d2), closed form. */
  function f2Inv(p, d2) { return (d2 / 2) * ((1 - p) ** (-2 / d2) - 1); }

  /** ASTM E739: linear model log N = A + B log S over failures (log N is the
   *  dependent variable). The band is the E739 confidence band for the whole
   *  median line, A + B X ± sqrt(2 F_p) s sqrt(1/k + (X - Xbar)^2 / Sxx) with
   *  F_p from F(2, k - 2). Also reported: percent replication and, where
   *  stress levels are replicated, the E739 F-test for linearity. Run-outs are
   *  excluded, as E739 does not cover censored data. */
  function astmE739(points, { conf = 0.95, xKey = "S" } = {}) {
    const { f, r } = split(points);
    if (f.length < 3) return { ok: false, reason: "needs at least 3 failures" };
    const x = f.map(p => LOG(p[xKey])), y = f.map(p => LOG(p.N));
    const lr = linreg(x, y), k = f.length;
    const w = Math.sqrt(2 * f2Inv(conf, k - 2));
    const xr = range(f.map((p, i) => ({ x: x[i] })));
    const band = sgn => linePoints(xx => lr.icpt + lr.slope * xx +
      sgn * w * lr.s * Math.sqrt(1 / k + (xx - lr.xb) ** 2 / lr.sxx), xr[0], xr[1]);
    const toCurve = ({ xs, ys }) => ({ S: xs.map(v => 10 ** v), N: ys.map(v => 10 ** v) });
    const meanL = linePoints(xx => lr.icpt + lr.slope * xx, xr[0], xr[1]);
    // levels: test stresses equal to 0.1 %
    const lv = new Map();
    x.forEach((xi, i) => { const key = Math.round(xi / 0.000434) ; if (!lv.has(key)) lv.set(key, []); lv.get(key).push(i); });
    const l = lv.size, pr = 100 * (1 - l / k);
    let lin = null;
    if (l > 2 && k > l) {
      let ssLof = 0, ssPe = 0;
      for (const idx of lv.values()) {
        const yb = mean(idx.map(i => y[i])), xb = mean(idx.map(i => x[i]));
        ssLof += idx.length * (lr.icpt + lr.slope * xb - yb) ** 2;
        for (const i of idx) ssPe += (y[i] - yb) ** 2;
      }
      if (ssPe > 0) {
        const F = (ssLof / (l - 2)) / (ssPe / (k - l));
        lin = { F, df1: l - 2, df2: k - l, p: fSf(F, l - 2, k - l) };
      }
    }
    const linTxt = lin ? `; linearity F(${lin.df1}, ${lin.df2}) = ${lin.F.toFixed(2)}, p = ${lin.p.toFixed(3)}` +
      (lin.p < 0.05 ? " (linear model rejected at 5 %)" : "") : "";
    return {
      ok: true, nFail: k, nRunout: r.length, A: lr.icpt, B: lr.slope, m: -lr.slope,
      s: lr.s, r2: lr.r2, conf, levels: l, percentReplication: pr, linearity: lin,
      S2e6: xKey === "S" ? 10 ** ((LOG(2e6) - lr.icpt) / lr.slope) : null,
      curves: { mean: toCurve(meanL), lower: toCurve(band(-1)), upper: toCurve(band(1)) },
      note: `R² = ${lr.r2.toFixed(3)}; ${l} stress levels, replication ${pr.toFixed(0)} %${linTxt}`,
      label: `log N = ${lr.icpt.toFixed(3)} ${lr.slope < 0 ? "-" : "+"} ${Math.abs(lr.slope).toFixed(3)} log ${xKey === "S" ? "S" : "ε"}`,
    };
  }

  // ------------------------------------------------- Bayesian, censored
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function quantile(sorted, q) {
    const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  }

  /**
   * Bayesian S-N regression with run-outs as right-censored observations:
   *   log N_i = a + b (log S_i - xbar) + e,  e ~ Normal(0, sigma)
   * failures enter the likelihood through the density, run-outs through the
   * survival function. Prior on the slope m = -b is Normal(m0, sm); with
   * physics prior on welded steel m0 = 3, sm = 0.5. Random-walk Metropolis
   * with a fixed seed so results are reproducible.
   */
  function bayesCensored(points, {
    m0 = 3, sm = 0.5, iters = 6000, burn = 1500, seed = 7, xKey = "S",
    pSurv = 0.95, conf = 0.75,
  } = {}) {
    const pts = points.filter(p => p[xKey] > 0 && p.N > 0);
    const nf = pts.filter(p => !p.runout).length;
    if (nf < 3) return { ok: false, reason: "needs at least 3 failures" };
    const X = pts.map(p => LOG(p[xKey])), Y = pts.map(p => LOG(p.N)), C = pts.map(p => !!p.runout);
    const xbar = mean(X);
    const Xc = X.map(v => v - xbar);
    // start from least squares on failures
    const lr = linreg(Xc.filter((_, i) => !C[i]), Y.filter((_, i) => !C[i]));
    let th = [lr.icpt, Math.min(lr.slope, -0.5), Math.log(Math.max(lr.s, 0.05))];

    function logPost([a, b, ls]) {
      const sg = Math.exp(ls);
      let lp = -0.5 * ((-b - m0) / sm) ** 2 + -0.5 * (a / 100) ** 2; // weak prior on a
      lp += -0.5 * ((ls - Math.log(0.25)) / 2) ** 2;                   // weak prior on sigma
      for (let i = 0; i < Y.length; i++) {
        const z = (Y[i] - a - b * Xc[i]) / sg;
        lp += C[i] ? logNormSf(z) : -0.5 * z * z - ls;
      }
      return lp;
    }

    const rnd = mulberry32(seed);
    const gauss = () => {
      const u = Math.max(rnd(), 1e-12), v = rnd();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    const sxx = Xc.reduce((s, v) => s + v * v, 0) || 1;
    let step = [lr.s / Math.sqrt(Y.length) * 2.4, lr.s / Math.sqrt(sxx) * 2.4, 0.15];
    let cur = logPost(th), acc = 0;
    const draws = [];
    for (let it = 0; it < iters; it++) {
      const prop = th.map((v, j) => v + step[j] * gauss() / Math.sqrt(3));
      const lp = logPost(prop);
      if (Math.log(rnd()) < lp - cur) { th = prop; cur = lp; acc++; }
      if (it < burn && it % 200 === 199) {           // tune during burn-in
        const rate = acc / 200;
        step = step.map(s => s * (rate > 0.3 ? 1.3 : rate < 0.15 ? 0.7 : 1));
        acc = 0;
      }
      if (it >= burn) draws.push(th.slice());
    }
    const accRate = acc / (iters - burn);

    // posterior summaries
    const ms = draws.map(d => -d[1]).sort((p, q) => p - q);
    const sgs = draws.map(d => Math.exp(d[2])).sort((p, q) => p - q);
    const zp = invNorm(pSurv);
    const logS2e6 = d => xbar + (LOG(2e6) - d[0]) / d[1];               // median curve
    const logS2e6k = d => xbar + (LOG(2e6) - d[0] + zp * Math.exp(d[2])) / d[1];
    const s50 = draws.map(d => 10 ** logS2e6(d)).sort((p, q) => p - q);
    const sk = draws.map(d => 10 ** logS2e6k(d)).sort((p, q) => p - q);

    const xr = range(X.map(x => ({ x })));
    const grid = linePoints(v => v, xr[0], xr[1]).xs;
    const band = (fn, q) => grid.map(x => {
      const v = draws.map(d => fn(d, x)).sort((p, r) => p - r);
      return quantile(v, q);
    });
    const med = (d, x) => d[0] + d[1] * (x - xbar);
    const pct = (d, x) => d[0] + d[1] * (x - xbar) - zp * Math.exp(d[2]);
    const toCurve = ys => ({ S: grid.map(v => 10 ** v), N: ys.map(v => 10 ** v) });

    return {
      ok: true, nFail: nf, nRunout: pts.length - nf, m: quantile(ms, 0.5),
      mCI: [quantile(ms, 0.025), quantile(ms, 0.975)], s: quantile(sgs, 0.5),
      S2e6: xKey === "S" ? quantile(s50, 0.5) : null,
      // 95 % survival at 75 % confidence: lower 25 % posterior quantile of the 5 % fractile
      S2e6k: xKey === "S" ? quantile(sk, 1 - conf) : null,
      accRate, nDraws: draws.length, prior: { m0, sm },
      curves: {
        mean: toCurve(band(med, 0.5)),
        lower: toCurve(band(med, 0.025)),
        upper: toCurve(band(med, 0.975)),
        char: toCurve(band(pct, 1 - conf)),
      },
      label: `m = ${quantile(ms, 0.5).toFixed(2)} [${quantile(ms, 0.025).toFixed(2)}, ${quantile(ms, 0.975).toFixed(2)}]`,
    };
  }

  // ------------------------------------------------------------ Paris law
  const PARIS_REF = {
    // IIW characteristic values (Hobbacher and Baumgartner 2024), given there as
    // C0 = 5.21e-13 (steel) and 1.41e-11 (aluminium) for da/dN in mm/cycle and
    // dK in N*mm^-1.5. Converted here to da/dN in m/cycle and dK in MPa*m^0.5:
    // C = C0 * 31.623^m / 1000.
    steel: { C: 5.21e-13 * 31.6228 ** 3 / 1000, m: 3.0, ref: "IIW 2024, steel" },
    aluminium: { C: 1.41e-11 * 31.6228 ** 3 / 1000, m: 3.0, ref: "IIW 2024, aluminium" },
  };

  function paris(points) {
    const pts = points.filter(p => p.dK > 0 && p.dadN > 0);
    if (pts.length < 3) return { ok: false, reason: "needs at least 3 points" };
    const x = pts.map(p => LOG(p.dK)), y = pts.map(p => LOG(p.dadN));
    const lr = linreg(x, y);
    const xr = range(x.map(v => ({ x: v })));
    const { xs, ys } = linePoints(v => lr.icpt + lr.slope * v, xr[0], xr[1]);
    return {
      ok: true, n: pts.length, m: lr.slope, C: 10 ** lr.icpt, s: lr.s, r2: lr.r2,
      curves: { mean: { dK: xs.map(v => 10 ** v), dadN: ys.map(v => 10 ** v) } },
      label: `da/dN = ${(10 ** lr.icpt).toExponential(3)} ΔK^${lr.slope.toFixed(2)}`,
    };
  }

  function parisRef(cls, dKmin = 3, dKmax = 100) {
    const r = PARIS_REF[cls];
    if (!r) return null;
    const dK = [], dadN = [];
    for (let i = 0; i <= 20; i++) {
      const k = dKmin * (dKmax / dKmin) ** (i / 20);
      dK.push(k); dadN.push(r.C * k ** r.m);
    }
    return { ...r, curve: { dK, dadN } };
  }

  // ------------------------------------- Yildirim AM framework (2025)
  // Port of "Knowledge-infused probabilistic modelling for decision support in
  // metal additive manufacturing" (H.C. Yildirim), reproduction script
  // Main_Script.py: preprocessing, SWT load-ratio correction, reference S-N
  // curve by robust IRLS, yield strength correction with optimised alpha, and
  // a Bayesian model of log(stress) against log(life) with aleatoric and
  // epistemic uncertainty.

  function quantileLinear(arr, q) {            // pandas/numpy default (linear)
    const s = arr.slice().sort((a, b) => a - b);
    return quantile(s, q);
  }

  function wpolyfit1(x, y, w) {
    // numpy.polyfit(x, y, 1, w=w): w multiplies the unsquared residuals
    let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < x.length; i++) {
      const W = w[i] * w[i];
      sw += W; sx += W * x[i]; sy += W * y[i]; sxx += W * x[i] * x[i]; sxy += W * x[i] * y[i];
    }
    const slope = (sw * sxy - sx * sy) / (sw * sxx - sx * sx);
    return [slope, (sy - slope * sx) / sw];
  }

  function std0(a) { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); }

  /** fit_sn_curve(S, N) of the reproduction script. */
  function amFitSN(S, N) {
    const idx = N.map((n, i) => (n >= 1e2 && n <= 1e9 ? i : -1)).filter(i => i >= 0);
    if (idx.length < 6) return null;
    const lN = idx.map(i => LOG(N[i])), lS = idx.map(i => LOG(S[i]));
    let w = lN.map(v => 1 / (1 + 0.1 * (v - 5) ** 4));
    let fit;
    for (let it = 0; it < 3; it++) {
      fit = wpolyfit1(lS, lN, w);
      const res = lN.map((v, i) => v - (fit[0] * lS[i] + fit[1]));
      const sd = std0(res);
      w = res.map(r => 1 / (1 + 5 * (r / sd) ** 2));
    }
    const m = -fit[0];
    const logC = lN.map((v, i) => v + m * lS[i]);
    const logC50 = mean(logC), sd = std0(logC);
    const S50 = (10 ** logC50 / 2e6) ** (1 / m);
    const S95 = (10 ** (logC50 - 1.6448536 * sd) / 2e6) ** (1 / m);
    const S5 = (10 ** (logC50 + 1.6448536 * sd) / 2e6) ** (1 / m);
    return { m, logC50, sdLogC: sd, S50, S95, Tsigma: S5 / S95, n: idx.length };
  }

  function amCorrect(Sswt, N, fy, fy0, m, S50, alpha) {
    return Sswt.map((s, i) => {
      const fict = (N[i] * s ** m / 2e6) ** (1 / m);
      const mi = LOG(Math.max(fict, 1e-10) / S50);
      const ci = mi * ((fy[i] - fy0) / fy0) * alpha;
      return 10 ** (LOG(s) - ci);
    });
  }

  function amAlphaObjective(alpha, Sswt, N, fy, fy0, m, S50) {
    const w = N.map(n => Math.exp(-0.5 * ((LOG(n) - 5) / 1.5) ** 2));
    const Sc = amCorrect(Sswt, N, fy, fy0, m, S50, alpha);
    let sw = 0, swx = 0;
    for (let i = 0; i < N.length; i++) { sw += w[i]; swx += w[i] * (LOG(N[i]) + m * LOG(Sc[i])); }
    const icpt = swx / sw;
    let se = 0, bad = 0;
    for (let i = 0; i < N.length; i++) {
      const d = (LOG(N[i]) - (icpt - m * LOG(Sc[i]))) * w[i];
      se += d * d;
      if (Sc[i] > 1.5 * Sswt[i] || Sc[i] < 0.5 * Sswt[i]) bad++;
    }
    return Math.sqrt(se / N.length) + 0.1 * alpha * alpha + (bad ? 1e3 * bad : 0);
  }

  function amOptimiseAlpha(Sswt, N, fy, fy0, m, S50) {
    // bounded 1-D minimisation on [0, 0.2]: fine grid, then golden-section refinement
    const f = a => amAlphaObjective(a, Sswt, N, fy, fy0, m, S50);
    let best = 0, bv = Infinity;
    for (let i = 0; i <= 200; i++) { const a = 0.2 * i / 200, v = f(a); if (v < bv) { bv = v; best = a; } }
    let lo = Math.max(0, best - 0.001), hi = Math.min(0.2, best + 0.001);
    const g = (Math.sqrt(5) - 1) / 2;
    for (let it = 0; it < 40; it++) {
      const c = hi - g * (hi - lo), d = lo + g * (hi - lo);
      if (f(c) < f(d)) hi = d; else lo = c;
    }
    const a = (lo + hi) / 2;
    return { alpha: a, J: f(a) };
  }

  /** Bayesian heteroscedastic regression of y on x (standardised), the web
   *  counterpart of the paper's Case 4 (aleatoric + epistemic):
   *    y ~ Normal(mu(x), s(x)),  mu = a0 + a1 x + a2 x^2,  log s = b0 + b1 x,
   *  priors Normal(0, 1) on all coefficients, as for the BNN weights. */
  function bayesHetero(x, y, { iters = 8000, burn = 2000, seed = 11 } = {}) {
    const mx = mean(x), sx = std0(x) || 1, my = mean(y), sy = std0(y) || 1;
    const X = x.map(v => (v - mx) / sx), Y = y.map(v => (v - my) / sy);
    const lr = linreg(X, Y);
    let th = [lr.icpt, lr.slope, 0, Math.log(Math.max(lr.s, 0.05)), 0];
    function lp(t) {
      let s = 0;
      for (const v of t) s -= 0.5 * v * v;
      for (let i = 0; i < X.length; i++) {
        const x1 = X[i], mu = t[0] + t[1] * x1 + t[2] * x1 * x1, ls = t[3] + t[4] * x1;
        const z = (Y[i] - mu) / Math.exp(ls);
        s += -0.5 * z * z - ls;
      }
      return s;
    }
    const rnd = mulberry32(seed);
    const gauss = () => Math.sqrt(-2 * Math.log(Math.max(rnd(), 1e-12))) * Math.cos(2 * Math.PI * rnd());
    let step = [0.05, 0.05, 0.03, 0.05, 0.05].map(v => v * Math.sqrt(400 / Math.max(X.length, 50)));
    let cur = lp(th), acc = Array(5).fill(0);
    const draws = [];
    for (let it = 0; it < iters; it++) {
      for (let j = 0; j < 5; j++) {               // component-wise Metropolis
        const prop = th.slice(); prop[j] += step[j] * gauss();
        const l = lp(prop);
        if (Math.log(rnd()) < l - cur) { th = prop; cur = l; acc[j]++; }
      }
      if (it < burn && it % 100 === 99) {
        step = step.map((s, j) => s * (acc[j] / 100 > 0.45 ? 1.4 : acc[j] / 100 < 0.25 ? 0.7 : 1));
        acc.fill(0);
      }
      if (it >= burn && it % 2 === 0) draws.push(th.slice());
    }
    const unstd = (d, xv) => {
      const z = (xv - mx) / sx;
      return { mu: my + sy * (d[0] + d[1] * z + d[2] * z * z), s: sy * Math.exp(d[3] + d[4] * z) };
    };
    return { draws, unstd, mx, sx, my, sy };
  }

  /** Closed-form Bayesian linear regression benchmark of the paper
   *  (prior N(0, I), unit noise, standardised data). */
  function blrBenchmark(x, y) {
    const mx = mean(x), sx = std0(x) || 1, my = mean(y), sy = std0(y) || 1;
    const X = x.map(v => (v - mx) / sx), Y = y.map(v => (v - my) / sy), n = X.length;
    const xb = mean(X), x2 = mean(X.map(v => v * v)), yb = mean(Y), xy = mean(X.map((v, i) => v * Y[i]));
    const det = (n + 1) * (n * x2 + 1) - n * n * xb * xb;
    const S = [[(n * x2 + 1) / det, -n * xb / det], [-n * xb / det, (n + 1) / det]];
    const a = S[0][0] * n * yb + S[0][1] * n * xy, b = S[1][0] * n * yb + S[1][1] * n * xy;
    return { a, b, cov: S, predict: xv => my + sy * (a + b * (xv - mx) / sx) };
  }

  /**
   * Full framework on one material group. points: {Sa, N, R, fy, runout}.
   * Returns corrected stresses, reference S-N parameters, alpha and the
   * Bayesian curves in (N, stress amplitude) coordinates.
   */
  function amFramework(points, { excludeRunouts = true, iters = 8000, alpha: alphaFixed = null, maxSaFy = 0.9 } = {}) {
    let pts = points.filter(p => p.Sa > 0 && p.N > 0 && p.fy > 0 && p.R != null && p.R < 1 &&
      (!excludeRunouts || !p.runout));
    const n0 = points.length;
    if (pts.length < 6) return { ok: false, reason: "needs ≥ 6 points with yield strength and R" };
    const qlo = quantileLinear(pts.map(p => p.N), 0.02), qhi = quantileLinear(pts.map(p => p.N), 0.98);
    // stress filter of the paper (plain specimens, local = nominal stress); maxSaFy = null leaves it to the caller
    pts = pts.filter(p => p.N >= qlo && p.N <= qhi && (maxSaFy == null || p.Sa < maxSaFy * p.fy));
    if (pts.length < 6) return { ok: false, reason: "fewer than 6 points left after the paper's filters" };
    const N = pts.map(p => p.N), fy = pts.map(p => p.fy);
    const fy0 = quantileLinear(fy, 0.5);
    // reference curve: SWT without cap (as in the script's parameter stage)
    const Sswt0 = pts.map(p => p.Sa * Math.sqrt(2 / (1 - p.R)));
    const ref = amFitSN(Sswt0, N);
    if (!ref || !(ref.m > 0)) return { ok: false, reason: "reference S-N fit failed" };
    // correction stage: SWT factor capped at 2
    const Sswt = pts.map(p => p.Sa * Math.min(Math.sqrt(2 / (1 - p.R)), 2));
    // alpha: optimised as in the paper, or fixed (alpha = 0 gives the same Bayesian model
    // without the yield strength correction)
    const { alpha, J } = alphaFixed === null ? amOptimiseAlpha(Sswt, N, fy, fy0, ref.m, ref.S50)
      : { alpha: alphaFixed, J: amAlphaObjective(alphaFixed, Sswt, N, fy, fy0, ref.m, ref.S50) };
    const Sc = amCorrect(Sswt, N, fy, fy0, ref.m, ref.S50, alpha)
      .map((s, i) => Math.min(Math.max(s, 0.8 * Sswt[i]), 1.2 * Sswt[i]));

    // Bayesian model: log S_corr against log N (the paper's x = log life)
    const lx = N.map(LOG), ly = Sc.map(LOG);
    const bh = bayesHetero(lx, ly, { iters });
    const grid = linePoints(v => v, Math.min(...lx), Math.max(...lx), 40).xs;
    const z95 = 1.959964;
    const at = xv => {
      const mus = [], lo = [], hi = [];
      for (const d of bh.draws) {
        const { mu, s } = bh.unstd(d, xv);
        mus.push(mu); lo.push(mu - z95 * s); hi.push(mu + z95 * s);
      }
      mus.sort((a, b) => a - b); lo.sort((a, b) => a - b); hi.sort((a, b) => a - b);
      return { med: quantile(mus, 0.5), e025: quantile(mus, 0.025), e975: quantile(mus, 0.975),
        p025: quantile(lo, 0.5), p975: quantile(hi, 0.5) };
    };
    const cols = grid.map(at);
    const curve = key => ({ N: grid.map(v => 10 ** v), S: cols.map(c => 10 ** c[key]) });
    // coverage of the 95 % predictive band
    let inside = 0;
    for (let i = 0; i < lx.length; i++) {
      const c = at(lx[i]);
      if (ly[i] >= c.p025 && ly[i] <= c.p975) inside++;
    }
    const x2e6 = LOG(2e6);
    const c2 = at(x2e6);
    const kDraws = bh.draws.map(d => { const { mu, s } = bh.unstd(d, x2e6); return mu - 1.6448536 * s; })
      .sort((a, b) => a - b);
    const blr = blrBenchmark(lx, ly);
    return {
      ok: true, nIn: n0, nUsed: pts.length, fy0, ref, alpha, J,
      S2e6: 10 ** c2.med,                     // posterior median amplitude at 2e6
      band2e6: 10 ** (c2.p975 - c2.p025),     // width of the 95 % predictive band at 2e6 (ratio)
      S2e6k: 10 ** quantile(kDraws, 0.25),    // 95 % survival, 75 % credibility
      coverage: inside / lx.length,
      blrS2e6: 10 ** blr.predict(x2e6),
      corrected: pts.map((p, i) => ({ N: N[i], Sa: p.Sa, Sc: Sc[i] })),
      curves: {
        mean: curve("med"), elo: curve("e025"), ehi: curve("e975"),
        plo: curve("p025"), phi: curve("p975"),
        // plotted over 1e4-1e7 cycles, as in the reproduction script
        ref: (() => { const g = linePoints(v => v, 4, 7, 30).xs;
          return { N: g.map(v => 10 ** v), S: g.map(v => ref.S50 * (2e6 / 10 ** v) ** (1 / ref.m)) }; })(),
        blr: { N: grid.map(v => 10 ** v), S: grid.map(v => 10 ** blr.predict(v)) },
      },
      label: `α = ${alpha.toFixed(4)}, ref. m = ${ref.m.toFixed(2)}`,
    };
  }

  // ------------------------------------------------- user test series
  /** Parse a pasted or uploaded test series. Columns: stress, cycles, run-out flag, R, thickness,
   *  yield strength. A header row may name them (any order); without one the order above is used.
   *  Separators: comma, semicolon, tab or spaces; a decimal comma is accepted with ; or tab.
   *  Returns { rows: [{S, N, runout, R, t, fy}], skipped, columns }. */
  function parseSeries(text) {
    const lines = String(text || "").split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^#/.test(l));
    if (!lines.length) return { rows: [], skipped: 0, columns: [] };
    const sep = /\t/.test(lines[0]) ? /\t/ : /;/.test(lines[0]) ? /;/ : /,/.test(lines[0]) ? /,/ : /\s+/;
    const dec = sep.source === "," ? false : true;
    const split = l => l.split(sep).map(c => c.trim().replace(/^"|"$/g, ""));
    const num = c => { if (c == null || c === "") return NaN; const v = Number(dec ? c.replace(",", ".") : c); return v; };
    const KEYS = [
      ["S", /^(s|ds|dσ|δσ|Δσ|stress|stress[ _]?range|delta[ _]?sigma|sigma|range|σ|sa|amplitude)/i],
      ["N", /^(n|cycles|life|nf|cycles[ _]?to[ _]?failure)/i],
      ["runout", /^(run|ro\b|runout|run-out|censored|survived)/i],
      ["R", /^(r|r[ _]?ratio|load[ _]?ratio|stress[ _]?ratio)$/i],
      ["t", /^(t|thick|thickness)/i],
      ["fy", /^(fy|f_y|yield|rp02|re)/i],
    ];
    let cols = ["S", "N", "runout", "R", "t", "fy"], start = 0;
    const first = split(lines[0]);
    if (first.some(c => c !== "" && isNaN(num(c)))) {
      cols = first.map(h => { const k = KEYS.find(([, re]) => re.test(h.replace(/\s*\[.*\]|\s*\(.*\)/g, ""))); return k ? k[0] : null; });
      start = 1;
    }
    const rows = []; let skipped = 0;
    for (const l of lines.slice(start)) {
      const c = split(l), o = {};
      cols.forEach((k, i) => { if (!k || o[k] !== undefined) return;
        o[k] = k === "runout" ? (/^(1|y|yes|true|ro|run-?out|x)$/i.test(c[i] || "") ? 1 : 0) : num(c[i]); });
      if (!(o.S > 0) || !(o.N > 0)) { skipped++; continue; }
      rows.push({ S: o.S, N: o.N, runout: o.runout || 0, R: isFinite(o.R) ? o.R : null,
        t: o.t > 0 ? o.t : null, fy: o.fy > 0 ? o.fy : null });
    }
    return { rows, skipped, columns: cols.filter(Boolean) };
  }

  const api = {
    parseSeries,
    correctTests, iiwMeanFactor, ec3MeanFactor, thicknessFactor, iiwThicknessN, censoredLinear,
    amFitSN, amAlphaObjective, amOptimiseAlpha, amFramework, blrBenchmark, bayesHetero, quantileLinear,
    invNorm, normCdf, tInv, toleranceK, kIIW, linreg, classBelow, IIW_FAT, EC3_CAT,
    iiwCurveS, ec3CurveS, iiw, ec3, astmE739, betaInc, fSf, f2Inv, bayesCensored, paris, parisRef, PARIS_REF,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FatMethods = api;
})(typeof window !== "undefined" ? window : globalThis);
