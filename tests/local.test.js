// Local stress page: input checks, IIW class selection and lives (Hobbacher and Baumgartner 2024).
const L = require("../docs/assets/local.js");
const assert = (c, m) => { if (!c) { console.error("FAIL", m); process.exit(1); } };
const near = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const base = { detail: "trans", t: 12, cond: "aw", dS: 100, R: 0.1, fy: 355, Khs: 1.0074, Kn: 2.5415 };
const run = o => L.assess({ ...base, ...o });
const has = (a, re, level) => a.msgs.some(m => re.test(L.plain(m.text)) && (!level || m.level === level));

// hand check: transverse attachment, defaults, 100 MPa, as-welded
let a = run({});
assert(near(a.dHs, 100.74) && near(a.dNotch, 254.15), "stress ranges");
assert(a.hs.fat === 100 && a.hs.m === 3 && a.notch.fat === 225 && a.notch.m === 3, "as-welded classes");
assert(near(a.hs.N, 1.956e6, 1e-2) && near(a.notch.N, 1.388e6, 1e-2), "as-welded lives");
assert(near(a.hs.util, 1.0074) && near(a.notch.util, 254.15 / 225), "utilisation");

// notch slope: m = 5 for t < 7 mm
assert(run({ t: 6.99 }).notch.m === 5 && run({ t: 7 }).notch.m === 3, "notch slope at 7 mm");

// TIG
a = run({ cond: "tig" });
assert(a.hs.fat === 125 && a.hs.m === 4 && a.notch.fat === 293 && a.notch.m === 4, "TIG classes");
assert(has(a, /base material.*FAT 160/, "info") && has(run({ cond: "tig", dS: 170 }), /base material/, "limit"), "TIG base material");
assert(has(run({ cond: "tig", t: 9.9 }), /t ≥ 10 mm/, "limit") && !has(run({ cond: "tig", t: 10 }), /t ≥ 10 mm/), "TIG t >= 10");
assert(has(run({ cond: "tig", fy: 961 }), /960/, "limit") && !has(run({ cond: "tig", fy: 960 }), /960/), "TIG fy <= 960");

// HFMI: yield strength bands (lower bound exclusive, upper inclusive), Khs high enough for every row
const H = o => run({ cond: "hfmi", Khs: 1.5, Kn: 3.6, dS: 60, ...o });
for (const [fy, hs, notch] of [[236, 160, 320], [355, 160, 320], [355.1, 180, 360], [550, 180, 360], [550.1, 200, 400],
  [750, 200, 400], [750.1, 225, 450], [950, 225, 450], [950.1, 250, 500], [1300, 250, 500]]) {
  a = H({ fy });
  assert(a.hs.cls.fat === hs && a.notch.cls.fat === notch && a.hs.cls.m === 5, `HFMI classes at fy = ${fy}`);
}
a = H({ fy: 235 });
assert(a.hs.cls.fat === null && a.notch.cls.fat === null && a.hs.N === null && has(a, /starts above 235/, "limit"), "HFMI fy = 235");

// HFMI: R bands (Tables 3.29 and 3.31)
const HS = { 355: [160, 140, 125, 112], 550: [180, 160, 140, 125], 750: [200, 180, 160, 140], 950: [225, 200, 180, 160], 1100: [250, 225, 200, 180] };
const NO = { 355: [320, 280, 250, 200], 550: [360, 320, 280, 250], 750: [400, 360, 320, 280], 950: [450, 400, 360, 320], 1100: [500, 450, 400, 360] };
const RS = [[-1, 0], [0, 0], [0.149, 0], [0.15, 1], [0.28, 1], [0.281, 2], [0.4, 2], [0.401, 3], [0.52, 3]];
for (const fy of Object.keys(HS)) {
  for (const [R, b] of RS) {
    a = H({ fy: +fy, R });
    assert(a.hs.cls.fat === HS[fy][b] && a.notch.cls.fat === NO[fy][b], `HFMI classes at fy = ${fy}, R = ${R}`);
  }
  a = H({ fy: +fy, R: 0.521 });
  assert(a.hs.N === null && a.notch.N === null && has(a, /testing/, "limit"), `HFMI R > 0.52 at fy = ${fy}`);
}

