"""Machine learning layer of FATLAS (S-N data).

Builds three products from data/processed/sn.csv and writes them to docs/data/ for the Machine learning page:

  ml_model.json   gradient-boosted quantile models (5 %, 50 %, 95 %) of the fatigue strength at 2e6 cycles given
                  the attributes of the test, exported as plain decision trees so that the page evaluates them in
                  JavaScript; also the S-N slopes, the validation results (whole publications held out) and
                  check vectors.

Model. Each failure (1e4 <= N <= 2e7) is converted to an equivalent stress range at 2e6 cycles with the slope m of
its group, log S2e6 = log S + (log N - log 2e6) / m: m = 3 for welded joints, 5 for HFMI-treated and peened welds
(as in the IIW recommendations), and for non-welded material the within-series slope pooled over the material class
and process route. The trees learn log S2e6 from the attributes; a curve follows as N = 2e6 (S2e6 / S)^m.
  ml_series.json  one row per S-N series with its attributes and a fitted curve, for the similarity search.
  ml_flags.json   points that disagree with their own series, series that disagree with the model, and pairs of
                  publications that share many identical points (possible reprints).

Usage: python3 scripts/train_ml.py            (needs scikit-learn >= 1.4)
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.model_selection import GroupKFold

ROOT = Path(__file__).resolve().parent.parent
P = ROOT / "data" / "processed"
OUT = ROOT / "docs" / "data"
QUANTILES = (0.05, 0.5, 0.95)
SEED = 11

# ------------------------------------------------------------------ feature encoding
CLASSES = ["steel", "aluminium", "titanium", "nickel", "magnesium", "high-entropy / MPEA", "copper", "cobalt",
           "cast iron", "other"]
ROUTES = ["welded", "AM powder bed", "AM directed energy", "AM other", "conventional", "mooring chain"]
WELD = ["as-welded", "HFMI", "TIG dressed", "ground", "peened", "PWHT", "other treatment", "not welded"]
DETAILS = ["butt weld", "cruciform joint", "T-joint", "longitudinal attachment", "transverse attachment",
           "lap joint", "fillet weld", "tubular joint", "spot weld", "other weld", "not welded"]
FLAGS = ["heat treated", "HIP", "machined or polished", "as-built surface", "shot peened", "corrosive environment"]
NUMS = ["R", "fy_MPa", "uts_MPa", "thickness_mm", "kt", "temp_C"]
LOG2E6 = np.log10(2e6)


def route(p: str) -> str:
    p = str(p)
    if p == "welded":
        return "welded"
    if p == "mooring chain":
        return "mooring chain"
    if p.startswith("AM") or p.startswith("LPBF"):
        if "PBF" in p:
            return "AM powder bed"
        if "DED" in p:
            return "AM directed energy"
        return "AM other"
    return "conventional"


HFMI = re.compile(r"HFMI|UIT|UP\b|HiFIT|PIT|hammer peen|needle", re.I)


def weld_condition(row) -> str:
    if row["process"] != "welded":
        return "not welded"
    c = str(row["condition"])
    if c == "AW":
        return "as-welded"
    if HFMI.search(c):
        return "HFMI"
    if c.startswith("TIG"):
        return "TIG dressed"
    if re.search(r"grind|ground", c, re.I):
        return "ground"
    if re.search(r"peen", c, re.I):
        return "peened"
    if "PWHT" in c or "stress reliev" in c.lower():
        return "PWHT"
    return "other treatment"


def detail(row) -> str:
    if row["process"] != "welded":
        return "not welded"
    d = str(row["detail"])
    return d if d in DETAILS else "other weld"


AIR = re.compile(r"^(lab(oratory)?\s*)?(air|ambient|ambient air|laboratory|room)", re.I)


def flags(row) -> list[int]:
    c = str(row["condition"]).lower()
    env = row["environment"]
    corrosive = isinstance(env, str) and env.strip() != "" and not AIR.match(env.strip()) and \
        bool(re.search(r"water|salt|nacl|sea|corros|solution|hydrogen|h2|vacuum", env, re.I))
    return [int(bool(re.search(r"(^|; )ht\b|heat treat|aged|anneal|solution", c))), int("hip" in c),
            int(bool(re.search(r"machine|polish|grind|edm", c))), int("as-built" in c),
            int("shot peen" in c), int(corrosive)]


def encode(df: pd.DataFrame) -> tuple[np.ndarray, list[str]]:
    """Feature matrix in the order used by the exported model (numbers, then one-hot groups)."""
    X = pd.DataFrame(index=df.index)
    for c in NUMS:
        X[c] = pd.to_numeric(df[c], errors="coerce")
    X["kt"] = X["kt"].where(X["kt"] >= 1)
    rt = df["process"].map(route)
    wc = df.apply(weld_condition, axis=1)
    dt = df.apply(detail, axis=1)
    for v in CLASSES:
        X["class=" + v] = (df["material_class"] == v).astype(float)
    for v in ROUTES:
        X["route=" + v] = (rt == v).astype(float)
    for v in WELD:
        X["weld=" + v] = (wc == v).astype(float)
    for v in DETAILS:
        X["detail=" + v] = (dt == v).astype(float)
    F = np.array([flags(r) for _, r in df[["condition", "environment"]].iterrows()], dtype=float)
    for i, v in enumerate(FLAGS):
        X["flag=" + v] = F[:, i]
    return X.to_numpy(dtype=float), list(X.columns)


def model(q: float) -> HistGradientBoostingRegressor:
    return HistGradientBoostingRegressor(loss="quantile", quantile=q, max_iter=400, learning_rate=0.06,
                                         max_leaf_nodes=31, min_samples_leaf=40, l2_regularization=1.0,
                                         random_state=SEED)


def export_trees(est: HistGradientBoostingRegressor) -> dict:
    """Plain arrays per tree: feature, threshold, missing-left, left, right, leaf value (-1 feature = leaf)."""
    trees = []
    for it in est._predictors:
        nd = it[0].nodes
        trees.append({
            "f": [int(f) if not leaf else -1 for f, leaf in zip(nd["feature_idx"], nd["is_leaf"])],
            "t": [float(t) if np.isfinite(t) else (1e300 if t > 0 else -1e300) for t in nd["num_threshold"]],
            "m": [int(x) for x in nd["missing_go_to_left"]],
            "l": [int(x) for x in nd["left"]],
            "r": [int(x) for x in nd["right"]],
            "v": [round(float(v), 6) for v in nd["value"]],
        })
    return {"base": float(np.ravel(est._baseline_prediction)[0]), "trees": trees}


# ------------------------------------------------------------------ data
sn = pd.read_csv(P / "sn.csv", low_memory=False)
sn = sn[(sn["stress_range_MPa"] > 0) & (sn["N"] > 0)].copy()
fail = sn[(sn["runout"] != 1) & (sn["N"] >= 1e4) & (sn["N"] <= 2e7)].copy()
fail["route"] = fail["process"].map(route)
fail["weld"] = fail.apply(weld_condition, axis=1)
fail["logS"] = np.log10(fail["stress_range_MPa"].to_numpy(float))
fail["logN"] = np.log10(fail["N"].to_numpy(float))


def pooled_slope(g: pd.DataFrame) -> tuple[float, int]:
    """Within-series slope m (log N = c - m log S), pooled over the series of a group."""
    sxx = sxy = 0.0
    n = 0
    for _, h in g.groupby("series_id"):
        if len(h) < 4 or np.ptp(h["logS"]) < 0.05:
            continue
        dx = h["logS"] - h["logS"].mean(); dy = h["logN"] - h["logN"].mean()
        sxx += float((dx * dx).sum()); sxy += float((dx * dy).sum()); n += len(h)
    return (float(np.clip(-sxy / sxx, 3, 20)) if sxx > 0 and n >= 30 else np.nan), n


SLOPES = {"welded": 3.0, "welded|HFMI": 5.0, "welded|peened": 5.0}
for (c, r), g in fail[fail["route"] != "welded"].groupby(["material_class", "route"]):
    m, n = pooled_slope(g)
    if np.isfinite(m):
        SLOPES[f"{r}|{c}"] = round(m, 2)
for r, g in fail[fail["route"] != "welded"].groupby("route"):
    m, n = pooled_slope(g)
    SLOPES[r] = round(m, 2) if np.isfinite(m) else 5.0
SLOPES["default"] = 5.0
print("slopes:", SLOPES)


def slope_for(rt: str, wc: str, cls: str) -> float:
    if rt == "welded":
        return SLOPES.get(f"welded|{wc}", SLOPES["welded"])
    return SLOPES.get(f"{rt}|{cls}", SLOPES.get(rt, SLOPES["default"]))


fail["m"] = [slope_for(r, w, c) for r, w, c in zip(fail["route"], fail["weld"], fail["material_class"])]
X, FEATURES = encode(fail)
y = (fail["logS"] + (fail["logN"] - LOG2E6) / fail["m"]).to_numpy(float)      # log10 S at 2e6 cycles
groups = fail["source_id"].to_numpy()
# each publication counts about equally: weight 1/sqrt(points of the publication)
w = 1.0 / np.sqrt(fail.groupby("source_id")["N"].transform("size").to_numpy(float))
w *= len(w) / w.sum()


def series_baseline(train: pd.DataFrame, test: pd.DataFrame, ytr: np.ndarray) -> np.ndarray:
    """Reference: mean strength at 2e6 per material class x route x weld condition, from the training folds."""
    key = lambda d: d["material_class"].astype(str) + "|" + d["route"] + "|" + d["weld"]
    means = pd.Series(ytr).groupby(key(train).to_numpy()).mean()
    return key(test).map(means).fillna(float(np.mean(ytr))).to_numpy(float)


# ------------------------------------------------------------------ validation: whole publications held out
print(f"training rows (failures): {len(y)}, features: {len(FEATURES)}, publications: {len(set(groups))}")
oof = np.full((len(y), 3), np.nan)
base = np.full(len(y), np.nan)
for k, (tr, te) in enumerate(GroupKFold(n_splits=5).split(X, y, groups)):
    for j, q in enumerate(QUANTILES):
        m = model(q).fit(X[tr], y[tr], sample_weight=w[tr])
        oof[te, j] = m.predict(X[te])
    base[te] = series_baseline(fail.iloc[tr], fail.iloc[te], y[tr])
    print(f"  fold {k + 1}/5 done")
oof.sort(axis=1)                                     # quantile crossing guard
raw_cov = float(np.mean((y >= oof[:, 0]) & (y <= oof[:, 2])))
# Calibration: quantiles fitted on points under-cover new publications (scatter between laboratories),
# so both half-widths are scaled by one factor that gives 90 % coverage on held-out publications.
lo_w, hi_w = oof[:, 1] - oof[:, 0], oof[:, 2] - oof[:, 1]
cands = np.arange(1.0, 3.01, 0.01)
covs = [np.mean((y >= oof[:, 1] - c * lo_w) & (y <= oof[:, 1] + c * hi_w)) for c in cands]
SCALE = float(cands[int(np.argmax(np.array(covs) >= 0.90))])
oof[:, 0], oof[:, 2] = oof[:, 1] - SCALE * lo_w, oof[:, 1] + SCALE * hi_w
print(f"interval scale {SCALE:.2f} (raw 90 % coverage {raw_cov:.2f})")


M_ALL = fail["m"].to_numpy(float)


def metrics(mask) -> dict:
    e = (y[mask] - oof[mask, 1]) * M_ALL[mask]           # error in log10 N at the test stress
    b = (y[mask] - base[mask]) * M_ALL[mask]
    cov = np.mean((y[mask] >= oof[mask, 0]) & (y[mask] <= oof[mask, 2]))
    return {"n": int(mask.sum()), "rmse": round(float(np.sqrt(np.mean(e ** 2))), 3),
            "mae": round(float(np.median(np.abs(e))), 3), "rmse_baseline": round(float(np.sqrt(np.mean(b ** 2))), 3),
            "coverage90": round(float(cov), 3), "rmse_logS": round(float(np.sqrt(np.mean((y[mask] - oof[mask, 1]) ** 2))), 3),
            "band90_factor": round(float(10 ** np.median(oof[mask, 2] - oof[mask, 0])), 2)}


wc_all = fail["weld"].to_numpy()
rt_all = fail["route"].to_numpy()
cls = fail["material_class"].to_numpy()
subsets = {
    "All S-N failures": np.ones(len(y), bool),
    "Welded steel, as-welded": (cls == "steel") & (wc_all == "as-welded"),
    "Welded steel, HFMI": (cls == "steel") & (wc_all == "HFMI"),
    "Welded steel, TIG dressed": (cls == "steel") & (wc_all == "TIG dressed"),
    "Welded aluminium": (cls == "aluminium") & (rt_all == "welded"),
    "AM titanium": (cls == "titanium") & np.char.startswith(rt_all.astype(str), "AM"),
    "AM steel": (cls == "steel") & np.char.startswith(rt_all.astype(str), "AM"),
    "AM nickel": (cls == "nickel") & np.char.startswith(rt_all.astype(str), "AM"),
    "AM aluminium": (cls == "aluminium") & np.char.startswith(rt_all.astype(str), "AM"),
}
validation = {k: metrics(m) for k, m in subsets.items() if m.sum() >= 50}
for k, v in validation.items():
    print(f"  {k:28s} n={v['n']:6d} rmse={v['rmse']:.3f} (baseline {v['rmse_baseline']:.3f}) cov90={v['coverage90']:.2f}")

# ------------------------------------------------------------------ final models on all data
final = [model(q).fit(X, y, sample_weight=w) for q in QUANTILES]
rng = np.random.default_rng(SEED)
chk = np.concatenate([rng.choice(len(y), 60, replace=False),
                      rng.choice(np.where(fail['process'].to_numpy() == 'welded')[0], 60, replace=False)])
RAW = ["stress_range_MPa", "R", "fy_MPa", "uts_MPa", "thickness_mm", "kt", "temp_C", "material_class", "process",
       "condition", "detail", "environment"]
check = {"raw": [{c: (None if pd.isna(fail.iloc[i][c]) else (float(fail.iloc[i][c]) if c in NUMS + RAW[:7] else str(fail.iloc[i][c])))
                  for c in RAW} for i in chk],
         "x": [[None if np.isnan(v) else float(v) for v in X[i]] for i in chk],
         "y": [[round(float(m.predict(X[i:i + 1])[0]), 6) for m in final] for i in chk]}
imp_rows = []
for j, f in enumerate(FEATURES):          # gain-based importance summed over the median model
    g = sum(float(np.sum(t[0].nodes["gain"][(t[0].nodes["feature_idx"] == j) & (t[0].nodes["is_leaf"] == 0)]))
            for t in final[1]._predictors)
    imp_rows.append((f, g))
tot = sum(g for _, g in imp_rows) or 1
importance = sorted([(f, round(g / tot, 4)) for f, g in imp_rows], key=lambda x: -x[1])

ranges = {c: [round(float(np.nanpercentile(X[:, j], 1)), 4), round(float(np.nanpercentile(X[:, j], 99)), 4)]
          for j, c in enumerate(FEATURES[:len(NUMS)])}
OUT.mkdir(parents=True, exist_ok=True)
(OUT / "ml_model.json").write_text(json.dumps({
    "features": FEATURES, "numeric": NUMS, "groups": {"class": CLASSES, "route": ROUTES, "weld": WELD,
                                                      "detail": DETAILS, "flag": FLAGS},
    "slopes": SLOPES, "target": "log10 stress range at 2e6 cycles", "quantiles": list(QUANTILES), "models": [export_trees(m) for m in final],
    "validation": validation, "interval_scale": SCALE, "raw_coverage90": round(raw_cov, 3), "importance": importance[:15], "ranges": ranges, "check": check,
    "trained_on": {"rows": int(len(y)), "publications": int(len(set(groups)))},
}, separators=(",", ":"), allow_nan=False))

# ------------------------------------------------------------------ series table for the similarity search
sn["route"] = sn["process"].map(route)
sn["weld"] = sn.apply(weld_condition, axis=1)
sn["det"] = sn.apply(detail, axis=1)
src = pd.read_csv(P / "sources.csv").set_index("source_id")
rows = []
for sid, g in sn.groupby("series_id", sort=False):
    f = g[g["runout"] != 1]
    lx, ly = np.log10(f["stress_range_MPa"].to_numpy(float)), np.log10(f["N"].to_numpy(float))
    s2e6 = m_fit = None
    if len(f) >= 3:
        if g["process"].iloc[0] == "welded":
            m_fit = 3.0
        elif len(f) >= 5 and np.ptp(lx) > 0.08:
            b = np.polyfit(lx, ly, 1)[0]
            m_fit = float(-b) if -b > 1 else None
        if m_fit:
            a = np.mean(ly + m_fit * lx)               # log N = a - m log S
            s2e6 = 10 ** ((a - np.log10(2e6)) / m_fit)
    r0 = g.iloc[0]
    num = lambda c: (None if g[c].isna().all() else round(float(g[c].median()), 3))
    rows.append([sid, r0["source_id"], r0["dataset"], str(src["citation"].get(r0["source_id"], r0["source_id"])),
                 str(r0["material"]), r0["material_class"], r0["route"], r0["weld"], r0["det"], num("R"), num("fy_MPa"),
                 num("thickness_mm"), num("kt"), int(len(g)), int(len(f)),
                 None if s2e6 is None else round(float(s2e6), 1), None if m_fit is None else round(m_fit, 2),
                 str(r0["condition"])])
cols = ["series", "source_id", "dataset", "citation", "material", "class", "route", "weld", "detail", "R", "fy", "t",
        "kt", "n", "nf", "s2e6", "m", "condition"]
(OUT / "ml_series.json").write_text(json.dumps({"cols": cols, "rows": rows}, separators=(",", ":"), ensure_ascii=False))

# ------------------------------------------------------------------ flags
fail["oof_lo"], fail["oof_med"], fail["oof_hi"] = oof[:, 0], oof[:, 1], oof[:, 2]
point_flags = []
for sid, g in fail.groupby("series_id", sort=False):
    if len(g) < 6:
        continue
    lx, ly = g["logS"].to_numpy(), g["logN"].to_numpy()
    if np.ptp(lx) > 0.05:
        b, a = np.polyfit(lx, ly, 1)
        res = ly - (a + b * lx)
    else:
        res = ly - np.median(ly)
    med = np.median(res)
    mad = max(1.4826 * np.median(np.abs(res - med)), 0.08)
    z = (res - med) / mad
    for i in np.where(np.abs(z) > 4)[0]:
        r = g.iloc[i]
        point_flags.append([r["record_id"], sid, r["source_id"], str(r["material"]), float(r["stress_range_MPa"]),
                            float(r["N"]), round(float(z[i]), 1)])
point_flags.sort(key=lambda x: -abs(x[6]))

series_flags = []
for sid, g in fail.groupby("series_id", sort=False):
    if len(g) < 5:
        continue
    yy = g["logS"] + (g["logN"] - LOG2E6) / g["m"]
    d = float(np.median(yy - g["oof_med"]))              # log10 of strength ratio to the model
    out = float(np.mean((yy < g["oof_lo"]) | (yy > g["oof_hi"])))
    if abs(d) > 0.2 and out > 0.5:
        r = g.iloc[0]
        series_flags.append([sid, r["source_id"], r["dataset"], str(r["material"]), str(r["condition"]),
                             str(r["detail"]), int(len(g)), round(d, 2), round(out, 2)])
series_flags.sort(key=lambda x: -abs(x[7]))

# possible reprints: publications that share >= 4 identical points (stress within 0.5 %, life within 1 %)
key = fail.assign(ks=(fail["logS"] / 0.002).round().astype(int), kn=(fail["logN"] / 0.004).round().astype(int))
pairs: dict = {}
for (_, _, _), g in key.groupby(["material_class", "ks", "kn"]):
    ss = sorted(set(g["source_id"]))
    if 1 < len(ss) <= 4:
        for i in range(len(ss)):
            for j in range(i + 1, len(ss)):
                pairs[(ss[i], ss[j])] = pairs.get((ss[i], ss[j]), 0) + 1
npts = fail.groupby("source_id").size()
dup_flags = []
for (a, b), c in pairs.items():
    if c >= 4:
        dup_flags.append([a, str(src["citation"].get(a, a)), b, str(src["citation"].get(b, b)), int(c),
                          int(npts.get(a, 0)), int(npts.get(b, 0))])
dup_flags.sort(key=lambda x: -x[4])
(OUT / "ml_flags.json").write_text(json.dumps({
    "points": {"cols": ["record_id", "series", "source_id", "material", "S", "N", "z"], "rows": point_flags},
    "series": {"cols": ["series", "source_id", "dataset", "material", "condition", "detail", "n", "strength_ratio_log10", "outside90"],
               "rows": series_flags},
    "pairs": {"cols": ["source_a", "citation_a", "source_b", "citation_b", "shared", "n_a", "n_b"], "rows": dup_flags},
}, separators=(",", ":"), ensure_ascii=False))
print(f"flags: {len(point_flags)} points, {len(series_flags)} series, {len(dup_flags)} publication pairs")
for f in ("ml_model.json", "ml_series.json", "ml_flags.json"):
    print(f, round((OUT / f).stat().st_size / 1024), "KB")
