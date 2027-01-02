/* Fatigue classes for the local stress page, steel and aluminium.
 * Source: Hobbacher and Baumgartner (2024), IIW recommendations, 3rd edition. The table numbers are given with each entry.
 * Stress ranges in MPa at 2·10⁶ cycles, thickness in mm. */
(function (root) {
  "use strict";
  const CLASSES = {
    source: "Hobbacher and Baumgartner (2024), IIW recommendations, 3rd edition",
    kneeN: 1e7,
    kwMin: 1.6,                                   // Eq. 2.19
    aw: {
      name: "As-welded",
      hs: { fat: 100, m: 3, table: "Table 3.3, nos. 1, 3, 4" },
      hsLoad: { fat: 90, m: 3, table: "Table 3.3, no. 6" },                   // load-carrying fillet welds
      notch: { fat: 225, m: 3, mThin: 5, tThin: 7, table: "Table 3.4" },      // mThin for t < tThin
    },
    tig: {
      name: "TIG-dressed",
      hs: { fat: 125, m: 4, table: "Table 3.14" },
      hsLoad: { fat: 112, m: 4, table: "Table 3.14" },
      notch: { fat: 293, m: 4, table: "Table 3.15" },
      tMin: 10, fyMax: 960, limits: "Sect. 3.5.3.5",
      baseFat: 160,                               // base material, nominal stress
    },
    hfmi: {
      name: "HFMI-treated",
      m: 5, tMin: 5, crossing: "Sect. 3.5.3.8",
      hsTable: "Table 3.28", notchTable: "Table 3.30", hsTableR: "Table 3.29", notchTableR: "Table 3.31",
      // fy: lower bound exclusive, upper bound inclusive
      rows: [
        { fyMin: 235, fyMax: 355, hs: 160, ksMin: null, notch: 320, hsLoad: 140, ksLoad: null },
        { fyMin: 355, fyMax: 550, hs: 180, ksMin: null, notch: 360, hsLoad: 160, ksLoad: null },
        { fyMin: 550, fyMax: 750, hs: 200, ksMin: 1.15, notch: 400, hsLoad: 180, ksLoad: null },
        { fyMin: 750, fyMax: 950, hs: 225, ksMin: 1.25, notch: 450, hsLoad: 200, ksLoad: 1.15 },
        { fyMin: 950, fyMax: Infinity, hs: 250, ksMin: 1.40, notch: 500, hsLoad: 225, ksLoad: 1.25 },
      ],
      // R < 0.15 | 0.15 to 0.28 | 0.28 to 0.4 | 0.4 to 0.52 | above 0.52: by testing (null)
      Rbounds: [0.15, 0.28, 0.4, 0.52],
      Rnames: ["R < 0.15", "0.15 ≤ R ≤ 0.28", "0.28 < R ≤ 0.4", "0.4 < R ≤ 0.52", "R > 0.52"],
      hsR: { 140: [140, 125, 112, 100, null], 160: [160, 140, 125, 112, null], 180: [180, 160, 140, 125, null], 200: [200, 180, 160, 140, null],
        225: [225, 200, 180, 160, null], 250: [250, 225, 200, 180, null] },
      notchR: { 320: [320, 280, 250, 200, null], 360: [360, 320, 280, 250, null], 400: [400, 360, 320, 280, null],
        450: [450, 400, 360, 320, null], 500: [500, 450, 400, 360, null] },
    },
    // hot spot class, t > 25 mm: f(t) = (25/t)^n, f <= 1
    thickness: {
      tRef: 25, eq: "Eq. 3.7", table: "Table 3.6",
      n: {
        aw: { trans: 0.3, cross: 0.3, tjoint: 0.3, long: 0.25, butt: 0.2 },
        tig: { trans: 0.1, cross: 0.1, tjoint: 0.1, long: 0.2, butt: 0.1 },
        hfmi: { trans: 0.2, cross: 0.2, tjoint: 0.2, long: 0.2 },
      },
    },
    // weld root: as-welded class for all conditions, because the treatments act on the weld toe only
    root: { fat: 225, m: 3, mThin: 5, tThin: 7, table: "Table 3.4, weld root", treat: "Sect. 3.5.3.2" },
    // aluminium: as-welded and TIG-dressed. The HFMI recommendations are given for steel only.
    al: {
      aw: {
        hs: { fat: 40, m: 3, table: "Table 3.3, nos. 1, 3, 4" },
        hsLoad: { fat: 36, m: 3, table: "Table 3.3, no. 6" },
        notch: { fat: 71, m: 3, mThin: 5, tThin: 7, table: "Table 3.5" },
      },
      tig: {
        hs: { fat: 50, m: 4, table: "Table 3.14" },
        hsLoad: { fat: 45, m: 4, table: "Table 3.14" },
        notch: { fat: 92, m: 4, table: "Table 3.15" },
        tMin: 10, limits: "Sect. 3.5.3.5", baseFat: 71,       // AA 5000 and 6000 alloys; 80 for AA 7000
      },
      root: { fat: 71, m: 3, mThin: 5, tThin: 7, table: "Table 3.5, weld root", treat: "Sect. 3.5.3.2" },
    },
    smallRadius: { tMin: 5, fig: "Fig. 2.18" },
  };
  if (typeof module !== "undefined" && module.exports) module.exports = CLASSES;
  root.FatLocalClasses = CLASSES;
})(typeof window !== "undefined" ? window : globalThis);
