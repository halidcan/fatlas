/* Local stress page: runs the FE models in Pyodide inside a Web Worker.
 * in:  { id, fn, input }      out: { id, state: "loading" | "solving" } then { id, state: "done", ... } or { id, state: "error", ... } */
import "./local-runtime.js?v=e24";
const CFG = globalThis.FatLocalRuntime, BASE = new URL("../", import.meta.url).href;
let ready = null;

async function start() {
  const dir = BASE + CFG.dir;
  const { loadPyodide } = await import(dir + "pyodide.mjs");
  const quiet = { messageCallback() {} };
  const py = await loadPyodide({ indexURL: dir, stdout() {}, stderr() {} });
  await py.loadPackage(CFG.packages, quiet);
  await py.loadPackage(dir + CFG.wheel, quiet);
  for (const f of CFG.python) {
    const r = await fetch(BASE + "assets/fe/" + f + new URL(import.meta.url).search);
    if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
    py.FS.writeFile(f, await r.text());
  }
  await py.runPythonAsync(CFG.wrapper);
  const run = py.globals.get("fatlas_run");
  return { run, versions: { pyodide: py.version, ...JSON.parse(run("versions", "{}")) } };
}

self.onmessage = async ({ data: { id, fn, input } }) => {
  let P;
  try {
    self.postMessage({ id, state: "loading" });
    P = await (ready ||= start());
  } catch (e) {
    ready = null;
    self.postMessage({ id, state: "error", type: "LoadError", message: String(e && e.message || e) });
    return;
  }
  self.postMessage({ id, state: "solving" });
  try {
    const r = JSON.parse(P.run(fn, JSON.stringify(input)));
    self.postMessage(r.ok ? { id, state: "done", result: r.result, versions: P.versions } : { id, state: "error", type: r.type, message: r.message });
  } catch (e) {
    ready = null;                                   // the interpreter may be broken (out of memory): load it again next time
    self.postMessage({ id, state: "error", type: /memory/i.test(String(e)) ? "MemoryError" : "RuntimeError", message: String(e && e.message || e).slice(0, 300) });
  }
};
