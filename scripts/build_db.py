"""Build the FATLAS unified fatigue database.

Reads the raw source files (not committed; see docs/SOURCES.md for where each
comes from) and writes four tidy tables to data/processed/:

  sn.csv      stress-life points       (one row per specimen)
  en.csv      strain-life points       (one row per specimen)
  dadn.csv    crack-growth points      (one row per (dK, da/dN) point)
  mx.csv      multiaxial points        (one row per specimen; nominal loads)
  mx_geometry.json  stress factors per specimen type (notch, hot-spot)
  mx_catalogue.csv  literature catalogue of multiaxial test series
  sources.csv one row per publication, keyed by source_id

Usage:
  python scripts/build_db.py --raw /path/to/raw --out data/processed

Expected raw layout:
  welded/Fatigue_Data_v2.xlsx, welded/TIG_data.xlsx
  am/FatigueData-AM2022.json
  cma/FatigueData-CMA2022.json
  ti_am/AllData.mat
  mooring/Extracted_datasets_V2.xlsx
  crack/Virkler_Data_v2.xlsx
  multiaxial/MultiaxialFatigueData.xlsx, multiaxial/MultiAx_database.xlsx
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

import numpy as np
import pandas as pd

from load_open import REPORT, load_deul_va, dedupe_deng, drop_cross_duplicates, load_chen, load_deng, load_fsw, load_karolczuk, load_ono, load_s460, dedupe_ono

SN_COLS = [
    "record_id", "dataset", "source_id", "series_id", "material_class", "material",
    "process", "condition", "detail", "R", "stress_range_MPa", "stress_amp_MPa",
    "N", "runout", "thickness_mm", "fy_MPa", "uts_MPa", "kt", "temp_C",
    "environment", "frequency_Hz", "failure_location", "notes",
]
EN_COLS = [
    "record_id", "dataset", "source_id", "series_id", "material_class", "material",
    "process", "condition", "R", "strain_amp", "N", "runout", "E_GPa", "fy_MPa",
    "uts_MPa", "temp_C", "environment", "notes",
]
DADN_COLS = [
    "record_id", "dataset", "source_id", "series_id", "material_class", "material",
    "process", "condition", "R", "dK_MPa_sqrtm", "dadN_m_per_cycle", "specimen",
    "temp_C", "environment", "notes",
]
MX_COLS = [
    "record_id", "dataset", "source_id", "series_id", "specimen_type", "material_class",
    "material", "joint", "primary_load", "secondary_load", "load_case", "d1_nom_MPa",
    "d2_nom_MPa", "R1", "R2", "phase_deg", "phase_source", "N", "runout",
    "stress_relieved", "thickness_mm", "test_id", "freq_ratio", "fy_MPa", "mean1_MPa", "mean2_MPa", "d3_MPa", "mean3_MPa", "phase3_deg", "d4_MPa", "mean4_MPa",
    "phase4_deg", "notes",
]
SRC_COLS = ["source_id", "citation", "title", "year", "doi", "dataset"]

DADN_MAX_POINTS = 60   # per curve; digitised curves can hold thousands of points

DATASETS = {
    "HCY-welded": {
        "name": "Welded high-strength steel joints (AW, TIG, HFMI)",
        "owner": "H.C. Yildirim (compiled from literature)",
        "licence": "CC BY 4.0",
    },
    "HCY-TiAM": {
        "name": "Additively manufactured Ti-6Al-4V S-N series",
        "owner": "Johnsen, Petersen, Pedersen & Yıldırım, Welding in the World 68(2) (2024) 361-409 (compiled from literature)",
        "doi": "10.1007/s40194-023-01604-5",
        "licence": "CC BY 4.0",
    },
    "HCY-mooring": {
        "name": "Mooring chain S-N data (corroded and new)",
        "owner": "H.C. Yildirim (compiled from literature)",
        "licence": "CC BY 4.0",
    },
    "FatigueData-AM2022": {
        "name": "Fatigue database of additively manufactured alloys",
        "owner": "Zhang et al., Scientific Data 10, 249 (2023)",
        "doi": "10.6084/m9.figshare.22337629",
        "licence": "used with attribution (Scientific Data article CC BY 4.0; please cite the original)",
    },
    "FatigueData-CMA2022": {
        "name": "Fatigue database of complex metallic alloys",
        "owner": "Zhang et al., Scientific Data 10, 447 (2023)",
        "doi": "10.6084/m9.figshare.23007362",
        "licence": "used with attribution (Scientific Data article CC BY 4.0, scripts MIT; please cite the original)",
    },
    "HCY-multiaxial-welded": {
        "name": "Welded steel joints under combined normal and shear loading",
        "owner": "H.C. Yildirim (compiled from literature, following Pedersen, Int J Fatigue 83 (2016) 269)",
        "licence": "CC BY 4.0",
    },
    "Winther2026": {
        "name": "Tube-to-tube butt welds under frequency- and phase-shifted tension-torsion",
        "owner": "Winther, Larsen, Jensen, Andreasen & Schjødt-Thomsen, Int J Fatigue 209 (2026) 109580",
        "doi": "10.1016/j.ijfatigue.2026.109580",
        "licence": "CC BY 4.0 (open access article, Table A.8)",
    },
    "COST-CA23109": {
        "name": "Multiaxial fatigue of non-welded metals: benchmark data for multiaxial criteria (12 materials)",
        "owner": "Morettini, Chiocca & Janssens, COST Action CA23109 (FABER) WG4.3, Zenodo (2026)",
        "doi": "10.5281/zenodo.23083493",
        "licence": "CC BY 4.0",
    },
    "FatLim": {
        "name": "Multiaxial fatigue limits of metals (FatLim, 35 test groups after overlaps with COST CA23109)",
        "owner": "J. Papuga, FatLim database, www.pragtic.com",
        "licence": "cited as requested by the data owner (www.pragtic.com)",
    },
    "Kowalski2026-FSW": {
        "name": "Friction stir welded aluminium butt joints (5xxx and 6xxx, 22 studies)",
        "owner": "M. Kowalski, S-N data of friction stir welded aluminium butt joints compiled from the literature, Zenodo (2026)",
        "doi": "10.5281/zenodo.25045133",
        "licence": "CC BY 4.0",
    },
    "Deul2025-VA": {
        "name": "Variable amplitude fatigue tests of steel welded joints with their load spectra (24 series)",
        "owner": "Deul, Slange, den Besten & Maljaars, Zenodo (2025); compiled from the original publications",
        "doi": "10.5281/zenodo.17183982",
        "licence": "CC BY 4.0",
    },
    "Seitl2025-S460": {
        "name": "S460NL cruciform welded joints and base metal, R = 0.1",
        "owner": "Al Khazali, Malikova, Lesiuk & Seitl, Zenodo (2025)",
        "doi": "10.5281/zenodo.17054222",
        "licence": "CC BY 4.0",
    },
    "Chen2024": {
        "name": "Tension-torsion fatigue of 40 metals, stress- and strain-controlled (deep learning data set)",
        "owner": "Chen, Bai, Zhou & Yang, Materials Cloud Archive (2024), compiled from the literature",
        "doi": "10.24435/materialscloud:wt-98",
        "licence": "CC BY 4.0",
    },
    "Deng2025-welded": {
        "name": "Welded joints of steels, aluminium, titanium and other alloys extracted from 1,666 publications (S-N and ε-N)",
        "owner": "Deng et al., A dataset of fatigue properties for welded joints, Scientific Data (2025), doi 10.1038/s41597-025-06067-5; figshare 29254265",
        "doi": "10.1038/s41597-025-06067-5",
        "licence": "CC BY-NC-ND 4.0 (licence of the article; the figshare record states none). Non-commercial use only; please cite the original. Values were extracted automatically by the authors and normalised here (material class, joint, treatment); cross-check against the source paper before use",
    },
    "Ono2021-gusset": {
        "name": "As-welded steel longitudinal gusset (attachment) joints: plate and beam tests with weld length, width and thickness",
        "owner": "Ono, Baptista, Kinoshita, Yıldırım & Nussbaumer, Int J Fatigue 152 (2021) 106167 (reanalysis database, compiled from the literature)",
        "doi": "10.1016/j.ijfatigue.2021.106167",
        "licence": "CC BY 4.0 (compilation by the authors); please cite the original sources",
    },
    "Karolczuk2025-18Ni300": {
        "name": "LPBF 18Ni300 maraging steel tubes under 22 axial-torsional stress paths with mean stresses",
        "owner": "Karolczuk & Kurek, Int J Fatigue 198 (2025) 109023; Mendeley Data doi 10.17632/sfkgmjnf37.1",
        "doi": "10.17632/sfkgmjnf37.1",
        "licence": "CC BY 4.0",
    },
    "Virkler1979": {
        "name": "Virkler 2024-T3 aluminium crack growth replicates (ΔK under verification)",
        "owner": "Virkler, Hillberry & Goel (1979)",
        "doi": "10.1115/1.3443666",
        "licence": "published dataset, used with attribution; please cite the original",
    },
}


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------
def slug(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", str(text).lower()).strip("-")
    return s[:60] or "unknown"


_CLASS_RULES = [
    ("metallic glass", ["metallic glass"]),
    ("high-entropy / MPEA", ["multi-principal", "cocrfemnni", "crfeconi", "fe40mn20co20cr15si5",
                             "alcocrfe", "cocrfeni"]),
    ("titanium", ["ti-", "ti6", "tc11", "tc18", "ta15", "ta19", "ta2", "tial", "niti", "ti ", "ti-tib",
                  "ti6242"]),
    ("nickel", ["in7", "in6", "inconel", "hastelloy", "gh4169", "gh3536", "k536", "cmsx", "incolo",
                "800h", "mar-m"]),
    ("cobalt", ["cocr", "co-2", "cocrw"]),
    ("copper", ["cual", "cu7", "copper"]),
    ("magnesium", ["we43"]),
    ("aluminium", ["alsi", "al-", "aa", "scalmalloy", "a357", "a356", "aif357", "almg", "alcu", "alzn",
                   "alni", "aluminum", "aluminium", "7075", "2024", "ad1", "questek al", "er4043",
                   "er5087"]),
    ("steel", ["steel", "316", "304", "308", "17-4", "15-5", "18ni", "maraging", "ph", "er70", "er100",
               "s3", "s4", "s6", "s7", "s9", "q3", "q2", "16mn", "domex", "weldox", "grade", "ss",
               "hsla", "12crni", "24crnimo", "x90", "sg2", "iron", "fe", "h13", "x3nicomo", "r3", "r4",
               "r5", "1.2344", "a514", "st", "g3si1", "iso 14341", "sbhs", "hardox", "rqt", "wnr", "fe e"]),
]


def material_class(name: str, hint: str = "") -> str:
    n = f"{hint} {name}".lower()
    if n.strip() in ("", "nan"):
        return "unknown"
    for cls, keys in _CLASS_RULES:
        if any(k in n for k in keys):
            return cls
    if re.fullmatch(r"\s*ti\s*", str(name).lower()):
        return "titanium"
    return "other"


def first(v):
    if isinstance(v, (list, tuple)):
        return v[0] if v else np.nan
    return v


_YEAR = re.compile(r"(19|20)\d\d")
_NOTE_PREFIX = ("kn ", "kn from", "checked", "(full", "q345c", "kn calculated", "ks ", "pre-fatigued",
                "same as")


_SURNAME = r"[A-Z][a-zà-ÿ'\-]+"
_CITE_NOYEAR = re.compile(rf"^{_SURNAME}( et al\.?| and {_SURNAME})?$")


def _looks_like_citation(s: str) -> bool:
    if _YEAR.search(s) and re.search(r"[A-Za-z]{3,}", s):
        # 'S960 PIT R=0.1' has no year; 'Pre-fatigued ~10%Nf' none either
        return not re.match(r"^(S\d{3}|SBHS|UIT|HFIP|HiFIT|Q\d{3})", s)
    if re.fullmatch(r"[A-Z]{4,}( [A-Z]{3})?", s):          # project names: FATWELDHSS, REFRESH
        return True
    return bool(_CITE_NOYEAR.match(s))


def clean_references(col: pd.Series) -> tuple[pd.Series, pd.Series]:
    """Reference cells are written once per study block and sometimes split
    over two cells ('Haagensen and Alnes' / ' 2005 S700 R=0.1'). Notes such as
    'Kn from Pedersen' share the column. Returns (reference, note)."""
    refs, notes = [], []
    cur = None
    for v in col:
        note = ""
        if isinstance(v, str) and v.strip():
            s = v.strip()
            low = s.lower()
            if low.startswith(_NOTE_PREFIX):
                note = s
            elif re.match(r"^(19|20)\d\d", s) and cur and not _YEAR.search(cur):
                cur = f"{cur} {s[:4]}"
                rest = s[4:].strip()
                note = rest
            elif _looks_like_citation(s):
                cur = s
            else:
                note = s   # sub-series label such as 'S700 VAL R = -1' or 'UIT at Smax'

        refs.append(cur)
        notes.append(note)
    return pd.Series(refs, index=col.index), pd.Series(notes, index=col.index)


def normalise_citation(ref: str | None) -> str:
    if not ref:
        return "Unknown"
    r = re.sub(r"\s+", " ", ref).strip()
    r = re.sub(r"^Tabulated data from\s+", "", r, flags=re.I)
    r = re.sub(r"\bet al\.?\s*", "et al. ", r)
    r = re.sub(r"\s*-\s*(?=(19|20)\d\d)", " ", r)
    r = re.sub(r"_(?=(19|20)\d\d)", " ", r)
    return r.strip()


DETAIL_MAP = [
    ("butt", "butt weld"),
    ("transv", "transverse attachment"),
    ("t joint", "T-joint"), ("t-joint", "T-joint"),
    ("long", "longitudinal attachment"),
    ("cruciform", "cruciform joint"),
    ("overlap", "overlap joint"),
]


def norm_detail(d) -> str:
    s = str(d).lower().strip()
    for k, v in DETAIL_MAP:
        if k in s:
            if v == "transverse attachment" and "load carrying" in s:
                return "transverse attachment (load-carrying)"
            return v
    return str(d).strip() if s not in ("nan", "1") else ""


def num(x):
    return pd.to_numeric(x, errors="coerce")


# --------------------------------------------------------------------------
# welded steel (halid's compilation)
# --------------------------------------------------------------------------
def load_welded(raw: Path, sources: dict) -> pd.DataFrame:
    frames = []

    def from_sheet(df, cond_default, ref_col, grade, fy, cond, thick, joint, R, S, N, loc, tag):
        df = df.copy()
        df = df[num(df[N]).notna() & num(df[S]).notna()]
        ref, note = clean_references(df[ref_col])
        life = num(df[N])
        loc_s = df[loc].astype(str).str.lower() if loc else pd.Series("", index=df.index)
        runout = (life < 0) | loc_s.str.contains("run")
        out = pd.DataFrame({
            "dataset": "HCY-welded",
            "citation": ref.map(normalise_citation),
            "material": df[grade].astype(str).str.strip(),
            "process": "welded",
            "condition": df[cond].fillna(cond_default).astype(str).str.strip() if cond else cond_default,
            "detail": df[joint].map(norm_detail),
            "R": num(df[R]),
            "stress_range_MPa": num(df[S]),
            "N": life.abs(),
            "runout": runout.astype(int),
            "thickness_mm": num(df[thick]),
            "fy_MPa": num(df[fy]),
            "notes": note,
            "_sheet": tag,
        })
        return out

    v2 = raw / "welded" / "Fatigue_Data_v2.xlsx"
    aw = pd.read_excel(v2, sheet_name="AW (Alain+Mine)")
    frames.append(from_sheet(aw, "AW", "Reference", "Steel Grade", "fy (MPa)", "Condition",
                             "Plate Thickness (mm)", "Joint type", "Stress Ratio",
                             "Stress Range (MPa)", "Cycles", "Location", "AW"))
    hf = pd.read_excel(v2, sheet_name="HFMI")
    frames.append(from_sheet(hf, "HFMI", "Reference", "Steel Grade", "fy (MPa)", "Condition",
                             "Plate Thickness (mm)", "Joint type", "Stress Ratio",
                             "Stress Range (MPa)", "Cycles", "Location", "HFMI"))
    tig = raw / "welded" / "TIG_data.xlsx"
    for sh, loc in (("OLD", "Location"), ("NEW", "Failure Location")):
        t = pd.read_excel(tig, sheet_name=sh)
        t = t.loc[:, ~t.columns.duplicated()]
        frames.append(from_sheet(t, "TIG", "Reference", "Steel Grade", "fy (MPa)", "Condition",
                                 "Plate Thickness (mm)", "Detail", "Stress Ratio", "Nominal stress",
                                 "Fatigue life", loc, f"TIG-{sh}"))
    # TIG sheet of Fatigue_Data_v2: only the Hansel et al. (2012) series is not already in
    # TIG_data.xlsx (S355NL and S960QL longitudinal attachments, R = -1). Failures at the clamp
    # are kept as censored lives (run-outs) and flagged.
    tv = pd.read_excel(v2, sheet_name="TIG")
    tv = tv.loc[:, [c for c in tv.columns if not str(c).startswith("Unnamed")]]
    tv["Reference"] = tv["Reference"].ffill()
    tv = tv[tv["Reference"].astype(str).str.startswith("Hansel")]
    hz = from_sheet(tv, "TIG", "Reference", "Steel Grade", "fy (MPa)", "Condition",
                    "Plate Thickness (mm)", "Joint type", "Stress Ratio", "Stress Range (MPa)",
                    "Cycles", "Location", "TIG-v2")
    clamp = tv.loc[hz.index, "Location"].astype(str).str.lower().str.contains("clamp")
    hz.loc[clamp, "runout"] = 1
    hz.loc[clamp, "notes"] = "failure at the clamp, kept as a censored life"
    hz["citation"] = "Hansel 2012"           # same study as the as-welded Hansel 2012 series
    frames.append(hz)
    df = pd.concat(frames, ignore_index=True)
    # drop placeholder rows (e.g. a row of 1s used as a sheet marker)
    df = df[(df["N"] >= 100) & (df["stress_range_MPa"] >= 10)]
    df["material_class"] = "steel"
    df["stress_amp_MPa"] = df["stress_range_MPa"] / 2
    cites = df["citation"].unique()
    alias = {}
    for c in cites:
        if not _YEAR.search(c):
            lead = c.split(" and ")[0].split(" et al")[0]
            cand = sorted({x for x in cites if _YEAR.search(x) and x.startswith(lead)})
            if len(cand) >= 1:
                alias[c] = cand[0]
    df["citation"] = df["citation"].replace(alias)
    df["source_id"] = df["citation"].map(slug)
    for c in df["citation"].unique():
        yr = _YEAR.search(c)
        sources.setdefault(slug(c), {"source_id": slug(c), "citation": c, "title": "",
                                     "year": int(yr.group(0)) if yr else np.nan, "doi": "",
                                     "dataset": "HCY-welded"})
    df["series_id"] = ("HCY-welded:" + df["source_id"] + ":" + df["condition"].map(slug) + ":"
                       + df["detail"].map(slug) + ":R" + df["R"].round(2).astype(str))
    return df


# --------------------------------------------------------------------------
# FatigueData-AM2022 / CMA2022 (Zhang et al., Scientific Data 2023)
# --------------------------------------------------------------------------
def _cite_from_meta(meta: dict) -> str:
    authors = meta.get("author") or []
    first_author = str(authors[0]).split(",")[0].strip() if authors else "Unknown"
    etal = " et al." if len(authors) > 2 else (f" and {str(authors[1]).split(',')[0].strip()}"
                                               if len(authors) == 2 else "")
    return f"{first_author}{etal} {meta.get('year', '')}".strip()


def _conditions(proc: dict) -> str:
    parts = []
    for p in (proc or {}).get("proc_para", []) or []:
        t = str(p.get("type", ""))
        m = p.get("method")
        if t in ("NHT", ""):
            continue
        parts.append(f"{t}:{m}" if m else t)
    for p in (proc or {}).get("surf_para", []) or []:
        m = p.get("method")
        if m:
            parts.append(f"SURF:{m}")
    if not parts:
        return "as-built" if (proc or {}).get("proc_para") else ""
    return "; ".join(dict.fromkeys(parts))


def _thin_dadn(pts: list) -> list:
    if len(pts) <= DADN_MAX_POINTS:
        return pts
    arr = sorted(pts, key=lambda p: p[0])
    idx = np.unique(np.linspace(0, len(arr) - 1, DADN_MAX_POINTS).round().astype(int))
    return [arr[i] for i in idx]


def load_zhang(path: Path, key: str, tag: str, sources: dict):
    data = json.loads(path.read_text())[key]
    sn, en, dadn = [], [], []
    for ia, art in enumerate(data["articles"]):
        meta = art["metadata"]
        cite = _cite_from_meta(meta)
        sid = slug(meta.get("doi") or cite)
        sources.setdefault(sid, {"source_id": sid, "citation": cite, "title": meta.get("title", ""),
                                 "year": meta.get("year"), "doi": meta.get("doi", ""),
                                 "dataset": tag})
        for di, ds in enumerate(art["scidata"]["datasets"]):
            fat, mat, test = ds["fatigue"], ds.get("materials", {}), ds.get("testing", {})
            mname = mat.get("mat_name", "")
            mcls = material_class(mname, mat.get("mat_type", ""))
            if "am" in ds:
                process = f"AM {ds['am'].get('am_type', '')}".strip()
            else:
                process = "; ".join(p.get("type", "") for p in ds.get("processing", {}).get("proc_para", [])[:2])
            cond = _conditions(ds.get("processing"))
            mech = ds.get("static_mech") or ds.get("mech_prop") or {}
            base = {
                "dataset": tag, "source_id": sid, "series_id": f"{tag}:{ia}:{di}",
                "material_class": mcls, "material": mname, "process": process,
                "condition": cond, "R": first(test.get("fat_r")),
                "temp_C": first(test.get("fat_temp")), "environment": test.get("fat_env", ""),
                "fy_MPa": first(mech.get("yield_strength")),
                "uts_MPa": first(mech.get("tensile_strength")),
                "notes": test.get("fat_type", ""),
            }
            t = fat["fdata_type"]
            if t == "sn":
                for p in fat["fat_data"]:
                    sn.append({**base, "N": p[0], "stress_amp_MPa": p[1],
                               "runout": int(p[2]) if len(p) > 2 else 0,
                               "kt": first(test.get("spec_kt")),
                               "frequency_Hz": first(test.get("frequency")),
                               "thickness_mm": first(test.get("spec_size"))})
            elif t == "en":
                for p in fat["fat_data"]:
                    en.append({**base, "N": p[0], "strain_amp": p[1],
                               "runout": int(p[2]) if len(p) > 2 else 0,
                               "E_GPa": first(mech.get("modulus"))})
            elif t == "dadn":
                for p in _thin_dadn(fat["fat_data"]):
                    dadn.append({**base, "dK_MPa_sqrtm": p[0], "dadN_m_per_cycle": p[1],
                                 "specimen": test.get("spec_desc", "")})
    sn = pd.DataFrame(sn)
    if len(sn):
        sn["stress_range_MPa"] = 2 * sn["stress_amp_MPa"]
        sn["detail"] = ""
    return sn, pd.DataFrame(en), pd.DataFrame(dadn)


# --------------------------------------------------------------------------
# AM Ti-6Al-4V series (AllData.mat, 2023 paper)
# --------------------------------------------------------------------------
def delatex(s: str) -> str:
    """Turn LaTeX accents such as G{\\"u}nther or P{\\'e}rez into Unicode."""
    import unicodedata
    marks = {'"': "\u0308", "'": "\u0301", "`": "\u0300", "^": "\u0302", "~": "\u0303"}
    s = re.sub(r'\{?\\([\"\'`^~])\{?([A-Za-z])\}?\}?', lambda m: m.group(2) + marks[m.group(1)], s)
    return unicodedata.normalize("NFC", s)


def load_ti_am(path: Path, sources: dict) -> pd.DataFrame:
    import scipy.io as sio

    m = sio.loadmat(path)
    pts = m["AllPoints"][0]
    rows = []

    def sc(x):
        a = np.asarray(x).ravel()
        return float(a[0]) if a.size else np.nan

    for s in pts:
        name = str(np.asarray(s["name"]).ravel()[0])
        author = name.split()[0]
        sid = slug(f"tiam-{author}")
        sources.setdefault(sid, {"source_id": sid, "citation": f"{delatex(author)} (compiled in Johnsen et al. 2024)",
                                 "title": "", "year": np.nan, "doi": "", "dataset": "HCY-TiAM"})
        N = np.asarray(s["N"], dtype=float).ravel()
        sa = np.asarray(s["sa"], dtype=float).ravel()
        for n, a in zip(N, sa):
            rows.append({
                "dataset": "HCY-TiAM", "source_id": sid, "series_id": f"HCY-TiAM:{slug(name)}",
                "material_class": "titanium", "material": "Ti-6Al-4V", "process": "AM",
                "condition": name.split(" ", 2)[-1] if " " in name else "",
                "detail": "", "R": sc(s["SRatio"]), "stress_amp_MPa": a, "N": n,
                # the source does not report run-outs; tests that reached 1e7 cycles are taken as run-outs
                "runout": 1 if n >= 1e7 else 0,
                "thickness_mm": sc(s["Thick"]), "fy_MPa": sc(s["YieldS"]),
                "uts_MPa": sc(s["UTS"]), "kt": sc(s["Kt"]), "frequency_Hz": sc(s["TestFreq"]),
                "notes": ("run-out not reported in the source; taken as run-out because N >= 1e7. " if n >= 1e7 else "")
                         + "coded fields (Heat, Surf, ProdM, BuildD, Notch, Load, Fail) kept in raw file",
            })
    df = pd.DataFrame(rows)
    df["stress_range_MPa"] = 2 * df["stress_amp_MPa"]
    return df


# --------------------------------------------------------------------------
# Mooring chains (2025 paper)
# --------------------------------------------------------------------------
def load_mooring(path: Path, sources: dict) -> pd.DataFrame:
    d = pd.read_excel(path)
    d = d[num(d["Cycles to Failure"]).notna()]
    orig = d["Unnamed: 15"].fillna(d["Unnamed: 14"]).ffill().astype(str)

    def chain_cite(x: str) -> str:
        x = x.replace("et all", "et al.").replace("_", " ")
        m = re.search(r"(Fern[aá]ndez)[^0-9]*((19|20)\d\d)", x)
        if m:
            return f"Fernández et al. {m.group(2)}"
        if "Gabrielsen" in x:
            return "Gabrielsen et al."
        return "Lone et al. 2021"

    cite = orig.map(chain_cite)
    for c in cite.unique():
        yr = _YEAR.search(c)
        sources.setdefault(slug(c), {"source_id": slug(c), "citation": c, "title": "",
                                     "year": int(yr.group(0)) if yr else np.nan, "doi": "",
                                     "dataset": "HCY-mooring"})
    out = pd.DataFrame({
        "dataset": "HCY-mooring", "source_id": cite.map(slug),
        "series_id": "HCY-mooring:" + d["Detail"].astype(str).map(slug),
        "material_class": "steel", "material": "Mooring chain " + d["Steel grade"].astype(str),
        "process": "mooring chain",
        "condition": "corrosion grade " + d["Corrosion grade"].astype(str),
        "detail": d["Detail"].astype(str).str.strip(),
        "R": num(d["Stress Ratio"]),
        "stress_range_MPa": num(d["Stress Range [Mpa]"]),
        "N": num(d["Cycles to Failure"]), "runout": 0,
        "thickness_mm": np.nan, "fy_MPa": np.nan,
        "notes": "source as recorded: " + orig + "; diameter " + d["Diameter [mm]"].astype(str) + " mm; pitting depth "
                 + d["pitting depth (mm)"].astype(str) + " mm",
    })
    out["stress_amp_MPa"] = out["stress_range_MPa"] / 2
    return out


# --------------------------------------------------------------------------
# Virkler da/dN replicates
# --------------------------------------------------------------------------
def load_virkler(path: Path, sources: dict) -> pd.DataFrame:
    dk = pd.read_excel(path, sheet_name="delta_K", header=None)
    da = pd.read_excel(path, sheet_name="da_dN", header=None)
    sid = "virkler-hillberry-goel-1979"
    sources[sid] = {"source_id": sid, "citation": "Virkler, Hillberry and Goel 1979",
                    "title": "The statistical nature of fatigue crack propagation",
                    "year": 1979, "doi": "10.1115/1.3443666", "dataset": "Virkler1979"}
    rows = []
    for j in range(dk.shape[1]):
        for k, v in zip(dk[j], da[j]):
            if k > 0 and v > 0:
                rows.append({"dataset": "Virkler1979", "source_id": sid,
                             "series_id": f"Virkler1979:specimen-{j + 1}",
                             "material_class": "aluminium", "material": "2024-T3",
                             "process": "wrought", "condition": "", "R": 0.2,
                             "dK_MPa_sqrtm": k, "dadN_m_per_cycle": v,
                             "specimen": f"M(T) replicate {j + 1}", "environment": "air",
                             "notes": "ΔK as given in the source file; it is higher than ΔK from the published test (P_max 23.35 kN, R = 0.2, W = 152 mm, B = 2.54 mm) and is under verification"})
    return pd.DataFrame(rows)


# --------------------------------------------------------------------------
# Multiaxial welded joints (bending/tension + torsion/shear)
# --------------------------------------------------------------------------
# One entry per sheet of MultiaxialFatigueData.xlsx. Citations, thickness and
# loading types follow Pedersen (2016), Table 1 and Table A.3.
MX_SHEETS = {
    "Siljander": ("Siljander et al. 1991", "Nonproportional biaxial fatigue of welded joints, UILU-ENG 158, Univ. of Illinois", 1991,
                  "tube-to-plate fillet weld", "bending", "torsion", 9.5),
    "Backstrom": ("Bäckström 2003", "Multiaxial fatigue life assessment of welds based on nominal and hot spot stresses, PhD thesis, Lappeenranta", 2003,
                  "SHS tube-to-plate fillet weld", "bending", "torsion", 5.0),
    "Yung": ("Yung & Lawrence 1989", "Predicting the fatigue life of welded joints under combined bending and torsion, EGF3", 1989,
             "tube-to-plate fillet weld", "bending", "torsion", 8.0),
    "SonsinoTP": ("Sonsino 1995", "Multiaxial fatigue of welded joints under in-phase and out-of-phase local strains and stresses, Int J Fatigue 17:55-70", 1995,
                  "tube-to-plate fillet weld", "bending", "torsion", 10.0),
    "SonsinoTT": ("Sonsino 1995", "Multiaxial fatigue of welded joints under in-phase and out-of-phase local strains and stresses, Int J Fatigue 17:55-70", 1995,
                  "tube-to-tube fillet weld", "bending", "torsion", 6.0),
    "Witt": ("Witt & Zenner 1997", "Multiaxial fatigue behaviour of welded flange-tube connections under combined loading, 5th ICBMFF, Cracow", 1997,
             "tube-to-flange fillet weld", "bending", "torsion", 8.0),
    "Amstutz": ("Amstutz et al. 2001", "Fatigue crack growth of a welded tube-flange connection under bending and torsional loading, FFEMS 24:357-368", 2001,
                "tube-to-flange fillet weld", "bending", "torsion", 10.0),
    "Yousefi": ("Yousefi et al. 2001", "Fatigue strength of welded joints under multiaxial loading: experiments and calculations, FFEMS 24:339-355", 2001,
                "tube-to-flange fillet weld", "bending", "torsion", 8.0),
    "Razmjoo": ("Razmjoo 2000", "Fatigue of load-carrying fillet welded joints under multiaxial loading, TWI / ESIS 22", 2000,
                "tube-to-plate fillet weld", "tension", "torsion", 3.2),
    "Archer": ("Archer 1987", "Fatigue of a welded steel attachment under combined direct stress and shear stress, Int Conf Fatigue of Welded Constructions, TWI", 1987,
               "beam with welded attachment", "bending", "shear", 6.0),
    "DahleTW": ("Dahle et al. 1997", "High strength welded box beams subjected to torsion and bending, Proc 1st North European Eng and Sci Conf", 1997,
                "box beam, transverse butt weld", "bending", "torsion", 10.0),
    "TakahashiL": ("Takahashi et al. 2003", "Fatigue behaviour of box-welded joint under biaxial cyclic loading, FFEMS 26:439-448", 2003,
                   "box-welded joint, longitudinal attachment", "tension", "transverse tension", 12.0),
    "TakahashiU": ("Takahashi et al. 2003", "Fatigue behaviour of box-welded joint under biaxial cyclic loading, FFEMS 26:439-448", 2003,
                   "box-welded joint, longitudinal attachment", "tension", "transverse tension", 12.0),
}
# Notch stress tensor at unity nominal stress, IIW r_ref = 1 mm, global weld frame
# (x across the weld, y along it, z through thickness): Pedersen (2016) Table A.4.
# Order: sx, sy, sz, txy, tyz, txz.
MX_NOTCH = {
    "Siljander": ([2.34, 0.76, 0.15, 0.00, -0.00, -0.53], [0.00, -0.00, -0.00, 1.63, -0.33, 0.00]),
    "Backstrom": ([3.45, 1.07, 0.75, 0.06, -0.01, -0.81], [0.00, -0.01, -0.00, 1.42, -0.39, 0.00]),
    "Yung": ([2.80, 0.96, 0.25, -0.00, 0.00, -0.65], [-0.00, 0.00, -0.00, 1.57, -0.35, 0.00]),
    "SonsinoTP": ([3.31, 1.14, 0.16, -0.00, 0.00, -0.68], [-0.00, -0.00, -0.00, 1.74, -0.34, -0.00]),
    "SonsinoTT": ([1.65, 0.22, 0.04, 0.01, 0.01, -0.22], [-0.00, 0.02, -0.02, 1.36, -0.17, 0.07]),
    "Witt": ([2.88, 1.04, 0.24, -0.00, -0.00, -0.61], [-0.00, 0.00, 0.00, 1.62, -0.33, -0.00]),
    "Amstutz": ([3.31, 1.14, 0.16, -0.00, 0.00, -0.68], [-0.00, -0.00, -0.00, 1.74, -0.34, -0.00]),
    "Yousefi": ([2.88, 1.04, 0.24, -0.00, -0.00, -0.61], [-0.00, 0.00, -0.00, 1.62, -0.33, -0.00]),
    "Razmjoo": ([4.06, 1.85, 0.19, 0.00, 0.00, -0.83], [0.00, 0.00, 0.00, 1.46, -0.29, 0.00]),
    "Archer": ([2.00, 0.40, 0.11, -0.01, 0.00, -0.42], [0.07, -0.02, 0.00, 1.57, -0.33, -0.01]),
    "DahleTW": ([1.79, 0.30, 0.14, -0.00, 0.00, -0.43], [0.00, -0.00, 0.00, 1.55, -0.39, 0.00]),
    "TakahashiL": ([2.62, 0.43, 0.38, 0.04, -0.01, -0.67], [-0.84, 0.39, -0.13, -0.01, 0.00, 0.23]),
    "TakahashiU": ([3.15, 0.62, 0.41, 0.05, -0.01, -0.76], None),
}
MX_KM = {"DahleTW": 1.10}   # misalignment correction on the normal stress (IIW), as in Pedersen (2016)
# nominal yield strength of the steel grades in the Pedersen (2016) collection (MPa);
# ASTM A519 covers several grades and is left without a value
MX_FY = {"S355": 355, "Fe E 460": 460, "StE 460": 460, "StE460": 460, "S460M": 460, "P 460": 460,
         "BS4360-50D": 355, "BS4360 43C/A": 275, "Domex 350": 350, "JIS SM400B": 245}

# Full references for welded data sources that the spreadsheets cite by author and year only.
# Matched by author, year, steel and treatment; "(probable match)" marks cases to confirm.
SOURCE_META = {
    "ahola-et-al-2022": ("Ahola, Lipiäinen, Afkhami, Lilja & Björk 2022",
                         "Fatigue performance of the welded details of an old, demolished steel railway bridge. Engineering Structures 256, 113966",
                         "10.1016/j.engstruct.2022.113966"),
    "ahola-2023": ("Ahola, Lipiäinen, Riski, Koskimäki, Pyörret & Björk 2023",
                   "Fatigue strength of shot-peened as-welded joints and post-weld-treated and subsequently clean-blasted fillet weld joints. Welding in the World 67(6), 1559-1574",
                   "10.1007/s40194-023-01498-3"),
    "brunnhofer-et-al-2022": ("Brunnhofer, Buzzi, Pertoll, Rieger & Leitner 2022",
                              "Fatigue design of mild and high-strength steel cruciform joints in as-welded and HFMI-treated condition by nominal and effective notch stress approach. Procedia Structural Integrity 38, 477-489",
                              "10.1016/j.prostr.2022.03.048"),
    "hrabowski-et-al-2015": ("Hrabowski, Herion & Ummenhofer 2015",
                             "Kurzzeitfestigkeit von Schweißverbindungen aus höchst- und ultrahochfesten Stählen. Stahlbau 84(9), 612-619",
                             "10.1002/stab.201510302"),
    "hultgren-2023": ("Hultgren, Mansour & Barsoum 2023",
                      "Fatigue strength assessment of welded joints incorporating the variability in local weld geometry using a probabilistic framework. International Journal of Fatigue 167, 107364",
                      "10.1016/j.ijfatigue.2022.107364"),
    "jonsson-et-al-2022": ("Jonsson, Narström & Barsoum 2022",
                           "Fatigue and ultimate strength assessment of post weld treated Strenx 1100 Plus butt welds. Procedia Structural Integrity 38, 411-417",
                           "10.1016/j.prostr.2022.03.042"),
    "kyung-et-al-2007": ("Kyung, Lee, Lee & Kim 2007",
                         "Evaluation of fatigue strength of fillet welded connections with respect to different post-weld treatment methods. Key Engineering Materials 348-349, 921-924",
                         "10.4028/www.scientific.net/KEM.348-349.921"),
    "mettanen-2020": ("Mettänen, Nykänen, Skriko, Ahola & Björk 2020",
                      "Fatigue strength assessment of TIG-dressed ultra-high-strength steel fillet weld joints using the 4R method. International Journal of Fatigue 139, 105745",
                      "10.1016/j.ijfatigue.2020.105745"),
    "mohammadi-et-al-2023": ("Barzegar-Mohammadi, Haghpanahi, Zeinoddini & Miresmaeili 2023",
                             "Effects of TIG dressing, PWHT and temper bead techniques on microstructure and fatigue strength of fillet welded steel patch repairs. Journal of Materials Research and Technology 22, 3442-3462",
                             "10.1016/j.jmrt.2022.12.146"),
    "skriko-et-al-2017": ("Skriko, Ghafouri & Björk 2017",
                          "Fatigue strength of TIG-dressed ultra-high-strength steel fillet weld joints at high stress ratio. International Journal of Fatigue 94, 110-120",
                          "10.1016/j.ijfatigue.2016.09.018"),
    "wei-et-al-2023": ("Wei, Shi, Wei, Xia, Zhou, Masoudi Nejad & Berto 2023",
                       "Fatigue performance assessment of thick TIG-dressing cruciform welded joints made by Q355D structural steel. Journal of Materials Research and Technology 27, 5977-5993",
                       "10.1016/j.jmrt.2023.11.037"),
    "werner-et-al-2023": ("Werner, Nitschke-Pagel & Dilger 2023",
                          "Capability of weld seam improvement techniques for the fatigue strength optimization of welded high strength steels. Welding in the World 67(6), 1575-1580",
                          "10.1007/s40194-023-01485-8"),
    "pedersen-2009": ("Pedersen, Mouritsen, Hansen, Andersen & Wenderby 2010 (probable match)",
                      "Re-analysis of fatigue data for welded joints using the notch stress approach. International Journal of Fatigue 32(10), 1620-1626",
                      "10.1016/j.ijfatigue.2010.03.001"),
    "pedersen-et-al-2009": ("Pedersen, Mouritsen, Hansen, Andersen & Wenderby 2010 (probable match)",
                            "Re-analysis of fatigue data for welded joints using the notch stress approach. International Journal of Fatigue 32(10), 1620-1626",
                            "10.1016/j.ijfatigue.2010.03.001"),
    "branco-et-al-1999": ("Branco 1999 (probable match)",
        "Fatigue performance of tungsten inert gas (TIG) and plasma welds in thin sections. International Journal of Fatigue 21, 587-601",
        "10.1016/s0142-1123(98)00084-x"),
    "dahle-1998": ("Dahle 1998",
        "Design fatigue strength of TIG-dressed welded joints in high-strength steels subjected to spectrum loading. International Journal of Fatigue 20, 677-681",
        "10.1016/s0142-1123(98)00031-0"),
    "deguchi-et-al-2012": ("Deguchi et al. 2012",
        "Fatigue strength improvement for ship structures by Ultrasonic Peening. Journal of Marine Science and Technology 17, 360-369",
        "10.1007/s00773-012-0172-3"),
    "galtier-2004": ("Galtier & Statnikov 2004",
        "The Influence of Ultrasonic Impact Treatment on Fatigue Behaviour of Welded Joints in High-Strength Steel. Welding in the World 48, 61-66",
        "10.1007/bf03266433"),
    "huo-et-al-2005": ("Huo, Wang & Zhang 2005",
        "Investigation of the fatigue behaviour of the welded joints treated by TIG dressing and ultrasonic peening under variable-amplitude load. International Journal of Fatigue 27, 95-101",
        "10.1016/j.ijfatigue.2004.05.009"),
    "kuhlmann-et-al-2006": ("Kuhlmann, Dürr & Günther 2006",
        "Improvement of fatigue strength of welded high strength steels by application of post-weld treatment methods. IABSE Symposium, Budapest 2006: Responding to Tomorrow's Challenges in Structural Engineering, 25-32",
        "10.2749/222137806796185571"),
    "lieurade-et-al-2008": ("Lieurade, Huther & Lefebvre 2008",
        "Effect of Weld Quality and Postweld Improvement Techniques on the Fatigue Resistance of Extra High Strength Steels. Welding in the World 52, 106-115",
        "10.1007/bf03266658"),
    "lihavainen-et-al-2006": ("Lihavainen & Marquis 2006 (probable match)",
        "Fatigue Life Estimation of Ultrasonic Impact Treated Welds Using a Local Strain Approach. Steel Research International 77, 896-900",
        "10.1002/srin.200606478"),
    "martinez-and-blom-1995": ("Martinez, Blom & Wang 1996 (probable match)",
        "Fatigue Behaviour of TIG Improved Welds. Fatigue '96, 1403-1408",
        "10.1016/b978-008042268-8/50102-7"),
    "mori-et-al-2012": ("Mori, Shimanuki & Tanaka 2012",
        "Effect of UIT on fatigue strength of web-gusset welded joints considering service condition of steel structures. Welding in the World 56, 141-149",
        "10.1007/bf03321388"),
    "mori-2012": ("Mori, Shimanuki & Tanaka 2012 (probable match)",
        "Effect of UIT on fatigue strength of web-gusset welded joints considering service condition of steel structures. Welding in the World 56, 141-149",
        "10.1007/bf03321388"),
    "okawa-et-al-2011": ("Okawa, Shimanuki, Funatsu, Nose & Sumi 2012 (probable match)",
        "Effect of preload and stress ratio on fatigue strength of welded joints improved by ultrasonic impact treatment. Welding in the World 57, 235-241",
        "10.1007/s40194-012-0018-y"),
    "ramalho-et-al-2011": ("Ramalho, Ferreira & Branco 2011",
        "Fatigue behaviour of T welded joints rehabilitated by tungsten inert gas and plasma dressing. Materials & Design 32, 4705-4713",
        "10.1016/j.matdes.2011.06.051"),
    "sen-li-et-al-2011": ("Li, Wang, Zhang & Tan 2011",
        "Fatigue Behavior of the Low-Strength Steel Welded Joints Treated by TIG Dressing and Ultrasonic Peening Combined Method. Advanced Materials Research 295-297, 1885-1889",
        "10.4028/www.scientific.net/amr.295-297.1885"),
    "zhu-et-al-2011": ("Zhu, Shi, Jin & Zhang 2011 (probable match)",
        "Investigation of TIG Dressing and Chilling Treatment for Improving the Fatigue Strength of Welded Joints. Advanced Materials Research 279, 230-234",
        "10.4028/www.scientific.net/amr.279.230"),
    "statnikov-2002": ("Statnikov, Muktepavel & Blomqvist 2002",
        "Comparison of Ultrasonic Impact Treatment (UIT) and Other Fatigue Life Improvement Methods. Welding in the World 46, 20-32",
        "10.1007/bf03266368"),
    "statnikov-et-al-2002": ("Statnikov, Muktepavel & Blomqvist 2002",
        "Comparison of Ultrasonic Impact Treatment (UIT) and Other Fatigue Life Improvement Methods. Welding in the World 46, 20-32",
        "10.1007/bf03266368"),
    "wang-et-al-2009": ("Wang, Wang, Huo & Zhang 2009",
        "Discussion on fatigue design of welded joints enhanced by ultrasonic peening treatment (UPT). International Journal of Fatigue 31, 644-650",
        "10.1016/j.ijfatigue.2008.03.030"),
    "weich-2008": ("Weich, Ummenhofer, Nitschke-Pagel, Dilger & Eslami 2009 (probable match)",
        "Fatigue Behaviour of Welded High-Strength Steels after High Frequency Mechanical Post-Weld Treatments. Welding in the World 53, R322-R332",
        "10.1007/bf03263475"),
    "yekta-and-walbridge-2012": ("Yekta, Yeung & Walbridge 2012 (probable match)",
        "Fatigue Testing and Finite Element Analysis of Bridge Welds Retrofitted by Ultrasonic Impact Treatment. Structures Congress 2012, 657-666",
        "10.1061/9780784412367.059"),
    "choi-2005": ("Choi & Choi 2005 (probable match)",
        "Fatigue life prediction of out-of-plane gusset welded joints using strain energy density factor approach. Theoretical and Applied Fracture Mechanics 44, 16-26",
        "10.1016/j.tafmec.2005.05.002"),
    "yildirim-et-al-2012": ("Yıldırım & Marquis 2012 (probable match)",
                            "Fatigue strength improvement factors for high strength steel welded joints treated by high frequency mechanical impact. International Journal of Fatigue 44, 168-176",
                            "10.1016/j.ijfatigue.2012.05.002"),
}

MX_LOAD = {"B": "primary only", "F": "primary only", "T": "secondary only",
           "P": "proportional", "NP": "non-proportional"}


def load_multiaxial(path: Path, sources: dict) -> tuple[pd.DataFrame, dict]:
    xl = pd.ExcelFile(path)
    spec = pd.read_excel(path, sheet_name="Specimens", header=1).iloc[1:]
    spec = spec[spec["Author"].notna() & (spec["Author"].astype(str).str.strip() != "")]
    spec["key"] = spec["Author"].astype(str).str.split("=").str[0].str.strip()
    geometry, rows = {}, []
    for sheet, (cite, title, year, joint, p_load, s_load, t) in MX_SHEETS.items():
        sid = slug(cite)
        sources.setdefault(sid, {"source_id": sid, "citation": cite, "title": title, "year": year,
                                 "doi": "", "dataset": "HCY-multiaxial-welded"})
        sp = spec[spec["key"] == sheet]
        sp = sp.iloc[0] if len(sp) else None

        def f(col, default=np.nan):
            if sp is None:
                return default
            v = pd.to_numeric(sp.get(col), errors="coerce")
            return default if pd.isna(v) else float(v)

        sec_hs = f("s_hsy") if s_load == "transverse tension" else f("t_hs")
        geometry[sheet] = {
            "citation": cite, "joint": joint, "primary": p_load, "secondary": s_load,
            "thickness_mm": t, "dimensions": None if sp is None else str(sp["Dimensions"]),
            "weld": None if sp is None else str(sp["Weld"]),
            "notch": {"primary": MX_NOTCH[sheet][0], "secondary": MX_NOTCH[sheet][1]},
            "hotspot": {"primary": f("s_hsx", 1.0), "secondary": None if MX_NOTCH[sheet][1] is None else sec_hs},
            "km": MX_KM.get(sheet, 1.0),
        }
        d = pd.read_excel(path, sheet_name=sheet)
        cols = list(d.columns)
        d = d[pd.to_numeric(d[cols[6]], errors="coerce").notna()]
        has_phase = "Phase" in cols
        for _, r in d.iterrows():
            load = str(r[cols[2]]).strip()
            d1 = float(pd.to_numeric(r[cols[4]], errors="coerce") or 0)
            d2 = float(pd.to_numeric(r[cols[5]], errors="coerce") or 0)
            R1 = pd.to_numeric(r[cols[8]], errors="coerce")
            R2 = pd.to_numeric(r[cols[9]], errors="coerce")
            comment = str(r[cols[-1]]) if sheet == "Archer" else ""
            freq_shift = sheet == "Archer" and "1:2" in comment
            if load == "NP" and freq_shift:
                # Archer (1987) series 5-8: shear at half the bending frequency, f_sigma : f_tau = 2 : 1
                # (Winther et al., Int J Fatigue 209 (2026) 109580, Sect. 1)
                ph, phs = np.nan, "frequency shift 2:1 (Archer 1987, as reported by Winther et al. 2026)"
            elif load == "NP":
                if has_phase and pd.notna(r["Phase"]):
                    ph, phs = float(r["Phase"]), "sheet"
                elif sheet == "Backstrom":
                    ph, phs = 90.0, "reference (path F, 90°)"
                else:
                    ph, phs = 90.0, "assumed 90°"
            else:
                ph = float(r["Phase"]) if has_phase and pd.notna(r.get("Phase")) else 0.0
                phs = "sheet" if has_phase else "in phase"
            mat = r[cols[10]] if pd.notna(r[cols[10]]) else None
            rows.append({
                "dataset": "HCY-multiaxial-welded", "source_id": sid,
                "series_id": f"MX:{sheet}:{int(r[cols[0]]) if pd.notna(r[cols[0]]) else 0}",
                "specimen_type": sheet, "material_class": "steel",
                "material": str(mat).strip() if mat else "",
                "joint": joint, "primary_load": p_load, "secondary_load": s_load,
                "load_case": MX_LOAD.get(load, load),
                "d1_nom_MPa": d1, "d2_nom_MPa": d2,
                "R1": R1 if d1 > 0 and pd.notna(R1) else (-1.0 if d1 > 0 else np.nan),
                "R2": R2 if d2 > 0 and pd.notna(R2) else (-1.0 if d2 > 0 else np.nan),
                "phase_deg": ph if d1 > 0 and d2 > 0 else np.nan,
                "phase_source": phs if d1 > 0 and d2 > 0 else "",
                "N": float(r[cols[6]]),
                "runout": int(str(r[cols[11]]).strip().upper() == "RO"),
                "stress_relieved": int(str(r[cols[12]]).strip().upper() == "SR"),
                "thickness_mm": t, "test_id": str(r[cols[1]]),
                "notes": "secondary load is transverse normal stress (sigma_y)" if s_load == "transverse tension" else "",
                "_fr": 2.0 if freq_shift else 1.0,
            })
    out = pd.DataFrame(rows)
    # same material missing on some rows of a sheet: fill from the sheet
    out["material"] = out.groupby("specimen_type")["material"].transform(
        lambda s: s.replace("", np.nan).ffill().bfill().fillna(""))
    out["fy_MPa"] = out["material"].map(MX_FY)
    out["freq_ratio"] = np.where((out["d1_nom_MPa"] > 0) & (out["d2_nom_MPa"] > 0), out.pop("_fr"), np.nan)
    return out, geometry


# Two misprints in Table A.8 of Winther et al. (2026), corrected from the force and torque
# columns, which are proportional to the stresses (6.60 MPa/kN, 0.433 MPa/Nm):
WINTHER_FIX = {"W203": ("dtau_MPa", 297.0), "W000-2": ("dsigma_MPa", 275.0)}


def load_winther(path: Path, sources: dict) -> tuple[pd.DataFrame, dict]:
    """125 tension-torsion tests on tube-to-tube butt welds (Winther et al. 2026, CC BY 4.0).
    Nominal stresses at the weld; lives at 5 % stiffness drop, counted in normal stress cycles
    (N_sigma) for combined loading as in the paper."""
    sid = "winther-et-al-2026"
    sources[sid] = {"source_id": sid, "citation": "Winther et al. (2026)",
                    "title": "Multiaxial fatigue testing of welded steel joints under frequency- and "
                             "phase-shifted non-proportional loading. Int J Fatigue 209, 109580",
                    "year": 2026, "doi": "10.1016/j.ijfatigue.2026.109580", "dataset": "Winther2026"}
    d = pd.read_csv(path)
    rows = []
    for _, r in d.iterrows():
        ds, dt = float(r["dsigma_MPa"]), float(r["dtau_MPa"])
        note = []
        if r["test_id"] in WINTHER_FIX:
            col, val = WINTHER_FIX[r["test_id"]]
            note.append(f"{col} {r[col]:g} in the table, {val:g} from the load column")
            ds, dt = (val, dt) if col == "dsigma_MPa" else (ds, val)
        lt = r["load_type"]
        if lt.startswith("pure tension"):
            case, N = "primary only", r["N_sigma"]
        elif lt.startswith("pure torsion"):
            case, N = "secondary only", r["N_tau"]
        else:
            N = r["N_sigma"]
            case = "proportional" if lt.startswith("combined proportional") else "non-proportional"
        both = ds > 0 and dt > 0
        fr = float(r["f_sigma_Hz"]) / float(r["f_tau_Hz"]) if both else np.nan
        ph = abs(float(r["phi_tau_deg"]) - float(r["phi_sigma_deg"])) if both else np.nan
        if isinstance(r["remark"], str) and r["remark"] == "HAZ":
            note.append("failure in the heat-affected zone")
        rows.append({
            "dataset": "Winther2026", "source_id": sid, "series_id": f"MX:Winther:{lt}",
            "specimen_type": "Winther", "material_class": "steel", "material": "E355+N",
            "joint": "tube-to-tube butt weld", "primary_load": "tension", "secondary_load": "torsion",
            "load_case": case, "d1_nom_MPa": ds, "d2_nom_MPa": dt,
            "R1": -1.0 if ds > 0 else np.nan, "R2": -1.0 if dt > 0 else np.nan,
            "phase_deg": ph, "phase_source": "paper" if both else "", "N": float(N),
            "runout": int(r["remark"] == "Runout"), "stress_relieved": 0, "thickness_mm": 2.9,
            "test_id": r["test_id"], "freq_ratio": fr, "fy_MPa": 370.0, "notes": "; ".join(note),
        })
    geometry = {"Winther": {
        "citation": "Winther et al. (2026)", "joint": "tube-to-tube butt weld", "primary": "tension",
        "secondary": "torsion", "thickness_mm": 2.9, "dimensions": "tube, 2.9 mm wall at the weld",
        "weld": "MAG, full penetration butt weld", "notch": None, "hotspot": None, "km": 1.0,
        "nominal_curves": {"dsR": 150.1, "mS": 3.06, "dtR": 160.5, "mT": 4.96,
                           "note": "mean curves of the pure tension and pure torsion tests, Table 4"},
    }}
    return pd.DataFrame(rows), geometry


def load_mx_catalogue(path: Path) -> pd.DataFrame:
    d = pd.read_excel(path).dropna(how="all")
    d.columns = ["author", "title", "year", "key", "specimen", "condition", "thickness", "seam",
                 "crack_location", "load_1", "R_1", "load_2", "R_2", "phase", "load_ratio", "material",
                 "comments_1", "comments_2", "comments_3"]
    d = d[d["author"].notna()]
    covered = ["siljander", "bäckström", "baeckstroem", "yung", "witt", "amstutz", "razmjoo", "archer",
               "takahashi", "dahle", "yousefi"]
    d["in_fatlas"] = d["author"].str.lower().apply(lambda a: int(any(c in a for c in covered)))
    d.loc[d["key"].astype(str).str.startswith("Sonsino1995"), "in_fatlas"] = 1
    for c in d.columns:
        if d[c].dtype == object:
            d[c] = d[c].astype(str).str.strip().replace({"nan": "", "-": ""})
    return d


# --------------------------------------------------------------------------
# COST Action CA23109 (FABER) WG4.3 multiaxial dataset of non-welded metals (Zenodo, CC BY 4.0)
# --------------------------------------------------------------------------
COST_DOI = "10.5281/zenodo.23083493"
COST_MAT = {   # file -> (material, material class, process)
    "25CrMo4": ("25CrMo4", "steel", "wrought"), "30NCD16": ("30NCD16", "steel", "wrought"),
    "34Cr4": ("34Cr4", "steel", "wrought"), "42CrMo4_QT": ("42CrMo4 QT", "steel", "wrought"),
    "982FA": ("982FA hard steel", "steel", "wrought"), "AISI316L": ("AISI 316L", "steel", "wrought"),
    "CX18": ("CX18", "steel", "wrought"), "En3B": ("EN3B", "steel", "wrought"),
    "GGG60": ("GGG60", "cast iron", "cast"), "GJS600": ("GJS600", "cast iron", "cast"),
    "S65A": ("S65A", "steel", "wrought"), "Ti6Al4V": ("Ti-6Al-4V", "titanium", "wrought"),
}
# Out-of-phase series whose phase columns are empty in the workbook; the series names say
# out of phase (Susmel & Taylor "ofP") or non-proportional (Janssens "Non_prop").
COST_PHASE_FROM_NAME = [(r"^r\d+_ofP", 90.0), (r"^Non_prop", 90.0)]


def _cost_num(x):
    try:
        v = float(x)
        return v if np.isfinite(v) else np.nan
    except (TypeError, ValueError):
        return np.nan


def _cost_geometry(file, name, notched, gtype):
    """Group label for specimens of one geometry, from the series name in the workbook."""
    n = str(name).strip()
    if not re.search(r"Dnet\d+$", n):
        n = re.sub(r"[_ ]?\d+[a-z]?$", "", n)
    n = re.sub(r"(?i)^b\+t_phi\d+°_lam_rad3__", "", n)
    n = re.sub(r"(?i)(^|_| )(axial|torsion(al)?|multi(axial)?|bending|uniaxial|non_prop|tsn)(?=_|$| )", r"\1", n)
    n = re.sub(r"(?i)_?(ip|op|ofp)$", "", n).strip("_ ")
    plain = str(notched).strip().lower() != "yes"
    if plain or not n:
        n = "plain" if plain else "notched"
    shape = {"hollow cylinder": "tube", "cylindrical": "round bar", "flat": "flat bar"}.get(
        str(gtype).strip().lower(), str(gtype).strip())
    return f"{n.replace('_', ' ')} {shape}".strip()


def load_cost(folder: Path, sources: dict) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    """Return (mx rows, sn rows, geometry) from the COST CA23109 WG4.3 workbooks."""
    import openpyxl
    mx_rows, sn_rows, summ = [], [], {}
    for f in sorted(folder.glob("*.xlsx")):
        key = f.stem
        mat, mcls, proc = COST_MAT[key]
        wb = openpyxl.load_workbook(f, data_only=True, read_only=True)
        srows = [r for r in wb["Summary"].iter_rows(values_only=True) if any(c is not None for c in r)]
        sh = [str(c).strip() if c else "" for c in srows[0]]
        for r in srows[1:]:
            if r[1] is None or str(r[0]).startswith(("Average", "Standard", "LEGEND", "OUTPUT", "Data")):
                continue
            d = {sh[i]: r[i] for i in range(min(len(sh), len(r))) if sh[i]}
            summ.setdefault(key, []).append(d)
        rows = list(wb["Dataset"].iter_rows(values_only=True))
        hi = next(i for i, r in enumerate(rows) if r and r[0] == "Authors")
        h = [str(c).strip() if c else "" for c in rows[hi]]
        for r in rows[hi + 1:]:
            if not r or r[0] is None or r[4] is None:
                continue
            d = {h[i]: r[i] for i in range(len(h)) if h[i]}
            ref = str(d["Article DOI / Reference"]).strip()
            auth = str(d["Authors"]).strip()
            ylist = re.findall(r"\b(?:19|20)\d{2}\b", re.sub(r"10\.\d{4,9}/\S+", "", ref))
            year = int(ylist[0]) if ylist else int(_cost_num(d["Article year"]))   # the year column counts up in some files
            akey = re.split(r"[ ,.]", auth)[0].lower()
            cit, title, doi = COST_REFS[(akey, year)]
            sid = slug(doi) if doi else slug(f"cost-{akey}-{year}")
            if sid not in sources:
                sources[sid] = {"source_id": sid, "citation": cit, "title": title, "year": year, "doi": doi,
                                "dataset": "COST-CA23109"}
            sa1, sm1 = _cost_num(d.get("Amplitude AXIAL stress  (MPa)")), _cost_num(d.get("Mean AXIAL stress  (MPa)"))
            sa2, sm2 = _cost_num(d.get("Amplitude SHEAR stress  (MPa)")), _cost_num(d.get("Mean SHEAR stress  (MPa)"))
            sar, smr = _cost_num(d.get("Amplitude RADIAL stress  (MPa)")), _cost_num(d.get("Mean RADIAL stress  (MPa)"))
            sa1, sm1, sa2, sm2 = [0.0 if not np.isfinite(v) else v for v in (sa1, sm1, sa2, sm2)]
            pressure = (np.isfinite(sar) and sar != 0) or (np.isfinite(smr) and smr != 0)
            name = str(d["Specimen name"]).strip()
            ph = _cost_num(d.get("Phase TORSIONAL load (°)")) - (_cost_num(d.get("Phase AXIAL load (°)")) or 0)
            ph = 0.0 if not np.isfinite(ph) else ph
            ph_src = "data set"
            for pat, val in COST_PHASE_FROM_NAME:
                if re.match(pat, name) and ph == 0:
                    ph, ph_src = val, "assumed 90°: series named out of phase, phase column empty"
            fa, ft = _cost_num(d.get("Freq AXIAL load[Hz]")), _cost_num(d.get("Freq TORSIONAL load [Hz]"))
            fr = fa / ft if np.isfinite(fa) and np.isfinite(ft) and ft > 0 and sa1 > 0 and sa2 > 0 else np.nan
            if pressure:
                case = "with internal pressure"
            elif sa1 > 0 and sa2 > 0:
                case = "non-proportional" if (abs(np.sin(np.radians(ph))) > 1e-6 or
                                              (np.isfinite(fr) and abs(fr - 1) > 1e-6)) else "proportional"
            elif sa1 > 0:
                case = "primary only"
            elif sa2 > 0:
                case = "secondary only"
            else:
                continue
            bend = str(d.get("derived from (AXIAL/BENDING) load", "")).strip().upper() == "BENDING"
            geom = _cost_geometry(key, name, d.get("Notched"), d.get("Geometry type (flat/cylindrical/hollow cylinder)"))
            first_author = cit.split()[0].rstrip(",")
            N = _cost_num(d["Number of cycles to failure"])
            ro = str(d["Run out (Yes/No)"]).strip().lower() == "yes"
            spec = f"{mat}, {geom} ({first_author})"
            notes = [f"failure: {str(d.get('Failure type (complete rupture/stiffness decrease)', '')).strip().lower()}"]
            if sm1 and sa1 == 0:
                notes.append(f"static axial stress {sm1:g} MPa")
            if sm2 and sa2 == 0:
                notes.append(f"static shear stress {sm2:g} MPa")
            if pressure:
                notes.append(f"internal pressure: radial stress mean {smr:g}, amplitude {sar:g} MPa")
            mx_rows.append({
                "dataset": "COST-CA23109", "source_id": sid, "series_id": f"COST:{key}:{first_author}:{geom}",
                "specimen_type": spec, "material_class": mcls, "material": mat, "joint": geom,
                "primary_load": "bending" if bend else "tension", "secondary_load": "torsion",
                "load_case": case, "d1_nom_MPa": 2 * sa1, "d2_nom_MPa": 2 * sa2,
                "mean1_MPa": sm1, "mean2_MPa": sm2,
                "R1": (sm1 - sa1) / (sm1 + sa1) if sa1 > 0 and sm1 + sa1 != 0 else np.nan,
                "R2": (sm2 - sa2) / (sm2 + sa2) if sa2 > 0 and sm2 + sa2 != 0 else np.nan,
                "phase_deg": ph if case == "non-proportional" else 0.0,
                "phase_source": ph_src if case in ("proportional", "non-proportional") else "",
                "N": N, "runout": int(ro), "stress_relieved": np.nan, "thickness_mm": np.nan,
                "test_id": name, "freq_ratio": fr, "fy_MPa": np.nan, "notes": "; ".join(notes),
                "_file": key, "_first": first_author, "_proc": proc, "_notched": "plain" not in geom,
            })
    mx = pd.DataFrame(mx_rows)
    # Duplicates. (1) The five tests of CX18.xlsx are also in 30NCD16.xlsx; their fatigue limits
    # (310 MPa axial amplitude) do not fit 30NCD16 (710 MPa), so they are kept as CX18 only.
    # (2) Lasserre & Froustey 1992 repeats several fatigue limits of their 1989 paper; the 1989
    # entries are kept.
    sig = ["d1_nom_MPa", "d2_nom_MPa", "mean1_MPa", "mean2_MPa", "phase_deg", "load_case"]
    key = mx[sig].round(1).astype(str).agg("|".join, axis=1)
    cx = set(key[mx["_file"] == "CX18"])
    drop = (mx["_file"] == "30NCD16") & key.isin(cx)
    mx["_year"] = mx["source_id"].map(lambda x: sources[x]["year"])
    order = mx.sort_values("_year").index
    dup = pd.Series(False, index=mx.index)
    seen = {}
    for i in order:
        k = (mx.at[i, "material"], key[i], mx.at[i, "N"])
        if k in seen and seen[k] != mx.at[i, "source_id"]:
            dup[i] = True
        seen.setdefault(k, mx.at[i, "source_id"])
    mx = mx[~(drop | dup)].reset_index(drop=True)

    # material data per workbook (yield and tensile strength, fatigue limits)
    def summary_of(key, author=""):
        out = {}
        rows = summ.get(key, [])
        a = author.lower()[:6]
        rows = [d for d in rows if a and str(d.get("Authors", "")).lower().startswith(a)] + rows
        for d in rows:
            for k_out, k_in in (("fy", "Yield strength (MPa)"), ("uts", "Tensile strength (MPa)"),
                                ("sfl", "Tensile fatigue limit (MPa)"), ("tfl", "Torsional fatigue limit (MPa)"),
                                ("sfl", "Tensile fatigue limit* (MPa)"), ("tfl", "Torsional fatigue limit* (MPa)"),
                                ("NL", "Number of Cycles (cycles)")):
                v = _cost_num(d.get(k_in))
                if np.isfinite(v) and k_out not in out:
                    out[k_out] = v
        return out

    # Fatigue-limit series: every test of the source is a run-out at one fixed life. These are
    # combinations at the fatigue limit, kept as limit points (runout 0) at that life.
    geometry = {}
    for (spec, src), g in mx.groupby(["specimen_type", "source_id"]):
        lim = g["runout"].all() and g["N"].round(-4).nunique() <= 2 and len(g) >= 4
        if lim:
            NL = float(np.round(g["N"].min(), -4))
            mx.loc[g.index, "N"] = NL
            mx.loc[g.index, "runout"] = 0
            mx.loc[g.index, "notes"] = mx.loc[g.index, "notes"] + f"; fatigue limit combination at {NL:.0e} cycles"
            mx.loc[g.index, "_limit"] = NL
    mx["_limit"] = mx.get("_limit", np.nan)
    for spec, g in mx.groupby("specimen_type"):
        key = g["_file"].iloc[0]
        s = summary_of(key, g["_first"].iloc[0])
        if key == "CX18":   # the summary sheet of CX18.xlsx repeats the 30NCD16 properties
            s = {}
        mx.loc[g.index, "fy_MPa"] = s.get("fy", np.nan)
        cur = _cost_curves(g, s)
        cits = sorted({sources[x]["citation"] for x in g["source_id"]})
        geometry[spec] = {
            "citation": "; ".join(cits) + " (COST CA23109 WG4.3)", "joint": g["joint"].iloc[0],
            "primary": g["primary_load"].iloc[0], "secondary": "torsion", "thickness_mm": None,
            "dimensions": "", "weld": "", "notch": None, "hotspot": None, "km": 1.0,
            "material": g["material"].iloc[0], "fy_MPa": s.get("fy"), "uts_MPa": s.get("uts"),
            "nominal_curves": cur,
        }
    # S-N rows: uniaxial tests with fully finite lives (fatigue-limit series are left out)
    for _, r in mx[(mx["load_case"] == "primary only") & mx["_limit"].isna()].iterrows():
        s = summary_of(r["_file"], r["_first"])
        sn_rows.append({
            "dataset": "COST-CA23109", "source_id": r["source_id"], "series_id": r["series_id"],
            "material_class": r["material_class"], "material": r["material"], "process": r["_proc"],
            "condition": ("notched" if r["_notched"] else "plain") + (", bending" if r["primary_load"] == "bending" else ", axial"),
            "detail": "", "R": r["R1"], "stress_range_MPa": r["d1_nom_MPa"], "stress_amp_MPa": r["d1_nom_MPa"] / 2,
            "N": r["N"], "runout": r["runout"], "fy_MPa": s.get("fy", np.nan), "uts_MPa": s.get("uts", np.nan),
            "notes": f"{r['joint']}; nominal stress" + ("; static shear" if r["mean2_MPa"] else ""),
        })
    mx = mx.drop(columns=[c for c in mx.columns if c.startswith("_")])
    return mx, pd.DataFrame(sn_rows), geometry


def _cost_curves(g, s):
    """Reference curves of one specimen series: mean Basquin fits (ranges, 2e6 cycles) to its
    fully reversed axial-only and torsion-only failures; for fatigue-limit series the fatigue
    limits of the series at their life (limit p is then exact for any slope)."""
    NREF = 2e6
    def fit(sub, col):
        sub = sub[(sub["runout"] == 0) & (sub[col] > 0)]
        if len(sub) < 3 or sub[col].nunique() < 2:
            return None
        x, y = np.log10(sub[col]), np.log10(sub["N"])
        m = -np.polyfit(x, y, 1)[0]
        if not (1.5 < m < 40):
            return None
        logC = np.mean(y + m * x)
        return float(10 ** ((logC - np.log10(NREF)) / m)), float(m), int(len(sub))
    if g["_limit"].notna().all():
        NL = float(g["_limit"].iloc[0])
        pa = g[(g["load_case"] == "primary only") & (g["R1"].round(3) == -1) & (g["mean2_MPa"] == 0)]["d1_nom_MPa"]
        ta = g[(g["load_case"] == "secondary only") & (g["R2"].round(3) == -1) & (g["mean1_MPa"] == 0)]["d2_nom_MPa"]
        ds = float(pa.mean()) if len(pa) else (2 * s["sfl"] if "sfl" in s else np.nan)
        dt = float(ta.mean()) if len(ta) else (2 * s["tfl"] if "tfl" in s else np.nan)
        if not (np.isfinite(ds) and np.isfinite(dt)):
            return None
        m = 10.0
        k = (NL / NREF) ** (1 / m)
        return {"dsR": round(ds * k, 1), "mS": m, "dtR": round(dt * k, 1), "mT": m, "limit_N": NL,
                "note": f"fatigue limits Δσ {ds:.0f} and Δτ {dt:.0f} MPa at {NL:.0e} cycles "
                        f"({'tests of the series' if len(pa) and len(ta) else 'summary sheet'})"}
    rev = g[g["load_case"].isin(["primary only", "secondary only"])]
    a = fit(rev[(rev["load_case"] == "primary only") & (rev["R1"].round(3) == -1)], "d1_nom_MPa")
    b = fit(rev[(rev["load_case"] == "secondary only") & (rev["R2"].round(3) == -1)], "d2_nom_MPa")
    if not (a and b):
        if g["_notched"].any() or "sfl" not in s or "tfl" not in s:
            return None
        # plain specimens with too few or too clustered finite-life tests: material fatigue limits
        NL, m = s.get("NL", 1e7), 10.0
        k = (NL / NREF) ** (1 / m)
        return {"dsR": round(2 * s["sfl"] * k, 1), "mS": m, "dtR": round(2 * s["tfl"] * k, 1), "mT": m,
                "limit_N": NL, "note": f"material fatigue limits Δσ {2 * s['sfl']:.0f} and Δτ {2 * s['tfl']:.0f} MPa "
                                       f"at {NL:.0e} cycles (summary sheet); too few finite-life tests for a fit"}
    return {"dsR": round(a[0], 1), "mS": round(a[1], 2), "dtR": round(b[0], 1), "mT": round(b[1], 2),
            "note": f"mean curves fitted to {a[2]} axial and {b[2]} torsion failures (R = −1) of the series"}


# Sources of the COST workbooks: (first author key, year) -> (citation, title, DOI)
COST_REFS = {
    ("lasserre", 1989): ("Lasserre & Froustey 1989", "Multiaxial fatigue endurance of 30NCD16 steel. Int J Fatigue 11, 169-175", "10.1016/0142-1123(89)90436-2"),
    ("lasserre", 1992): ("Lasserre & Froustey 1992", "Multiaxial fatigue of steel - testing out of phase and in blocks: validity and applicability of some criteria. Int J Fatigue 14, 113-120", "10.1016/0142-1123(92)90087-S"),
    ("janssens", 2018): ("Janssens 2018", "Proportionally and non-proportionally perturbed fatigue of stainless steel. Int J Fatigue 110, 42-48", "10.1016/j.ijfatigue.2017.12.013"),
    ("santus", 2018): ("Santus, Taylor & Benedetti 2018", "Experimental determination and sensitivity analysis of the fatigue critical distance obtained with rounded V-notched specimens. Int J Fatigue 113, 113-125", "10.1016/j.ijfatigue.2018.03.037"),
    ("benedetti", 2022): ("Benedetti, Pedranz, Berto & Santus 2022", "Inverse determination and probability distribution of the mode III strain energy density control radius with an optimized V-notched specimen under torsional fatigue loading. Int J Fatigue 159, 106787", "10.1016/j.ijfatigue.2022.106787"),
    ("pedranz", 2023): ("Pedranz et al. 2023", "A strain energy density design approach for large cast iron components: from microstructural analysis to multiaxial fatigue response. Int J Fatigue 175, 107824", "10.1016/j.ijfatigue.2023.107824"),
    ("braun", 2024): ("Braun et al. 2024", "Fatigue crack initiation and propagation in plain and notched PBF-LB/M, WAAM, and wrought 316L stainless steel specimens. Mater Des 244, 113122", "10.1016/j.matdes.2024.113122"),
    ("meneghetti", 2018): ("Meneghetti et al. 2018", "", "10.1016/j.tafmec.2018.06.010"),
    ("susmel", 2007): ("Susmel & Taylor 2007", "A novel formulation of the theory of critical distances to estimate lifetime of notched components in the medium-cycle fatigue regime. Fatigue Fract Eng Mater Struct 30, 567-581", "10.1111/j.1460-2695.2007.01122.x"),
    ("susmel", 2008): ("Susmel & Taylor 2008", "The Modified Wöhler Curve Method applied along with the Theory of Critical Distances to estimate finite life of notched components subjected to complex multiaxial loading paths. Fatigue Fract Eng Mater Struct 31, 1047-1064", "10.1111/j.1460-2695.2008.01296.x"),
    ("bomas", 2010): ("Bomas et al. 2010", "Crack initiation and endurance limit of a hard steel under multiaxial cyclic loads. Fatigue Fract Eng Mater Struct 33, 126-139", "10.1111/j.1460-2695.2009.01423.x"),
    ("delahay", 2006): ("Delahay & Palin-Luc 2006", "Estimation of the fatigue strength distribution in high-cycle multiaxial fatigue taking into account the stress-strain gradient effect. Int J Fatigue 28, 474-484", "10.1016/j.ijfatigue.2005.06.048"),
    ("gough", 1950): ("Gough 1950", "Engineering steels under combined cyclic and static stresses. J Appl Mech 17, 113-125", ""),
    ("heidenreich", 1983): ("Heidenreich 1983", "Dauerschwingfestigkeit bei mehrachsiger Beanspruchung. FKM Forschungsheft 105", ""),
    ("heidenreich", 1984): ("Heidenreich, Richter & Zenner 1984", "Schubspannungsintensitätshypothese - weitere experimentelle und theoretische Untersuchungen. Konstruktion 36, 99-104", ""),
    ("zinner", 1983): ("Zenner, Heidenreich & Richter 1983", "Bewertung von Festigkeitshypothesen für kombinierte statische und schwingende sowie synchrone schwingende Beanspruchung. Z Werkstofftech 14, 406-417", ""),
    ("nishihara", 1945): ("Nishihara & Kawamoto 1945", "The strength of metals under combined alternating bending and torsion with phase difference. Mem Coll Eng Kyoto Imp Univ 11, 85-112", ""),
    ("troost", 1987): ("Troost, Akin & Klubberg 1987", "Dauerfestigkeitsverhalten metallischer Werkstoffe bei zweiachsiger Beanspruchung durch drei phasenverschoben schwingende Lastspannungen. Konstruktion 39, 479-488", ""),
}


# --------------------------------------------------------------------------
# FatLim database of multiaxial fatigue limits (J. Papuga, www.pragtic.com)
# --------------------------------------------------------------------------
FATLIM_CLASS = {"S": "steel", "CI": "cast iron", "A": "aluminium", "Cu": "copper"}
FATLIM_CLASS_BY_GROUP = {"FF": "steel"}     # ČSN 41 1523, class code empty in the workbook
# test groups that are already in the COST CA23109 workbooks (same load cases)
FATLIM_IN_COST = {"Hei", "HRZ", "FLB", "TAK", "BKL"}


def load_fatlim(path: Path, sources: dict) -> tuple[pd.DataFrame, dict]:
    """One row per load case: the fatigue limit (amplitudes and means of σ11, σ22, σ33, τ, phases
    and period multiples) at Nx cycles, with the uniaxial fatigue limits of the test group."""
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    rows = list(wb["Base"].iter_rows(values_only=True))
    sid = "fatlim-papuga"
    sources[sid] = {"source_id": sid, "citation": "Papuga, FatLim database",
                    "title": "FatLim: database of multiaxial fatigue limits of metals (FatLim4Metals21), www.pragtic.com",
                    "year": 2021, "doi": "", "dataset": "FatLim"}
    out, geo = [], {}
    f = _cost_num
    for r in rows[8:]:
        if r[1] is None or str(r[7]).strip() in FATLIM_IN_COST:
            continue
        grp, mat = str(r[7]).strip(), str(r[26]).strip()
        s11a, s11m, s22a, s22m, s33a, s33m, ta, tm = [0.0 if not np.isfinite(f(v)) else f(v) for v in r[10:18]]
        fi11, fi12, fi22, fi33 = [0.0 if not np.isfinite(f(v)) else f(v) for v in r[18:22]]
        P = [f(v) for v in r[22:26]]
        loads = str(r[8]).strip()
        bend = "PB" in loads
        lim_s = f(r[32]) if bend and np.isfinite(f(r[32])) else f(r[30])
        lim_t = f(r[35])
        amps = [(s11a, fi11, P[0]), (ta, fi12, P[1]), (s22a, fi22, P[2]), (s33a, fi33, P[3])]
        act = [(a, ph, pp) for a, ph, pp in amps if a > 0]
        freq_shift = len({pp for _, _, pp in act if np.isfinite(pp) and pp > 0}) > 1
        out_phase = any(abs(np.sin(np.radians(ph - act[0][1]))) > 1e-6 for _, ph, _ in act) if act else False
        if len(act) > 1:
            case = "non-proportional" if (out_phase or freq_shift) else "proportional"
        elif s11a > 0 and not (s22a or s33a or ta):
            case = "primary only"
        elif ta > 0 and not (s11a or s22a or s33a):
            case = "secondary only"
        elif act:
            case = "proportional"          # one cyclic component besides a static stress state
        else:
            continue
        fr = np.nan
        if s11a > 0 and ta > 0 and np.isfinite(P[0]) and np.isfinite(P[1]) and P[0] != P[1]:
            fr = P[1] / P[0]    # period multiples: frequency ratio σ/τ is the inverse of the period ratio
        spec = f"{mat} ({grp})"
        Nx = f(r[4])
        notes = [f"fatigue limit at {Nx:.0e} cycles ({str(r[2]).strip()})"]
        if s22a or s22m:
            notes.append(f"σ22 amplitude {s22a:g}, mean {s22m:g} MPa, phase {fi22:g}°")
        if s33a or s33m:
            notes.append(f"σ33 amplitude {s33a:g}, mean {s33m:g} MPa")
        out.append({
            "dataset": "FatLim", "source_id": sid, "series_id": f"FatLim:{grp}", "specimen_type": spec,
            "material_class": FATLIM_CLASS.get(str(r[27]).strip(), FATLIM_CLASS_BY_GROUP.get(grp, "other")), "material": mat,
            "joint": "plain specimen", "primary_load": "bending" if bend else "tension",
            "secondary_load": "torsion", "load_case": case,
            "d1_nom_MPa": 2 * s11a, "d2_nom_MPa": 2 * ta, "mean1_MPa": s11m, "mean2_MPa": tm,
            "d3_MPa": 2 * s22a, "mean3_MPa": s22m, "phase3_deg": fi22 - fi11,
            "d4_MPa": 2 * s33a, "mean4_MPa": s33m, "phase4_deg": fi33 - fi11,
            "R1": (s11m - s11a) / (s11m + s11a) if s11a > 0 and s11m + s11a != 0 else np.nan,
            "R2": (tm - ta) / (tm + ta) if ta > 0 and tm + ta != 0 else np.nan,
            "phase_deg": fi12 - fi11 if case == "non-proportional" else 0.0,
            "phase_source": "data set" if len(act) > 1 else "", "N": Nx, "runout": 0,
            "test_id": str(r[6]).strip(), "freq_ratio": fr, "fy_MPa": f(r[29]), "notes": "; ".join(notes),
        })
        if spec not in geo and np.isfinite(lim_s) and np.isfinite(lim_t) and lim_s > 0 and lim_t > 0:
            m = 10.0
            k = (Nx / 2e6) ** (1 / m)
            geo[spec] = {
                "citation": "FatLim (Papuga, www.pragtic.com), group " + grp, "joint": "plain specimen",
                "primary": "bending" if bend else "tension", "secondary": "torsion", "thickness_mm": None,
                "dimensions": "", "weld": "", "notch": None, "hotspot": None, "km": 1.0, "material": mat,
                "fy_MPa": f(r[29]) if np.isfinite(f(r[29])) else None,
                "uts_MPa": f(r[28]) if np.isfinite(f(r[28])) else None,
                "nominal_curves": {"dsR": round(2 * lim_s * k, 1), "mS": m, "dtR": round(2 * lim_t * k, 1), "mT": m,
                                   "limit_N": Nx, "note": f"{'bending' if bend else 'axial'} and torsion fatigue limits "
                                   f"{lim_s:.0f} and {lim_t:.0f} MPa (amplitudes) at {Nx:.0e} cycles from the data set"},
            }
    df = pd.DataFrame(out)
    for spec in df["specimen_type"].unique():
        geo.setdefault(spec, {"citation": "FatLim (Papuga, www.pragtic.com)", "joint": "plain specimen",
                              "primary": "tension", "secondary": "torsion", "notch": None, "hotspot": None,
                              "km": 1.0, "nominal_curves": None})
    return df, geo


def drop_glasses(df: pd.DataFrame) -> pd.DataFrame:
    """Metallic glasses are left out (stress definitions of the ribbon and bending tests are not consistent)."""
    return df[df["material_class"] != "metallic glass"].reset_index(drop=True)


def drop_duplicate_tests(df: pd.DataFrame, sources: dict) -> pd.DataFrame:
    """Remove repeated failures: same material, detail, condition, R, stress range and life. The row of the
    earliest publication is kept. Repeated run-outs are kept, since several specimens can run out at the
    same stress level and limit life."""
    key = ["material", "detail", "condition", "R", "stress_range_MPa", "N"]
    d = df.copy()
    d["_year"] = d["source_id"].map(lambda s: (sources.get(s) or {}).get("year", np.nan)).astype(float)
    d["_k"] = ["|".join(map(str, t)) for t in d[key].itertuples(index=False, name=None)]
    d = d.sort_values(["_year"], kind="stable", na_position="last")
    dup = d.duplicated("_k", keep="first") & (d["runout"].fillna(0) == 0)
    print(f"duplicate failures removed: {int(dup.sum())}")
    for ds, n in d.loc[dup, "dataset"].value_counts().items():
        REPORT.setdefault(ds, {})["repeated failures (earliest source kept)"] = int(n)
    return d[~dup].sort_index().drop(columns=["_year", "_k"]).reset_index(drop=True)



EXCLUDED = "records with insufficient or implausible information (excluded)"
NON_METAL = re.compile(r"epoxy|resin|carbon fib|cfrp|gfrp|polymer|peek|polyamide|elium", re.I)
NOT_CA_AXIAL = re.compile(r"variable|spectrum|spectra|block|random|overload|gauss|high-low|low-high|torsion|torsional|"
                          r"multiaxial|biaxial|in-phase|out-of-phase|crack growth|service load|"
                          r"(?<!tensile[ -])(?<!tensile–)(?<!tensile)shear(?!.*cross)", re.I)


def screen_sn(df: pd.DataFrame) -> pd.DataFrame:
    """Exclude records that cannot be used in a constant amplitude S-N analysis: a stress ratio of 1, non-metallic
    material, a run-out below 1e5 cycles, a life below 10 cycles, a maximum stress above 1.2 times the tensile strength
    (twice the yield strength when no tensile strength is given),
    and, for records extracted from text, tests that are not constant amplitude uniaxial (variable amplitude,
    torsion, shear, multiaxial). A tensile strength below the yield strength is left blank."""
    d = df.copy()
    test = d["notes"].fillna("").astype(str).str.extract(r"test: ([^;]*)")[0].fillna("")
    uts = pd.to_numeric(d["uts_MPa"], errors="coerce")
    fy = pd.to_numeric(d["fy_MPa"], errors="coerce")
    r = pd.to_numeric(d["R"], errors="coerce")
    smax = d["stress_range_MPa"] / (1 - r.where(r < 0.99))     # maximum stress of the cycle
    bad = ((pd.to_numeric(d["R"], errors="coerce") - 1).abs() < 1e-9) \
        | d["material"].fillna("").astype(str).str.contains(NON_METAL) \
        | ((d["runout"] == 1) & (d["N"] < 1e5)) | (d["N"] < 10) \
        | (smax > 1.2 * uts.where(uts >= fy.fillna(0))) | (uts.isna() & (smax > 2 * fy)) \
        | test.str.contains(NOT_CA_AXIAL)
    d.loc[uts < fy, "uts_MPa"] = np.nan
    _count_excluded(d, bad)
    print(f"screened out: {int(bad.sum())}")
    return d[~bad].reset_index(drop=True)



def _count_excluded(df: pd.DataFrame, bad) -> None:
    for ds, n in df.loc[bad, "dataset"].value_counts().items():
        REPORT.setdefault(ds, {})
        REPORT[ds][EXCLUDED] = REPORT[ds].get(EXCLUDED, 0) + int(n)


def screen_en(df: pd.DataFrame) -> pd.DataFrame:
    """Strain-life records with a strain ratio of 1 cannot describe a cycle and are excluded."""
    bad = (pd.to_numeric(df["R"], errors="coerce") - 1).abs() < 1e-9
    _count_excluded(df, bad)
    return df[~bad].reset_index(drop=True)


def screen_dadn(df: pd.DataFrame) -> pd.DataFrame:
    """Crack growth curves of steel, titanium and nickel alloys that lie entirely below 1.5 MPa*sqrt(m), well under
    the threshold of these alloys, are excluded (unit or digitising problem in the source)."""
    mx = df.groupby("series_id")["dK_MPa_sqrtm"].transform("max")
    bad = df["material_class"].isin(["steel", "titanium", "nickel"]) & (mx < 1.5)
    _count_excluded(df, bad)
    return df[~bad].reset_index(drop=True)

def drop_cross_source_reprints(df: pd.DataFrame, sources: dict, min_shared: int = 4) -> pd.DataFrame:
    """Two publications that share at least four failures (same material class, stress range within 0.5 %, life
    within 1 %) report the same tests. The shared points are kept once: in the original publication rather than
    a compilation, then in the curated FATLAS collections, and otherwise in the earlier one."""
    d = df.copy()
    f = d["runout"].fillna(0) == 0
    ks = (np.log10(d["stress_range_MPa"].astype(float)) / 0.002).round()
    kn = (np.log10(d["N"].astype(float)) / 0.004).round()
    d["_k"] = d["material_class"].astype(str) + "|" + ks.astype("Int64").astype(str) + "|" + kn.astype("Int64").astype(str)
    g = d[f].groupby("_k")["source_id"].agg(lambda x: sorted(set(x)))
    pairs: dict = {}
    for ss in g[g.map(len).between(2, 4)]:
        for i in range(len(ss)):
            for j in range(i + 1, len(ss)):
                pairs[(ss[i], ss[j])] = pairs.get((ss[i], ss[j]), 0) + 1

    def rank(sid):                                   # lower rank is kept
        m = sources.get(sid) or {}
        compiled = "compiled in" in str(m.get("citation", ""))
        year = m.get("year")
        curated = str(m.get("dataset", "")).startswith("HCY-")
        return (compiled, not curated, float(year) if year == year and year is not None else 9999.0, sid)

    drop = np.zeros(len(d), bool)
    for (a, b), c in pairs.items():
        if c < min_shared:
            continue
        lose = b if rank(a) <= rank(b) else a
        keep = a if lose == b else b
        keys = set(d.loc[f & (d["source_id"] == keep), "_k"])
        drop |= (f & (d["source_id"] == lose) & d["_k"].isin(keys)).to_numpy()
    for ds, n in d.loc[drop, "dataset"].value_counts().items():
        key = "same tests reported in two publications (kept once)"
        REPORT.setdefault(ds, {})
        REPORT[ds][key] = REPORT[ds].get(key, 0) + int(n)
    print(f"cross-publication repeats removed: {int(drop.sum())}")
    return d[~drop].drop(columns="_k").reset_index(drop=True)

# --------------------------------------------------------------------------
def finish(df: pd.DataFrame, cols: list, prefix: str) -> pd.DataFrame:
    df = df.copy()
    for c in cols:
        if c not in df.columns:
            df[c] = np.nan
    df = df[cols[1:]].reset_index(drop=True)
    df.insert(0, "record_id", [f"{prefix}{i:06d}" for i in range(1, len(df) + 1)])
    return df



def merge_sources_by_doi(src: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Merge source rows with the same DOI. The curated (non-Deng) entry with the fullest citation is kept;
    the dataset field lists every data set that uses the publication. Returns the table and an old -> new id map."""
    d = src.copy()
    d["_doi"] = d["doi"].fillna("").astype(str).str.strip().str.lower()
    remap = {}
    keep = []
    for doi, g in d.groupby("_doi", sort=False):
        if not doi or len(g) == 1:
            keep.append(g)
            continue
        rank = g.assign(_deng=g["dataset"].astype(str).str.startswith("Deng"),
                        _len=-g["citation"].fillna("").astype(str).str.len())
        rank = rank.sort_values(["_deng", "_len", "source_id"])
        first = rank.iloc[[0]].copy()
        sets = []
        for v in rank["dataset"].astype(str):
            for x in v.split("; "):
                if x and x != "nan" and x not in sets:
                    sets.append(x)
        first["dataset"] = "; ".join(sets)
        for sid in rank["source_id"].iloc[1:]:
            remap[sid] = first["source_id"].iloc[0]
        keep.append(first)
    out = pd.concat(keep).drop(columns="_doi").sort_values("source_id")
    return out, remap

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", required=True, type=Path)
    ap.add_argument("--out", default=Path("data/processed"), type=Path)
    ap.add_argument("--no-deng", action="store_true",
                    help="leave out Deng et al. 2025 (CC BY-NC-ND 4.0: non-commercial use only)")
    a = ap.parse_args()
    ext = Path(__file__).resolve().parent.parent / "data" / "external"
    a.out.mkdir(parents=True, exist_ok=True)

    sources: dict = {}
    sn_parts, en_parts, dadn_parts = [], [], []

    sn_parts.append(load_welded(a.raw, sources))
    for f, key, tag in (("am/FatigueData-AM2022.json", "fatiguedata_am2022", "FatigueData-AM2022"),
                        ("cma/FatigueData-CMA2022.json", "fatiguedata_cma2022", "FatigueData-CMA2022")):
        s, e, d = load_zhang(a.raw / f, key, tag, sources)
        sn_parts.append(s), en_parts.append(e), dadn_parts.append(d)
    sn_parts.append(load_ti_am(a.raw / "ti_am" / "AllData.mat", sources))
    sn_parts.append(load_mooring(a.raw / "mooring" / "Extracted_datasets_V2.xlsx", sources))
    dadn_parts.append(load_virkler(a.raw / "crack" / "Virkler_Data_v2.xlsx", sources))

    sn_parts.append(load_cost(ext / "cost_ca23109", {})[1])
    sn_parts.append(load_s460(ext / "seitl2025_s460", sources))
    old = drop_glasses(pd.concat(sn_parts, ignore_index=True))
    sn_parts.append(drop_cross_duplicates(load_fsw(ext / "kowalski2026_fsw", sources), old))
    c_mx2, c_geo2, c_en, c_strain = load_chen(a.raw / "chen", sources, _cost_curves)
    k_mx, k_geo, k_sn = load_karolczuk(ext / "karolczuk2025_18ni300" / "MS1_FatigueData.xlsx", sources, _cost_curves)
    c_geo2.update(k_geo)
    sn_parts.append(k_sn)
    en_parts.append(c_en)
    old = drop_glasses(pd.concat(sn_parts, ignore_index=True))
    sn_parts.append(dedupe_ono(load_ono(ext / "ono2021_gusset" / "Data_reanalysis_As-weld.xlsx", sources), old))
    if not a.no_deng:
        d_sn, d_en = load_deng(a.raw / "deng" / "Weld-Fatigue-Database.xlsx", sources)
        old = drop_glasses(pd.concat(sn_parts, ignore_index=True))
        sn_parts.append(dedupe_deng(d_sn, old, sources))
        en_parts.append(d_en)
    sn_all = drop_glasses(pd.concat(sn_parts, ignore_index=True))
    sn = finish(drop_cross_source_reprints(drop_cross_source_reprints(screen_sn(drop_duplicate_tests(sn_all, sources)), sources), sources), SN_COLS, "SN")
    en = finish(screen_en(drop_glasses(pd.concat(en_parts, ignore_index=True))), EN_COLS, "EN")
    dadn = finish(screen_dadn(drop_glasses(pd.concat(dadn_parts, ignore_index=True))), DADN_COLS, "CG")
    mx_raw, mx_geo = load_multiaxial(a.raw / "multiaxial" / "MultiaxialFatigueData.xlsx", sources)
    w_raw, w_geo = load_winther(Path(__file__).resolve().parent.parent / "data" / "external" /
                                "winther2026_tableA8.csv", sources)
    mx_geo.update(w_geo)
    c_mx, c_sn, c_geo = load_cost(Path(__file__).resolve().parent.parent / "data" / "external" / "cost_ca23109", sources)
    mx_geo.update(c_geo)
    fl_mx, fl_geo = load_fatlim(a.raw / "fatlim" / "FatLim4Metals21data.xlsx", sources)
    mx_geo.update(fl_geo)
    mx_geo.update(c_geo2)
    mx = finish(pd.concat([mx_raw, w_raw, c_mx, fl_mx, c_mx2, k_mx], ignore_index=True), MX_COLS, "MX")
    cat = load_mx_catalogue(a.raw / "multiaxial" / "MultiAx_database.xlsx")
    va, va_spec = load_deul_va(Path(__file__).resolve().parent.parent / "data" / "external" / "deul2025_va", sources)
    for sid, (cit, title, doi) in SOURCE_META.items():
        if sid in sources:
            sources[sid].update(citation=cit, title=title, doi=doi)
    used = (set(sn["source_id"]) | set(en["source_id"]) | set(dadn["source_id"]) | set(mx["source_id"]) | set(va["source_id"])
            | set(c_strain["source_id"]))
    src = pd.DataFrame(sources.values())[SRC_COLS].sort_values("source_id")
    src = src[src["source_id"].isin(used)]
    # one entry per publication: sources that share a DOI are merged into one source_id
    src, remap = merge_sources_by_doi(src)
    if remap:
        for t in (sn, en, dadn, mx, va, c_strain):
            t["source_id"] = t["source_id"].replace(remap)
        REPORT.setdefault("Sources", {})["publications listed twice (merged by DOI)"] = len(remap)
    # citations checked against the DOI registry (first author as registered, missing titles filled)
    fix = pd.read_csv(ext / "citation_fixes.csv", dtype=str).fillna("")
    for r in fix.itertuples(index=False):
        m = src["doi"].astype(str).str.lower() == r.doi.lower()
        if r.citation:
            src.loc[m, "citation"] = r.citation
        if r.title:
            src.loc[m & src["title"].fillna("").astype(str).isin(["", "nan"]), "title"] = r.title

    sn.to_csv(a.out / "sn.csv", index=False, float_format="%.8g")
    en.to_csv(a.out / "en.csv", index=False, float_format="%.6g")
    dadn.to_csv(a.out / "dadn.csv", index=False, float_format="%.6g")
    mx.to_csv(a.out / "mx.csv", index=False, float_format="%.6g")
    va.to_csv(a.out / "va.csv", index=False, float_format="%.6g")
    (a.out / "va_spectra.json").write_text(json.dumps(va_spec, separators=(",", ":")))
    c_strain.insert(0, "record_id", [f"MXE{i:05d}" for i in range(1, len(c_strain) + 1)])
    c_strain.to_csv(a.out / "mx_strain.csv", index=False, float_format="%.6g")
    (a.out / "mx_geometry.json").write_text(json.dumps(mx_geo, indent=1, ensure_ascii=False))
    cat.to_csv(a.out / "mx_catalogue.csv", index=False)
    src.to_csv(a.out / "sources.csv", index=False)
    (a.out / "datasets.json").write_text(json.dumps(DATASETS, indent=2))
    (a.out / "build_report.json").write_text(json.dumps({"removed": REPORT}, indent=1, sort_keys=True))
    print(f"sn={len(sn)} en={len(en)} dadn={len(dadn)} mx={len(mx)} va={len(va)} mx_strain={len(c_strain)} mx_catalogue={len(cat)} "
          f"sources={len(src)}")


if __name__ == "__main__":
    main()
