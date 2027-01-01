# python tests/am_reference.py Main_Script.py AMAll.xlsx  -> /tmp/amref/ref.json
# Runs the original reproduction-script functions (no TensorFlow needed) to produce
# reference numbers for tests/am_framework.check.js.
import ast, json, sys, numpy as np, pandas as pd
from scipy import stats
from scipy.optimize import minimize
import time
src = open(sys.argv[1]).read()
tree = ast.parse(src)
keep = {"compute_kR_SWT","preprocess_data","fit_sn_curve","life_dependent_weight","optimize_alpha"}
code = "\n".join(ast.get_source_segment(src, n) for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in keep)
ns = {"np": np, "stats": stats, "minimize": minimize, "time": time, "print": lambda *a, **k: None}
exec(code, ns)
df = pd.read_excel(sys.argv[2])
out = {}
for mat in ["Ti-6Al-4V","AlSi10Mg","316L","IN718"]:
    g = df[(df['name of the material']==mat) & df['life'].notnull() & df['stress amplitude'].notnull() & df['load ratio'].notnull() & df['yield strength'].notnull()].copy()
    raw = g[['life','stress amplitude','load ratio','yield strength','runout']].to_dict('list')
    g = ns['preprocess_data'](g)
    ref_yield = np.median(g['yield strength'])
    S=g['stress amplitude'].values; R=g['load ratio'].values; N=g['life'].values; ys=g['yield strength'].values
    Sswt0 = S*ns['compute_kR_SWT'](R)
    m, S_mA, s95, T, *_ , npts = ns['fit_sn_curve'](Sswt0, N)
    Sswt = S*np.minimum(ns['compute_kR_SWT'](R), 2.0)
    a, J = ns['optimize_alpha'](Sswt, N, ys, ref_yield, m, S_mA)
    out[mat] = dict(n=len(g), fy0=ref_yield, m=m, S_mA=S_mA, S95=s95, T=T, alpha=float(a), J=float(J), raw=raw)
    print(mat, len(g), round(ref_yield,1), round(m,3), round(S_mA,2), round(s95,2), round(float(a),5), round(float(J),4))
json.dump(out, open('/tmp/amref/ref.json','w'))
