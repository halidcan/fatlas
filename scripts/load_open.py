"""Loaders for open data sets added in December 2026.

  * Kowalski (2026), S-N data of friction stir welded aluminium butt joints, Zenodo, CC BY 4.0
  * Al Khazali, Malikova, Lesiuk & Seitl (2025), S460NL cruciform welded joints, Zenodo, CC BY 4.0
  * Chen et al. (2024), deep learning dataset for metal multiaxial fatigue life prediction,
    Materials Cloud, CC BY 4.0 (stress- and strain-controlled tension-torsion tests of 40 metals)
  * Deng et al. (2025), a dataset of fatigue properties for welded joints, Scientific Data
    (article CC BY-NC-ND 4.0, no licence on the figshare record); published labelled CC BY-NC-ND,
    left out with --no-deng

Each loader returns rows in the column layout of build_db.py.
"""
from __future__ import annotations

import re
from pathlib import Path

import numpy as np
import pandas as pd


def _slug(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", str(text).lower()).strip("-")
    return s[:60] or "unknown"


# --------------------------------------------------------------------------
# Kowalski FSW aluminium
# --------------------------------------------------------------------------
# nominal minimum 0.2 % proof strength of the base metal (EN 485-2 sheet and plate, EN 755-2
# extrusions; ASTM B209 for 5086-H32x). Friction stir welds soften the HAZ, so this is a label
# of the alloy and temper, not the strength of the joint.
FSW_FY = {
    ("5083", "H321"): 215, ("5083", "O"): 125, ("5083", "H111"): 125, ("5083", ""): 125,
    ("5754", "H22"): 130, ("5754", "H111"): 80, ("5086", "H321"): 165,
    ("6061", "T6"): 240, ("6061", "T651"): 240, ("6063", "T6"): 170, ("6082", "T6"): 260,
    ("6082", "T4"): 110, ("6005", "T6"): 225, ("6005", ""): 225, ("6005C", "T6"): 225,
}
# duplicate control counts, written to data/processed/build_report.json by build_db.py
REPORT: dict = {}

FSW_SURFACE = {"AW": "AW", "FR": "flash removed", "MP": "machined or polished",
               "OT": "other treatment", "NS": "surface not stated"}
FSW_VARIANT = {"SS": "single-sided", "DS": "double-sided", "BT": "bobbin tool"}


def _fsw_alloy(alloy: str, temper) -> tuple[str, str]:
    a = str(alloy)
    t = "" if pd.isna(temper) else str(temper).strip()
    if "6005C" in a:
        base = "6005C"
    else:
        m = re.search(r"(\d{4})", a)
        base = m.group(1) if m else a
    m = re.search(r"-(H\d+|T\d+|O)\b", a)
    if not t and m:
        t = m.group(1)
    return base, t


def load_fsw(folder: Path, sources: dict) -> pd.DataFrame:
    res = pd.read_csv(folder / "fsw_sn_results.csv")
    ser = pd.read_csv(folder / "fsw_sn_series.csv").set_index("series_id")
    # series that reproduce data first reported elsewhere are left out (they repeat other rows)
    res = res[~res["secondary"].astype(str).str.lower().eq("true")]
    out = []
    for r in res.itertuples(index=False):
        s = ser.loc[r.series_id]
        sid = _slug(s["doi"]) if isinstance(s["doi"], str) and s["doi"] else _slug(r.study_id)
        if sid not in sources:
            au = [a.split(",")[0].strip() for a in str(s["authors"]).split(";")]
            cit = au[0] + (" et al." if len(au) > 2 else (" & " + au[1] if len(au) == 2 else "")) + f" {int(s['year'])}"
            sources[sid] = {"source_id": sid, "citation": cit, "title": f"{s['title']}. {s['journal']}",
                            "year": int(s["year"]), "doi": s["doi"] if isinstance(s["doi"], str) else "",
                            "dataset": "Kowalski2026-FSW"}
        base, temper = _fsw_alloy(s["alloy"], s["temper"])
        fy = FSW_FY.get((base, temper), np.nan)
        ro = str(r.runout).lower() == "true"
        out.append({
            "dataset": "Kowalski2026-FSW", "source_id": sid, "series_id": f"FSW:{r.series_id}",
            "material_class": "aluminium", "material": f"EN AW-{base}" + (f"-{temper}" if temper else ""),
            "process": "welded", "condition": FSW_SURFACE.get(r.surface, r.surface),
            "detail": "butt weld", "R": float(r.R), "stress_range_MPa": float(r.dsig_MPa),
            "stress_amp_MPa": float(r.dsig_MPa) / 2, "N": float(r.N_cycles), "runout": int(ro),
            "thickness_mm": float(r.thickness_mm) if pd.notna(r.thickness_mm) else np.nan, "fy_MPa": fy,
            "notes": f"friction stir weld, {FSW_VARIANT.get(r.variant, r.variant)}; {r.loading} loading; "
                     f"acquisition: {s['acquisition']}; fy = nominal minimum of the base metal",
        })
    return pd.DataFrame(out)


# --------------------------------------------------------------------------
# Seitl et al. S460NL
# --------------------------------------------------------------------------
def load_s460(folder: Path, sources: dict) -> pd.DataFrame:
    x = pd.read_excel(folder / "Data_set_S460_WJ.xlsx", header=None)
    sid = "10-5281-zenodo-17054222"
    sources[sid] = {"source_id": sid, "citation": "Al Khazali, Malikova, Lesiuk & Seitl 2025",
                    "title": "Fatigue performance of S460 high-strength steel welded joints: experimental and "
                             "numerical approaches [data set]. Zenodo", "year": 2025,
                    "doi": "10.5281/zenodo.17054222", "dataset": "Seitl2025-S460"}
    out = []
    for i in range(5, len(x)):
        smax, N = x.iat[i, 0], x.iat[i, 1]
        if pd.notna(smax) and pd.notna(N):
            sa = 0.45 * float(smax)
            out.append({"dataset": "Seitl2025-S460", "source_id": sid, "series_id": "S460NL:cruciform",
                        "material_class": "steel", "material": "S460NL", "process": "welded", "condition": "AW",
                        "detail": "cruciform joint", "R": 0.1, "stress_range_MPa": 2 * sa, "stress_amp_MPa": sa,
                        "N": float(N), "runout": int(float(N) >= 1e7), "fy_MPa": 460.0,
                        "notes": "cruciform welded joint, thin plate, cracks at the weld toe; "
                                 "Δσ = 0.9 σmax (R = 0.1); run-out at 10^7 cycles"})
        smax, N = x.iat[i, 6], x.iat[i, 8]
        if pd.notna(smax) and pd.notna(N):
            sa = float(x.iat[i, 7])
            out.append({"dataset": "Seitl2025-S460", "source_id": sid, "series_id": "S460NL:base",
                        "material_class": "steel", "material": "S460NL", "process": "wrought",
                        "condition": "base metal, round specimen", "detail": "", "R": 0.1,
                        "stress_range_MPa": 2 * sa, "stress_amp_MPa": sa, "N": float(N),
                        "runout": int(float(N) >= 1e7), "fy_MPa": 460.0,
                        "notes": f"base metal round specimen {int(x.iat[i, 5])}; run-out at 10^7 cycles"})
    return pd.DataFrame(out)


# --------------------------------------------------------------------------
# Chen et al. 2024 multiaxial dataset (Materials Cloud)
# --------------------------------------------------------------------------
# file prefix -> (material, class, source key)
CHEN_MAT = [
    ("5% chrome work roll steel", "5% Cr work roll steel", "steel", "kim2004"),
    ("30CrMnSiA", "30CrMnSiA", "steel", "cheng2010"),
    ("2024", "2024-T3", "aluminium", "gates2017"),
    ("2198-T8", "2198-T8 Al-Li", "aluminium", "su2022"),
    ("6082-T6", "6082-T6", "aluminium", "susmel2003"),
    ("7075-T651", "7075-T651", "aluminium", "karolczuk2021"),
    ("LY12CZ", "LY12CZ", "aluminium", "wang2006"),
    ("SM45C", "SM45C", "steel", "lee1985"),
    ("1Cr18Ni9T", "1Cr18Ni9Ti", "steel", "chen2004"),
    ("16MnR", "16MnR", "steel", "gao2009"),
    ("45mild", "45 steel", "steel", "shang2007"),
    ("304SS", "304 stainless", "steel", "jones1988"),
    ("410-", "410 stainless", "steel", "albinmousa2021"),
    ("1045HR", "1045 HR", "steel", "fatemi1988"),
    ("6061-T6", "6061-T6", "aluminium", "lin1993"),
    ("AISI 316L", "AISI 316L", "steel", "feng2019"),
    ("Al5083", "5083", "aluminium", "hoffmeyer2006"),
    ("AZ31B", "AZ31B extruded", "magnesium", "xiong2012"),
    ("AZ61A", "AZ61A extruded", "magnesium", "yu2011"),
    ("BT9", "BT9", "titanium", "wu2014"),
    ("CA", "SA 333 Gr.6", "steel", "arora2016"),
    ("CP-Ti", "CP-Ti", "titanium", "ma2020"),
    ("CuZn37", "CuZn37", "copper", "skibicki2017"),
    ("E235", "E235", "steel", "pejkowski2019"),
    ("E355", "E355", "steel", "pejkowski2019"),
    ("GH4169", "GH4169 (650 °C)", "nickel", "shang2006"),
    ("Haynes188", "Haynes 188 (760 °C)", "cobalt", "bonacuse1995"),
    ("HRB335", "HRB335", "steel", "gang2015"),
    ("inconel718", "Inconel 718", "nickel", "socie1984"),
    ("mild", "mild steel", "steel", "doquet1991"),
    ("PA38-T6", "PA38-T6 (6063)", "aluminium", "pejkowski2019"),
    ("pureTi", "pure Ti", "titanium", "wu2014"),
    ("q235b", "Q235B", "steel", "zhang2013"),
    ("S45C", "S45C", "steel", "kim1999"),
    ("S347", "S347", "steel", "hoffmeyer2006"),
    ("S460N", "S460N", "steel", "jiang2007"),
    ("SNCM630", "SNCM630", "steel", "han2002"),
    ("TC4", "TC4 (Ti-6Al-4V)", "titanium", "wu2014"),
    ("X5CrNi", "X5CrNi18-10", "steel", "pejkowski2019"),
    ("ZK60", "ZK60 extruded", "magnesium", "albinmousa2019"),
]
CHEN_REFS = {
    "kim2004": ("Kim et al. 2004", "A fatigue life model for 5% chrome work roll steel under multiaxial loading. Int J Fatigue 26, 683-689", 2004),
    "cheng2010": ("Cheng 2010", "Fatigue life prediction of structures in HCF region under complex stress field. PhD thesis, Nanjing University of Aeronautics and Astronautics (in Chinese)", 2010),
    "gates2017": ("Gates & Fatemi 2017", "On the consideration of normal and shear stress interaction in multiaxial fatigue damage analysis. Int J Fatigue 100, 322-336", 2017),
    "su2022": ("Su & Zhu 2022", "Multiaxial fatigue behavior of a 2198-T8 Al-Li alloy under proportional and nonproportional loading. Materials Testing 64, 1572-1585", 2022),
    "susmel2003": ("Susmel & Petrone 2003", "Multiaxial fatigue life estimations for 6082-T6 cylindrical specimens under in-phase and out-of-phase biaxial loadings. ESIS 31, 83-104", 2003),
    "karolczuk2021": ("Karolczuk, Kluger & Palin-Luc 2021; Zhao & Jiang 2008", "Fatigue failure probability estimation of the 7075-T651 aluminum alloy under multiaxial loading. Int J Fatigue 147, 106174; Fatigue of 7075-T651 aluminum alloy. Int J Fatigue 30, 834-849", 2008),
    "wang2006": ("Wang & Yao 2006", "A multiaxial fatigue criterion for various metallic materials under proportional and nonproportional loading. Int J Fatigue 28, 401-408", 2006),
    "lee1985": ("Lee 1985", "A criterion for fully reversed out-of-phase torsion and bending. ASTM STP 853", 1985),
    "chen2004": ("Chen, An & Kim 2004", "Low-cycle fatigue of 1Cr-18Ni-9Ti stainless steel and related weld metal under axial, torsional and 90° out-of-phase loading. FFEMS 27, 439-448", 2004),
    "gao2009": ("Gao et al. 2009", "Multiaxial fatigue of 16MnR steel", 2009),
    "shang2007": ("Shang & Wang 2007", "Multiaxial fatigue strength. Science Press (in Chinese)", 2007),
    "jones1988": ("Jones & Kurath 1988", "Cyclic fatigue damage characteristics observed for simple loadings extended to multiaxial life prediction. NASA CR-182126", 1988),
    "albinmousa2021": ("Albinmousa, Adinoyi & Merah 2021", "Multiaxial low-cycle fatigue of stainless steel 410 alloy under proportional and non-proportional loading. Int J Press Vessels Pip 192, 104393", 2021),
    "fatemi1988": ("Fatemi & Socie 1988", "A critical plane approach to multiaxial fatigue damage including out-of-phase loading. FFEMS 11, 149-165", 1988),
    "lin1993": ("Lin, Nayeb-Hashemi & Pelloux 1993", "A multiaxial fatigue damage model for orthotropic materials under proportional loading. FFEMS 16, 723-742", 1993),
    "feng2019": ("Feng, Wang & Jiang 2019", "A new multiaxial fatigue model for life prediction based on energy dissipation evaluation. Int J Fatigue 122, 1-8", 2019),
    "hoffmeyer2006": ("Hoffmeyer et al. 2006", "Deformation behaviour, short crack growth and fatigue lives under multiaxial nonproportional loading. Int J Fatigue 28, 508-520", 2006),
    "xiong2012": ("Xiong, Yu & Jiang 2012", "Multiaxial fatigue of extruded AZ31B magnesium alloy. Mater Sci Eng A 546, 119-128", 2012),
    "yu2011": ("Yu et al. 2011", "Multiaxial fatigue of extruded AZ61A magnesium alloy. Int J Fatigue 33, 437-447", 2011),
    "wu2014": ("Wu, Hu & Song 2014", "Multiaxial fatigue life prediction for titanium alloy TC4 under proportional and nonproportional loading. Int J Fatigue 59, 170-175", 2014),
    "arora2016": ("Arora et al. 2016", "Testing and assessment of fatigue life prediction models for Indian PHWRs piping material under multi-axial load cycling. Int J Fatigue 85, 98-113", 2016),
    "ma2020": ("Ma et al. 2020", "Comparison of multiaxial low cycle fatigue behavior of CP-Ti under strain-controlled mode at different multiaxial strain ratios. Int J Fatigue 140, 105818", 2020),
    "skibicki2017": ("Skibicki & Pejkowski 2017", "Low-cycle multiaxial fatigue behaviour and fatigue life prediction for CuZn37 brass using the stress-strain models. Int J Fatigue 102, 18-36", 2017),
    "pejkowski2019": ("Pejkowski & Skibicki 2019", "Stress-strain response and fatigue life of four metallic materials under asynchronous loadings: experimental observations. Int J Fatigue 128, 105202", 2019),
    "shang2006": ("Shang et al. 2006", "Multiaxial fatigue behavior of Ni-based superalloy GH4169 at 650 °C. Mater Sci Eng A 432, 231-238", 2006),
    "bonacuse1995": ("Bonacuse & Kalluri 1995", "Elevated temperature axial and torsional fatigue behavior of Haynes 188", 1995),
    "gang2015": ("Zhang 2015", "Evaluation of multiaxial low-cycle fatigue life prediction model. Master's thesis, Guangxi University", 2015),
    "socie1984": ("Socie & Shield 1984", "Mean stress effects in biaxial fatigue of Inconel 718", 1984),
    "doquet1991": ("Doquet & Pineau 1991", "Multiaxial low-cycle fatigue behaviour of a mild steel. 3rd Int Conf Biaxial/Multiaxial Fatigue, 81-101", 1991),
    "zhang2013": ("Zhang 2013", "Research on multiaxial low-cycle fatigue and life evaluation for Q235 steel. Master's thesis, Guangxi University", 2013),
    "kim1999": ("Kim, Park & Lee 1999", "Multiaxial fatigue under variable amplitude loads", 1999),
    "jiang2007": ("Jiang, Hertel & Vormwald 2007", "An experimental evaluation of three critical plane multiaxial fatigue criteria. Int J Fatigue 29, 1490-1502", 2007),
    "han2002": ("Han, Chen & Kim 2002", "Evaluation of multiaxial fatigue criteria under irregular loading. Int J Fatigue 24, 913-922", 2002),
    "albinmousa2019": ("Albinmousa, Adinoyi & Merah 2019", "Multiaxial fatigue of extruded ZK60 magnesium alloy. FFEMS 42, 2276-2289", 2019),
}
CHEN_CITE = ("Chen, Bai, Zhou & Yang 2024", "A deep learning dataset for metal multiaxial fatigue life "
             "prediction. Materials Cloud Archive, doi:10.24435/materialscloud:wt-98", 2024)


def _chen_mat(name: str):
    for pre, mat, cls, ref in CHEN_MAT:
        if name.startswith(pre):
            return mat, cls, ref
    return None


def _harmonics(x: np.ndarray):
    """Mean, amplitude, dominant harmonic, its phase (degrees) and the share of the variance it holds
    for one channel of a sampled cycle (last sample repeats the first)."""
    x = x[:-1] if len(x) > 2 and np.isclose(x[0], x[-1]) else x
    m = float(x.mean())
    a = float((x.max() - x.min()) / 2)
    if a < 1e-12:
        return m, 0.0, 0, 0.0, 1.0
    F = np.fft.rfft(x - m)
    p = np.abs(F[1:]) ** 2
    k = int(np.argmax(p)) + 1
    share = float(p[k - 1] / p.sum())
    return m, a, k, float(np.degrees(np.angle(F[k]))), share


def _path_params(arr: np.ndarray):
    s, t = arr[:, 0], arr[:, 1]
    ms, as_, ks, ps, qs = _harmonics(s)
    mt, at, kt, pt, qt = _harmonics(t)
    sinus = min(qs if as_ else 1, qt if at else 1) > 0.97
    fr = np.nan
    phase = 0.0
    if as_ and at:
        if ks != kt:
            fr = ks / kt          # frequency ratio σ : τ cycles per block
        else:
            phase = ((pt - ps + 180) % 360) - 180
            phase = abs(phase)
    return dict(m1=ms, a1=as_, m2=mt, a2=at, fr=fr, phase=phase, sinus=bool(sinus))


def _chen_tables(folder: Path, kind: str):
    f = folder / f"data_all_{kind}-controlled.csv"
    d = pd.read_csv(f, encoding="latin1")
    d.columns = ["load", "E", "TS", "ys", "nu", "x", "logN"]
    sub = folder / ("All data_Stress" if kind == "stress" else "All data_Strain")
    rows = []
    for r in d.itertuples(index=False):
        p = sub / r.load
        if not p.exists():
            continue
        arr = pd.read_csv(p, header=None).iloc[:, :2].astype(float).values
        name = r.load.rsplit(".csv", 1)[0]
        mm = _chen_mat(name)
        if mm is None:
            continue
        e = str(r.E).split()[0].rstrip(".")
        rows.append(dict(name=name, material=mm[0], cls=mm[1], ref=mm[2], E=float(e) if e else np.nan,
                         uts=float(r.TS), fy=float(r.ys), N=10 ** float(r.logN), **_path_params(arr)))
    return pd.DataFrame(rows)


def _chen_sources(sources: dict, refs):
    out = {}
    for ref in refs:
        cit, title, year = CHEN_REFS[ref]
        sid = "chen2024-" + ref
        sources.setdefault(sid, {"source_id": sid, "citation": cit, "title": title + " (via Chen et al. 2024, Materials Cloud)",
                                 "year": year, "doi": "", "dataset": "Chen2024"})
        out[ref] = sid
    return out


def load_chen(folder: Path, sources: dict, cost_curves):
    """Stress-controlled tests -> multiaxial rows (per-series reference curves); uniaxial axial
    strain-controlled tests -> e-N rows; all strain-controlled tests -> mx_strain table."""
    st = _chen_tables(folder, "stress")
    sids = _chen_sources(sources, sorted(set(st["ref"])))
    mx_rows = []
    for r in st.itertuples(index=False):
        a1, a2 = r.a1, r.a2
        if a1 > 0 and a2 > 0:
            case = "non-proportional" if (r.phase > 1 or np.isfinite(r.fr)) else "proportional"
        elif a1 > 0:
            case = "primary only"
        elif a2 > 0:
            case = "secondary only"
        else:
            continue
        notes = [] if r.sinus else ["load path not sinusoidal; amplitudes are half ranges, phase from the first harmonic"]
        bend = r.material == "SM45C"
        mx_rows.append({
            "dataset": "Chen2024", "source_id": sids[r.ref], "series_id": f"Chen2024:{r.material}",
            "specimen_type": f"{r.material} (Chen et al. 2024)", "material_class": r.cls, "material": r.material,
            "joint": "plain specimen", "primary_load": "bending" if bend else "tension", "secondary_load": "torsion",
            "load_case": case, "d1_nom_MPa": 2 * a1, "d2_nom_MPa": 2 * a2,
            "mean1_MPa": round(r.m1, 3), "mean2_MPa": round(r.m2, 3),
            "R1": (r.m1 - a1) / (r.m1 + a1) if a1 > 0 and r.m1 + a1 != 0 else np.nan,
            "R2": (r.m2 - a2) / (r.m2 + a2) if a2 > 0 and r.m2 + a2 != 0 else np.nan,
            "phase_deg": round(r.phase, 1) if case == "non-proportional" else 0.0,
            "phase_source": "from the load path" if case in ("proportional", "non-proportional") else "",
            "N": r.N, "runout": 0, "test_id": r.name, "freq_ratio": r.fr, "fy_MPa": r.fy,
            "notes": "; ".join(notes), "_sinus": r.sinus, "_uts": r.uts,
        })
    mx = pd.DataFrame(mx_rows)
    geo = {}
    for spec, g in mx.groupby("specimen_type"):
        gg = g.assign(_limit=np.nan, _notched=False)
        cur = cost_curves(gg[gg["_sinus"]], {})
        geo[spec] = {"citation": sources[g["source_id"].iloc[0]]["citation"] + " (Chen et al. 2024)",
                     "joint": "plain specimen", "primary": g["primary_load"].iloc[0], "secondary": "torsion",
                     "thickness_mm": None, "dimensions": "", "weld": "", "notch": None, "hotspot": None,
                     "km": 1.0, "material": g["material"].iloc[0], "fy_MPa": float(g["fy_MPa"].iloc[0]),
                     "uts_MPa": float(g["_uts"].iloc[0]), "nominal_curves": cur}
    mx = mx.drop(columns=["_sinus", "_uts"])

    se = _chen_tables(folder, "strain")
    sids.update(_chen_sources(sources, sorted(set(se["ref"]))))
    strain_rows, en_rows = [], []
    for r in se.itertuples(index=False):
        a1, a2 = r.a1, r.a2
        if a1 > 0 and a2 > 0:
            case = "non-proportional" if (r.phase > 1 or np.isfinite(r.fr)) else "proportional"
        else:
            case = "axial only" if a1 > 0 else "torsion only"
        strain_rows.append({
            "dataset": "Chen2024", "source_id": sids[r.ref], "material_class": r.cls, "material": r.material,
            "load_case": case, "eps_a": a1, "gamma_a": a2, "eps_m": round(r.m1, 6), "gamma_m": round(r.m2, 6),
            "phase_deg": round(r.phase, 1) if case == "non-proportional" else 0.0, "freq_ratio": r.fr,
            "sinusoidal": int(r.sinus), "eq_vm": float(np.sqrt(a1 ** 2 + a2 ** 2 / 3)),
            "N": r.N, "E_GPa": r.E, "fy_MPa": r.fy, "uts_MPa": r.uts, "test_id": r.name,
        })
        if case == "axial only" and r.sinus and abs(r.m1) < 0.05 * a1:
            en_rows.append({
                "dataset": "Chen2024", "source_id": sids[r.ref], "series_id": f"Chen2024:{r.material}",
                "material_class": r.cls, "material": r.material, "process": "wrought",
                "condition": "tubular specimen, strain-controlled", "R": -1.0, "strain_amp": a1, "N": r.N,
                "runout": 0, "E_GPa": r.E, "fy_MPa": r.fy, "uts_MPa": r.uts,
                "temp_C": 650 if "650" in r.material else (760 if "760" in r.material else np.nan),
                "environment": "air", "notes": f"uniaxial (axial) test of a multiaxial programme; {r.name}",
            })
    return mx, geo, pd.DataFrame(en_rows), pd.DataFrame(strain_rows)


# --------------------------------------------------------------------------
# Deng et al. 2025 welded joints (Scientific Data)
# --------------------------------------------------------------------------
def _num(v):
    try:
        s = str(v).replace("−", "-").replace("–", "-").strip()
        if s in ("-", "", "nan"):
            return np.nan
        m = re.match(r"^[<>≤≥~≈]?\s*(-?\d+(?:\.\d+)?)\s*$", s)
        return float(m.group(1)) if m else np.nan
    except Exception:
        return np.nan


# Names whose group the patterns below cannot tell (or get wrong), checked by hand one by one. Joints of two
# different metals and names that do not identify the metal are left to the patterns.
DENG_CLASS = {
    "aluminium": [
        "AA7075 aluminum alloy (Al-Zn-Mg-Cu alloy)", "2219 aluminum alloy (Al–Cu–Mn system)",
        "7A52-T5 (Al-Zn-Mg-Cu) aluminum alloy", "Aluminium-lithium alloys 1460 (Al-Cu-Li)",
        "AA7075 (Al-5.7wt.%Zn-2.5wt.%Mg-1.4wt.%Cu)", "2198-T851 Al–Cu–Li alloy", "2060 Al–Cu–Li alloy",
        "AA2024 (Aluminum-Copper-Magnesium alloy)", "Alloy 6082 (T6 heat treatment) and Alloy 5083 (H116 tempered)",
        "6061Al-T651", "6082Al-T4 alloy", "7050", "5083-H321", "A6N01 (6005C in ISO)", "EN-AW 6082 T6", "A6016-T4, ADC12"],
    "magnesium": ["Mg-6%Al-1%Zn-2%Ca alloy", "Mg-4%Al-1%Ca-0.2%Mn (AX41)", "Mg-9Al-Zn-Ca (AZX911)"],
    "steel": [
        "AL-6XN (ASTM B688, UNS N08367)", "Low carbon 18%Cr–Ti ferritic stainless steel", "17Cr-1Mo-Ti ferritic stainless steel",
        "Ferritic stainless steel (17Cr–1Mo–Ti)", "3.5 wt.% nickel steel (3.58Ni)", "3.5 wt.% nickel steel (3.49Ni)",
        "STPT410", "STPT370", "SAF2205", "Xabo 890", "CR210LA-GI40/40, CR240LA-GI50/50", "TP310HCBN", "P91",
        "22MnB5 (standard) and NbMo modified 22MnB5", "Super-duplex 2507 (EN 1.4410)", "Duplex 2205 (EN 1.4462)", "FE510",
        "AISI H13", "AISI415 (CA6NM grade)", "RUUKKI Optim 700QL", "Fe15Mn (Fe-0.7C-15Mn-2Al)", "Fe16Mn2Al", "QStE380TM",
        "20MoCr4", "AISI P20", "SPCEN (KS D 3512)", "Z3CN20.09M", "SSAB 700 MC Plus", "16Mn", "SMA490AW", "Ducol W30",
        "Fortiweld", "MS1 (additively manufactured)", "HY100", "HY80", "ER70S-6 (additively manufactured)",
        "Fe-17Mn-5Si-10Cr-4Ni-1(V,C)", "12Cr10Co3W2Mo", "CPW800", "St 52.3 N", "16MND5 (equivalent to ASME SA-508 Gr.3 Cl.1)",
        "AISI4130 (30KhMF)", "13% Cr SMSS and 2205 DSS", "30Cr1Mo1V, 30Cr2Ni4MoV", "A105", "Rolled C-Mn", "EQ47TM",
        "SA 387 Gr. 11 Class 2", "SPH400W", "RAFMS F82H IEA", "BS 968", "22SiMn2TiB", "SPC590R, SAC1500HP", "SPC980Y",
        "SPC590Y", "Docol 1200 M", "SPCD", "SPCC", "SPCC, SPCD"],
    "nickel": ["Nimonic 80A", "Alloy 718", "Alloy 617M", "Ni-based Alloy 617", "Alloy 617 (Ni-based alloy)", "IN 617",
               "FGH96 (powder superalloy)", "Incoloy 901"],
    "titanium": ["Ti6.5Al2Zr1Mo1V alloy (α + β microstructure)", "TC17 alloy", "Ti531C"],
    "cast iron": ["Ductile Cast Iron (DCI)", "QT600"],
    "cobalt": ["Co-based superalloy FSX-414"],
    "high-entropy / MPEA": ["CoCrFeMnNi HEA", "CoCrFeNiMn-type high entropy alloy"],
    "non-metal": ["ABS (Acrylonitrile Butadiene Styrene)", "GF/PEI (Glass Fiber/Polyetherimide)"],
}
_DENG_BY_NAME = {name: cls for cls, names in DENG_CLASS.items() for name in names}


def _deng_class(base: str) -> str:
    if base.strip() in _DENG_BY_NAME:
        return _DENG_BY_NAME[base.strip()]
    b = base.lower()
    if re.search(r"nylon|polymer|polypropylene|talc|plastic|fiber reinforced|fibre reinforced|\bpa6|composite|cfrp|gfrp|polyamide", b):
        return "non-metal"
    if re.search(r"\b(az\d|zk\d|we43|am\d0|magnes)", b):
        return "magnesium"
    if re.search(r"ti-?6al|titan|\bti\b|tc4|ta\d", b):
        return "titanium"
    if re.search(r"inconel|nickel|hastelloy|haynes|in ?718|in ?625", b):
        return "nickel"
    if re.search(r"copper|brass|\bcu\b", b):
        return "copper"
    if re.search(r"\b(aa|en aw|aw-|al)\s*-?\d|alumin|\bal\b|\bal-|7n01|scalmalloy|\b[1-8]\d{3}-?(t\d|h\d|o)\b|almg|alsi|alcu", b):
        return "aluminium"
    if re.search(r"steel|\bs\d{3}|q\d{3}|ss\d|30[46]|316|hsla|weldox|domex|strenx|hardox|x\d{2}|astm a|"
                 r"api|dp\d|trip|dc0|sm ?\d|ss400|st\d|fe ?e|\bs\d{4}|hy-|a36|a572|en ?10|[ade]h3\d|eh\d|jis|sbhs|ht\d|"
                 r"saph|fb ?590|ga ?590|bs ?4360|15khsnd|16mncr|9cr|crmo|invar|sts|\bx\d+|ferrit|bainit|martensit", b):
        return "steel"
    return "other"


def _deng_joint(j: str) -> str:
    j = j.lower()
    for k, v in (("cruciform", "cruciform joint"), ("butt", "butt weld"), ("t-joint", "T-joint"),
                 ("t joint", "T-joint"), ("tee", "T-joint"), ("spot", "spot weld"), ("lap", "lap joint"), ("longitudinal", "longitudinal attachment"),
                 ("transverse", "transverse attachment"), ("fillet", "fillet weld"), ("tube", "tubular joint"),
                 ("pipe", "tubular joint"), ("gusset", "longitudinal attachment"), ("stud", "stud weld")):
        if k in j:
            return v
    return "other / not stated" if j in ("-", "", "nan") else "other"


def _deng_treat(p: str) -> str:
    p = p.lower()
    if re.search(r"hfmi|high.?frequency|uit|ultrasonic|hifit|pit\b|ucp|peen|hammer", p):
        return "HFMI" if re.search(r"hfmi|high.?frequency|uit|ultrasonic impact|hifit|pit\b", p) else "peened"
    if "tig" in p and "dress" in p:
        return "TIG"
    if re.search(r"grind|burr", p):
        return "ground"
    if re.search(r"pwht|stress.?reli|post.?weld heat", p):
        return "PWHT"
    if re.search(r"friction stir process", p):
        return "FSP"
    return "AW" if p in ("-", "", "nan") else "other treatment"


def _deng_method(m: str) -> str:
    m = m.lower()
    for k, v in (("friction stir", "FSW"), ("fsw", "FSW"), ("spot", "resistance spot"), ("laser", "laser"),
                 ("electron", "electron beam"), ("gmaw", "GMAW/MAG/MIG"), ("mag", "GMAW/MAG/MIG"), ("mig", "GMAW/MAG/MIG"),
                 ("tig", "TIG/GTAW"), ("gtaw", "TIG/GTAW"), ("smaw", "SMAW"), ("submerged", "SAW"), ("saw", "SAW"),
                 ("fcaw", "FCAW"), ("flux", "FCAW"), ("plasma", "plasma"), ("hybrid", "hybrid laser-arc")):
        if k in m:
            return v
    return "not stated" if m in ("-", "", "nan") else "other"


def _deng_failure(s: str) -> str:
    """Crack initiation site from the free-text 'Failure Location' of Deng et al. (2025)."""
    s = s.strip().lower()
    if s in ("", "-", "nan", "none", "not mentioned", "not reported", "not specified"):
        return "not stated"
    s2 = s.replace("notch root", "notch")
    cats = set()
    if "toe" in s2:
        cats.add("weld toe")
    if re.search(r"\broot\b|throat", s2):
        cats.add("weld root")
    if re.search(r"base (metal|material)|parent|\bbm\b|cut edge", s2):
        cats.add("base metal")
    if re.search(r"haz|heat.affected|fusion line|interface|tmaz|\btmz\b", s2):
        cats.add("HAZ / fusion line")
    if re.search(r"weld (metal|zone|region|seam|bead|line|joint)|nugget|stir zone|fusion zone|^weld$", s2) and "toe" not in s2:
        cats.add("weld metal / nugget")
    if not cats:
        return "other"
    return cats.pop() if len(cats) == 1 else "several sites"


def load_deng(path: Path, sources: dict):
    par = pd.read_excel(path, sheet_name="parameter", header=1)
    par = par.set_index("dataset_id")
    sn = pd.read_excel(path, sheet_name="S-N", header=0)
    sn.columns = ["dataset_id", "N", "S", "runout"]
    en = pd.read_excel(path, sheet_name="ε-N", header=0)
    en.columns = ["dataset_id", "N", "eps", "runout"]
    meta = {}
    for did, p in par.iterrows():
        doi = str(p["DOI"]).strip()
        sid = _slug(doi) if doi not in ("-", "nan", "") else f"deng2025-{did}"
        if sid not in sources:
            au = [a.strip() for a in re.split(r";", str(p["Authors"])) if a.strip()]
            sur = [a.split(",")[0].strip().title() for a in au]
            yr = int(_num(p["Year"])) if np.isfinite(_num(p["Year"])) else None
            cit = (sur[0] if sur else "Unknown") + (" et al." if len(sur) > 2 else (" & " + sur[1] if len(sur) == 2 else "")) + (f" {yr}" if yr else "")
            sources[sid] = {"source_id": sid, "citation": cit, "title": f"{p['Title']}. {str(p['Publication']).title()}",
                            "year": yr, "doi": doi if doi not in ("-", "nan") else "", "dataset": "Deng2025-welded"}
        base = str(p["Base Material"]).strip()
        R = _num(p["Load Ratio"])
        meta[did] = dict(
            source_id=sid, material=base if base not in ("-", "nan") else "not stated",
            material_class=_deng_class(base), condition=_deng_treat(str(p["Processing"])),
            detail=_deng_joint(str(p["Welding Joint"])), method=_deng_method(str(p["Welding Method"])),
            R=R, thickness_mm=_num(p["Fatigue Specimen Thickness (mm)"]), fy_MPa=_num(p["Base Yield Strength (MPa)"]),
            uts_MPa=_num(p["Base Ultimate Tensile Strength (MPa)"]), E_GPa=_num(p["Base Young's Modulus (GPa)"]),
            temp_C=_num(p["Fatigue Test Temperature (°C)"]), freq=_num(p["Frequency (Hz)"]),
            kt=_num(p["Stress Concentration Factor"]),
            env=str(p["Fatigue Test Environment"]).strip(), test=str(p["Fatigue Test Type"]).strip(),
            processing=str(p["Processing"]).strip(), joint_raw=str(p["Welding Joint"]).strip(),
            failure=_deng_failure(str(p["Failure Location"])),
        )
    sn_rows, en_rows = [], []
    for r in sn.itertuples(index=False):
        m = meta.get(r.dataset_id)
        S, N = _num(r.S), _num(r.N)
        if m is None or not (np.isfinite(S) and np.isfinite(N)) or not (1 <= S <= 3000) or not (10 <= N <= 1e10):
            continue
        if m["material_class"] == "non-metal":
            continue
        env = m["env"] if m["env"] not in ("-", "nan") else ""
        sn_rows.append({
            "dataset": "Deng2025-welded", "source_id": m["source_id"], "series_id": f"Deng2025:{r.dataset_id}",
            "material_class": m["material_class"], "material": m["material"], "process": "welded",
            "condition": m["condition"], "detail": m["detail"], "R": m["R"], "stress_range_MPa": S,
            "stress_amp_MPa": S / 2, "N": N, "runout": int(_num(r.runout) == 1), "thickness_mm": m["thickness_mm"],
            "fy_MPa": m["fy_MPa"], "uts_MPa": m["uts_MPa"], "kt": m["kt"], "temp_C": m["temp_C"],
            "environment": env, "frequency_Hz": m["freq"], "failure_location": m["failure"],
            "notes": f"welding: {m['method']}; joint: {m['joint_raw']}; test: {m['test']}"
                     + (f"; post-treatment: {m['processing']}" if m["processing"] not in ("-", "nan") else ""),
        })
    for r in en.itertuples(index=False):
        m = meta.get(r.dataset_id)
        e, N = _num(r.eps), _num(r.N)
        if m is None or not (np.isfinite(e) and np.isfinite(N)) or not (1e-5 <= e <= 0.2) or not (1 <= N <= 1e10):
            continue
        if m["material_class"] == "non-metal":
            continue
        en_rows.append({
            "dataset": "Deng2025-welded", "source_id": m["source_id"], "series_id": f"Deng2025:{r.dataset_id}",
            "material_class": m["material_class"], "material": m["material"], "process": "welded",
            "condition": m["condition"], "R": m["R"], "strain_amp": e / 2, "N": N, "runout": int(_num(r.runout) == 1),
            "E_GPa": m["E_GPa"], "fy_MPa": m["fy_MPa"], "uts_MPa": m["uts_MPa"], "temp_C": m["temp_C"],
            "environment": m["env"] if m["env"] not in ("-", "nan") else "",
            "notes": f"welded joint ({m['detail']}, {m['method']}); strain range / 2",
        })
    en = pd.DataFrame(en_rows)
    if len(en):   # the same strain-life point extracted twice from one paper
        k = en.assign(_a=en["strain_amp"].round(7), _n=en["N"].round(0))
        dup = k.duplicated(["source_id", "_a", "_n"]) & (k["runout"] == 0)
        print(f"  Deng 2025 e-N: {int(dup.sum())} repeated points removed")
        REPORT.setdefault("Deng2025-welded", {})["e-N points repeated within a paper"] = int(dup.sum())
        en = en[~dup.values].reset_index(drop=True)
    return pd.DataFrame(sn_rows), en


def drop_cross_duplicates(new: pd.DataFrame, old: pd.DataFrame, tol_s=0.01, tol_n=0.01) -> pd.DataFrame:
    """Drop rows of `new` that repeat a test of `old`: same material class, process and R, stress
    range within 1 % and log N within 0.01."""
    if new.empty or old.empty:
        return new
    o = old[["material_class", "process", "R", "stress_range_MPa", "N"]].dropna()
    o = o.assign(lS=np.log10(o["stress_range_MPa"]), lN=np.log10(o["N"]), Rr=o["R"].round(2))
    idx = {k: g[["lS", "lN"]].values for k, g in o.groupby(["material_class", "process", "Rr"])}
    keep = np.ones(len(new), bool)
    for i, r in enumerate(new.itertuples(index=False)):
        if not (np.isfinite(r.R) and r.stress_range_MPa > 0 and r.N > 0):
            continue
        a = idx.get((r.material_class, r.process, round(r.R, 2)))
        if a is None:
            continue
        d = np.abs(a - [np.log10(r.stress_range_MPa), np.log10(r.N)])
        if ((d[:, 0] < np.log10(1 + tol_s)) & (d[:, 1] < tol_n)).any():
            keep[i] = False
    print(f"  cross-dataset duplicates removed from {new['dataset'].iloc[0]}: {int((~keep).sum())}")
    REPORT.setdefault(new["dataset"].iloc[0], {})["tests already in FATLAS"] = int((~keep).sum())
    return new[keep].reset_index(drop=True)


# --------------------------------------------------------------------------
# Karolczuk & Kurek 2025: LPBF 18Ni300 maraging steel, 22 axial-torsional paths (Mendeley, CC BY 4.0)
# --------------------------------------------------------------------------
def load_karolczuk(path: Path, sources: dict, cost_curves):
    d = pd.read_excel(path)
    d.columns = ["label", "phase", "sa", "sm", "Rs", "ta", "tm", "Rt", "N", "crack", "path"]
    sid = "10-1016-j-ijfatigue-2025-109023"
    sources[sid] = {"source_id": sid, "citation": "Karolczuk & Kurek 2025",
                    "title": "Machine learning insight into the mean stress impact on fatigue life of additively "
                             "manufactured 18Ni300 maraging steel under various multiaxial stress paths. Int J Fatigue 198, "
                             "109023 (data: Mendeley Data, doi 10.17632/sfkgmjnf37.1, CC BY 4.0)",
                    "year": 2025, "doi": "10.1016/j.ijfatigue.2025.109023", "dataset": "Karolczuk2025-18Ni300"}
    spec = "18Ni300 LPBF, as-built tube (Karolczuk & Kurek 2025)"
    mx, sn = [], []
    for r in d.itertuples(index=False):
        sa, ta, sm, tm = float(r.sa), float(r.ta), float(r.sm), float(r.tm)
        ph = float(r.phase)
        if sa > 0 and ta > 0:
            case = "non-proportional" if abs(np.sin(np.radians(ph))) > 1e-6 else "proportional"
        elif sa > 0:
            case = "primary only"
        else:
            case = "secondary only"
        ro = int(r.crack) == 0
        mx.append({
            "dataset": "Karolczuk2025-18Ni300", "source_id": sid, "series_id": "Karolczuk2025:18Ni300",
            "specimen_type": spec, "material_class": "steel", "material": "18Ni300 (LPBF)", "joint": "plain specimen",
            "primary_load": "tension", "secondary_load": "torsion", "load_case": case,
            "d1_nom_MPa": 2 * sa, "d2_nom_MPa": 2 * ta, "mean1_MPa": sm, "mean2_MPa": tm,
            "R1": (sm - sa) / (sm + sa) if sa > 0 else np.nan, "R2": (tm - ta) / (tm + ta) if ta > 0 else np.nan,
            "phase_deg": ph if case == "non-proportional" else 0.0,
            "phase_source": "data set" if case in ("proportional", "non-proportional") else "",
            "N": float(r.N), "runout": int(ro), "test_id": f"path {int(r.path)}, specimen {int(r.label)}",
            "freq_ratio": np.nan, "fy_MPa": np.nan,
            "notes": f"load path {int(r.path)}; as-built surface, aged" + ("; no crack (run-out)" if ro else ""),
        })
        if case == "primary only":
            sn.append({
                "dataset": "Karolczuk2025-18Ni300", "source_id": sid, "series_id": "Karolczuk2025:18Ni300:axial",
                "material_class": "steel", "material": "18Ni300", "process": "AM L-PBF",
                "condition": "aged; as-built surface; tube", "detail": "", "R": (sm - sa) / (sm + sa),
                "stress_range_MPa": 2 * sa, "stress_amp_MPa": sa, "N": float(r.N), "runout": int(ro),
                "notes": f"axial path {int(r.path)} of an axial-torsional test programme",
            })
    mx = pd.DataFrame(mx)
    cur = cost_curves(mx.assign(_limit=np.nan, _notched=False), {})
    geo = {spec: {"citation": "Karolczuk & Kurek 2025", "joint": "plain specimen", "primary": "tension",
                  "secondary": "torsion", "thickness_mm": None, "dimensions": "thin-walled tube", "weld": "",
                  "notch": None, "hotspot": None, "km": 1.0, "material": "18Ni300 (LPBF)", "fy_MPa": None,
                  "uts_MPa": None, "nominal_curves": cur}}
    return mx, geo, pd.DataFrame(sn)


# --------------------------------------------------------------------------
# Duplicate control for Deng et al. 2025
# --------------------------------------------------------------------------
def _title_key(t) -> str:
    t = re.sub(r"[^a-z0-9 ]", "", str(t).lower())
    return re.sub(r"\s+", " ", t).strip()[:70]


def _author_year(cit, year) -> tuple:
    m = re.match(r"\s*([^\s,&]+)", str(cit))
    return (m.group(1).lower() if m else "", str(int(year)) if pd.notna(year) and str(year) not in ("", "nan") else "")


def _treat_cat(c) -> str:
    c = str(c)
    if re.match(r"^TIG", c):
        return "TIG"
    if re.match(r"^(HFMI|UIT|UP|HiFIT|PIT|HFIP|peened)", c):
        return "HFMI"
    if c in ("AW", "flash removed", "surface not stated", "machined or polished", "other treatment"):
        return "AW"
    return c


def _near(a: np.ndarray, s: float, lN: float, ts=0.01, tn=0.01) -> np.ndarray:
    return (np.abs(np.log10(a[:, 0] / s)) < np.log10(1 + ts)) & (np.abs(a[:, 1] - lN) < tn)


def dedupe_deng(d: pd.DataFrame, old: pd.DataFrame, sources: dict) -> pd.DataFrame:
    """Paper-level duplicate control. Returns the Deng rows to keep and prints what was removed.

    1. Papers already in FATLAS (same DOI, same title, or same first author and year as a source without
       DOI): Deng rows in a treatment group (as-welded, TIG, HFMI, ...) that FATLAS already holds for that
       paper are dropped, since the curated rows are kept. Rows of other treatment groups are kept unless
       they repeat a FATLAS point of the paper (Δσ within 1 %, log N within 0.01).
    2. Within one paper, a failure repeated in another Deng series (Δσ within 1 %, log N within 0.01) is
       dropped (the same figure or table extracted twice). Repeated run-outs are kept.
    4. Data reprinted from a FATLAS welded source in another paper (reviews, re-analyses): when at least 4
       failures of a Deng paper, or 3 that are at least 30 % of its failures, repeat failures of one FATLAS
       welded source (same material class and R, Δσ within 1 %, log N within 0.01), those rows are dropped.
    3. Between papers, a failure with the same material class and R, Δσ within 0.5 %, log N within 0.002
       and a common material token (data reprinted in a later paper) is kept only in the earliest paper.
    """
    def info(sid):
        s = sources.get(sid, {})
        return str(s.get("doi", "") or "").lower().strip(), _title_key(s.get("title", "")), _author_year(s.get("citation", ""), s.get("year"))

    o_ids = set(old["source_id"])
    by_doi, by_title, by_ay = {}, {}, {}
    for sid in o_ids:
        doi, tk, ay = info(sid)
        if doi:
            by_doi.setdefault(doi, set()).add(sid)
        if len(tk) > 25:
            by_title.setdefault(tk, set()).add(sid)
        if not doi and ay[0] and ay[1]:
            by_ay.setdefault(ay, set()).add(sid)
    d = d.reset_index(drop=True)
    drop = np.zeros(len(d), bool)
    why = {"same paper and treatment already in FATLAS": 0, "repeats a FATLAS point of the same paper": 0,
           "repeated within a paper": 0, "reprinted in a later paper": 0}
    papers = 0
    lS, lN = np.log10(d["stress_range_MPa"].values), np.log10(d["N"].values)
    # 1
    for sid, idx in d.groupby("source_id").groups.items():
        doi, tk, ay = info(sid)
        match = by_doi.get(doi, set()) if doi else set()
        match |= by_title.get(tk, set()) if len(tk) > 25 else set()
        match |= by_ay.get(ay, set()) if ay[0] and ay[1] else set()
        if not match:
            continue
        papers += 1
        og = old[old["source_id"].isin(match)]
        cats = set(og["condition"].map(_treat_cat))
        a = np.c_[og["stress_range_MPa"].values, np.log10(og["N"].values)]
        for i in idx:
            if _treat_cat(d.at[i, "condition"]) in cats:
                drop[i] = True
                why["same paper and treatment already in FATLAS"] += 1
            elif len(a) and _near(a, d.at[i, "stress_range_MPa"], lN[i]).any():
                drop[i] = True
                why["repeats a FATLAS point of the same paper"] += 1
    # 2
    for sid, idx in d.groupby("source_id").groups.items():
        idx = [i for i in idx if not drop[i]]
        if d.loc[idx, "series_id"].nunique() < 2:
            continue
        seen = []
        for i in idx:
            if d.at[i, "runout"] == 1:
                continue
            if any(d.at[j, "series_id"] != d.at[i, "series_id"] and abs(lS[j] - lS[i]) < 0.0043 and abs(lN[j] - lN[i]) < 0.01
                   for j in seen):
                drop[i] = True
                why["repeated within a paper"] += 1
            else:
                seen.append(i)
    # 3
    yr = d["source_id"].map(lambda s: sources.get(s, {}).get("year") or 9999).astype(float).values
    tok = d["material"].str.lower().str.findall(r"[a-z]*\d+[a-z0-9]*|invar|inconel|hastelloy").map(set).values
    sid = d["source_id"].values
    live = np.where((d["runout"].values == 0) & ~drop)[0]
    key = pd.DataFrame({"c": d["material_class"].values[live], "R": d["R"].round(2).values[live]}, index=live)
    for _, g in key.groupby(["c", "R"], dropna=False).groups.items():
        g = np.array(sorted(g, key=lambda i: lS[i]))
        s_sorted = lS[g]
        for p, i in enumerate(g):
            hi = np.searchsorted(s_sorted, s_sorted[p] + 0.0022, side="right")
            for j in g[p + 1:hi]:
                if sid[j] == sid[i] or abs(lN[j] - lN[i]) > 0.002 or not (tok[i] & tok[j]):
                    continue
                later = j if yr[j] > yr[i] or (yr[j] == yr[i] and j > i) else i
                if not drop[later]:
                    drop[later] = True
                    why["reprinted in a later paper"] += 1
    # 4
    why["reprinted from a FATLAS source"] = 0
    ow = old[(old["process"] == "welded") & (old["runout"] == 0)]
    hits = []
    for (c, R), og in ow.groupby(["material_class", ow["R"].round(2)]):
        dg = np.where((d["material_class"].values == c) & (d["R"].round(2).values == R) & (d["runout"].values == 0) & ~drop)[0]
        if not len(dg):
            continue
        a = np.c_[np.log10(og["stress_range_MPa"].values), np.log10(og["N"].values)]
        osid = og["source_id"].values
        for i in dg:
            m = (np.abs(a[:, 0] - lS[i]) < 0.0043) & (np.abs(a[:, 1] - lN[i]) < 0.01)
            for k in set(osid[m]):
                hits.append((i, sid[i], k))
    if hits:
        h = pd.DataFrame(hits, columns=["i", "deng", "other"])
        nfail = d[d["runout"] == 0].groupby("source_id").size()
        for (dp, op), g in h.groupby(["deng", "other"]):
            n = g["i"].nunique()
            if n >= 4 or (n >= 3 and n >= 0.3 * nfail.get(dp, 1e9)):
                for i in g["i"].unique():
                    if not drop[i]:
                        drop[i] = True
                        why["reprinted from a FATLAS source"] += 1
    print(f"  Deng 2025: {papers} papers already in FATLAS; removed " + ", ".join(f"{v} {k}" for k, v in why.items()))
    REPORT.setdefault("Deng2025-welded", {}).update({k: int(v) for k, v in why.items()})
    return d[~drop].reset_index(drop=True)


# --------------------------------------------------------------------------
# Ono, Baptista, Kinoshita, Yıldırım & Nussbaumer 2021: as-welded longitudinal gusset database
# --------------------------------------------------------------------------
# reference of each "Number" in the workbook, identified from Annex A (Tables A1-A3) of the paper by
# gusset geometry, steel grade, yield strength and R. (author, year, steel grade)
ONO_REFS = {
    "P-U": {1: ("Weck", 1958, "mild steel"), 2: ("Gurney", 1960, "BS 15"), 3: ("Gurney", 1962, "BS 15 / BS 2762 / ST52 / HT / BS 968"),
            4: ("Gurney", 1966, "BS 15 / BS 968"), 6: ("Maddox", 1974, "mild steel"), 8: ("N.N.", 1968, "BS 968 / BS 15"),
            10: ("Gurney", 1970, "mild steel"), 12: ("N.N.", 1980, "BS 4360"), 13: ("Tilly", 1980, "BS 15"),
            14: ("Yamada", 1980, "SM50"), 15: ("Sperle", 1980, "SS 1312 / SS 2132 / OX 812"), 16: ("Berge", 1981, "steel"),
            18: ("Mang", 1982, "StE 460 / StE 690"), 20: ("Bremen", 1989, "Fe 510 D"), 21: ("Tanner", 1992, "Fe E355"),
            22: ("Bogren", 1993, "DOMEX 350"), 23: ("Gurney", 1997, "steel"), 25: ("Dimitrakis", 2001, "SAE/AISI 1020"),
            26: ("Choi", 2005, "POSTEN 80"), 27: ("Chen", 2012, "Q345"), 28: ("Kim", 2008, "SM490B"),
            29: ("Maddox", 2008, "S355J2"), 30: ("Ting", 2009, "SS800 / 16Mn / Q235B"), 31: ("Mori", 2012, "SBHS500"),
            32: ("Hansel", 2012, "S355NL / S960QL"), 33: ("Baumgartner", 2013, "S460N"), 34: ("FOSTA", 2006, "S690 / S960 / S1100"),
            35: ("Marten", 2019, "S355J2+N"), 39: ("Tateishi", 1996, "SM570"), 40: ("Anami", 1997, "SM570"),
            41: ("Tai", 2013, "SBHS500"), 42: ("Anami", 2000, "SM570"), 43: ("Anami", 2001, "900 MPa class"),
            44: ("Park", 2008, "BHS500"), 45: ("Shimokawa", 1985, "HY80"), 50: ("Mori", 2013, "SM490YB"),
            52: ("Uchida", 2016, "SM490YA"), 53: ("Uchida", 2016, "SM490YA"), 54: ("Yonezawa", 2019, "SBHS400 / SBHS500 / SBHS700"),
            55: ("Hanji", 2014, "SM490Y / SBHS500 / SBHS700"), 56: ("Yamada", 2001, "SM490A"), 57: ("Togasaki", 2010, "SM570Q"),
            58: ("Tamakoshi", 2016, "SM490YA / SM490YB"), 59: ("Endo", 2014, "SM490A"), 60: ("Weich", 2008, "S690QL"),
            61: ("Deguchi", 2012, "KA36"), 63: ("Kim", 2008, "SM490B")},
    "P-FL and P-PL": {7: ("Booth", 1978, "BS 4360 50D"), 34: ("FOSTA", 2006, "S500MC / S690 / S960 / S1100"),
            46: ("Sakano", 2004, "SM570"), 62: ("JSSC", 2018, "SM490 / SBHS400 / SBHS500"), 63: ("Kim", 2013, "SM490B"),
            64: ("Kinoshita", 2014, "SM490A"), 65: ("Hanji", 2017, "SM490 / SBHS400 / SBHS500 / SBHS700"),
            66: ("Mori", 2017, "SM490"), 67: ("Kinoshita", 2013, "SM490A"), 68: ("Miki", 1987, "SM58"),
            70: ("Tateishi", 2015, "SM490"), 71: ("Ishikawa", 2015, "SM490"), 72: ("Ishikawa", 2015, "SM490")},
    "B": {36: ("Fisher", 2008, "steel"), 37: ("Comeau", 1975, "steel"), 41: ("Miki", 2013, "SBHS500"),
          47: ("Kyung", 1997, "SM570"), 48: ("Sakano", 1998, "SM490A"), 49: ("Minami", 2003, "SM490YB"),
          51: ("Mori", 2011, "SM490A"), 55: ("Hanji", 2014, "SBHS700")},
}
ONO_LOAD = {"P-U": "plate in axial tension", "FL": "plate in out-of-plane bending (FL)",
            "PL": "plate in out-of-plane bending (PL)", "B": "beam in in-plane bending (gusset on web)"}


def load_ono(path: Path, sources: dict) -> pd.DataFrame:
    out = []
    paper = ("Ono, Baptista, Kinoshita, Yıldırım & Nussbaumer 2021, A reanalysis of fatigue test data for longitudinal "
             "welded gusset joints in as-welded and HFMI-treated state, Int J Fatigue 152, 106167")
    for sheet, refs in ONO_REFS.items():
        d = pd.read_excel(path, sheet_name=sheet, header=0).iloc[:, 1:]
        d = d[pd.to_numeric(d["Number"], errors="coerce").notna()].copy()
        d["Number"] = d["Number"].astype(int)
        if sheet == "B":
            # Fisher (2008) W = 864 mm block lists one specimen at several crack-size criteria: left out
            d = d[~((d["Number"] == 36) & (d["W"] == 864))]
        if sheet == "P-FL and P-PL":
            # the PL tests are listed at N10 and again at N20/N30; keep N10 unless only a later criterion exists
            only_late = d.groupby("Number")["FL or PL"].transform(lambda s: not (s == "PL").any() and not (s == "FL").any())
            d = d[(d["FL or PL"].isin(["FL", "PL"])) | only_late]
        for r in d.itertuples(index=False):
            ref = refs.get(r.Number)
            au, yr, grade = ref if ref else (f"series {r.Number}", None, "steel")
            sid = _slug(f"ono2021-{au}-{yr}-{sheet if ref is None else ''}")
            if sid not in sources:
                sources[sid] = {"source_id": sid, "citation": f"{au} {yr}" if yr else f"Ono et al. 2021, {au}",
                                "title": ("" if ref else "reference to be confirmed; ") + "as compiled in " + paper,
                                "year": yr, "doi": "", "dataset": "Ono2021-gusset"}
            S, N, ro = float(r.O), r.N, 0
            if pd.isna(N) or str(N) in ("", "nan"):
                N, ro = r[d.columns.get_loc("Run-out")], 1
            try:
                N = float(N)
            except (TypeError, ValueError):
                continue
            if not (np.isfinite(S) and np.isfinite(N)) or S <= 0 or N <= 0:
                continue
            Rv = pd.to_numeric(pd.Series([r.R]), errors="coerce").iloc[0]
            if sheet == "P-U":
                load = ONO_LOAD["P-U"]
            elif sheet == "B":
                load = ONO_LOAD["B"]
            else:
                load = ONO_LOAD["FL" if str(r[d.columns.get_loc("FL or PL")]).startswith("FL") else "PL"]
            crit = ""
            if sheet == "B" and isinstance(r[d.columns.get_loc("Faiulre criteria")], str):
                crit = r[d.columns.get_loc("Faiulre criteria")]
            elif sheet == "P-FL and P-PL":
                crit = str(r[d.columns.get_loc("FL or PL")])
            memo = r[d.columns.get_loc("Memo")] if "Memo" in d.columns else None
            sr = isinstance(memo, str) and memo.strip() == "S"
            weld = str(r.Weld) if isinstance(r.Weld, str) else ""
            notes = [load, f"gusset length L = {r.L:g} mm" if pd.notna(pd.to_numeric(r.L, errors='coerce')) else "",
                     f"plate/web width W = {r.W:g} mm" if pd.notna(pd.to_numeric(r.W, errors='coerce')) else "",
                     {"FR": "fillet weld, end returned", "FN": "fillet weld, end not returned", "G": "end ground",
                      "P": "partial penetration"}.get(weld, weld),
                     f"failure criterion {crit}" if crit else "", "R given as a range in the source" if pd.isna(Rv) and str(r.R) not in ("nan", "None") else ""]
            out.append({
                "dataset": "Ono2021-gusset", "source_id": sid, "series_id": f"Ono2021:{sheet}:{r.Number}",
                "material_class": "steel", "material": grade, "process": "welded",
                "condition": "AW, stress relieved" if sr else "AW", "detail": "longitudinal attachment",
                "R": Rv, "stress_range_MPa": S, "stress_amp_MPa": S / 2, "N": N, "runout": ro,
                "thickness_mm": pd.to_numeric(r.T, errors="coerce"), "fy_MPa": pd.to_numeric(r.fy, errors="coerce"),
                "notes": "; ".join(x for x in notes if x),
            })
    return pd.DataFrame(out)


def dedupe_ono(new: pd.DataFrame, old: pd.DataFrame, tol_s=0.01, tol_n=0.01) -> pd.DataFrame:
    """Drop Ono 2021 gusset tests already in FATLAS: as-welded steel longitudinal attachments with the
    stress range within 1 % and log N within 0.01 (R within 0.05 when both are known)."""
    o = old[(old["material_class"] == "steel") & (old["detail"] == "longitudinal attachment")
            & old["condition"].astype(str).str.startswith("AW")]
    o = o[(o["stress_range_MPa"] > 0) & (o["N"] > 0)]
    lS, lN, R = np.log10(o["stress_range_MPa"].values), np.log10(o["N"].values), o["R"].values
    keep = np.ones(len(new), bool)
    for i, r in enumerate(new.itertuples(index=False)):
        if not (r.stress_range_MPa > 0 and r.N > 0):
            continue
        m = (np.abs(lS - np.log10(r.stress_range_MPa)) < np.log10(1 + tol_s)) & \
            (np.abs(lN - np.log10(r.N)) < tol_n)
        if np.isfinite(r.R):
            m &= ~(np.abs(R - r.R) > 0.05)
        keep[i] = not m.any()
    print(f"  Ono 2021 tests already in FATLAS removed: {int((~keep).sum())}")
    REPORT.setdefault("Ono2021-gusset", {})["tests already in FATLAS"] = int((~keep).sum())
    return new[keep].reset_index(drop=True)


# --------------------------------------------------------------------------
# Deul, Slange, den Besten & Maljaars (2025): variable amplitude tests of steel welded joints
# --------------------------------------------------------------------------
def load_deul_va(folder: Path, sources: dict):
    """VA database (Zenodo 10.5281/zenodo.17183982, CC BY 4.0). One row per test; the block spectrum of
    each test (stress range levels ds_i and cycles n_i per level, as defined in the README) is returned
    separately. Cycles of a block are scaled to the test life: n_i * N_test / sum(n_i)."""
    import scipy.io as sio
    m = sio.loadmat(folder / "VA_Fatigue_database.mat", squeeze_me=True, struct_as_record=False)["VA_fatigue_database"]
    rows, spectra = [], {}
    used = {}
    for j, d in enumerate(m):
        src, year = str(d.source).strip(), int(d.year)
        sid = "va-" + re.sub(r"[^a-z0-9]+", "-", f"{src} {year}".lower()).strip("-")
        if sid not in sources:
            sources[sid] = {"source_id": sid, "citation": f"{src} {year}",
                            "title": "Variable amplitude tests compiled in the database of Deul, Slange, den Besten & Maljaars (2025)",
                            "year": year, "doi": "", "dataset": "Deul2025-VA"}
        used[sid] = used.get(sid, 0) + 1
        series = f"{sid}:{used[sid]}"
        n_t = int(d.number_tests)
        arr = lambda v: list(np.atleast_1d(v)) if n_t > 1 else [v]
        fail = [int(np.atleast_1d(x)[0]) for x in arr(d.failure)]
        Nt = [float(x) for x in np.atleast_1d(d.N_test)]
        loc = [str(x) for x in np.atleast_1d(d.failurelocation)]
        dsl, nl = arr(d.ds_i), arr(d.n_i)
        for k in range(n_t):
            ds = np.atleast_1d(dsl[k]).astype(float)
            n = np.atleast_1d(nl[k]).astype(float)
            rid = f"{series}:{k + 1}"
            ok = n.sum() > 0 and len(ds) == len(n)
            rows.append({
                "test_id": rid, "dataset": "Deul2025-VA", "source_id": sid, "series_id": series,
                "material_class": "steel", "process": "welded",
                "detail": str(d.type).strip(), "material": str(d.material).strip(), "fy_MPa": float(d.yield_BM),
                "thickness_mm": float(d.thickness), "hot_spot_type": str(d.HStype).strip(),
                "spectrum": str(d.spectrum).strip(), "ec3_dc": float(d.EC3_DC), "ec3_dc_mean": float(d.EC3_DC_mean),
                "aashto_dc": str(d.AASHTO_DC).strip(), "bs7608_dc": str(d.BS7608_DC).strip(),
                "failure_location": {"toe": "weld toe", "root": "weld root"}.get(loc[k] if k < len(loc) else "", "not stated"),
                "N": Nt[k], "runout": int(fail[k] == 0), "ds_max_MPa": float(ds.max()) if len(ds) else np.nan,
                "levels": int(len(ds)), "spectrum_ok": int(ok),
            })
            if ok:
                spectra[rid] = {"ds": [round(float(v), 3) for v in ds], "n": [float(f"{v:.6g}") for v in n]}
    df = pd.DataFrame(rows)
    REPORT.setdefault("Deul2025-VA", {})["tests without a usable block spectrum (kept, flagged)"] = int((df["spectrum_ok"] == 0).sum())
    return df, spectra
