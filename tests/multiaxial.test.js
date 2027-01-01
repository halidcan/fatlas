/* node tests/multiaxial.test.js */
const M = require("../docs/assets/multiaxial.js");
const fs = require("fs");
let fails = 0;
function close(name, got, want, tol) {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) { fails++; console.log("FAIL", name, got, "expected", want); }
}
const uni = { primary: [1, 0, 0, 0, 0, 0], secondary: [0, 0, 0, 1, 0, 0] };

// 1. uniaxial normal stress, R = -1, range 200 MPa: every criterion gives 200
let h = M.history(uni, { d1: 200, d2: 0, R1: -1, R2: -1, phase: 0 });
let r = M.assess(h, {}, {});
["normal", "principal", "vonmises", "ec3", "iiw", "cs", "mwcm"].forEach(k => close("uniaxial " + k, r[k].eq, 200, 0.5));
close("uniaxial findley (5° grid)", r.findley.eq, 200, 2);

// 2. pure shear, range 160 MPa = FAT160: EC3, IIW and MWCM sit on the reference life
h = M.history(uni, { d1: 0, d2: 160, R1: -1, R2: -1, phase: 0 });
r = M.assess(h, {}, {});
close("shear ec3 N", Math.log10(r.ec3.Npred), Math.log10(2e6), 1e-9);
close("shear iiw eq", r.iiw.eq, 225, 1e-6);
close("shear mwcm N", Math.log10(r.mwcm.Npred), Math.log10(2e6), 1e-6);
close("shear vonmises", r.vonmises.eq, Math.sqrt(3) * 160, 1e-6);
close("shear principal", r.principal.eq, 160, 1e-6);

// 3. 90° out-of-phase: IIW applies CV = 0.5, principal stress range drops
h = M.history(uni, { d1: 200, d2: 115, R1: -1, R2: -1, phase: 90 });
let rp = M.assess(M.history(uni, { d1: 200, d2: 115, R1: -1, R2: -1, phase: 0 }), {}, {});
r = M.assess(h, {}, { nonProportional: true });
close("np iiw = sqrt2 * p iiw", r.iiw.eq / rp.iiw.eq, Math.SQRT2, 1e-9);
if (!(r.principal.eq < rp.principal.eq)) { fails++; console.log("FAIL principal should drop out of phase"); }
close("np vonmises (component ranges)", r.vonmises.eq, Math.sqrt(200 * 200 + 3 * 115 * 115), 1e-6);

// 4. longest chord of a circle = diameter, of a segment = its length
close("chord circle", M.longestChord([1, 0], [0, 1]), 2, 1e-12);
close("chord line", M.longestChord([3, 4], [0, 0]), 10, 1e-12);

// 5. notch frame rotation removes txz and keeps invariants
const p = [2.34, 0.76, 0.15, 0.00, -0.00, -0.53];
const ang = M.surfaceAngle(p), q = M.rotY(p, ang);
close("txz removed", q[5], 0, 1e-12);
close("trace kept", q[0] + q[1] + q[2], p[0] + p[1] + p[2], 1e-12);
close("sz near zero at free surface", q[2], 0, 0.05);
close("angle about 13 deg", Math.abs(ang * 180 / Math.PI), 12.9, 0.3);

// 6. mean stress from R
close("mean R=0", M.meanFromRange(100, 0), 50, 1e-12);
close("mean R=-1", M.meanFromRange(100, -1), 0, 1e-12);

