// node tests/am_framework.check.js /path/to/ref.json
// Compares the browser port with the reference script's numbers (produced by
// running the original Main_Script.py functions on AMAll.xlsx).
const M = require("../docs/assets/methods.js");
const ref = require(require("path").resolve(process.argv[2]));
const paper = { "Ti-6Al-4V": 287, AlSi10Mg: 210, "316L": 295, IN718: 364 };
for (const [mat, r] of Object.entries(ref)) {
  const pts = r.raw.life.map((N, i) => ({ N, Sa: r.raw["stress amplitude"][i], R: r.raw["load ratio"][i],
    fy: r.raw["yield strength"][i], runout: r.raw.runout[i] }));
  const t0 = Date.now();
  const o = M.amFramework(pts, { excludeRunouts: false });
  console.log(mat.padEnd(10), "n", o.nUsed, "/", r.n,
    "| m", o.ref.m.toFixed(3), "/", r.m.toFixed(3),
    "| S50", o.ref.S50.toFixed(2), "/", r.S_mA.toFixed(2),
    "| alpha", o.alpha.toFixed(5), "/", r.alpha.toFixed(5),
    "| Bayes S(2e6)", o.S2e6.toFixed(0), "paper", paper[mat],
    "| char", o.S2e6k.toFixed(0), "| BLR", o.blrS2e6.toFixed(0),
    "| coverage", (100 * o.coverage).toFixed(0) + "%", "|", Date.now() - t0, "ms");
}
