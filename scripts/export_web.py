"""Export data/processed/*.csv to compact column-oriented JSON for the website.

Categorical columns are stored as an index into a lookup list; numbers are
rounded to 5 significant figures. Output goes to docs/data/.
"""
from __future__ import annotations

import datetime
import json
import re
import math
from pathlib import Path

import pandas as pd

P = Path("data/processed")
OUT = Path("docs/data")

CAT = ["dataset", "source_id", "series_id", "material_class", "material", "process",
       "condition", "detail", "environment", "specimen", "specimen_type", "joint",
       "primary_load", "secondary_load", "load_case", "phase_source", "test_id", "loading", "failure_location", "notes"]
TABLES = {
    "sn": ["dataset", "source_id", "series_id", "material_class", "material", "process",
           "condition", "detail", "R", "stress_range_MPa", "N", "runout", "thickness_mm",
           "fy_MPa", "uts_MPa", "kt", "temp_C", "environment", "loading", "failure_location", "notes"],
    "en": ["dataset", "source_id", "series_id", "material_class", "material", "process",
           "condition", "R", "strain_amp", "N", "runout", "E_GPa", "fy_MPa", "uts_MPa",
           "temp_C", "environment"],
    "dadn": ["dataset", "source_id", "series_id", "material_class", "material", "process",
             "condition", "R", "dK_MPa_sqrtm", "dadN_m_per_cycle", "specimen", "temp_C",
             "environment"],
    "mx": ["dataset", "source_id", "series_id", "specimen_type", "material", "joint", "primary_load",
           "secondary_load", "load_case", "d1_nom_MPa", "d2_nom_MPa", "R1", "R2", "phase_deg",
           "phase_source", "N", "runout", "stress_relieved", "thickness_mm", "test_id", "freq_ratio",
           "fy_MPa", "mean1_MPa", "mean2_MPa", "d3_MPa", "mean3_MPa", "phase3_deg", "d4_MPa",
           "mean4_MPa", "phase4_deg", "notes"],
}


def sig(x, n=5):
    if x is None or (isinstance(x, float) and (math.isnan(x) or math.isinf(x))):
        return None
    if x == 0:
        return 0
    return float(f"{x:.{n}g}")


def export(name: str, cols: list[str]):
    df = pd.read_csv(P / f"{name}.csv", low_memory=False)
    if name == "sn":
        # specimen loading of the gusset database (first part of its notes), for colouring and sketches
        ono = df["dataset"].eq("Ono2021-gusset")
        df["loading"] = df["notes"].where(ono).str.split(";").str[0]
        df["failure_location"] = df["failure_location"].fillna("not stated")
    out = {"n": len(df), "cols": {}, "lookup": {}}
    for c in cols:
        s = df[c]
        if c in CAT:
            s = s.fillna("").astype(str)
            codes, uniques = pd.factorize(s, sort=True)
            out["lookup"][c] = list(uniques)
            out["cols"][c] = codes.tolist()
        elif c in ("runout", "stress_relieved"):
            out["cols"][c] = [None if pd.isna(v) else int(v) for v in s]
        else:
            out["cols"][c] = [sig(v) for v in pd.to_numeric(s, errors="coerce")]
    (OUT / f"{name}.json").write_text(json.dumps(out, separators=(",", ":")))


# known limitations of each dataset, shown on the data quality cards of the sources page
FLAGS = {
    "HCY-TiAM": ["The source files give no run-out flag; lives of 10⁷ cycles or more are treated as run-outs."],
    "FatigueData-AM2022": ["The publisher states no licence; used with attribution to the original authors.",
                           "Two TC11 (P-DED) da/dN sources (476 points) lie at ΔK 0.2–1.2 MPa√m, an order below the other "
                           "titanium curves; kept as published, likely a unit or digitising issue in the source."],
    "FatigueData-CMA2022": ["The publisher states no licence; used with attribution.",
                            "Metallic glasses are left out (stress definitions of ribbon and bending tests differ)."],
    "Virkler1979": ["ΔK under verification: the file gives 11.7–66 MPa√m, above the range recomputed from the test loads. "
                    "Use for comparison only until the original a–N data are checked.",
                    "The publisher states no licence; used with attribution."],
    "Deng2025-welded": ["CC BY-NC-ND 4.0: non-commercial use only.",
                        "Failure location is normalised from the free-text field of the source.",
                        "Some sources have no DOI or title; duplicates against FATLAS were matched on author, year and data."],
    "Kowalski2026-FSW": ["Rows marked secondary in the source are left out; yield strength is the nominal minimum of the base metal."],
    "Ono2021-gusset": ["A few reference numbers of the source table could not be matched to a publication; those points keep the database citation."],
    "HCY-multiaxial-welded": ["A phase of 90° is assumed for non-proportional series where the source gives none."],
    "COST-CA23109": ["A phase of 90° is assumed for non-proportional series whose phase column is 0."],
    "FatLim": ["The provider states no licence; data are offered openly for testing methods and used with attribution."],
    "Deul2025-VA": ["Block spectra (stress range levels and cycles per level) are used as given in the database; cycles of a block are scaled to the test life.",
                    "R ratio and mean stress are given only in the spectrum description of each series.",
                    "The two Rörup & Petershagen (2000) series at R = −1 and −3 list stress levels down to 0 and −40 MPa, "
                    "so their levels are not stress ranges; they are shown but left out of the Miner sum statistics."],
    "Chen2024": ["Amplitudes and phases are taken from the first harmonic of each loading path."],
    "Karolczuk2025-18Ni300": ["Tests without a crack are treated as run-outs."],
}
COVER = {
    "sn": [("R", "R ratio"), ("fy_MPa", "yield strength"), ("thickness_mm", "thickness"), ("detail", "detail"),
           ("failure_location", "failure location"), ("temp_C", "temperature")],
    "en": [("R", "R ratio"), ("E_GPa", "elastic modulus"), ("fy_MPa", "yield strength")],
    "dadn": [("R", "R ratio"), ("temp_C", "temperature")],
    "va": [("fy_MPa", "yield strength"), ("thickness_mm", "thickness"), ("failure_location", "failure location")],
    "mx": [("fy_MPa", "yield strength"), ("thickness_mm", "thickness"), ("R1", "R ratio")],
}