// HFMI: ks below the minimum of the row, no life and no other class
for (const [fy, ks] of [[700, 1.15], [900, 1.25], [1000, 1.4]]) {
  a = H({ fy, Khs: ks - 0.001 });
  assert(a.hs.cls.fat === null && a.hs.N === null && a.hs.util === null && a.notch.N > 0 && has(a, /may not be used/, "limit"), `ks below ${ks}`);
  assert(H({ fy, Khs: ks }).hs.N > 0, `ks = ${ks}`);
}
assert(H({ fy: 355, Khs: 1.0 }).hs.N > 0 && H({ fy: 550, Khs: 1.0 }).hs.N > 0, "no ks limit up to 550 MPa");
// HFMI butt joint: notch result only
a = H({ detail: "butt" });
assert(a.hs.cls.fat === null && a.hs.N === null && a.notch.N > 0 && has(a, /No hot spot class/, "limit"), "HFMI butt joint");
assert(has(H({ t: 4.9 }), /t ≥ 5 mm/, "limit") && !has(H({ t: 5 }), /t ≥ 5 mm/), "HFMI t >= 5");
// HFMI: as-welded curve below the intersection. Hot spot: S = (160^5/100^3)^(1/2) = 323.8 MPa
a = H({ Khs: 1, Kn: 2, dS: 324 });
assert(near(a.hs.cross.S, 323.82) && a.hs.usesAw && a.hs.m === 3 && near(a.hs.N, 2e6 * (100 / 324) ** 3), "above the intersection stress");
a = H({ Khs: 1, Kn: 2, dS: 323 });
assert(!a.hs.usesAw && a.hs.m === 5 && near(a.hs.N, 2e6 * (160 / 323) ** 5), "below the intersection stress");
assert(H({ t: 6 }).notch.cross === null, "equal slopes: no intersection");

// Kw below 1.6: no notch life; for HFMI the notch range is at least 1.6 times the hot spot range
a = run({ Khs: 1.3, Kn: 1.3 * 1.59 });
assert(a.notch.N === null && a.notch.util === null && a.hs.N > 0 && has(a, /does not apply/, "limit"), "Kw < 1.6");
assert(run({ cond: "tig", Khs: 1.3, Kn: 1.3 * 1.59 }).notch.N === null, "Kw < 1.6, TIG");
assert(run({ Khs: 1.25, Kn: 2 }).notch.N > 0, "Kw = 1.6");
a = H({ Khs: 1.2, Kn: 1.5 });
assert(a.raised && near(a.dNotch, 1.6 * 1.2 * 60) && a.notch.N > 0, "Kw < 1.6, HFMI");
assert(near(H({ Khs: 1.2, Kn: 3 }).dNotch, 180), "Kw > 1.6, HFMI");

// t below 5 mm: warning on the reference radius
assert(has(run({ t: 4.9 }), /smaller reference radius/, "limit") && !has(run({ t: 5 }), /smaller reference radius/), "t < 5");

// knee point at 1e7
a = run({ Khs: 1, Kn: 2, dS: 100 * (0.2) ** (1 / 3) * 0.999 });
assert(a.hs.above && L.lifeText(a.hs) === "above 10⁷ cycles (knee point)", "N above 1e7");
assert(!run({ Khs: 1, Kn: 2, dS: 100 * (0.2) ** (1 / 3) * 1.001 }).hs.above, "N below 1e7");

// thickness: hot spot class only, t > 25 mm
const f = (cond, detail, t = 50) => L.thicknessFactor(cond, detail, t).f;
for (const [c, d, n] of [["aw", "trans", 0.3], ["aw", "tjoint", 0.3], ["aw", "long", 0.25], ["aw", "butt", 0.2], ["tig", "trans", 0.1], ["tig", "tjoint", 0.1],
  ["tig", "butt", 0.1], ["tig", "long", 0.2], ["hfmi", "trans", 0.2], ["hfmi", "tjoint", 0.2], ["hfmi", "long", 0.2]])
  assert(near(f(c, d), 0.5 ** n, 1e-9) && f(c, d, 25) === 1 && f(c, d, 10) === 1, `f(t) ${c} ${d}`);
