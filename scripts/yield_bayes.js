/* Bayesian model of the AM framework (docs/assets/methods.js) with and without the yield
 * strength correction, for the groups written by yield_correction.py.
 * node scripts/yield_bayes.js groups.json > results.json */
const M = require("../docs/assets/methods.js");
const fs = require("fs");
const groups = JSON.parse(fs.readFileSync(process.argv[2]));
const out = {};
for (const g of groups) {
  let pts = g.points;
  if (pts.length > 3000) { const k = pts.length / 3000; pts = Array.from({ length: 3000 }, (_, i) => pts[Math.floor(i * k)]); }
  const iters = pts.length > 1500 ? 4000 : 8000;
  const run = (alpha) => {
    const r = M.amFramework(pts, { excludeRunouts: false, iters, alpha, maxSaFy: g.maxSaFy === undefined ? 0.9 : g.maxSaFy });
    return r.ok ? { alpha: r.alpha, nUsed: r.nUsed, S2e6: r.S2e6, S2e6k: r.S2e6k, band2e6: r.band2e6,
      coverage: r.coverage, ref_m: r.ref.m, ref_S50: r.ref.S50,
      curve: { N: r.curves.mean.N.filter((_, i) => i % 3 === 0), S: r.curves.mean.S.filter((_, i) => i % 3 === 0),
        lo: r.curves.plo.S.filter((_, i) => i % 3 === 0), hi: r.curves.phi.S.filter((_, i) => i % 3 === 0) } } : { error: r.reason };
  };
  out[g.key] = { corrected: run(null), uncorrected: run(0) };
  process.stderr.write(`${g.key}: ${JSON.stringify([out[g.key].corrected.S2e6, out[g.key].uncorrected.S2e6])}\n`);
}
process.stdout.write(JSON.stringify(out));
