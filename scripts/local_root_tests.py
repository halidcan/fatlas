"""Weld root failures shown on the local stress page: docs/data/local_root_tests.json.

Root failures of load-carrying cruciform joints need more information than toe failures, because publications give the stress
in the plate or in the weld throat and the root notch depends on weld size and penetration. Only publications for which the
stress definition and the weld size are known are used. They are listed in data/external/weld_root/weld_root_series.csv.
The notch stress at the root is calculated with the FE model of the page (docs/assets/fe/weldroot.py) for the weld of the tests:

    notch stress range = Kn,root · 2 a_eff / t · stress range in the weld throat

    python scripts/local_root_tests.py        # needs scikit-fem
"""
from __future__ import annotations

import json
import logging
import math
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "docs/assets/fe"))
P, OUT, SERIES = Path("data/processed"), Path("docs/data"), Path("data/external/weld_root/weld_root_series.csv")


def factors(r):
    """Kn,root (notch stress / plate stress) and the effective throat of a series."""
    import weldroot
    th = math.radians(r.theta_deg)
    lh, gap = r.a_mm / math.sin(th), r.t_mm - 2 * r.pw_mm
    a_eff = r.a_mm + r.pw_mm * math.cos(th)                      # shortest distance from the root to the weld face
    gap = max(gap, 5.0)                                          # shortest root face of the model
    o = weldroot.assess(dict(joint="fillet", sides=2, load="axial", t=r.t_mm, s=r.t_mm, H=50, lh=lh, theta=r.theta_deg, kind="across", gap=gap))
    return pd.Series({"a_eff": a_eff, "K": o["root"]["Kn"], "Kw": o["root"]["Kn"] * 2 * a_eff / r.t_mm})


def export():
    logging.getLogger("skfem").setLevel(logging.ERROR)
    s = pd.read_csv(SERIES)
    s = pd.concat([s, s.apply(factors, axis=1)], axis=1)
    d = pd.read_csv(P / "sn.csv", low_memory=False)
    d = d[d.source_id.isin(s.source_id) & d.failure_location.eq("weld root") & d.detail.eq("cruciform joint") & ~(d.temp_C <= 0) & (d.N >= 1e4)]
    src = pd.read_csv(P / "sources.csv", low_memory=False).set_index("source_id")
    used = list(dict.fromkeys(s.source_id))
    rows = []
    for r in d.itertuples():
        q = s[s.source_id == r.source_id]
        if q.N.notna().any():
            q = q[(q.N == r.N) & (q.S_MPa == r.stress_range_MPa)]
        else:
            q = q[q.fy_MPa == r.fy_MPa]
        if q.empty:
            continue
        a, Kw = q.a_eff.mean(), q.Kw.mean()
        weld = q.S_weld_MPa.iloc[0] if q.stress.iloc[0] == "weld" else r.stress_range_MPa
        rows.append([round(weld * Kw, 1), r.N, int(bool(r.runout)), r.thickness_mm, None if pd.isna(r.R) else r.R, None if pd.isna(r.fy_MPa) else r.fy_MPa,
                     used.index(r.source_id), r.material, round(weld, 1), round(a, 2), round(Kw, 2)])
    out = {"sources": [[str(src.citation[i]), str(src.doi[i])] for i in used],
           "cols": ["S_notch", "N", "runout", "t", "R", "fy", "source", "material", "S_weld", "a_eff", "K_weld"], "tests": rows}
    (OUT / "local_root_tests.json").write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    print("local_root_tests.json:", len(rows), "tests,", len(used), "publications")
    return s


if __name__ == "__main__":
    print(export()[["series", "t_mm", "a_eff", "K", "Kw"]].round(2).to_string())