a = run({ t: 50 });
assert(near(a.hs.fat, 100 * 0.5 ** 0.3) && a.notch.fat === 225, "thickness: notch class unchanged");

// inputs: defaults are valid, bad values are blocked, the FE input holds geometry and load only
for (const [d, D] of Object.entries(L.DETAILS)) {
  assert(L.checkGeometry(d, D.defaults).length === 0, `defaults of ${d}`);
  for (const k of D.fields) for (const v of k === "gap" && d !== "cross" ? [-1, 3, 100, NaN] : [0, -1, NaN])
    assert(L.checkGeometry(d, { ...D.defaults, [k]: v })[0].field === k, `${d}: ${k} = ${v}`);
}
// welds without full penetration
assert(L.feInput("trans", "axial", L.DETAILS.trans.defaults).fn === "weldfe.assess" && !("gap" in L.feInput("trans", "axial", L.DETAILS.trans.defaults).input), "full penetration uses the model without a gap");
{
  const f = L.feInput("cross", "axial", L.DETAILS.cross.defaults);
  assert(f.fn === "weldroot.assess" && f.input.kind === "across" && f.input.gap === 12, "root gap input");
  const c = { detail: "cross", Khs: 0.9745, Kn: 3.9762, Kroot: 4.9268, geo: L.DETAILS.cross.defaults };
  let r = run(c);
  assert(r.hs.fat === 90 && /no\. 6/.test(r.hs.cls.table) && r.notch.fat === 225, "load-carrying as-welded classes");
  assert(near(r.root.range, 492.68) && r.root.fat === 225 && r.root.m === 3 && near(r.root.N, 2e6 * (225 / 492.68) ** 3, 1e-6), "root life");
  assert(has(r, /weld root has the shortest life/, "limit"), "root governs");
  r = run({ ...c, cond: "tig" }); assert(r.hs.cls.base === 112 && r.root.fat === 225 && has(r, /toe only/), "TIG keeps the root class");
  assert(run({ ...c, cond: "hfmi", fy: 355 }).hs.cls.fat === 140 && run({ ...c, cond: "hfmi", fy: 700 }).hs.cls.fat === 180, "HFMI load-carrying classes");
  assert(run({ ...c, cond: "hfmi", fy: 900 }).hs.fat === null, "HFMI load-carrying ks limit 1.15");
  assert(has(run({ ...c, geo: { ...c.geo, lh: 5 } }), /below t\/3/, "limit"), "small throat note");
  assert(run({ ...c, t: 6 }).root.m === 5 && run({}).root === null, "root slope of thin plates, no root for full penetration");
}
{ // element edges of two 6-node triangles that share one edge
  const x = [0, 2, 0, 2, 1, 1, 0, 2, 1], y = [0, 0, 2, 2, 0, 1, 1, 1, 2], T = [[0, 1, 2, 4, 5, 6], [1, 3, 2, 7, 8, 5]];
  const tri = [[0, 3, 5], [3, 1, 4], [5, 4, 2], [3, 4, 5]].flatMap(q => T.flatMap(t => q.map(i => t[i])));
  const e = L.meshEdges(x, y, tri, [-1, 3, -1, 3]);
  assert(e.elements === 2 && e.x.filter(v => v === null).length === 5, "mesh edges");
}
const LD = L.DETAILS.long.defaults;
assert(L.checkGeometry("long", { ...LD, W: LD.s + 2 * LD.lh })[0].field === "W" && !L.checkGeometry("long", { ...LD, W: 27 }).length, "W > s + 2 lh");
assert(L.checkGeometry("trans", { ...L.DETAILS.trans.defaults, lh: 0.25 })[0].field === "lh", "lh too small");
assert(L.checkGeometry("butt", { ...L.DETAILS.butt.defaults, h: 0.1 })[0].field === "h", "h too small");
assert(L.checkGeometry("butt", { ...L.DETAILS.butt.defaults, s: 4 })[0].field === "s", "cap too narrow");
assert(L.checkLoading({ dS: 0, R: 0, cond: "aw" }).length && L.checkLoading({ dS: 1, R: 1, cond: "aw" }).length && L.checkLoading({ dS: 1, R: 0, cond: "hfmi" }).length, "loading checks");
assert(JSON.stringify(L.feInput("tjoint", "bending", L.DETAILS.tjoint.defaults).input) ===
  '{"joint":"fillet","sides":1,"load":"bending","t":12,"s":12,"H":50,"lh":5.66,"theta":45}', "FE input, T-joint");
