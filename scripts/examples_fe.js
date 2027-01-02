// Stress factors of the guided examples (docs/examples.html), from the FE models of the local stress page: docs/data/examples.json
//     node scripts/examples_fe.js          (about one minute, because of the 3D model)
const fs = require("fs"), path = require("path"), { pathToFileURL } = require("url");
const DOCS = path.join(__dirname, "../docs"), CFG = require("../docs/assets/local-runtime.js"), L = require("../docs/assets/local.js");

const G = k => ({ ...L.DETAILS[k].defaults });
const CASES = {
  attachment: [["trans", G("trans")]],
  cruciform: [6, 8.49, 10, 12, 14, 16, 18, 20, 22, 24].map(lh => ["cross", { ...G("cross"), lh }]),
  penetration: [12, 11, 10, 9, 8, 7, 6, 5].map(gap => ["cross", { ...G("cross"), gap }]),
  longitudinal: [["long", G("long")]],
};
(async () => {
  const dir = path.join(DOCS, CFG.dir), { loadPyodide } = await import(pathToFileURL(path.join(dir, "pyodide.mjs")));
  const py = await loadPyodide({ indexURL: dir + path.sep, stdout() {}, stderr() {} }), quiet = { messageCallback() {} };
  await py.loadPackage(CFG.packages, quiet); await py.loadPackage(path.join(dir, CFG.wheel), quiet);
  for (const f of CFG.python) py.FS.writeFile(f, fs.readFileSync(path.join(DOCS, "assets/fe", f)));
  await py.runPythonAsync(CFG.wrapper);
  const run = py.globals.get("fatlas_run"), r4 = v => +v.toPrecision(5), out = {};
  for (const [name, list] of Object.entries(CASES)) out[name] = list.map(([detail, geo]) => {
    const q = L.feInput(detail, "axial", geo), r = JSON.parse(run(q.fn, JSON.stringify(q.input)));
    if (!r.ok) throw new Error(`${name}: ${r.message}`);
    return { detail, geo, Khs: r4(r.result.Khs), Kn: r4(r.result.Kn), Kroot: r.result.root ? r4(r.result.root.Kn) : null };
  });
  fs.writeFileSync(path.join(DOCS, "data/examples.json"), JSON.stringify(out));
  console.log("examples.json:", Object.entries(out).map(([k, v]) => `${k} ${v.length}`).join(", "));
})().catch(e => { console.error(e); process.exit(1); });
