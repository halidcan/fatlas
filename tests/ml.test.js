// Machine learning page: the JavaScript tree evaluation and feature encoding reproduce the Python models.
const assert = require("assert");
const fs = require("fs");
const ML = require("../docs/assets/ml.js");
const model = JSON.parse(fs.readFileSync(__dirname + "/../docs/data/ml_model.json", "utf8"));

let maxEnc = 0, maxPred = 0;
model.check.raw.forEach((raw, i) => {
  const x = ML.encodeRaw(model, raw), xp = model.check.x[i].map((v) => (v === null ? NaN : v));
  assert.strictEqual(x.length, xp.length, "feature count");
  x.forEach((v, j) => {
    if (Number.isNaN(xp[j])) assert.ok(Number.isNaN(v), `feature ${model.features[j]} should be missing (row ${i})`);
    else maxEnc = Math.max(maxEnc, Math.abs(v - xp[j]));
  });
  const q = ML.predict(model, xp, false);
  // the page puts crossing quantiles in ascending order, the raw Python values are not ordered
  [...model.check.y[i]].sort((a, b) => a - b).forEach((v, j) => { maxPred = Math.max(maxPred, Math.abs(q[j] - v)); });
});
console.log("encoding max diff", maxEnc.toExponential(2), "prediction max diff", maxPred.toExponential(2));
assert.ok(maxEnc < 1e-9, "encoding differs from Python");
assert.ok(maxPred < 1e-4, "tree evaluation differs from Python");

// physical sense: band order, HFMI above as-welded, a plausible as-welded strength
const c = { cls: "steel", route: "welded", weld: "as-welded", detail: "transverse attachment", R: 0.1, fy: 355, t: 10, flags: [] };
const k = ML.curve(model, c), h = ML.curve(model, { ...c, weld: "HFMI", fy: 690 });
assert.ok(k.s2e6[0] <= k.s2e6[1] && k.s2e6[1] <= k.s2e6[2], "band order");
assert.strictEqual(k.m, 3); assert.strictEqual(h.m, 5);
assert.ok(h.s2e6[1] > k.s2e6[1], "HFMI stronger than as-welded");
assert.ok(k.life(100)[1] > k.life(200)[1], "life falls with stress");
console.log("S355 transverse attachment AW: Δσ at 2e6 =", k.s2e6.map((v) => v.toFixed(0)).join(" / "), "MPa (5/50/95 %); HFMI S690:",
  h.s2e6.map((v) => v.toFixed(0)).join(" / "));
assert.ok(k.s2e6[1] > 50 && k.s2e6[1] < 200, "plausible strength");

// similarity: the closest series to a case with the same attributes matches on class and process
const ser = JSON.parse(fs.readFileSync(__dirname + "/../docs/data/ml_series.json", "utf8"));
const rows = ser.rows.map((r) => Object.fromEntries(ser.cols.map((k, i) => [k, r[i]])));
const top = ML.similar(rows, c, 5);
assert.ok(top[0].s.class === "steel" && top[0].s.route === "welded" && top[0].s.weld === "as-welded", "nearest series");
console.log("all ml tests passed");