assert(L.feInput("trans", "bending", L.DETAILS.trans.defaults).input.load === "axial", "bending only for the T-joint");
assert(!("joint" in L.feInput("long", "axial", LD).input), "FE input, longitudinal");

// contour helpers: a linear field on two triangles is reproduced, points outside are empty
const X = [0, 2, 2, 0], Y = [0, 0, 2, 2], T = [0, 1, 2, 0, 2, 3], V = X.map((x, i) => 3 * x + Y[i]);
const g = L.raster(X, Y, T, V, [-1, 2, 0, 2], 4, 3);
assert(g.z[1][0] === null && near(g.z[1][2], 4) && near(g.z[2][3], 8), "raster");
assert(L.outline(X, Y, T).x.length === 12, "outline: four edges");

// fatigue tests in the S-N plots
a = H({ Khs: 1, Kn: 2, dS: 100, fy: 355 });
assert(near(L.curveAt(a.hs, 2e6), 160) && near(L.curveAt(a.hs, 1e4), 100 * 200 ** (1 / 3)) && near(L.curveAt(a.hs, 1e9), 160 * 0.2 ** 0.2), "design curve");
const db = require("../docs/data/local_tests.json"), any = { t: "any", R: "any", fy: "any" };
for (const [d, D] of Object.entries(L.DETAILS).filter(q => q[0] !== "cross")) for (const cond of ["aw", "tig", "hfmi"]) {
  const o = { ...base, detail: d, cond, load: "axial", fy: 700 }, all = L.pickTests(db, o, any), q = L.pickTests(db, o, { t: "50", R: "0.1", fy: "auto" });
  assert(all.length > 50 && q.length <= all.length, `tests for ${d} ${cond}`);
  assert(q.every(x => x.t >= 8 && x.t <= 18 && Math.abs(x.R - 0.1) <= 0.1001 && (cond !== "hfmi" || (x.fy > 550 && x.fy <= 750))), `test filter ${d} ${cond}`);
}
assert(L.pickTests(db, { ...base, detail: "tjoint", load: "bending" }, any).length > 50, "T-joint, bending");
assert(db.sources.every(x => x[0]), "every test has a citation");
const two = [{ S: 100, N: 2e6 }, { S: 99, N: 2e6 }, { S: 10, N: 1e6, runout: 1 }, { S: 90, N: 2e7 }];
assert(JSON.stringify(L.aboveCurve(two, run({}).hs, 1)) === '{"n":2,"above":1}', "share above the curve");

