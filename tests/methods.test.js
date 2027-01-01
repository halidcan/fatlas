// node tests/methods.test.js
const M = require("../docs/assets/methods.js");
const assert = require("assert");
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

near(M.invNorm(0.95), 1.6449, 1e-4, "invNorm");
near(M.tInv(0.975, 10), 2.228, 5e-3, "t 10");
near(M.tInv(0.975, 30), 2.042, 2e-3, "t 30");
// Owen exact one-sided tolerance factors (p=0.95, gamma=0.75): n=10 -> 2.104, n=30 -> 1.869
near(M.toleranceK(5), 2.4634, 0.005, "k n=5");
near(M.toleranceK(10), 2.1037, 0.005, "k n=10");
near(M.toleranceK(100), 1.7576, 0.005, "k n=100");
near(M.toleranceK(30), 1.8686, 0.005, "k n=30");

// synthetic welded data: FAT 90 mean-ish, m=3, s=0.2
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const g = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const logC = Math.log10(120 ** 3 * 2e6);
const pts = [];
for (let i = 0; i < 60; i++) {
  const S = 60 + 140 * rnd();
  let N = 10 ** (logC - 3 * Math.log10(S) + 0.2 * g());
  let runout = 0;
  if (N > 5e6) { N = 5e6; runout = 1; }
  pts.push({ S, N, runout });
}
const iiw = M.iiw(pts);
assert.ok(iiw.ok); near(iiw.m, 3, 0, "fixed m");
console.log("IIW", iiw.S2e6.toFixed(1), iiw.S2e6k.toFixed(1), iiw.label, "fail", iiw.nFail, "runout", iiw.nRunout);
const free = M.iiw(pts, { free: true }); console.log("IIW free m", free.m.toFixed(2));
const e = M.astmE739(pts); console.log("E739", e.label, e.r2.toFixed(3));
const b = M.bayesCensored(pts); console.log("Bayes", b.label, "S2e6", b.S2e6.toFixed(1), "char", b.S2e6k.toFixed(1), "acc", b.accRate.toFixed(2));
near(b.m, 3, 0.4, "bayes slope near 3");
near(b.S2e6, 120, 12, "bayes median S2e6 near true 120");
// censoring should pull the curve up relative to failures-only
assert.ok(b.S2e6 >= iiw.S2e6 - 3, "censored mean not lower than failures-only");
near(M.iiwCurveS(90, 2e6), 90, 1e-9, "FAT def");
near(M.ec3CurveS(90, 5e6), 0.737 * 90, 0.5, "EC3 knee");
const p = M.paris([{ dK: 10, dadN: 5.21e-13 * 1000 }, { dK: 20, dadN: 5.21e-13 * 8000 }, { dK: 40, dadN: 5.21e-13 * 64000 }]);
near(p.m, 3, 1e-9, "paris m"); near(p.C, 5.21e-13, 1e-16, "paris C");
console.log("all tests passed");

// censored regression: simulated S-N data with run-outs at 2e6 recover the true line
{
  const M2 = require("../docs/assets/methods.js");
  let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  const x = [], y = [], c = [];
  for (let i = 0; i < 400; i++) {
    const lS = Math.log10(60 + 140 * rnd()), lN = 12.5 - 3 * lS + 0.25 * gauss();
    const cens = lN > Math.log10(2e6);
    x.push(lS); y.push(cens ? Math.log10(2e6) : lN); c.push(cens);
  }
  const fr = M2.censoredLinear(x, y, c), fx = M2.censoredLinear(x, y, c, -3);
  if (Math.abs(fr.b + 3) > 0.25 || Math.abs(fx.a - 12.5) > 0.05 || Math.abs(fx.s - 0.25) > 0.04)
    throw new Error("censoredLinear " + JSON.stringify([fr, fx]));
  const f = x.map((v, i) => i).filter(i => !c[i]);
  const naive = M2.linreg(f.map(i => x[i]), f.map(i => y[i]));
  console.log("censored fit", fx.a.toFixed(3), fx.s.toFixed(3), "free b", fr.b.toFixed(2), "failures-only b", naive.slope.toFixed(2));
  // corrections
  const p0 = { S: 100, R: 0, condition: "AW", detail: "cruciform joint", thickness: 50, process: "welded" };
  const cc = M2.correctTests([p0], { code: "iiw", meanStress: true, thickness: true }).points[0];
  const exp = 100 / 1.2 / (25 / 50) ** 0.3;
  if (Math.abs(cc.S - exp) > 1e-9) throw new Error("correctTests iiw " + cc.S);
  const e = M2.correctTests([{ ...p0, R: -1, condition: "AW, stress relieved", detail: "butt weld" }], { code: "ec3", meanStress: true, thickness: true }).points[0];
  if (Math.abs(e.S - 100 * 0.8 / (0.5 ** 0.2)) > 1e-9) throw new Error("correctTests ec3 " + e.S);
  console.log("corrections ok");
}

// user series parser: header in any order, separators, decimal comma, run-out words, bad lines
{
  const M3 = require("../docs/assets/methods.js");
  const a = M3.parseSeries("200,350000,0\n150,2e6,1");
  assert.strictEqual(a.rows.length, 2); assert.strictEqual(a.rows[1].runout, 1); assert.strictEqual(a.rows[1].N, 2e6);
  const b = M3.parseSeries("N;Δσ [MPa];run-out;R\n350000;200,5;yes;0,1\nx;y;z;w");
  assert.strictEqual(b.rows.length, 1); assert.strictEqual(b.skipped, 1);
  assert.deepStrictEqual(b.rows[0], { S: 200.5, N: 350000, runout: 1, R: 0.1, t: null, fy: null });
  const c = M3.parseSeries("stress\tcycles\tthickness\tfy\n180\t1e6\t12\t700");
  assert.strictEqual(c.rows[0].t, 12); assert.strictEqual(c.rows[0].fy, 700);
  console.log("parseSeries ok");
}
