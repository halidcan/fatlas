/* FATLAS multiaxial assessment of welded joints.
 *
 * Criteria (independent implementation, after M.M. Pedersen, "Multiaxial fatigue
 * assessment of welded joints using the notch stress approach", Int J Fatigue 83
 * (2016) 269-279, and the FATLAB post-processor by the same author):
 *   principal stress, von Mises, EN 1993-1-9:2025 interaction, IIW Gough-Pollard,
 *   Sonsino EESH, Carpinteri-Spagnoli, Findley (Bruun & Harkegard form), Susmel MWCM.
 *
 * Loading is constant amplitude and sinusoidal: primary load s1(t) = m1 + a1 sin(wt)
 * and secondary load s2(t) = m2 + a2 sin(wt - delta). The local stress tensor is
 *   sigma(t) = M + A sin(wt) + B cos(wt)
 * so every linear stress quantity is an ellipse in time and ranges, maxima and the
 * longest chord of the shear vector follow in closed form.
 *
 * Tensors are 6-vectors [sx, sy, sz, txy, tyz, txz] with x across the weld, y along
 * the weld and z normal to the surface (after rotating the notch tensor so that txz = 0).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FatMulti = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var D2R = Math.PI / 180;
  var N_REF = 2e6;

  // ---------------------------------------------------------------- tensors
  function toMat(s) { return [[s[0], s[3], s[5]], [s[3], s[1], s[4]], [s[5], s[4], s[2]]]; }
  function fromMat(m) { return [m[0][0], m[1][1], m[2][2], m[0][1], m[1][2], m[0][2]]; }
  function add(a, b, k) { var o = []; for (var i = 0; i < 6; i++) o.push(a[i] + k * b[i]); return o; }
  function scale(a, k) { return a.map(function (v) { return v * k; }); }
  var ZERO = [0, 0, 0, 0, 0, 0];

  // rotate about y by angle t (radians): s' = Q s Q^T, Q rows = new axes in old frame
  function rotY(s, t) {
    var c = Math.cos(t), si = Math.sin(t);
    var Q = [[c, 0, -si], [0, 1, 0], [si, 0, c]];
    var S = toMat(s), R = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) {
      var v = 0;
      for (var k = 0; k < 3; k++) for (var l = 0; l < 3; l++) v += Q[i][k] * S[k][l] * Q[j][l];
      R[i][j] = v;
    }
    return fromMat(R);
  }
  // angle that removes txz from the primary notch tensor (surface frame)
  function surfaceAngle(p) {
    var best = 0, bv = Infinity;
    var t0 = 0.5 * Math.atan2(2 * p[5], p[0] - p[2]);
    [t0, -t0].forEach(function (t) { var v = Math.abs(rotY(p, t)[5]); if (v < bv) { bv = v; best = t; } });
    return best;
  }

  function traction(s, n) {
    return [s[0] * n[0] + s[3] * n[1] + s[5] * n[2],
            s[3] * n[0] + s[1] * n[1] + s[4] * n[2],
            s[5] * n[0] + s[4] * n[1] + s[2] * n[2]];
  }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

  function vonMises(s) {
    return Math.sqrt(0.5 * ((s[0] - s[1]) * (s[0] - s[1]) + (s[1] - s[2]) * (s[1] - s[2]) + (s[2] - s[0]) * (s[2] - s[0]))
      + 3 * (s[3] * s[3] + s[4] * s[4] + s[5] * s[5]));
  }

  // symmetric 3x3 eigen-decomposition (cyclic Jacobi); returns values desc + vectors
  function eigSym(s) {
    var a = toMat(s), v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (var sweep = 0; sweep < 30; sweep++) {
      var off = Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]);
      if (off < 1e-12) break;
      for (var p = 0; p < 2; p++) for (var q = p + 1; q < 3; q++) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        var th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
        var c = Math.cos(th), sn = Math.sin(th);
        for (var k = 0; k < 3; k++) {
          var akp = a[k][p], akq = a[k][q];
          a[k][p] = c * akp - sn * akq; a[k][q] = sn * akp + c * akq;
        }
        for (k = 0; k < 3; k++) {
          var apk = a[p][k], aqk = a[q][k];
          a[p][k] = c * apk - sn * aqk; a[q][k] = sn * apk + c * aqk;
        }
        for (k = 0; k < 3; k++) {
          var vkp = v[k][p], vkq = v[k][q];
          v[k][p] = c * vkp - sn * vkq; v[k][q] = sn * vkp + c * vkq;
        }
      }
    }
    var idx = [0, 1, 2].sort(function (i, j) { return a[j][j] - a[i][i]; });
    return {
      values: idx.map(function (i) { return a[i][i]; }),
      vectors: idx.map(function (i) { return [v[0][i], v[1][i], v[2][i]]; })
    };
  }

  // ---------------------------------------------------------------- loading
  function meanFromRange(range, R) {
    var a = range / 2;
    if (!isFinite(R) || R === null || Math.abs(1 - R) < 1e-9) return 0;
    return a * (1 + R) / (1 - R);
  }

  /* Local stress history coefficients for one test.
   * geo: {primary: 6-vector, secondary: 6-vector|null} per unit nominal stress.
   * row: {d1, d2, R1, R2, phase} (nominal ranges in MPa, phase in degrees).
   */
  function history(geo, row, km) {
    km = km || 1;
    var P = geo.primary, S = geo.secondary || ZERO;
    var a1 = km * (row.d1 || 0) / 2, a2 = (row.d2 || 0) / 2;
    // means given directly (static components included) take precedence over R
    var num = function (v) { return typeof v === "number" && isFinite(v); };
    var m1 = km * (num(row.m1) ? row.m1 : meanFromRange(row.d1 || 0, row.R1));
    var m2 = num(row.m2) ? row.m2 : meanFromRange(row.d2 || 0, row.R2);
    var d = (row.phase || 0) * D2R;
    var M = add(scale(P, m1), S, m2);
    var A = add(scale(P, a1), S, a2 * Math.cos(d));
    var B = scale(S, -a2 * Math.sin(d));
    // further nominal normal stresses (sy, sz in the specimen frame) with their own phase
    (row.extra || []).forEach(function (e) {
      var de = (e.phase || 0) * D2R, ae = (e.d || 0) / 2;
      M[e.i] += e.m || 0; A[e.i] += ae * Math.cos(de); B[e.i] -= ae * Math.sin(de);
    });
    return { M: M, A: A, B: B };
  }
  function at(h, t) { return add(add(h.M, h.A, Math.sin(t)), h.B, Math.cos(t)); }

  // range of a linear stress quantity with coefficients (m, a, b)
  function lin(m, a, b) { var amp = Math.sqrt(a * a + b * b); return { mean: m, amp: amp, range: 2 * amp, max: m + amp }; }
  function comp(h, i) { return lin(h.M[i], h.A[i], h.B[i]); }

  // longest chord of the ellipse c + a sin + b cos  (a, b 2-vectors)
  function longestChord(a, b) {
    var s = a[0] * a[0] + a[1] * a[1] + b[0] * b[0] + b[1] * b[1];
    var d = a[0] * b[1] - a[1] * b[0];
    var disc = Math.max(0, s * s - 4 * d * d);
    return 2 * Math.sqrt(Math.max(0, (s + Math.sqrt(disc)) / 2));
  }

  // stress on a plane with unit normal n and in-plane axes u, v
  function onPlane(h, n, u, v) {
    var tM = traction(h.M, n), tA = traction(h.A, n), tB = traction(h.B, n);
    var sn = lin(dot(tM, n), dot(tA, n), dot(tB, n));
    var dTau = longestChord([dot(tA, u), dot(tA, v)], [dot(tB, u), dot(tB, v)]);
    return { sn: sn, dTau: dTau };
  }
  function planeAxes(theta, phi) {
    var n = [Math.cos(theta) * Math.cos(phi), Math.sin(theta) * Math.cos(phi), Math.sin(phi)];
    var u = [-Math.sin(theta), Math.cos(theta), 0];
    return { n: n, u: u, v: cross(n, u) };
  }
  var PLANES = null;
  function searchPlanes(step) {
    step = step || 5;
    if (PLANES && PLANES.step === step) return PLANES.list;
    var list = [];
    for (var th = 0; th < 180; th += step) for (var ph = 0; ph <= 90; ph += step) {
      list.push(planeAxes(th * D2R, ph * D2R));
      if (ph === 90) break;
    }
    PLANES = { step: step, list: list };
    return list;
  }

  // ---------------------------------------------------------------- curves
  function nFromCurve(ds, dsR, m) { return ds > 0 ? N_REF * Math.pow(dsR / ds, m) : Infinity; }
  function sFromCurve(N, dsR, m) { return dsR * Math.pow(N_REF / N, 1 / m); }

  var DEFAULTS = {
    dsR: 225, mS: 3, dtR: 160, mT: 5,   // notch system, IIW FAT225/3 and FAT160/5
    findleyK: 0.3, cvNP: 0.5, rm: 520, mu: 0.3, step: 5
  };
  var SYSTEM_CURVES = {
    notch: { dsR: 225, mS: 3, dtR: 160, mT: 5 },
    hotspot: { dsR: 90, mS: 3, dtR: 100, mT: 5 },
    nominal: { dsR: 71, mS: 3, dtR: 100, mT: 5 }
  };

  var CRITERIA = [
    { id: "normal", name: "Normal stress only", group: "reference", note: "Δσx against the normal stress curve (uniaxial reference)" },
    { id: "shear", name: "Shear stress only", group: "reference", note: "Δτxy against the shear stress curve (uniaxial reference)" },
    { id: "principal", name: "Principal stress", group: "equivalent stress", note: "range of the numerically largest principal stress" },
    { id: "vonmises", name: "von Mises", group: "equivalent stress", note: "von Mises of the component ranges Δσx, Δσy, Δτxy" },
    { id: "ec3", name: "EN 1993-1-9:2025 interaction", group: "interaction", note: "(Δσ/ΔσR)^m + (Δτ/ΔτR)^m summed as damage" },
    { id: "iiw", name: "IIW Gough-Pollard", group: "interaction", note: "(Δσ/ΔσR)² + (Δτ/ΔτR)² ≤ CV, CV = 1 or 0.5" },
    { id: "eesh", name: "Sonsino EESH", group: "critical plane", note: "integral shear on surface planes, phase and Kt correction" },
    { id: "cs", name: "Carpinteri-Spagnoli", group: "critical plane", note: "principal plane at max σ1, Goodman on σn" },
    { id: "findley", name: "Findley", group: "critical plane", note: "max(Δτ + 2kσn,max) over planes, k = 0.3" },
    { id: "mwcm", name: "Susmel MWCM", group: "critical plane", note: "modified Wöhler curve on the max shear range plane" },
    { id: "dnv", name: "DNV", group: "design code", note: "γ √(Δσ⊥² + 0.81 Δτ²), γ = 1.1 for non-proportional loading" },
    { id: "asme", name: "ASME", group: "design code", note: "√(Δσ² + 3Δτ²) / F(δ), F from the phase angle; 1/√2 when the phase is not fixed" },
    { id: "fkm", name: "FKM", group: "design code", note: "principal stress interaction (proportional), linear sum of utilisations (non-proportional)" },
    { id: "iiwq", name: "IIW, recalibrated CV", group: "calibrated", note: "IIW Gough-Pollard with CV = 0.591 for non-proportional loading (Winther et al. 2026, 801 tests)" },
    { id: "asmef", name: "ASME, recalibrated", group: "calibrated", note: "von Mises × 1.310 for non-proportional loading instead of 1/F(δ) (Winther et al. 2026)" },
    { id: "knp", name: "Winther k_NP life factor", group: "calibrated", note: "IIW (CV = 1) life × k_NP: 0.257 for frequency shift, 9.92·10⁻⁵ (δ − 90)² + 0.20 for phase shift" }
  ];
  /* Criteria that need the stress path. With different load frequencies the path is not a
   * single ellipse and these are not evaluated (the design-code methods only use ranges). */
  var PATH_CRITERIA = { principal: 1, cs: 1, findley: 1, mwcm: 1, eesh: 1 };

  // ASME phase factor F(δ) (ASME VIII-2 Annex 5-F as quoted by Winther et al. 2026, Eq. 13)
  function asmeF(dS, dT, deltaDeg) {
    var q = dS * dS + 3 * dT * dT;
    if (!(q > 0)) return 1;
    var sd = Math.sin(deltaDeg * D2R);
    var inner = Math.max(0, 1 - 12 * dS * dS * dT * dT * sd * sd / (q * q));
    return Math.sqrt((1 + Math.sqrt(inner)) / 2);
  }
  // Winther et al. (2026) Eq. 18: life factor relative to proportional loading
  function kNP(freqRatio, deltaDeg) {
    if (isFinite(freqRatio) && Math.abs(freqRatio - 1) > 1e-6) return 0.257;
    var d = ((deltaDeg % 360) + 360) % 360; if (d > 180) d = 360 - d;
    return 9.92e-5 * (d - 90) * (d - 90) + 0.20;
  }
  // life from an interaction equation with N-dependent resistances, solved by bisection on log N
  function interactionLife(u, opt) {
    // u(N) is decreasing in log N... utilisation rises with N; find N where u(N) = 1
    var lo = 0, hi = 14;
    if (u(Math.pow(10, hi)) < 1) return Infinity;
    if (u(Math.pow(10, lo)) > 1) return 1;
    for (var i = 0; i < 60; i++) { var mid = (lo + hi) / 2; if (u(Math.pow(10, mid)) > 1) hi = mid; else lo = mid; }
    return Math.pow(10, (lo + hi) / 2);
  }

  /* Assess one test. Returns {crit: {eq, Npred, p}} where eq is the equivalent
   * normal stress range that gives Npred on the normal stress curve and p is the
   * prediction ratio (Nexp/Npred)^(1/m); p < 1 means non-conservative. */
  function assess(h, opt, info) {
    opt = Object.assign({}, DEFAULTS, opt || {});
    info = info || {};
    var out = {};
    var dsR = opt.dsR, mS = opt.mS, dtR = opt.dtR, mT = opt.mT;
    var sx = comp(h, 0), sy = comp(h, 1), txy = comp(h, 3);
    var dSx = sx.range, dSy = sy.range, dT = txy.range;
    var np = !!info.nonProportional;

    function fromEq(eq) { return { eq: eq, Npred: nFromCurve(eq, dsR, mS) }; }

    out.normal = fromEq(dSx);
    var nShear = nFromCurve(dT, dtR, mT);
    out.shear = { eq: dT > 0 ? sFromCurve(nShear, dsR, mS) : 0, Npred: nShear };

    // principal stress: range of the signed numerically largest principal stress
    var steps = 72, pmax = -Infinity, pmin = Infinity, s1max = -Infinity, tAt = 0;
    for (var i = 0; i < steps; i++) {
      var t = 2 * Math.PI * i / steps, e = eigSym(at(h, t)).values;
      var sgn = Math.abs(e[0]) >= Math.abs(e[2]) ? e[0] : e[2];
      if (sgn > pmax) pmax = sgn;
      if (sgn < pmin) pmin = sgn;
      if (e[0] > s1max) { s1max = e[0]; tAt = t; }
    }
    // In pure shear |s1| = |s3| and the signed choice is ambiguous; the range of the
    // normal stress on the most loaded fixed plane covers that case.
    var snMax = 0, pl0 = searchPlanes(opt.step);
    for (i = 0; i < pl0.length; i++) snMax = Math.max(snMax, onPlane(h, pl0[i].n, pl0[i].u, pl0[i].v).sn.range);
    out.principal = fromEq(Math.max(pmax - pmin, snMax));

    // von Mises from the component ranges (IIW notch stress guideline, Pedersen 2016 Eq. 2);
    // like the IIW guidance it does not see the phase shift
    var vm = Math.sqrt(dSx * dSx + dSy * dSy - dSx * dSy + 3 * dT * dT);
    out.vonmises = fromEq(vm);

    // EN 1993-1-9: damage sum with separate curves (exact for straight curves)
    var dmgRate = (dSx > 0 ? Math.pow(dSx, mS) / (Math.pow(dsR, mS) * N_REF) : 0)
      + (dT > 0 ? Math.pow(dT, mT) / (Math.pow(dtR, mT) * N_REF) : 0);
    var nEc3 = dmgRate > 0 ? 1 / dmgRate : Infinity;
    out.ec3 = { eq: isFinite(nEc3) ? sFromCurve(nEc3, dsR, mS) : 0, Npred: nEc3 };

    // IIW Gough-Pollard in effective stress form (as in FATLAB / Pedersen 2016)
    var cv = np ? opt.cvNP : 1;
    var kI = Math.pow(dsR / dtR, 2);
    out.iiw = fromEq(Math.sqrt(dSx * dSx + kI * dT * dT) / Math.sqrt(cv));

    // design codes as compared by Winther et al. (2026); σ⊥ = σx, σ∥ = σy, τ = τxy
    var fr = info.freqRatio, freqShift = isFinite(fr) && Math.abs(fr - 1) > 1e-6;
    var delta = np ? (freqShift ? NaN : (info.phase || 0)) : 0;
    out.dnv = fromEq((np ? 1.1 : 1) * Math.sqrt(dSx * dSx + 0.81 * dT * dT));
    var vmR = Math.sqrt(dSx * dSx + 3 * dT * dT);
    var F = np ? (freqShift ? 1 / Math.SQRT2 : asmeF(dSx, dT, delta)) : 1;
    out.asme = fromEq(vmR / F);
    out.asmef = fromEq(vmR * (np ? 1.310 : 1));
    var Rs = function (N) { return sFromCurve(N, dsR, mS); }, Rt = function (N) { return sFromCurve(N, dtR, mT); };
    var nFkm = interactionLife(np
      ? function (N) { return dSx / Rs(N) + dSy / Rs(N) + dT / Rt(N); }
      : function (N) { var a = dSx / Rs(N), b = dSy / Rs(N), c = dT / Rt(N); return 0.5 * (a + b) + Math.sqrt(0.25 * (a - b) * (a - b) + c * c); });
    out.fkm = { eq: isFinite(nFkm) ? sFromCurve(nFkm, dsR, mS) : 0, Npred: nFkm };
    out.iiwq = fromEq(Math.sqrt(dSx * dSx + kI * dT * dT) / Math.sqrt(np ? 0.591 : 1));
    var nGP = nFromCurve(Math.sqrt(dSx * dSx + kI * dT * dT), dsR, mS);
    var nK = np ? nGP * kNP(fr, delta) : nGP;
    out.knp = { eq: isFinite(nK) ? sFromCurve(nK, dsR, mS) : 0, Npred: nK, k: np ? kNP(fr, delta) : 1 };

    if (info.biaxialNormal) {
      // sy or sz ranges: the code formulas above use sx and txy only, so they do not apply
      ["normal", "shear", "ec3", "iiw", "dnv", "asme", "asmef", "iiwq", "knp"].forEach(function (k) { out[k] = null; });
      info = Object.assign({}, info, { eesh: null });
    }
    if (freqShift) {        // the stress path criteria below assume one common frequency
      Object.keys(PATH_CRITERIA).forEach(function (k) { out[k] = null; });
      return out;
    }

    // critical plane search (Findley, MWCM)
    var planes = searchPlanes(opt.step), fBest = -Infinity, mw = null, dTauMax = 0, list = [];
    for (i = 0; i < planes.length; i++) {
      var pl = planes[i], r = onPlane(h, pl.n, pl.u, pl.v);
      var f = r.dTau + 2 * opt.findleyK * r.sn.max;
      if (f > fBest) fBest = f;
      list.push(r);
      if (r.dTau > dTauMax) dTauMax = r.dTau;
    }
    var k = opt.findleyK;
    out.findley = fromEq(Math.max(0, fBest) / (0.5 * (k + Math.sqrt(1 + k * k))));

    // MWCM: plane of maximum shear range (exact ties: largest normal stress range)
    for (i = 0; i < list.length; i++) {
      if (list[i].dTau >= (1 - 1e-9) * dTauMax && (!mw || list[i].sn.range > mw.sn.range)) mw = list[i];
    }
    if (mw && mw.dTau > 0) {
      var rho = mw.sn.range / mw.dTau;
      if (2 * dtR > dsR) rho = Math.min(rho, dtR / (2 * dtR - dsR));
      var mm = Math.max(mS, (mS - mT) * rho + mT);
      var tRm = (dsR / 2 - dtR) * rho + dtR;
      var nMw = tRm > 0 ? N_REF * Math.pow(tRm / mw.dTau, mm) : 0;
      out.mwcm = { eq: sFromCurve(nMw, dsR, mS), Npred: nMw, rho: rho, mm: mm, dTau: mw.dTau, tRm: tRm };
    } else {
      out.mwcm = { eq: 0, Npred: Infinity };
    }

    // Carpinteri-Spagnoli: plane normal = 1st principal direction at max sigma1
    var e1 = eigSym(at(h, tAt)).vectors[0];
    var ref = Math.abs(e1[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    var u1 = cross(e1, ref), nu = Math.sqrt(dot(u1, u1)); u1 = u1.map(function (x) { return x / nu; });
    var v1 = cross(e1, u1);
    var cs = onPlane(h, e1, u1, v1);
    var dsEq = cs.sn.range + dsR * cs.sn.mean / opt.rm;
    var kCS = Math.pow(dsR / dtR, 2);
    out.cs = fromEq(Math.sqrt(Math.max(0, dsEq) * Math.max(0, dsEq) + kCS * cs.dTau * cs.dTau));

    // Sonsino EESH
    if (info.eesh) {
      var Fint = function (hh) {
        var sum = 0, n = 180;
        for (var j = 0; j < n; j++) {
          var ax = planeAxes(j * Math.PI / n, 0);
          sum += onPlane(hh, ax.n, ax.u, ax.v).dTau / 2;
        }
        return sum / n;
      };
      var h0 = info.eesh.inPhase;
      var dSy0 = comp(h0, 1).range, dSx0 = comp(h0, 0).range, dT0 = comp(h0, 3).range;
      var muR = opt.mu * dsR;
      var fs = Math.sqrt(dsR * dsR + muR * muR - dsR * muR) / (Math.sqrt(3) * dtR);
      var eq0 = Math.sqrt(dSx0 * dSx0 + dSy0 * dSy0 - dSx0 * dSy0 + fs * fs * 3 * dT0 * dT0);
      var F0 = Fint(h0), Fd = Fint(h);
      var dE = info.eesh.phase || 0;
      var z = 1 - Math.pow((dE - 90) / 90, 2);
      var S = (1 + info.eesh.ktS) / (1 + info.eesh.ktT);
      var eq = F0 > 0 ? eq0 * (Fd / F0) * Math.sqrt(Math.pow(S, z)) : eq0;
      out.eesh = fromEq(eq);
    }

    return out;
  }

  // ---------------------------------------------------------------- dataset level
  /* Build the local stress history for a data row in a given stress system. */
  function prepare(row, geo, system) {
    var g;
    var sec = row.secondary_load === "transverse tension";
    if (!geo.notch) system = "nominal";      // series with nominal stresses only
    var hasSec = geo.notch ? !!geo.notch.secondary : !!geo.secondary;
    if (system === "notch") {
      var p = geo.notch.primary, s = geo.notch.secondary;
      var ang = surfaceAngle(p);
      g = { primary: rotY(p, ang), secondary: s ? rotY(s, ang) : null };
    } else {
      var hp = system === "hotspot" ? geo.hotspot.primary : 1;
      var hs = system === "hotspot" ? (geo.hotspot.secondary || 1) : 1;
      g = {
        primary: [hp, 0, 0, 0, 0, 0],
        secondary: hasSec ? (sec ? [0, hs, 0, 0, 0, 0] : [0, 0, 0, hs, 0, 0]) : null
      };
    }
    var r = { d1: row.d1_nom_MPa || 0, d2: row.d2_nom_MPa || 0, R1: row.R1, R2: row.R2, phase: row.phase_deg || 0,
      m1: row.mean1_MPa, m2: row.mean2_MPa };
    // plain specimens with a multiaxial normal stress state (FatLim: s22, s33 in the nominal frame)
    var ex = [];
    if (system === "nominal") {
      [[1, row.d3_MPa, row.mean3_MPa, row.phase3_deg], [2, row.d4_MPa, row.mean4_MPa, row.phase4_deg]].forEach(function (c) {
        var dd = +c[1] || 0, mm = +c[2] || 0;
        if (dd || mm) ex.push({ i: c[0], d: dd, m: mm, phase: +c[3] || 0 });
      });
    }
    r.extra = ex;
    var h = history(g, r, geo.km);
    var fr = row.freq_ratio;
    var info = {
      nonProportional: row.load_case === "non-proportional",
      freqRatio: (fr === null || fr === undefined || fr === "") ? NaN : +fr,
      phase: r.phase,
      biaxialNormal: ex.some(function (e) { return e.d > 0; }),
      eesh: {
        inPhase: history(g, Object.assign({}, r, { phase: 0 }), geo.km),
        phase: row.load_case === "non-proportional" ? (r.phase || 0) : 0,
        ktS: geo.notch ? geo.notch.primary[0] : 1,
        ktT: geo.notch && geo.notch.secondary ? Math.max(Math.abs(geo.notch.secondary[3]), 1e-6) : 1
      }
    };
    if (!geo.notch) info.eesh = null;   // EESH needs the notch factors
    if (sec) info.eesh = null;   // EESH needs a shear secondary load (Pedersen 2016 excludes TakahashiL)
    return { h: h, info: info };
  }

  function assessRow(row, geo, system, opt) {
    var pr = prepare(row, geo, system);
    var res = assess(pr.h, opt, pr.info);
    var o = Object.assign({}, DEFAULTS, opt || {});
    Object.keys(res).forEach(function (k) {
      var r = res[k];
      if (!r) return;
      // stress-based ratio on the curve the criterion uses: shear curve for the shear
      // reference, the modified curve for MWCM (Pedersen 2016, Eqs. 25-26)
      var m = k === "shear" ? o.mT : (k === "mwcm" && r.mm) ? r.mm : o.mS;
      r.p = (isFinite(r.Npred) && r.Npred > 0) ? Math.pow(row.N / r.Npred, 1 / m) : (r.Npred === Infinity ? Infinity : 0);
    });
    return res;
  }

  function normInv(p) {
    // Acklam rational approximation
    var a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    var b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
    var c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549671010006640e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    var d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    var q, r;
    if (p < 0.02425) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    if (p > 1 - 0.02425) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  function normCdf(x) {
    var t = 1 / (1 + 0.2316419 * Math.abs(x));
    var d = 0.3989423 * Math.exp(-x * x / 2);
    var p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return x > 0 ? 1 - p : p;
  }

  /* Summary of prediction ratios: median, mean/sd, empirical and lognormal P_NC. */
  function summarise(ps) {
    var v = ps.filter(function (x) { return isFinite(x) && x > 0; }).sort(function (a, b) { return a - b; });
    var n = v.length;
    if (!n) return { n: 0 };
    var med = n % 2 ? v[(n - 1) / 2] : 0.5 * (v[n / 2 - 1] + v[n / 2]);
    var mean = v.reduce(function (s, x) { return s + x; }, 0) / n;
    var sd = Math.sqrt(v.reduce(function (s, x) { return s + (x - mean) * (x - mean); }, 0) / Math.max(1, n - 1));
    var lg = v.map(Math.log), lm = lg.reduce(function (s, x) { return s + x; }, 0) / n;
    var ls = Math.sqrt(lg.reduce(function (s, x) { return s + (x - lm) * (x - lm); }, 0) / Math.max(1, n - 1));
    return {
      n: n, median: med, mean: mean, sd: sd,
      pncEmp: v.filter(function (x) { return x < 1; }).length / n,
      pncLogn: ls > 0 ? normCdf(-lm / ls) : (lm < 0 ? 1 : 0),
      logMean: lm, logSd: ls
    };
  }


  // ---------------------------------------------------------------- hierarchical Bayesian error model
  /* Prediction error of one criterion over many test series:
   *   log p_ij = mu + beta * NP_ij + u_j + e_ij,  u_j ~ N(0, tau^2),  e_ij ~ N(0, sigma^2)
   * j = test series (material and specimen), NP = 1 for non-proportional loading.
   * Run-outs give a lower bound on p and enter as right-censored values (data augmentation).
   * Priors: mu, beta ~ N(0, 10^2); tau^2, sigma^2 ~ inverse gamma(1, 0.01). Gibbs sampling. */
  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hierError(obs, opt) {
    opt = opt || {};
    var rnd = mulberry(opt.seed || 12345);
    var gauss = function () {
      var u = 1 - rnd(), v = rnd();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    var gammaRnd = function (a) {        // Marsaglia and Tsang, scale 1
      if (a < 1) return gammaRnd(a + 1) * Math.pow(rnd(), 1 / a);
      var d = a - 1 / 3, c = 1 / Math.sqrt(9 * d);
      for (;;) {
        var x = gauss(), v = 1 + c * x;
        if (v <= 0) continue;
        v = v * v * v;
        var u = rnd();
        if (Math.log(u) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
      }
    };
    var invGamma = function (a, b) { return b / gammaRnd(a); };
    var n = obs.length;
    if (n < 3) return null;
    var groups = [], gi = {};
    obs.forEach(function (o) { if (!(o.g in gi)) { gi[o.g] = groups.length; groups.push(o.g); } });
    var J = groups.length, g = obs.map(function (o) { return gi[o.g]; });
    var x = obs.map(function (o) { return o.np ? 1 : 0; });
    var hasNP = x.some(function (v) { return v; }), hasP = x.some(function (v) { return !v; });
    var yObs = obs.map(function (o) { return o.y; }), y = yObs.slice();
    var nj = new Array(J).fill(0); g.forEach(function (k) { nj[k]++; });
    var a0 = 1, b0 = 0.01, pv = 100;
    var mean0 = yObs.reduce(function (s, v) { return s + v; }, 0) / n;
    var mu = mean0, beta = 0, u = new Array(J).fill(0), s2 = 0.05, t2 = 0.05;
    var iter = opt.iter || 3000, burn = opt.burn || 1000, thin = opt.thin || 2, draws = [];
    for (var it = 0; it < iter; it++) {
      var i, k;
      // censored values: draw above the observed lower bound
      for (i = 0; i < n; i++) {
        if (!obs[i].cens) continue;
        var m = mu + beta * x[i] + u[g[i]], sd = Math.sqrt(s2);
        var lo = normCdf((yObs[i] - m) / sd), q = lo + (1 - lo) * rnd();
        q = Math.min(1 - 1e-12, Math.max(1e-12, q));
        y[i] = Math.max(yObs[i], m + sd * normInv(q));
      }
      // series effects
      var sr = new Array(J).fill(0);
      for (i = 0; i < n; i++) sr[g[i]] += y[i] - mu - beta * x[i];
      for (k = 0; k < J; k++) {
        var prec = nj[k] / s2 + 1 / t2;
        u[k] = (sr[k] / s2) / prec + gauss() / Math.sqrt(prec);
      }
      // mu, beta: Bayesian regression of y - u on [1, NP]
      var s00 = 0, s01 = 0, s11 = 0, r0 = 0, r1 = 0;
      for (i = 0; i < n; i++) { var rr = y[i] - u[g[i]]; s00++; s01 += x[i]; s11 += x[i]; r0 += rr; r1 += x[i] * rr; }
      if (hasNP && hasP) {
        var A00 = s00 / s2 + 1 / pv, A01 = s01 / s2, A11 = s11 / s2 + 1 / pv;
        var det = A00 * A11 - A01 * A01;
        var C00 = A11 / det, C01 = -A01 / det, C11 = A00 / det;
        var b0m = C00 * r0 / s2 + C01 * r1 / s2, b1m = C01 * r0 / s2 + C11 * r1 / s2;
        var L00 = Math.sqrt(C00), L10 = C01 / L00, L11 = Math.sqrt(Math.max(1e-300, C11 - L10 * L10));
        var z0 = gauss(), z1 = gauss();
        mu = b0m + L00 * z0; beta = b1m + L10 * z0 + L11 * z1;
      } else {
        var A = s00 / s2 + 1 / pv;
        mu = (r0 / s2) / A + gauss() / Math.sqrt(A); beta = 0;
      }
      // variances
      var sse = 0, suu = 0;
      for (i = 0; i < n; i++) { var e = y[i] - mu - beta * x[i] - u[g[i]]; sse += e * e; }
      for (k = 0; k < J; k++) suu += u[k] * u[k];
      s2 = invGamma(a0 + n / 2, b0 + sse / 2);
      t2 = invGamma(a0 + J / 2, b0 + suu / 2);
      if (it >= burn && (it - burn) % thin === 0) draws.push([mu, beta, Math.sqrt(t2), Math.sqrt(s2)]);
    }
    var col = function (f) { return draws.map(f).sort(function (a, b) { return a - b; }); };
    var qs = function (v) { var at = function (p) { return v[Math.min(v.length - 1, Math.floor(p * v.length))]; }; return { lo: at(0.025), med: at(0.5), hi: at(0.975) }; };
    var tot = function (d) { return Math.sqrt(d[2] * d[2] + d[3] * d[3]); };
    // with only non-proportional tests mu is their level; report it there
    var pP = hasP ? qs(col(function (d) { return Math.exp(d[0]); })) : null;
    var pNP = hasNP ? qs(col(function (d) { return Math.exp(d[0] + (hasP ? d[1] : 0)); })) : null;
    var mean = function (f) { return draws.reduce(function (s, d) { return s + f(d); }, 0) / draws.length; };
    return {
      n: n, nCens: obs.filter(function (o) { return o.cens; }).length, J: J, nNP: x.filter(Boolean).length,
      pP: pP, pNP: pNP,
      ratio: hasNP && hasP ? qs(col(function (d) { return Math.exp(d[1]); })) : null,
      tau: qs(col(function (d) { return d[2]; })), sigma: qs(col(function (d) { return d[3]; })),
      total: qs(col(tot)),
      pncP: hasP ? mean(function (d) { return normCdf(-d[0] / tot(d)); }) : null,
      pncNP: hasNP ? mean(function (d) { return normCdf(-(d[0] + (hasP ? d[1] : 0)) / tot(d)); }) : null
    };
  }

  return {
    DEFAULTS: DEFAULTS, SYSTEM_CURVES: SYSTEM_CURVES, CRITERIA: CRITERIA, N_REF: N_REF,
    rotY: rotY, surfaceAngle: surfaceAngle, eigSym: eigSym, vonMises: vonMises,
    history: history, at: at, longestChord: longestChord, onPlane: onPlane, planeAxes: planeAxes,
    meanFromRange: meanFromRange, nFromCurve: nFromCurve, sFromCurve: sFromCurve,
    assess: assess, prepare: prepare, assessRow: assessRow, summarise: summarise,
    normCdf: normCdf, normInv: normInv, asmeF: asmeF, kNP: kNP, interactionLife: interactionLife, hierError: hierError
  };
});
