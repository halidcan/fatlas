"""Write docs/COVERAGE.md and overview plots from data/processed/."""
from __future__ import annotations

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import pandas as pd  # noqa: E402

P = Path("data/processed")
D = Path("docs/database")
FIG = D / "figures"
FIG.mkdir(parents=True, exist_ok=True)

sn = pd.read_csv(P / "sn.csv", low_memory=False)
en = pd.read_csv(P / "en.csv", low_memory=False)
cg = pd.read_csv(P / "dadn.csv", low_memory=False)
src = pd.read_csv(P / "sources.csv")
meta = json.loads((P / "datasets.json").read_text())


def md(df: pd.DataFrame) -> str:
    return df.to_markdown(index=False)


def summary(df, value):
    g = df.groupby(["dataset", "material_class"]).agg(
        points=(value, "size"), series=("series_id", "nunique"), sources=("source_id", "nunique"))
    return g.reset_index()


CLASSES = ["steel", "aluminium", "titanium", "nickel", "high-entropy / MPEA", "metallic glass",
           "cobalt", "copper", "magnesium"]
COLORS = dict(zip(CLASSES, ["#1f77b4", "#ff7f0e", "#2ca02c", "#d62728", "#9467bd", "#8c564b",
                            "#e377c2", "#7f7f7f", "#bcbd22"]))


def scatter(df, x, y, fname, xl, yl, title):
    fig, ax = plt.subplots(figsize=(7, 4.5))
    for c in CLASSES:
        s = df[df.material_class == c]
        if len(s):
            ax.scatter(s[x], s[y], s=4, alpha=0.35, color=COLORS[c], label=f"{c} ({len(s)})")
    ax.set_xscale("log"), ax.set_yscale("log")
    ax.set_xlabel(xl), ax.set_ylabel(yl), ax.set_title(title)
    ax.legend(fontsize=7, markerscale=3, loc="best")
    ax.grid(True, which="both", lw=0.3, alpha=0.5)
    fig.tight_layout()
    fig.savefig(FIG / fname, dpi=130)
    plt.close(fig)


scatter(sn[sn.N > 10], "N", "stress_range_MPa", "sn_overview.png", "Cycles N",
        "Stress range Δσ [MPa]", "S-N data by material class")
scatter(en, "N", "strain_amp", "en_overview.png", "Cycles N", "Strain amplitude ε_a",
        "ε-N data by material class")
scatter(cg, "dK_MPa_sqrtm", "dadN_m_per_cycle", "dadn_overview.png", "ΔK [MPa√m]",
        "da/dN [m/cycle]", "Crack growth data by material class")

w = sn[sn.dataset == "HCY-welded"]
weld = (w.assign(cond=w.condition.str.split(r"[ (]").str[0])
        .groupby(["cond", "detail"]).size().unstack(fill_value=0))

lines = [
    "# FATLAS database coverage",
    "",
    f"Built from `scripts/build_db.py`. Totals: **{len(sn):,} S-N points**, "
    f"**{len(en):,} ε-N points**, **{len(cg):,} da/dN points**, from **{len(src):,} sources**.",
    "",
    "Crack-growth curves digitised with thousands of points are thinned to at most 60 points "
    "per curve, spread evenly along ΔK.",
    "",
    "## Datasets",
    "",
    md(pd.DataFrame([{"dataset": k, "name": v["name"], "owner": v["owner"],
                      "licence": v["licence"]} for k, v in meta.items()])),
    "",
    "## S-N (stress-life)",
    "",
    "![S-N overview](figures/sn_overview.png)",
    "",
    md(summary(sn, "N")),
    "",
    "Run-outs flagged: " + ", ".join(f"{k}: {int(v)}" for k, v in
                                      sn.groupby("dataset").runout.sum().items()),
    "",
    "### Welded steel joints by post-weld condition and detail",
    "",
    weld.reset_index().to_markdown(index=False),
    "",
    "## ε-N (strain-life)",
    "",
    "![e-N overview](figures/en_overview.png)",
    "",
    md(summary(en, "N")),
    "",
    "## da/dN-ΔK (crack growth)",
    "",
    "![da/dN overview](figures/dadn_overview.png)",
    "",
    md(summary(cg, "dK_MPa_sqrtm")),
    "",
]
(D / "COVERAGE.md").write_text("\n".join(lines))
print("wrote", D / "COVERAGE.md")
