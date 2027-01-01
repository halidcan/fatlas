"""Yield strength correction study across material groups and multiaxial data.

The correction is the framework of Yildirim et al. (2025) for additively manufactured
alloys: SWT mean stress correction, a robust reference S-N fit, and a linear yield
strength correction c_i = mu_i * (fy_i - fy_0)/fy_0 * alpha with alpha optimised on
[0, 0.2]. The functions below follow the paper's reproduction script (Main_Script.py)
line by line, so the four alloys of the paper give the same m, S50 and alpha.

Here the same procedure is applied to other groups to see whether it reduces scatter:
  * other AM alloys and pooled AM material classes (FatigueData-AM2022)
  * AM Ti-6Al-4V series (HCY-TiAM), high-entropy alloys (CMA2022)
  * welded steel joints: as-welded and HFMI (HCY-welded)
  * multiaxial: welded joints (equivalent stress from the notch stress criteria of the
    multiaxial page) and unwelded metals under tension-torsion (Chen et al. 2024)

Usage:
  python scripts/yield_correction.py --raw /path/to/raw --out docs/data/yield_correction.json
"""
from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import stats
from scipy.optimize import minimize

ROOT = Path(__file__).resolve().parents[1]


# ---------------------------------------------------------------- framework
def compute_kR_SWT(R):
    R = np.asarray(R, dtype=float)
    return np.sqrt(2 / (1 - R))


def preprocess(df, stress_filter=True):
    q_low, q_high = df["N"].quantile(0.02), df["N"].quantile(0.98)
    df = df[(df["N"] >= q_low) & (df["N"] <= q_high)]
    # S < 0.9 fy holds for plain specimens (local = nominal stress). Notch stresses of welded joints are
    # elastic and may exceed fy; those tests are screened on the nominal stress instead (mx_welded_groups).
    return df[df["S"] < 0.9 * df["fy"]] if stress_filter else df


def fit_sn_curve(S, N):
    mask = (N >= 1e2) & (N <= 1e9)
    Nx, Sx = N[mask], S[mask]
    if len(Nx) < 6:
        return None
    lN, lS = np.log10(Nx), np.log10(Sx)
    w = 1 / (1 + 0.1 * (lN - 5) ** 4)
    for _ in range(3):
        fit = np.polyfit(lS, lN, 1, w=w)
        res = lN - (fit[0] * lS + fit[1])
        w = 1 / (1 + 5 * (res / np.std(res)) ** 2)
    m = -fit[0]
    logC = lN + m * lS
    logC50 = np.mean(logC)
    s50 = (10 ** logC50 / 2e6) ** (1 / m)
    c95 = stats.norm.ppf(0.05, loc=logC50, scale=np.std(logC))
    c5 = stats.norm.ppf(0.95, loc=logC50, scale=np.std(logC))
    s95, s5 = (10 ** c95 / 2e6) ** (1 / m), (10 ** c5 / 2e6) ** (1 / m)
    return dict(m=float(m), S50=float(s50), S95=float(s95), T=float(s5 / s95), n=int(len(Nx)))


def life_weight(N):
    return np.exp(-0.5 * ((np.log10(N) - 5) / 1.5) ** 2)


def corrected(S_swt, N, ys, fy0, m, S50, alpha):
    S_fict = (N * S_swt ** m / 2e6) ** (1 / m)
    mu = np.log10(np.maximum(S_fict, 1e-10) / S50)
    ci = mu * (ys - fy0) / fy0 * alpha
    return 10 ** (np.log10(S_swt) - ci)


def optimize_alpha(S_swt, N, ys, fy0, m, S50):
    w = life_weight(N)

    def objective(a):
        a = float(np.atleast_1d(a)[0])
        Sc = np.clip(corrected(S_swt, N, ys, fy0, m, S50, a), 1e-10, np.inf)
        lN, lS = np.log10(N), np.log10(Sc)
        icpt = np.sum(w * (lN + m * lS)) / np.sum(w)
        C = 10 ** (icpt / m)
        diff = lN - np.log10(np.maximum((Sc / C) ** (-m), 1e-10))
        pen = 1e3 * np.sum((Sc > 1.5 * S_swt) | (Sc < 0.5 * S_swt))
        return np.sqrt(np.mean((diff * w) ** 2)) + 0.1 * a ** 2 + pen

    r = minimize(objective, x0=0.01, bounds=[(0, 0.2)], method="L-BFGS-B",
                 options={"ftol": 1e-6, "maxiter": 500})
    grid = np.linspace(0, 0.2, 401)
    J = np.array([objective(g) for g in grid])
    return float(r.x[0]), float(grid[np.argmin(J)]), float(objective(r.x[0])), float(J.min()), float(J[0])


