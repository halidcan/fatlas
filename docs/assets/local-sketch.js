/* Dimensioned sketches of the five details of the local stress page (not to scale).
 * FatLocalSketch(detail, load, gap) returns; gap = true draws the unfused root face. It gives an SVG string; each dimension is a <g class="ls-dim" data-k="field">. */
(function (root) {
  "use strict";
  const P = 'fill="#d9dde3" stroke="#3a4250" stroke-width="1.2"', W = 'fill="#7b8494" stroke="#3a4250" stroke-width="1"';
  const rect = (x, y, w, h, a = P) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${a}/>`;
  const poly = (pts, a = W) => `<polygon points="${pts.map(p => p.join(",")).join(" ")}" ${a}/>`;
  const toe = (x, y) => `<circle cx="${x}" cy="${y}" r="3" fill="#c62828"/>`;
  const line = (x1, y1, x2, y2, c = "") => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${c}/>`;
  const text = (x, y, s, anchor = "middle") => `<text x="${x}" y="${y}" text-anchor="${anchor}">${s}</text>`;
  const sub = (a, b) => `${a}<tspan dy="3" font-size="9">${b}</tspan>`;
  const group = (k, s) => `<g class="ls-dim" data-k="${k}">${s}</g>`;
  const ext = 'class="ext"';

  function hdim(k, x1, x2, y, label, yExt, at) {              // horizontal dimension with extension lines from yExt
    const e = yExt == null ? "" : line(x1, yExt, x1, y, ext) + line(x2, yExt, x2, y, ext);
    const [tx, ty, an] = at || [(x1 + x2) / 2, y - 5, "middle"];
    return group(k, e + line(x1, y, x2, y) + line(x1, y - 4, x1, y + 4) + line(x2, y - 4, x2, y + 4) + text(tx, ty, label, an));
  }
  function vdim(k, x, y1, y2, label, xExt, at) {
    const e = xExt == null ? "" : line(xExt, y1, x, y1, ext) + line(xExt, y2, x, y2, ext);
    const [tx, ty, an] = at || [x + 6, (y1 + y2) / 2 + 4, "start"];
    return group(k, e + line(x, y1, x, y2) + line(x - 4, y1, x + 4, y1) + line(x - 4, y2, x + 4, y2) + text(tx, ty, label, an));
  }
  function angle(x, y, deg) {                                 // flank angle at the left toe, inside the weld
    const r = 17, a = deg * Math.PI / 180, ex = x + r * Math.cos(a), ey = y - r * Math.sin(a);
    return group("theta", `<path d="M ${x + r} ${y} A ${r} ${r} 0 0 0 ${ex.toFixed(1)} ${ey.toFixed(1)}" fill="none"/>` +
      line(x - 9, y - 19, x + r * 0.93, y - r * 0.36, ext) + text(x - 14, y - 19, "θ"));
  }
  const arrow = (x1, y1, x2, y2) => line(x1, y1, x2, y2, 'stroke="#1f4e9c" stroke-width="1.6" marker-end="url(#ls-arr)"');
  const axial = y => arrow(28, y, 6, y) + arrow(252, y, 274, y) + text(17, y - 7, "Δσ") + text(263, y - 7, "Δσ");
  const bending = (y1, y2) => arrow(28, y1, 6, y1) + arrow(6, y2, 26, y2) + arrow(252, y1, 274, y1) + arrow(274, y2, 254, y2) + text(17, y1 - 7, "Δσ") + text(263, y1 - 7, "Δσ");

  const slit = (x1, y1, x2, y2, holes) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" style="stroke:#12161c;stroke-width:1.8"/>` +
    holes.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.8" fill="#fff" stroke="#c62828" stroke-width="1.6"/>`).join("");
  function fillet(two, load, root) {                         // root: "under" the attachment, "across" the loaded plate or none
    const y1 = 88, y2 = 114, up = 34, L = 24, a = 126, b = 154;
    const w = (y, s) => poly([[a - L, y], [a, y], [a, y - s * L]]) + poly([[b, y - s * L], [b, y], [b + L, y]]) + toe(a - L, y) + toe(b + L, y);
    const c = 3, gap = root === "under" ? slit(a, y1, b, y1, [[a + c, y1], [b - c, y1]]) + (two ? slit(a, y2, b, y2, [[a + c, y2], [b - c, y2]]) : "") + group("gap", text((a + b) / 2, y1 - 8, "2a"))
      : root === "across" ? [a, b].map(x => slit(x, y1, x, y2, [[x, y1 + c], [x, y2 - c]])).join("") + group("gap", text((a + b) / 2, (y1 + y2) / 2 + 4, "2a")) : "";
    return rect(28, y1, 224, y2 - y1) + rect(a, up, b - a, y1 - up) + (two ? rect(a, y2, b - a, y1 - up) : "") + w(y1, 1) + (two ? w(y2, -1) : "") + gap +
      vdim("t", 52, y1, y2, "t") + hdim("s", a, b, 24, "s", up) + vdim("H", 204, up, y1, "H", b) +
      hdim("lh", b, b + L, y1 + 11, sub("l", "h"), y1, [b + L + 7, y1 + 14, "start"]) + angle(a - L, y1, 45) +
      (load === "bending" ? bending(y1 + 4, y2 - 4) : axial((y1 + y2) / 2));
  }
  const DRAW = {
    trans: (load, gap) => ["0 8 280 164", fillet(true, "axial", gap && "under")],
    cross: () => ["0 8 280 164", fillet(true, "axial", "across")],
    tjoint: (load, gap) => ["0 8 280 118", fillet(false, load, gap && "under")],
    butt(load, gap) {
      const y1 = 74, y2 = 108, a = 92, b = 188, h = 18, f = 31;
      const cap = (y, s) => poly([[a, y], [a + f, y - s * h], [b - f, y - s * h], [b, y]]) + toe(a, y) + toe(b, y);
      return ["0 18 280 116", rect(28, y1, 224, y2 - y1) + cap(y1, 1) + cap(y2, -1) +
        `<path d="M ${a} ${y1} L 136 ${(y1 + y2) / 2} L ${a} ${y2} M ${b} ${y1} L 144 ${(y1 + y2) / 2} L ${b} ${y2}" fill="none" stroke="#3a4250" stroke-width=".8" stroke-dasharray="3 3"/>` +
        (gap ? slit(140, 83, 140, 99, [[140, 85], [140, 97]]) + group("gap", text(146, 95, "2a", "start")) : "") +
        vdim("t", 52, y1, y2, "t") + hdim("s", a, b, 38, "s", y1) + vdim("h", 208, y1 - h, y1, "h", b - f) + angle(a, y1, 30) + axial((y1 + y2) / 2)];
    },
    long() {
      const y1 = 72, y2 = 90, a = 84, b = 196, L = 18, up = 34;
      const w = (y, s) => poly([[a - L, y], [a, y], [a, y - s * L]]) + poly([[b, y - s * L], [b, y], [b + L, y]]) + toe(a - L, y) + toe(b + L, y);
      const side = rect(28, y1, 224, y2 - y1) + rect(a, up, b - a, y1 - up) + rect(a, y2, b - a, y1 - up) + w(y1, 1) + w(y2, -1) +
        vdim("t", 48, y1, y2, "t") + hdim("La", a, b, 24, sub("L", "a"), up) + vdim("H", 226, up, y1, "H", b) +
        hdim("lh", b, b + L, y1 + 9, sub("l", "h"), y1, [b + L + 6, y1 + 12, "start"]) + angle(a - L, y1, 45) + axial((y1 + y2) / 2);
      const p1 = 156, p2 = 228, m = (p1 + p2) / 2;
      const plan = rect(28, p1, 224, p2 - p1) + `<rect x="${a - L}" y="${m - 7 - L}" width="${b - a + 2 * L}" height="${14 + 2 * L}" rx="${L}" ${W}/>` + rect(a, m - 7, b - a, 14) +
        toe(a - L, m) + toe(b + L, m) + vdim("W", 236, p1, p2, "W", null, [230, p1 + 14, "end"]) + vdim("s", 140, m - 7, m + 7, "s");
      return ["0 8 280 242", side + plan + text(28, 142, "Side view", "start") + text(28, 243, "Plan view", "start")];
    },
  };
  const NAME = { trans: "Transverse attachment on both sides", cross: "Cruciform joint with load-carrying welds", tjoint: "T-joint, attachment on one side", butt: "Butt joint, weld cap on both sides", long: "Longitudinal attachment on both sides" };

  function sketch(detail, load, gap) {
    const [vb, s] = DRAW[detail](load, gap);
    return `<svg class="ls-sketch" viewBox="${vb}" role="img" aria-label="${NAME[detail]}, with its dimensions${gap ? " and an unfused root face" : ""}"><defs>` +
      `<marker id="ls-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#1f4e9c"/></marker></defs>${s}</svg>`;
  }
  if (typeof module !== "undefined" && module.exports) module.exports = sketch;
  root.FatLocalSketch = sketch;
})(typeof window !== "undefined" ? window : globalThis);