def export_va():
    """Variable amplitude tests grouped by series, each test with its block spectrum."""
    va = pd.read_csv(P / "va.csv")
    spec = json.loads((P / "va_spectra.json").read_text())
    src = pd.read_csv(P / "sources.csv").set_index("source_id")["citation"].to_dict()
    out = []
    for sid, g in va.groupby("series_id", sort=False):
        r = g.iloc[0]
        out.append({"series": sid, "source": src.get(r.source_id, r.source_id), "source_id": r.source_id,
                    "detail": r.detail, "material": r.material, "fy": r.fy_MPa, "t": r.thickness_mm,
                    "hs": r.hot_spot_type, "spectrum": r.spectrum, "ec3": r.ec3_dc, "ec3m": r.ec3_dc_mean,
                    "aashto": r.aashto_dc, "bs": r.bs7608_dc,
                    "tests": [{"id": t.test_id, "N": t.N, "ro": int(t.runout), "loc": t.failure_location,
                               **spec.get(t.test_id, {"ds": [], "n": []})} for t in g.itertuples()]})
    (OUT / "va.json").write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False, default=lambda v: v.item() if hasattr(v, "item") else str(v)))


def quality():
    meta = json.loads((P / "datasets.json").read_text())
    rep = json.loads((P / "build_report.json").read_text()).get("removed", {}) if (P / "build_report.json").exists() else {}
    out = {}
    for name, cov in COVER.items():
        df = pd.read_csv(P / f"{name}.csv", low_memory=False)
        for ds, g in df.groupby("dataset"):
            q = out.setdefault(ds, {"dataset": ds, "name": meta.get(ds, {}).get("name", ds),
                                    "licence": meta.get(ds, {}).get("licence", ""), "tables": {},
                                    "removed": rep.get(ds, {}), "flags": FLAGS.get(ds, [])})
            t = {"rows": int(len(g)), "sources": int(g["source_id"].nunique())}
            if "runout" in g:
                t["runouts"] = int((g["runout"] == 1).sum())
            c = {}
            welded = "process" in g and g["process"].eq("welded").any()
            for col, lab in cov:
                if col not in g or (col in ("detail", "failure_location") and not welded):
                    continue
                v = g[col]
                ok = v.notna()
                if not pd.api.types.is_numeric_dtype(v):
                    ok &= ~v.fillna("").astype(str).str.strip().isin(["", "not stated", "nan"])
                c[lab] = round(float(ok.mean()), 3)
            t["coverage"] = c
            q["tables"][name] = t
    (OUT / "quality.json").write_text(json.dumps(sorted(out.values(), key=lambda d: -sum(t["rows"] for t in d["tables"].values())),
                                                 ensure_ascii=False, separators=(",", ":")))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, cols in TABLES.items():
        export(name, cols)
    src = pd.read_csv(P / "sources.csv").fillna("")
    src["year"] = src["year"].apply(lambda v: int(float(v)) if str(v).strip() not in ("", "nan") else "")
    (OUT / "sources.json").write_text(json.dumps(src.to_dict(orient="records"), separators=(",", ":"),
                                                 ensure_ascii=False))
    (OUT / "datasets.json").write_text((P / "datasets.json").read_text())
    (OUT / "mx_geometry.json").write_text(json.dumps(json.loads((P / "mx_geometry.json").read_text()),
                                                     separators=(",", ":"), ensure_ascii=False))
    cat = pd.read_csv(P / "mx_catalogue.csv").fillna("")
    cat["year"] = cat["year"].apply(lambda v: int(float(v)) if str(v).strip() not in ("", "nan") else "")
    keep = ["author", "title", "year", "specimen", "condition", "thickness", "seam", "load_1", "R_1",
            "load_2", "R_2", "phase", "load_ratio", "material", "in_fatlas"]
    (OUT / "mx_catalogue.json").write_text(json.dumps(cat[keep].to_dict(orient="records"),
                                                      separators=(",", ":"), ensure_ascii=False))
    summary = {"sources": len(src)}
    for name in TABLES:
        df = pd.read_csv(P / f"{name}.csv", low_memory=False)
        summary[name] = {"points": len(df), "series": int(df["series_id"].nunique()),
                         "by_class": df["material_class"].value_counts().to_dict()}
    cff = (Path(__file__).resolve().parent.parent / "CITATION.cff").read_text()
    ver = re.search(r"^version:\s*([\w.\-]+)", cff, re.M)
    summary["version"] = ver.group(1) if ver else ""
    summary["built"] = datetime.date.today().isoformat()
    summary["doi"] = "10.5281/zenodo.25418534"
    (OUT / "summary.json").write_text(json.dumps(summary, indent=1))
    export_va()
    quality()
    for f in sorted(OUT.glob("*.json")):
        print(f, f.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
