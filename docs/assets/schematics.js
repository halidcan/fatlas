/* FATLAS weld detail sketches (side views, not to scale).
 * FatSketch.svg(type, opts) returns an inline SVG string.
 * Types: long, trans, tjoint, butt, tubeplate, tubeflange, tubetube; gusset specimens g_ax, g_fl, g_pl,
 * g_beam; weld end details wd_fn, wd_fr, wd_p, wd_g.
 * Grey: base metal; dark grey: weld; red dot: toe where cracks start; blue: load. */
(function (root) {
  "use strict";
  let uid = 0;
  const P = 'fill="#d9dde3" stroke="#3a4250" stroke-width="1.2"';
  const W = 'fill="#7b8494" stroke="#3a4250" stroke-width="1"';
  const toe = (x, y) => `<circle cx="${x}" cy="${y}" r="3.2" fill="#c62828"/>`;
  const poly = (pts, a) => `<polygon points="${pts.map((p) => p.join(",")).join(" ")}" ${a}/>`;
  const rect = (x, y, w, h, a) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${a}/>`;
  const txt = (x, y, s, anchor = "middle") => `<text x="${x}" y="${y}" font-size="10" text-anchor="${anchor}" fill="#1f4e9c" font-style="italic">${s}</text>`;

  // dimension line with end ticks and a label above
  function dim(x1, x2, y, s) {
    return `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#1f4e9c" stroke-width="0.8"/>` +
      `<line x1="${x1}" y1="${y - 3}" x2="${x1}" y2="${y + 3}" stroke="#1f4e9c" stroke-width="0.8"/>` +
      `<line x1="${x2}" y1="${y - 3}" x2="${x2}" y2="${y + 3}" stroke="#1f4e9c" stroke-width="0.8"/>` +
      txt((x1 + x2) / 2, y - 3, s);
  }

  function arrow(id, x1, y1, x2, y2) {
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1f4e9c" stroke-width="1.6" marker-end="url(#${id})"/>`;
  }
  // torsion symbol: arc around a horizontal axis at x, centre y
  function torsion(id, x, y, ry) {
    return `<path d="M ${x - 6} ${y - ry} A 7 ${ry} 0 1 1 ${x - 6} ${y + ry}" fill="none" stroke="#1f4e9c" stroke-width="1.6" marker-end="url(#${id})"/>`;
  }
  function tension(id, yMid, x0, x1, label = "σ") {
    return arrow(id, x0, yMid, x0 - 16, yMid) + arrow(id, x1, yMid, x1 + 16, yMid) + txt(x1 + 10, yMid - 6, label);
  }

  const DRAW = {
    long(id) {
      return rect(24, 62, 172, 12, P) + rect(72, 34, 76, 28, P) +
        poly([[60, 62], [72, 62], [72, 50]], W) + poly([[148, 50], [148, 62], [160, 62]], W) +
        toe(60, 62) + toe(160, 62) + tension(id, 68, 24, 196);
    },
    trans(id) {
      return rect(24, 50, 172, 12, P) + rect(104, 18, 12, 32, P) + rect(104, 62, 12, 32, P) +
        poly([[92, 50], [104, 50], [104, 38]], W) + poly([[116, 38], [116, 50], [128, 50]], W) +
        poly([[92, 62], [104, 62], [104, 74]], W) + poly([[116, 74], [116, 62], [128, 62]], W) +
        toe(92, 50) + toe(128, 50) + toe(92, 62) + toe(128, 62) + tension(id, 56, 24, 196);
    },
    tjoint(id) {
      return rect(24, 62, 172, 12, P) + rect(104, 22, 12, 40, P) +
        poly([[92, 62], [104, 62], [104, 50]], W) + poly([[116, 50], [116, 62], [128, 62]], W) +
        toe(92, 62) + toe(128, 62) + tension(id, 68, 24, 196);
    },
    butt(id) {
      return rect(24, 50, 172, 12, P) +
        `<path d="M 94 50 Q 110 40 126 50 Z" ${W}/><path d="M 102 62 Q 110 68 118 62 Z" ${W}/>` +
        `<line x1="110" y1="50" x2="110" y2="62" stroke="#3a4250" stroke-width="0.8" stroke-dasharray="2 2"/>` +
        toe(94, 50) + toe(126, 50) + tension(id, 56, 24, 196);
    },
    lcarry(id) {
      // cruciform with load-carrying fillet welds: the loaded plates end at the cross plate
      return rect(24, 50, 80, 12, P) + rect(116, 50, 80, 12, P) + rect(104, 18, 12, 76, P) +
        poly([[92, 50], [104, 50], [104, 38]], W) + poly([[116, 38], [116, 50], [128, 50]], W) +
        poly([[92, 62], [104, 62], [104, 74]], W) + poly([[116, 74], [116, 62], [128, 62]], W) +
        toe(92, 50) + toe(128, 50) + toe(92, 62) + toe(128, 62) + tension(id, 56, 24, 196);
    },
    overlap(id) {
      return rect(24, 44, 110, 12, P) + rect(86, 56, 110, 12, P) +
        poly([[74, 56], [86, 56], [86, 68]], W) + poly([[134, 44], [134, 56], [146, 56]], W) +
        toe(74, 56) + toe(146, 56) + arrow(id, 24, 50, 8, 50) + arrow(id, 196, 62, 212, 62) + txt(206, 54, "σ");
    },
    plain(id) {
      // smooth hourglass / dog-bone specimen
      return `<path d="M 24 34 L 64 34 Q 84 34 92 46 Q 110 50 128 46 Q 136 34 156 34 L 196 34 L 196 78 L 156 78 Q 136 78 128 66 Q 110 62 92 66 Q 84 78 64 78 L 24 78 Z" ${P}/>` +
        toe(110, 49) + tension(id, 56, 24, 196);
    },
    chain(id) {
      // two links: one seen face-on, the next one edge-on
      const ring = (x, y, w, h, r) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="none" stroke="#3a4250" stroke-width="8"/>` +
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="none" stroke="#d9dde3" stroke-width="5"/>`;
      return ring(36, 38, 76, 36, 18) + ring(100, 52, 80, 8, 4) +
        toe(108, 56) + arrow(id, 36, 56, 16, 56) + arrow(id, 184, 56, 204, 56) + txt(198, 48, "F");
    },
    mt(id) {
      // middle-crack tension panel
      return rect(60, 16, 100, 84, P) + `<line x1="96" y1="58" x2="124" y2="58" stroke="#c62828" stroke-width="2.4"/>` +
        arrow(id, 110, 16, 110, 2) + arrow(id, 110, 100, 110, 114) + txt(122, 10, "σ", "start") + txt(110, 52, "2a");
    },
    tubeplate(id, o) {
      const plate = o.flange ? rect(20, 8, 18, 94, P) : rect(20, 14, 10, 82, P);
      const x0 = o.flange ? 38 : 30;
      return plate + rect(x0, 38, 150, 34, P) +
        `<line x1="${x0}" y1="44" x2="${x0 + 150}" y2="44" stroke="#3a4250" stroke-width="0.7" stroke-dasharray="3 2"/>` +
        `<line x1="${x0}" y1="66" x2="${x0 + 150}" y2="66" stroke="#3a4250" stroke-width="0.7" stroke-dasharray="3 2"/>` +
        poly([[x0, 26], [x0, 38], [x0 + 12, 38]], W) + poly([[x0, 84], [x0, 72], [x0 + 12, 72]], W) +
        toe(x0 + 12, 38) + toe(x0 + 12, 72) + loads(id, o, x0 + 150, 55);
    },
    tubetube(id, o) {
      return rect(20, 38, 180, 34, P) +
        `<line x1="20" y1="44" x2="200" y2="44" stroke="#3a4250" stroke-width="0.7" stroke-dasharray="3 2"/>` +
        `<line x1="20" y1="66" x2="200" y2="66" stroke="#3a4250" stroke-width="0.7" stroke-dasharray="3 2"/>` +
        `<path d="M 100 38 Q 110 30 120 38 Z" ${W}/><path d="M 100 72 Q 110 80 120 72 Z" ${W}/>` +
        toe(100, 38) + toe(120, 38) + toe(100, 72) + toe(120, 72) +
        arrow(id, 20, 55, 6, 55) + loads(id, o, 200, 55);
    },
    // ---- longitudinal gusset specimens (after the load cases of Ono et al. 2021); dims in italics
    g_ax(id) {
      const top = poly([[30, 72], [190, 72], [215, 52], [55, 52]], P);
      const front = rect(30, 72, 160, 7, P);
      const side = poly([[190, 72], [215, 52], [215, 59], [190, 79]], P);
      const gus = rect(92, 34, 60, 28, P) + poly([[92, 34], [152, 34], [155, 32], [95, 32]], P) +
        poly([[85, 62], [92, 62], [92, 56]], W) + poly([[152, 56], [152, 62], [159, 62]], W);
      return top + front + side + gus + toe(85, 62) + toe(159, 62) +
        dim(92, 152, 26, "L") + txt(86, 50, "H", "end") + txt(26, 80, "T", "end") + txt(208, 80, "W", "start") +
        // load through the middle of the two end faces
        arrow(id, 38, 65.5, 14, 65.5) + arrow(id, 202.5, 65.5, 238, 65.5) + txt(22, 59, "σ") + txt(228, 59, "σ");
    },
    g_fl(id) {
      const tri = (x) => poly([[x, 68], [x - 6, 78], [x + 6, 78]], P);
      return rect(20, 60, 180, 8, P) + rect(80, 36, 60, 24, P) +
        poly([[74, 60], [80, 60], [80, 54]], W) + poly([[140, 54], [140, 60], [146, 60]], W) +
        toe(74, 60) + toe(146, 60) + tri(30) + tri(190) +
        arrow(id, 56, 34, 56, 58) + arrow(id, 164, 34, 164, 58) + txt(56, 30, "F/2") + txt(164, 30, "F/2") +
        dim(80, 140, 28, "L") + txt(206, 67, "T", "start");
    },
    g_pl(id) {
      let hatch = "";
      for (let y = 46; y < 84; y += 6) hatch += `<line x1="14" y1="${y + 6}" x2="24" y2="${y}" stroke="#3a4250" stroke-width="0.8"/>`;
      return rect(14, 44, 14, 40, 'fill="#eef0f3" stroke="#3a4250" stroke-width="1.2"') + hatch +
        rect(28, 60, 172, 8, P) + rect(70, 36, 60, 24, P) +
        poly([[64, 60], [70, 60], [70, 54]], W) + poly([[130, 54], [130, 60], [136, 60]], W) +
        toe(64, 60) + toe(136, 60) +
        arrow(id, 196, 64, 196, 42) + arrow(id, 196, 64, 196, 86) + txt(202, 48, "F", "start") +
        dim(70, 130, 28, "L") + txt(44, 80, "T");
    },
    g_beam(id) {
      const web = rect(20, 36, 180, 48, 'fill="#eef0f3" stroke="#3a4250" stroke-width="1"');
      const fl = rect(20, 30, 180, 6, P) + rect(20, 84, 180, 6, P);
      const gus = rect(80, 70, 60, 6, P) + poly([[74, 73], [80, 70], [80, 76]], W) + poly([[140, 70], [146, 73], [140, 76]], W);
      const tri = (x) => poly([[x, 90], [x - 6, 100], [x + 6, 100]], P);
      return web + fl + gus + toe(74, 73) + toe(146, 73) + tri(30) + tri(190) +
        arrow(id, 66, 10, 66, 28) + arrow(id, 154, 10, 154, 28) + txt(76, 14, "F/2", "start") + txt(164, 14, "F/2", "start") +
        dim(80, 140, 64, "L") + `<line x1="206" y1="30" x2="206" y2="90" stroke="#1f4e9c" stroke-width="0.8"/>` + txt(210, 64, "W", "start");
    },
    // weld end details, plan view (FN, FR) and section (P, G)
    wd_fn() {
      return rect(10, 22, 100, 56, P) + rect(46, 46, 64, 8, P) +
        rect(46, 42, 64, 4, W) + rect(46, 54, 64, 4, W) + toe(46, 44) + toe(46, 56);
    },
    wd_fr() {
      return rect(10, 22, 100, 56, P) +
        `<path d="M 110 42 L 46 42 Q 40 42 40 50 Q 40 58 46 58 L 110 58 Z" ${W}/>` + rect(46, 46, 64, 8, P) + toe(40, 50);
    },
    wd_p() {
      return rect(10, 62, 100, 12, P) + rect(55, 20, 10, 42, P) +
        poly([[45, 62], [55, 62], [55, 52]], W) + poly([[65, 52], [65, 62], [75, 62]], W) +
        `<line x1="60" y1="62" x2="60" y2="44" stroke="#c62828" stroke-width="1" stroke-dasharray="2 2"/>` +
        toe(45, 62) + toe(75, 62);
    },
    wd_g() {
      return rect(10, 62, 100, 12, P) + poly([[55, 20], [65, 20], [65, 52], [60, 62], [55, 52]], P) +
        poly([[45, 62], [55, 52], [60, 62]], W) + poly([[60, 62], [65, 52], [75, 62]], W) +
        toe(45, 62) + toe(75, 62);
    },
  };

  // loads at the free end of a tube: bending (downward force), tension (axial) and torsion
  function loads(id, o, x, y) {
    let s = "";
    if (o.primary === "tension") s += arrow(id, x, y, x + 18, y) + txt(x + 12, y - 8, "F");
    else s += arrow(id, x + 4, y - 30, x + 4, y - 6) + txt(x + 12, y - 24, "F", "start");
    if (o.secondary === "torsion") s += torsion(id, x + 26, y, 14) + txt(x + 36, y + 26, "T", "start");
    return s;
  }

  const CAPTION = {
    long: "Longitudinal attachment (gusset parallel to the load)",
    trans: "Transverse non-load-carrying attachment",
    tjoint: "T-joint, load in the main plate",
    butt: "Transverse butt weld",
    tubeplate: "Tube-to-plate fillet weld",
    tubeflange: "Tube-to-flange fillet weld",
    tubetube: "Tube-to-tube butt weld",
    lcarry: "Load-carrying cruciform joint",
    overlap: "Overlap joint",
    plain: "Plain (unnotched) specimen",
    chain: "Mooring chain link",
    mt: "Middle-crack tension panel",
    g_ax: "Plate with longitudinal gusset, axial loading",
    g_fl: "Plate with gusset, four-point out-of-plane bending (FL)",
    g_pl: "Plate with gusset, plate loading (PL): clamped plate vibrated at its free end",
    g_beam: "Beam with gussets on the web, in-plane bending",
    wd_fn: "FN: fillet welds along the sides, none around the end",
    wd_fr: "FR: fillet weld wrapped around the gusset end",
    wd_p: "P: partial penetration weld",
    wd_g: "G: groove (full penetration) weld",
  };

  function svg(type, opts = {}) {
    const t = type === "tubeflange" ? "tubeplate" : type;
    if (!DRAW[t]) return "";
    const o = Object.assign({ primary: "bending", secondary: "torsion" }, opts, type === "tubeflange" ? { flange: true } : {});
    const id = "fsk" + (++uid);
    const w = t.startsWith("tube") || t.startsWith("g_") ? 250 : 220;
    const vb = t.startsWith("wd_") ? "0 14 120 70" : t === "g_beam" ? "0 4 250 100"
      : t.startsWith("tube") || t === "mt" ? `0 0 ${w} ${t === "mt" ? 118 : 110}` : `0 12 ${w} 88`;
    return `<svg class="sketch" viewBox="${vb}" role="img" aria-label="${CAPTION[type]}">` +
      `<defs><marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">` +
      `<path d="M0,0 L10,5 L0,10 z" fill="#1f4e9c"/></marker></defs>` + DRAW[t](id, o) + "</svg>";
  }

  // map a joint description (multiaxial geometry file) to a sketch type
  function typeOfJoint(joint) {
    const j = (joint || "").toLowerCase();
    if (j.includes("tube-to-tube butt")) return "tubetube";
    if (j.includes("tube-to-flange")) return "tubeflange";
    if (j.includes("tube-to-plate") || j.includes("tube-to-tube")) return "tubeplate";
    if (j.includes("longitudinal attachment")) return "long";
    if (j.includes("butt")) return "butt";
    if (j.includes("attachment")) return "trans";
    if (/round bar|tube|flat bar/.test(j)) return "plain";
    return "";
  }

  function figure(type, opts, caption) {
    const s = svg(type, opts);
    return s ? `<figure class="sketch-fig">${s}<figcaption>${caption || CAPTION[type]}</figcaption></figure>` : "";
  }

  const api = { svg, figure, typeOfJoint, CAPTION };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.FatSketch = api;
})(typeof window !== "undefined" ? window : globalThis);
