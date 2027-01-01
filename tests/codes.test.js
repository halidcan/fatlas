// Checks of the EN 1993-1-9 and IIW design-check functions against hand values.
const C = require("../docs/assets/codes.js");
const assert = (c, m) => { if (!c) { console.error("FAIL", m); process.exit(1); } };
const near = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

// EN 1993-1-9 curve: at ΔσC the life is 2e6; knee 0.737 at 5e6; cut-off 0.549 at 1e8
assert(near(C.ec3LifeNormal(90, 90), 2e6), "EC3 2e6");
assert(near(C.ec3LifeNormal(0.737 * 90, 90), 5e6, 2e-3), "EC3 knee");
assert(near(C.ec3LifeNormal(0.4051 * 90, 90), 1e8, 5e-3), "EC3 cut-off");
assert(C.ec3LifeNormal(0.4 * 90, 90) === Infinity, "EC3 below cut-off");
assert(near(C.ec3LifeShear(0.4575 * 100, 100), 1e8, 5e-3), "EC3 shear cut-off");
// 60 % rule: 100 / -100 relieved -> 100 + 60
assert(near(C.ec3Range(100, -100, true), 160), "EC3 60%");
assert(near(C.ec3Range(-20, -100, true), 48), "EC3 60% all compression");
assert(near(C.ec3ks(40), (25 / 40) ** 0.2), "ks");
// IIW f(R)
assert(near(C.iiwfR(-1, 1), 1.6) && near(C.iiwfR(0, 1), 1.2) && near(C.iiwfR(0.6, 1), 1), "fR case I");
assert(near(C.iiwfR(-1, 2), 1.3) && near(C.iiwfR(0, 2), 0.9) && near(C.iiwfR(0.3, 2), 1), "fR case II");
assert(C.iiwfR(-1, 3) === 1, "fR case III");
// f(t), IIW 3rd ed.: Eq. 3.7 (25/t)^n; Eq. 3.9 (25/t)^n (2t/L)^0.1, capped at 1
assert(near(C.iiwft(50, 0, 0.3).f, 0.5 ** 0.3), "ft 3.7");
assert(near(C.iiwft(50, 200, 0.3, 8).f, 0.5 ** 0.3 * 0.5 ** 0.1), "ft 3.9");
assert(near(C.iiwft(20, 30, 0.3, 8).f, 1), "ft cap");
// IIW knee at 1e7
assert(near(C.iiwLife(0.585 * 80, 80, 3, "high"), 1e7, 3e-3), "IIW knee 0.585 FAT");
assert(C.iiwLife(0.5 * 80, 80, 3, "standard") === Infinity, "IIW fatigue limit");
assert(near(C.iiwLife(0.5 * 80, 80, 3, "va"), 1e7 * (0.585 / 0.5) ** 5, 1e-2), "IIW m3 = 5");
// IIW 3rd ed. example (Sect. 3.5.3.8): FAT 71, fy = 420, R = 0.3 -> 3 classes -> FAT 100
assert(C.hfmiClasses(420, 0.3).net === 3 && C.stepFAT(71, 3) === 100, "IIW HFMI example");
// HFMI: S355 R=0.1 -> +4 ; fy 700 R=0.3 -> 6-2 = 4 ; fy 1100 -> capped 8
let h = C.hfmiClasses(355, 0.1); assert(h.net === 4, "hfmi 355");
h = C.hfmiClasses(700, 0.3); assert(h.up === 6 && h.net === 4, "hfmi 700");
assert(C.hfmiClasses(950, 0).up === 8 && C.hfmiClasses(949, 0).up === 7, "hfmi 950");
assert(C.hfmiClasses(1300, 0).up === 8, "hfmi cap");
assert(C.hfmiClasses(355, 0.6).net === null, "hfmi R>0.52");
const r = C.iiwCheck({ fat: 80, ds: 120, n: 1e6, R: 0.1, rcase: 3, t: 10, L: 0, nThk: 0.3, fy: 355, gM: 1,
  dtau: 0, fatTau: 100, imp: "hfmi", app: "standard", prop: true });
assert(r.FATd === 125 && r.m === 5, "hfmi FAT 80 -> 125");
console.log("codes tests passed");
// grinding: FAT 80 -> 104 (x1.3, m = 4), capped at 112; FAT 90 -> no benefit
const g = C.iiwCheck({ fat: 80, ds: 100, n: 1e6, R: 0, rcase: 3, t: 10, L: 0, nThk: 0, fy: 355, gM: 1, dtau: 0, imp: "grind", app: "standard" });
assert(near(g.FATd, 104) && g.m === 4, "grinding");
const g2 = C.iiwCheck({ fat: 90, ds: 100, n: 1e6, R: 0, rcase: 3, t: 10, L: 0, nThk: 0, fy: 355, gM: 1, dtau: 0, imp: "grind", app: "standard" });
assert(near(g2.FATd, 90), "grinding FAT 90 no benefit");
console.log("IIW 3rd edition checks passed");
// grade-dependent classes: Yıldırım 2015 TIG (m = 4) and Yıldırım and Marquis 2012 HFMI (m = 5)
assert(C.hcyClass("tig", "long", 700).fat === 112 && C.hcyClass("tig", "butt", 300).fat === 112, "TIG 2015 table");
assert(C.hcyClass("tig", "trans", 1000) === null && C.hcyClass("tig", "long", 1000).fat === 140, "TIG > 950");
assert(C.hcyClass("hfmi", "long", 1000).fat === 180 && C.hcyClass("hfmi", "butt", 600).fat === 180, "HFMI 2012 table");
// HFMI 2012 classes equal IIW 2024 Table 3.26 (as-welded FAT stepped by the IIW gain)
for (const [det, aw] of [["long", 71], ["trans", 80], ["butt", 90]])
  for (const fy of [300, 450, 650, 850, 1000]) {
    const c = C.hcyClass("hfmi", det, fy), up = C.hfmiClasses(fy, 0).up, iiw = C.stepFAT(aw, up);
    if (c) assert(c.fat === iiw, `HFMI ${det} ${fy}: ${c.fat} vs IIW ${iiw}`);
  }
console.log("grade-dependent class checks passed");
