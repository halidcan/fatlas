/* Tests of the variable amplitude engine (docs/assets/va.js). */
const assert = require("assert");
const V = require("../docs/assets/va.js");
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

// ASTM E1049 Fig. 6 / Table 4 example: ranges 3 (0.5), 4 (1.5), 6 (0.5), 8 (1.0), 9 (0.5)
const h = V.rainflowHistogram([-2, 1, -3, 5, -1, 3, -4, 4, -2]);
const got = Object.fromEntries(h.map(l => [l.ds, l.n]));
assert.deepStrictEqual(got, { 9: 0.5, 8: 1, 6: 0.5, 4: 1.5, 3: 0.5 });
console.log("rainflow (ASTM E1049 example) ok");

// EN 1993-1-9 curve: 2e6 at ΔσC, knee 5e6 at 0.737 ΔσC, cut-off 0.405 ΔσC at 1e8
const e = V.ec3Curve(80);
near(e.N(80), 2e6, 1e-6, "EC3 2e6");
near(e.knee / 80, 0.737, 0.001, "EC3 knee"); near(e.cutoff / 80, 0.405, 0.001, "EC3 cut-off");
near(e.N(e.cutoff * 1.000001), 1e8, 1e3, "EC3 1e8 at cut-off"); assert.strictEqual(e.N(e.cutoff * 0.99), Infinity);
// IIW: knee at 1e7, m3 = 5, no cut-off
const w = V.iiwCurve(90);
near(w.N(90), 2e6, 1e-6, "IIW 2e6"); near(w.N(w.knee), 1e7, 1, "IIW knee"); near(w.N(w.knee / 2), 1e7 * 32, 10, "IIW m3=5");

// constant amplitude block: damage = n/N, equivalent range equals the applied range
const a = V.assess([{ ds: 100, n: 1e5 }], V.ec3Curve(80), { Dspec: 1, repeats: 10 });
near(a.D, 1e5 / (2e6 * 0.512), 1e-9, "CA damage");
near(a.dsEq2e6, 100 * (1e6 / 2e6) ** (1 / 3), 1e-9, "equivalent range at 2e6 for 1e6 cycles of 100 MPa");
near(a.blocks, 2e6 * 0.512 / 1e5, 1e-9, "blocks to failure");

// a VA test whose spectrum is CA must give D = 1 on its own curve
const t = { N: 2e6, ds: [80], n: [1000] };
near(V.testMinerSum(t, V.ec3Curve(80)), 1, 1e-12, "Miner sum of a CA test");
// parsing
assert.strictEqual(V.parseSpectrum("ds n\n200 10\n100 1000").kind, "histogram");
assert.strictEqual(V.parseSpectrum("0\n100\n-20\n80\n0").kind, "series");
console.log("variable amplitude tests passed");
