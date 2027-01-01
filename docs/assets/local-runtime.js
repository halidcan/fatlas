/* Local stress page: the pinned Python runtime and how the FE functions are called.
 * Used by the Web Worker (local-worker.js) and by tests/local-fe.test.js. */
(function (root) {
  "use strict";
  const CFG = {
    dir: "vendor/pyodide-314.0.8/",
    packages: ["numpy", "scipy"],
    wheel: "scikit_fem-12.0.2-py3-none-any.whl",
    python: ["weldfe.py", "weldroot.py", "meshview.py", "weldfe3d.py"],
    wrapper: `
import importlib, json, logging, platform
logging.getLogger('skfem').setLevel(logging.ERROR)

def fatlas_run(fn, text):
    if fn == 'versions':
        import numpy, scipy
        from importlib.metadata import version
        return json.dumps(dict(python=platform.python_version(), numpy=numpy.__version__, scipy=scipy.__version__, scikit_fem=version('scikit-fem')))
    module, name = fn.split('.')
    try:
        return json.dumps(dict(ok=True, result=getattr(importlib.import_module(module), name)(json.loads(text))))
    except Exception as e:
        return json.dumps(dict(ok=False, type=type(e).__name__, message=str(e)))
`,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = CFG;
  root.FatLocalRuntime = CFG;
})(globalThis);
