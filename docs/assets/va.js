/* FATLAS variable amplitude engine: rainflow counting, S-N curves for damage summation,
 * Palmgren-Miner damage, damage-equivalent stress range and the Miner sums of VA tests. */
(function (root) {
  "use strict";

  // ------------------------------------------------------------ input
  /** Parse a spectrum. Two numeric columns: stress range and cycles per level (a histogram).
   *  One column: a stress (or load) time series, counted by rainflow. Header lines are skipped. */
  function parseSpectrum(text) {
    const lines = String(text || "").split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^#/.test(l));
    const rows = [];
    for (const l of lines) {
      const c = l.split(/[\s,;\t]+/).filter(Boolean).map(Number);
      if (!c.length || c.some(v => !isFinite(v))) continue;
      rows.push(c);
    }
    if (!rows.length) return { kind: "empty", levels: [] };
    if (rows.every(r => r.length === 1)) {
      const series = rows.map(r => r[0]);
      return { kind: "series", series, levels: rainflowHistogram(series) };
    }
    const levels = rows.filter(r => r.length >= 2 && r[0] > 0 && r[1] > 0).map(r => ({ ds: r[0], n: r[1] }));
    return { kind: "histogram", levels };
  }

  /** Turning points of a series (peaks and valleys). */
  function turningPoints(x) {
    const out = [];
    for (const v of x) {
      if (!isFinite(v)) continue;
      if (out.length && v === out[out.length - 1]) continue;
      if (out.length >= 2) {
        const a = out[out.length - 2], b = out[out.length - 1];
        if ((b - a) * (v - b) > 0) { out[out.length - 1] = v; continue; }   // same direction: extend
      }
      out.push(v);
    }
    return out;
  }

  /** Rainflow counting, ASTM E1049-85 (2017) Sect. 5.4.4 (three-point method). Returns cycles
   *  { range, mean, count } with count 1 for full cycles and 0.5 for the residual half cycles. */
  function rainflow(x) {
    const tp = turningPoints(x), stack = [], cycles = [];
    for (const p of tp) {
      stack.push(p);
      while (stack.length >= 3) {
        const n = stack.length;
        const X = Math.abs(stack[n - 1] - stack[n - 2]), Y = Math.abs(stack[n - 2] - stack[n - 3]);
        if (X < Y) break;
        if (n === 3) {                           // Y contains the starting point: half cycle
          cycles.push({ range: Y, mean: (stack[0] + stack[1]) / 2, count: 0.5 });
          stack.shift();
        } else {                                 // full cycle, remove its two points
          cycles.push({ range: Y, mean: (stack[n - 2] + stack[n - 3]) / 2, count: 1 });
          stack.splice(n - 3, 2);
        }
      }
    }
    for (let i = 0; i + 1 < stack.length; i++)
      cycles.push({ range: Math.abs(stack[i + 1] - stack[i]), mean: (stack[i] + stack[i + 1]) / 2, count: 0.5 });
    return cycles.filter(c => c.range > 0);
  }

  /** Rainflow cycles collected by range (exact ranges, rounded to 1e-6 relative). */
  function rainflowHistogram(x) {
    const m = new Map();
    for (const c of rainflow(x)) {
      const k = Number(c.range.toPrecision(10));
      m.set(k, (m.get(k) || 0) + c.count);
    }
    return [...m.entries()].map(([ds, n]) => ({ ds, n })).sort((a, b) => b.ds - a.ds);
  }

  // ------------------------------------------------------------ S-N curves (life at a stress range)
  /** EN 1993-1-9 (2005 formulas): m = 3 to 5e6 cycles (ΔσD = 0.737 ΔσC), m = 5 to 1e8 (ΔσL = 0.405 ΔσC),
   *  no damage below the cut-off ΔσL. */
  function ec3Curve(dc) {
    const D = dc * (2 / 5) ** (1 / 3), L = D * (5 / 100) ** (1 / 5);
    return { name: `EN 1993-1-9 Δσc = ${dc}`, ref: dc, knee: D, cutoff: L,
      N: s => s >= D ? 2e6 * (dc / s) ** 3 : s >= L ? 5e6 * (D / s) ** 5 : Infinity };
  }
  /** IIW 3rd ed. Sect. 4.2.3.1: m1 below 1e7 cycles, then m3 = 2 m1 − 1 without cut-off (Figs. 4.3, 4.4). */
  function iiwCurve(fat, m1 = 3, Nknee = 1e7) {
    const m3 = 2 * m1 - 1, sk = fat * (2e6 / Nknee) ** (1 / m1);
    return { name: `IIW FAT ${fat}, m = ${m1}/${m3}`, ref: fat, knee: sk, cutoff: 0,
      N: s => s >= sk ? 2e6 * (fat / s) ** m1 : Nknee * (sk / s) ** m3 };
  }
  /** Single slope through all stress ranges (elementary Miner). */
  function singleCurve(s2e6, m = 3) {
    return { name: `single slope m = ${m}`, ref: s2e6, knee: 0, cutoff: 0, N: s => 2e6 * (s2e6 / s) ** m };
  }
  /** User curve: S at 2e6, slope m1 to the knee, slope m2 after it, optional cut-off life. */
  function customCurve(s2e6, m1 = 3, Nknee = 1e7, m2 = 5, Ncut = Infinity) {
    const sk = s2e6 * (2e6 / Nknee) ** (1 / m1);
    const sc = isFinite(Ncut) && Ncut > Nknee ? sk * (Nknee / Ncut) ** (1 / m2) : 0;
    return { name: `S(2·10⁶) = ${s2e6}, m = ${m1}/${m2}`, ref: s2e6, knee: sk, cutoff: sc,
      N: s => s >= sk ? 2e6 * (s2e6 / s) ** m1 : s >= sc ? Nknee * (sk / s) ** m2 : Infinity };
  }

  // ------------------------------------------------------------ damage
  /** Palmgren-Miner damage of one block of the spectrum, scaled by `scale` (stress factor). */
  function damage(levels, curve, scale = 1) {
    let D = 0, n = 0;
    const parts = levels.map(l => {
      const Ni = curve.N(l.ds * scale), d = l.n / Ni;
      D += d; n += l.n;
      return { ds: l.ds * scale, n: l.n, N: Ni, d };
    });
    return { D, cycles: n, parts };
  }

  /** Summary for a spectrum: damage per block, blocks to failure at the specified damage sum,
   *  and the damage-equivalent constant amplitude stress range at 2e6 cycles (slope m = 3 part of
   *  the curve; for blocks repeated `repeats` times). */
  function assess(levels, curve, { Dspec = 1, repeats = 1, scale = 1 } = {}) {
    const r = damage(levels, curve, scale);
    const blocks = r.D > 0 ? Dspec / r.D : Infinity;
    const Dlife = r.D * repeats;
    return {
      D: r.D, cycles: r.cycles, parts: r.parts, blocks, lifeCycles: blocks * r.cycles,
      Dlife, utilisation: Dlife / Dspec,
      dsEq2e6: curve.ref * (Dlife / Dspec) ** (1 / 3),
      dsEqCycles: r.cycles ? (r.parts.reduce((a, p) => a + p.n * p.ds ** 3, 0) / r.cycles) ** (1 / 3) : 0,
    };
  }

  /** Miner sum at failure of one VA test: its block spectrum scaled to the test life. */
  function testMinerSum(test, curve) {
    const tot = test.n.reduce((a, b) => a + b, 0);
    if (!(tot > 0)) return NaN;
    const f = test.N / tot;
    let D = 0;
    for (let i = 0; i < test.ds.length; i++) D += test.n[i] * f / curve.N(test.ds[i]);
    return D;
  }

  const quantile = (a, q) => {
    const s = [...a].sort((x, y) => x - y);
    if (!s.length) return NaN;
    const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return s[lo] + (s[hi] - s[lo]) * (i - lo);
  };
  /** Statistics of Miner sums: median, geometric mean, log10 standard deviation and quantiles. */
  function minerStats(Ds, Dspec = 1) {
    const d = Ds.filter(v => v > 0 && isFinite(v));
    const l = d.map(Math.log10), mu = l.reduce((a, b) => a + b, 0) / (l.length || 1);
    const sd = Math.sqrt(l.reduce((a, b) => a + (b - mu) ** 2, 0) / Math.max(l.length - 1, 1));
    return { n: d.length, median: quantile(d, 0.5), gmean: 10 ** mu, sdLog: sd, q05: quantile(d, 0.05),
      q95: quantile(d, 0.95), below: d.filter(v => v < Dspec).length / (d.length || 1) };
  }

  const api = { parseSpectrum, turningPoints, rainflow, rainflowHistogram, ec3Curve, iiwCurve, singleCurve,
    customCurve, damage, assess, testMinerSum, minerStats, quantile };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FatVA = api;
})(typeof window !== "undefined" ? window : globalThis);