// aluminium: IIW Tables 3.3, 3.5, 3.14 and 3.15
{
  const al = { mat: "al", fy: undefined }, c = { ...al, detail: "cross", Khs: 0.9745, Kn: 3.9762, Kroot: 4.9268, geo: L.DETAILS.cross.defaults };
  let r = run(al); assert(r.hs.fat === 40 && r.hs.m === 3 && r.notch.fat === 71 && r.notch.m === 3 && /3\.5/.test(r.notch.cls.table), "aluminium as-welded");
  assert(near(r.hs.N, 2e6 * (40 / 100.74) ** 3, 1e-6), "aluminium life");
  r = run({ ...al, cond: "tig" }); assert(r.hs.fat === 50 && r.hs.m === 4 && r.notch.fat === 92 && r.notch.m === 4 && has(r, /FAT 71/, "limit") && !has(r, /960/), "aluminium TIG");
  r = run(c); assert(r.hs.cls.base === 36 && r.root.fat === 71 && r.root.m === 3, "aluminium load-carrying weld and root");
  assert(run({ ...c, cond: "tig" }).hs.cls.base === 45 && run({ ...al, t: 6 }).notch.m === 5, "aluminium load-carrying TIG, thin plate");
  assert(L.checkLoading({ mat: "al", dS: 50, R: 0, cond: "hfmi", fy: 300 })[0].field === "cond" && !L.checkLoading({ mat: "al", dS: 50, R: 0, cond: "tig" }).length, "no HFMI for aluminium");
  for (const d of ["butt", "trans", "tjoint", "long"]) assert(L.pickTests(db, { ...base, mat: "al", detail: d, load: "axial" }, any).length >= 8, `aluminium tests for ${d}`);
  assert(L.pickTests(db, { ...base, mat: "al", detail: "butt", load: "axial", cond: "hfmi" }, any).length === 0, "no aluminium HFMI tests");
}

// weld root failures
{
  const roots = require("../docs/data/local_root_tests.json"), o = { detail: "cross", t: 12, R: 0.1 };
  assert(roots.tests.length === 54 && L.pickRootTests(roots, o, any).length === 54 && L.pickRootTests(roots, o, { t: "50", R: "0.1" }).length === 45, "root tests and filter");
  assert(!L.pickRootTests(roots, { ...o, detail: "trans" }, any).length && !L.pickRootTests(roots, { ...o, mat: "al" }, any).length, "root tests for the steel cruciform joint only");
  // hand check, Braun et al. S235: t = 10, a = 5.47, no penetration, Kn,root = 4.32 in plate stress: 4.32 * 2 * 5.47 / 10 = 4.73
  const q = L.pickRootTests(roots, o, any).find(x => x.fy === 356); assert(near(q.K, 4.73, 5e-3) && near(q.S, q.weld * q.K, 2e-3), "notch stress of a root test");
}

// parameter study
{
  const g = L.DETAILS.cross.defaults, s = L.studyPoints("cross", g, "t", 6, 24, 4);
  assert(s.points.length === 4 && s.points.every(p => p.g.gap === p.g.t) && !s.skipped.length, "the root face follows the plate without penetration");
  assert(L.studyPoints("cross", { ...g, gap: 8 }, "t", 6, 24, 4).skipped.join() === "6", "fixed root face: thinner plates are skipped");
  for (const [d, D] of Object.entries(L.DETAILS)) for (const k of D.fields.filter(k => k !== "gap")) {
    const [a, b] = L.studyRange(d, D.defaults, k); assert(a < b && L.studyPoints(d, D.defaults, k, a, b, 9).skipped.length === 0, `study range ${d} ${k}: ${a} to ${b}`);
  }
  const E = require("../docs/data/examples.json").cruciform.map(q => ({ v: q.geo.lh, ...L.strengthAt2e6({ ...base, detail: "cross", dS: 50, t: q.geo.t, ...q }) }));
  assert(E.every(r => near(r.root, 225 / require("../docs/data/examples.json").cruciform.find(q => q.geo.lh === r.v).Kroot, 1e-6)), "strength = FAT / K");
  const c = L.changeOfSite(E); assert(c.length === 1 && c[0].to === "toe" && c[0].v > 18 && c[0].v < 20, "change from root to toe");
  assert(L.changeOfSite([{ v: 1, notch: 2, root: 1 }, { v: 3, notch: 2, root: 4 }])[0].v === 2, "interpolation of the change");
}
// link
{
  const s = { mat: "al", detail: "cross", load: "axial", geo: L.DETAILS.cross.defaults, cond: "tig", dS: 50, R: 0.1, study: { k: "lh", a: 6, b: 24, n: 9 } }, v = L.readLink(L.linkState(s));
  assert(v.mt === "al" && v.d === "cross" && v.g.gap === 12 && v.p.k === "lh" && v.c === "tig", "link state");
}
console.log("local stress classes OK");
