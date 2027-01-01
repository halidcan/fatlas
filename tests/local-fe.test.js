// Runs the FE models of the local stress page in Pyodide, from the files the site serves, and compares
// Khs and Kn with tests/local_reference_cases.json. Optional argument: 2d or 3d.
const fs = require("fs"), path = require("path"), { pathToFileURL } = require("url");
const DOCS = path.join(__dirname, "../docs"), CFG = require("../docs/assets/local-runtime.js");
const only = process.argv[2];

(async () => {
  const dir = path.join(DOCS, CFG.dir);
  const { loadPyodide } = await import(pathToFileURL(path.join(dir, "pyodide.mjs")));
  const t0 = Date.now();
  const py = await loadPyodide({ indexURL: dir + path.sep, stdout() {}, stderr() {} });
  await py.loadPackage(CFG.packages, { messageCallback() {} });
  await py.loadPackage(path.join(dir, CFG.wheel), { messageCallback() {} });
  for (const f of CFG.python) py.FS.writeFile(f, fs.readFileSync(path.join(DOCS, "assets/fe", f)));
  await py.runPythonAsync(CFG.wrapper);
  const run = py.globals.get("fatlas_run");
  console.log(`Pyodide ${py.version} loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s; ${run("versions", "{}")}`);

  let failed = 0, n = 0;
  for (const c of JSON.parse(fs.readFileSync(path.join(__dirname, "local_reference_cases.json")))) {
    if (only && (c.module.includes("3d") ? "3d" : "2d") !== only) continue;
    const t = Date.now(), r = JSON.parse(run(c.module, JSON.stringify(c.input))); n++;
    const ok = r.ok && ["Khs", "Kn"].every(k => Math.abs(r.result[k] / c[k] - 1) <= c.tolerance) &&
      (c.Kroot == null || Math.abs(r.result.root.Kn / c.Kroot - 1) <= c.tolerance) && (r.result.tri || r.result.surface.tri.length > 0);
    if (!ok) failed++;
    const v = r.result || {};
    console.log(`${ok ? "ok  " : "FAIL"} ${c.name}: Khs ${v.Khs?.toFixed(4)} (${c.Khs}), Kn ${v.Kn?.toFixed(4)} (${c.Kn}), ${c.Kroot ? `root ${v.root?.Kn.toFixed(4)} (${c.Kroot}), ` : ""}tolerance ${100 * c.tolerance} %, ${((Date.now() - t) / 1000).toFixed(1)} s${r.ok ? "" : " " + r.type + ": " + r.message}`);
  }
  // errors of the FE code come back as readable text
  const bad = JSON.parse(run("weldfe.assess", JSON.stringify({ joint: "fillet", t: 12, s: 12, H: 50, lh: 0.2, theta: 45, sides: 2, load: "axial" })));
  if (bad.ok || bad.type !== "ValueError") { console.error("FAIL error handling", bad); failed++; }
  if (failed || !n) process.exit(1);
  console.log("local stress FE models OK");
})().catch(e => { console.error(e); process.exit(1); });