def scatter(S, N, m):
    """Standard deviation of log N about a line of fixed slope m."""
    c = np.log10(N) + m * np.log10(S)
    return float(np.std(c, ddof=1))


def run_group(df, swt=True, stress_filter=True):
    """df columns: S (amplitude, MPa), R, N, fy. Returns the study record or None."""
    df = df[np.isfinite(df["S"]) & np.isfinite(df["N"]) & np.isfinite(df["fy"]) & (df["S"] > 0)].copy()
    if swt:
        df = df[df["R"] < 1]
    df = preprocess(df, stress_filter)
    if len(df) < 20 or df["fy"].max() / df["fy"].min() < 1.10:
        return None
    S, N, ys = df["S"].values, df["N"].values, df["fy"].values
    R = df["R"].values if swt else np.full(len(df), -1.0)
    fy0 = float(np.median(ys))
    ref = fit_sn_curve(S * compute_kR_SWT(R), N)
    if ref is None or not (0.5 < ref["m"] < 60):
        return None
    S_swt = S * np.minimum(compute_kR_SWT(R), 2.0)
    a, a_grid, J_script, J_grid, J0 = optimize_alpha(S_swt, N, ys, fy0, ref["m"], ref["S50"])
    Sc = np.clip(corrected(S_swt, N, ys, fy0, ref["m"], ref["S50"], a), 0.8 * S_swt, 1.2 * S_swt)
    after = fit_sn_curve(Sc, N)
    before = fit_sn_curve(S_swt, N)
    sd0, sd1 = scatter(S_swt, N, ref["m"]), scatter(Sc, N, ref["m"])
    # direct check of the premise: does fy explain what the S-N curve leaves over?
    res = np.log10(N) + ref["m"] * np.log10(S_swt)
    rho = stats.spearmanr(np.log10(ys), res)
    return dict(n=int(len(df)), fy_min=float(ys.min()), fy_max=float(ys.max()), fy0=fy0,
                n_fy=int(len(np.unique(ys))), m=ref["m"], S50=ref["S50"], alpha=a, alpha_grid=a_grid,
                J_alpha0=J0, J_script=J_script, J_grid=J_grid,
                T_before=before["T"] if before else None, T_after=after["T"] if after else None,
                sd_logN_before=sd0, sd_logN_after=sd1,
                reduction_pct=100 * (1 - sd1 / sd0) if sd0 > 0 else 0.0,
                spearman_fy_residual=float(rho.statistic), p_value=float(rho.pvalue))


# ---------------------------------------------------------------- groups
def sn_groups(sn: pd.DataFrame):
    base = sn[sn["fy_MPa"].notna() & sn["R"].notna() & sn["stress_amp_MPa"].notna()].copy()
    base = base.rename(columns={"stress_amp_MPa": "S", "fy_MPa": "fy"})
    am = base[base["dataset"] == "FatigueData-AM2022"]
    out = []
    counts = am.groupby("material").size()
    for mat in counts[counts >= 40].index:
        g = am[am["material"] == mat]
        out.append(("AM alloy", mat, "FatigueData-AM2022", g))
    for cls in ["titanium", "aluminium", "steel", "nickel"]:
        out.append(("AM material class (pooled)", f"all AM {cls}", "FatigueData-AM2022",
                    am[am["material_class"] == cls]))
    out.append(("AM alloy", "Ti-6Al-4V (series database)", "HCY-TiAM", base[base["dataset"] == "HCY-TiAM"]))
    cma = base[(base["dataset"] == "FatigueData-CMA2022") & (base["material_class"] == "high-entropy / MPEA")]
    out.append(("High-entropy alloys (pooled)", "all HEA / MPEA", "FatigueData-CMA2022", cma))
    w = base[base["dataset"] == "HCY-welded"]
    out.append(("Welded steel joints", "as-welded", "HCY-welded", w[w["condition"] == "AW"]))
    out.append(("Welded steel joints", "HFMI treated", "HCY-welded",
                w[w["condition"].isin(["HFMI", "UIT", "HiFIT S1", "HiFIT", "PIT", "UP", "HFIP"])]))
    out.append(("Welded steel joints", "TIG dressed", "HCY-welded", w[w["condition"] == "TIG"]))
    # open data sets added in December 2026
    f = base[base["dataset"] == "Kowalski2026-FSW"]
    out.append(("Friction stir welded aluminium", "all FSW butt joints (nominal base-metal fy)", "Kowalski2026-FSW", f))
    out.append(("Friction stir welded aluminium", "6xxx FSW butt joints", "Kowalski2026-FSW",
                f[f["material"].str.contains("-6")]))
    d = base[base["dataset"] == "Deng2025-welded"]
    ds = d[d["material_class"] == "steel"]
    out.append(("Welded joints, Deng et al. 2025", "steel, as-welded", "Deng2025-welded", ds[ds["condition"] == "AW"]))
    out.append(("Welded joints, Deng et al. 2025", "steel, HFMI treated", "Deng2025-welded", ds[ds["condition"] == "HFMI"]))
    for det in ["butt weld", "cruciform joint", "T-joint", "transverse attachment", "longitudinal attachment"]:
        out.append(("Welded joints, Deng et al. 2025", f"steel, as-welded {det}", "Deng2025-welded",
                    ds[(ds["condition"] == "AW") & (ds["detail"] == det)]))
    da = d[d["material_class"] == "aluminium"]
    out.append(("Welded joints, Deng et al. 2025", "aluminium, as-welded", "Deng2025-welded", da[da["condition"] == "AW"]))
    out.append(("Welded joints, Deng et al. 2025", "titanium, as-welded", "Deng2025-welded",
                d[(d["material_class"] == "titanium") & (d["condition"] == "AW")]))
    return out