// 7. whole dataset: run in the notch system and check against Pedersen (2016) Table 2 trends
const mx = JSON.parse(fs.readFileSync(__dirname + "/../docs/data/mx.json"));
const geo = JSON.parse(fs.readFileSync(__dirname + "/../docs/data/mx_geometry.json"));
const L = mx.lookup, C = mx.cols, n = mx.n;
const groups = { proportional: {}, "non-proportional": {} };
for (let i = 0; i < n; i++) {
  if (C.runout[i]) continue;
  const row = {}; Object.keys(C).forEach(k => row[k] = L[k] ? L[k][C[k][i]] : C[k][i]);
  if (!(row.load_case in groups) || row.dataset !== "HCY-multiaxial-welded") continue;
  const res = M.assessRow(row, geo[row.specimen_type], "notch", {});
  Object.keys(res).forEach(k => { if (res[k]) (groups[row.load_case][k] = groups[row.load_case][k] || []).push(res[k].p); });
}
const tab = {};
for (const g in groups) for (const k in groups[g]) {
  const s = M.summarise(groups[g][k]);
  tab[k] = tab[k] || {}; tab[k][g] = s;
}
console.log("criterion            prop: n  median  PNC   | non-prop: n  median  PNC");
for (const k in tab) {
  const a = tab[k].proportional, b = tab[k]["non-proportional"];
  console.log(k.padEnd(18), String(a.n).padStart(6), a.median.toFixed(2).padStart(7), (100 * a.pncLogn).toFixed(1).padStart(6),
    "|", String(b.n).padStart(10), b.median.toFixed(2).padStart(7), (100 * b.pncLogn).toFixed(1).padStart(6));
}
// Pedersen: principal stress is the least safe for non-proportional loading, IIW and EESH the safest
if (!(tab.principal["non-proportional"].pncLogn > tab.iiw["non-proportional"].pncLogn)) { fails++; console.log("FAIL principal vs IIW (NP)"); }
if (!(tab.principal["non-proportional"].median < tab.principal.proportional.median)) { fails++; console.log("FAIL principal NP median"); }

// 8. design-code factors quoted by Winther et al. (2026)
close("ASME F(0)", M.asmeF(200, 200, 0), 1, 1e-12);
close("ASME F(90), equal ranges", M.asmeF(200, 200, 90), Math.sqrt(0.75), 1e-12);
close("ASME F(90), pure normal", M.asmeF(200, 0, 90), 1, 1e-12);
close("k_NP at 90", M.kNP(1, 90), 0.20, 1e-12);
close("k_NP at 0 and 180", M.kNP(1, 0), M.kNP(1, 180), 1e-12);
close("k_NP frequency", M.kNP(2, 0), 0.257, 1e-12);
h = M.history(uni, { d1: 0, d2: 160, R1: -1, R2: -1, phase: 0 });
r = M.assess(h, {}, {});
close("FKM pure shear on the shear curve", Math.log10(r.fkm.Npred), Math.log10(2e6), 1e-6);
h = M.history(uni, { d1: 200, d2: 200, R1: -1, R2: -1, phase: 0 });
r = M.assess(h, {}, { nonProportional: true, freqRatio: 2 });
if (r.findley !== null || !(r.asme.eq > 0)) { fails++; console.log("FAIL frequency shift handling"); }
close("ASME with frequency shift uses 1/sqrt2", r.asme.eq, Math.sqrt(2) * Math.sqrt(200 * 200 + 3 * 200 * 200), 1e-9);

// biaxial normal stresses (FatLim internal pressure): sy enters the tensor criteria, code formulas are skipped
{
  const geoP = { primary: "tension", secondary: "torsion", notch: null, hotspot: null, km: 1 };
  const row = { d1_nom_MPa: 400, d2_nom_MPa: 0, d3_MPa: 400, mean3_MPa: 0, phase3_deg: 0, R1: -1, R2: -1,
    phase_deg: 0, load_case: "proportional", N: 2e6 };
  const rb = M.assessRow(row, geoP, "nominal", {});
  close("equibiaxial in phase: von Mises equals the axial range", rb.vonmises.eq, 400, 1e-9);
  if (rb.asme !== null || rb.iiw !== null) { fails++; console.log("FAIL code criteria should skip sy loading"); }
  const r180 = M.assessRow(Object.assign({}, row, { phase3_deg: 180 }), geoP, "nominal", {});
  close("sx = -sy: principal range 400 MPa", r180.principal.eq, 400, 1e-6);
}
// hierarchical error model recovers known parameters
{
  let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const g = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  const obs = [];
  for (let j = 0; j < 40; j++) {
    const u = 0.2 * g();
    for (let i = 0; i < 8; i++) { const np = i % 2 === 1; obs.push({ y: 0.1 + (np ? 0.3 : 0) + u + 0.1 * g(), g: "s" + j, np, cens: false }); }
  }
  const h = M.hierError(obs);
  close("hier mu", Math.log(h.pP.med), 0.1, 0.1);
  close("hier beta", Math.log(h.ratio.med), 0.3, 0.05);
  close("hier tau", h.tau.med, 0.2, 0.08);
  close("hier sigma", h.sigma.med, 0.1, 0.03);
}

console.log(fails ? fails + " test(s) failed" : "all multiaxial tests passed");
process.exit(fails ? 1 : 0);