# nominal yield strength of the base metals in the multiaxial welded dataset
MX_FY = {"S355": 355, "Fe E 460": 460, "StE 460": 460, "StE460": 460, "S460M": 460, "P 460": 460,
         "BS4360-50D": 355, "BS4360 43C/A": 275, "Domex 350": 350, "JIS SM400B": 245}


def mx_welded_groups():
    js = r"""
const M = require(process.argv[1] + "/docs/assets/multiaxial.js");
const fs = require("fs");
const mx = JSON.parse(fs.readFileSync(process.argv[1] + "/docs/data/mx.json"));
const geo = JSON.parse(fs.readFileSync(process.argv[1] + "/docs/data/mx_geometry.json"));
const L = mx.lookup, C = mx.cols, out = [];
for (let i = 0; i < mx.n; i++) {
  const r = {}; Object.keys(C).forEach(k => r[k] = L[k] ? L[k][C[k][i]] : C[k][i]);
  if (r.dataset !== "HCY-multiaxial-welded") continue;
  const res = M.assessRow(r, geo[r.specimen_type], "notch", {});
  const o = { material: r.material, load_case: r.load_case, N: r.N, runout: r.runout, spec: r.specimen_type,
    smax: (r.d1_nom_MPa || 0) / (1 - (isFinite(r.R1) ? r.R1 : -1)), tmax: (r.d2_nom_MPa || 0) / (1 - (isFinite(r.R2) ? r.R2 : -1)) };
  ["iiw", "asme", "findley", "ec3", "mwcm", "eesh", "cs", "vonmises", "principal"].forEach(k => o[k] = res[k] ? res[k].eq : null);
  out.push(o);
}
console.log(JSON.stringify(out));
"""
    rows = json.loads(subprocess.check_output(["node", "-e", js, str(ROOT)]))
    d = pd.DataFrame(rows)
    d = d[(d["runout"] == 0) & d["material"].isin(MX_FY)]
    d["fy"] = d["material"].map(MX_FY)
    # nominal maximum stress below yield (von Mises of the peak nominal stresses)
    d = d[np.sqrt(d["smax"] ** 2 + 3 * d["tmax"] ** 2) <= d["fy"]]
    out = []
    for crit, name in [("iiw", "IIW Gough-Pollard"), ("asme", "ASME phase-corrected von Mises"),
                       ("findley", "Findley"), ("ec3", "EN 1993-1-9"),
                       ("mwcm", "Susmel MWCM"), ("principal", "principal stress")]:
        g = pd.DataFrame({"S": d[crit] / 2, "N": d["N"], "fy": d["fy"], "R": -1.0})
        out.append(("Multiaxial welded joints (notch stress)", f"{name} equivalent stress", "HCY-multiaxial-welded", g))
    return out


def chen_features(path: Path, k=0.3):
    data = json.load(open(path))
    th = np.radians(np.arange(180))
    c2, s2, cc2 = np.cos(th) ** 2, np.sin(2 * th), np.cos(2 * th)
    rows = []
    for t in data:
        sig, tau = np.array(t["sig"]), np.array(t["tau"])
        sn = np.outer(sig, c2) + np.outer(tau, s2)
        tn = np.outer(-sig / 2, s2) + np.outer(tau, cc2)
        sna, snmax = (sn.max(0) - sn.min(0)) / 2, sn.max(0)
        tna = (tn.max(0) - tn.min(0)) / 2
        name = t["file"].rsplit(".csv", 1)[0]
        mat = name.split("-")[0] if not name.startswith("5% chrome") else "5% chrome work roll steel"
        for pre in ["2024", "2198", "6082", "7075", "LY12CZ", "SM45C", "30CrMnSiA"]:
            if name.startswith(pre):
                mat = {"2024": "2024-T3", "2198": "2198-T8", "6082": "6082-T6", "7075": "7075-T651"}.get(pre, pre)
        rows.append(dict(material=mat, fy=float(t["ss"]), uts=float(t["TS"]), N=10 ** float(t["logNf"]),
                         findley=float((tna + k * snmax).max() / (0.5 * (k + np.sqrt(1 + k * k)))),
                         swt=float(np.sqrt(np.clip(snmax * sna, 0, None)).max()),
                         vm=float(np.sqrt(((sig.max() - sig.min()) / 2) ** 2 + 3 * ((tau.max() - tau.min()) / 2) ** 2))))
    return pd.DataFrame(rows)


def chen_groups(raw: Path):
    p = raw / "multiaxial_metals" / "chen_stress.json"
    if not p.exists():
        return []
    d = chen_features(p)
    d = d[d["fy"] < d["uts"]]          # drops the work roll steel, whose listed yield exceeds its UTS
    al = d[d["material"].isin(["2024-T3", "2198-T8", "6082-T6", "7075-T651", "LY12CZ"])]
    st = d[d["material"].isin(["SM45C", "30CrMnSiA"])]
    out = []
    for crit, name in [("findley", "Findley"), ("swt", "SWT critical plane"), ("vm", "von Mises")]:
        out.append(("Multiaxial unwelded metals (tension-torsion)", f"aluminium alloys, {name}", "Chen2024-multiaxial",
                    pd.DataFrame({"S": al[crit], "N": al["N"], "fy": al["fy"], "R": -1.0})))
        out.append(("Multiaxial unwelded metals (tension-torsion)", f"steels, {name}", "Chen2024-multiaxial",
                    pd.DataFrame({"S": st[crit], "N": st["N"], "fy": st["fy"], "R": -1.0})))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", type=Path, default=None)
    ap.add_argument("--out", type=Path, default=ROOT / "docs" / "data" / "yield_correction.json")
    a = ap.parse_args()
    sn = pd.read_csv(ROOT / "data" / "processed" / "sn.csv", low_memory=False)
    groups = sn_groups(sn) + mx_welded_groups() + (chen_groups(a.raw) if a.raw else [])
    rows, payload = [], []
    for family, name, ds, g in groups:
        mxw = family.startswith("Multiaxial welded")
        r = run_group(g[["S", "R", "N", "fy"]].copy(), swt=not family.startswith("Multiaxial"), stress_filter=not mxw)
        if r is None:
            continue
        r.update(family=family, group=name, dataset=ds)
        rows.append(r)
        mxg = family.startswith("Multiaxial")
        gg = g[np.isfinite(g["S"]) & np.isfinite(g["N"]) & np.isfinite(g["fy"]) & (g["S"] > 0)]
        payload.append({"key": f"{family}|{name}", "maxSaFy": None if mxw else 0.9, "points": [
            {"Sa": float(x.S), "N": float(x.N), "R": -1.0 if mxg else float(x.R), "fy": float(x.fy), "runout": 0}
            for x in gg.itertuples() if mxg or x.R < 1]})
        print(f"{family[:34]:34s} {name[:38]:38s} n={r['n']:5d} fy {r['fy_min']:6.0f}-{r['fy_max']:6.0f} "
              f"m={r['m']:6.2f} a={r['alpha']:.4f}/{r['alpha_grid']:.4f} J {r['J_alpha0']:.4f}>{r['J_grid']:.4f} sd {r['sd_logN_before']:.3f}->{r['sd_logN_after']:.3f} "
              f"({r['reduction_pct']:5.1f} %) rho={r['spearman_fy_residual']:+.2f}")
    # Bayesian model of the framework, with the optimised correction and without it (alpha = 0)
    tmp = Path("/tmp/fatlas_yield_groups.json")
    tmp.write_text(json.dumps(payload))
    bay = json.loads(subprocess.run(["node", str(ROOT / "scripts" / "yield_bayes.js"), str(tmp)],
                                    check=True, capture_output=True, text=True).stdout)
    for r in rows:
        b = bay.get(f"{r['family']}|{r['group']}", {})
        r["bayes_corrected"], r["bayes_uncorrected"] = b.get("corrected"), b.get("uncorrected")
        c, u = r["bayes_corrected"] or {}, r["bayes_uncorrected"] or {}
        if "S2e6" in c and "S2e6" in u:
            print(f"  {r['group'][:40]:40s} Bayes S2e6 {u['S2e6']:7.1f} -> {c['S2e6']:7.1f} MPa, "
                  f"95 % band x{u['band2e6']:.2f} -> x{c['band2e6']:.2f}, coverage {c['coverage']:.2f}")
    a.out.write_text(json.dumps(rows, indent=1))


if __name__ == "__main__":
    main()
