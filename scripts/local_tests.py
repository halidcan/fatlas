"""Tests shown in the S-N plots of the local stress page: docs/data/local_tests.json.

Selects steel and aluminium tests from data/processed/sn.csv that match the four details of the page (transverse attachment,
T-joint, butt joint, longitudinal attachment) with the same load and weld condition. Laser, beam and friction welds are not
used, nor joints cut from structural details such as cope holes. Tests are left out if they failed at the root or in the weld metal, if the load or the joint type is not clear, or if they were run with
variable amplitude, in a corrosive medium or at high temperature.

    python scripts/local_tests.py
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import pandas as pd

P, OUT = Path("data/processed"), Path("docs/data")
I = re.IGNORECASE

NLC = re.compile(r"non[- ]?load|no-load|non-carrying|\bNLC", I)
DETAIL = {   # detail: (database details, joint text that must match, joint text that must not match)
    "trans": (("transverse attachment",), None, re.compile(r"groove|butt|end weld|intermittent|T-joint", I)),
    "tjoint": (("T-joint",), re.compile(r"T-?joint|tee joint|T-fillet", I),
               re.compile(r"longitudinal|gusset|lap|transition|tube|pipe|socket|corrugat|column|rib|TT-|partial|dissimilar|cruciform", I)),
    "butt": (("butt weld",), re.compile(r"butt", I),
             re.compile(r"fillet|lap|T-butt|partial|flush|gap|unequal|misalign|one.?sided?|single.?sided?|shell|notch|modified|longitudinal|pipe|tub|(?<!\d)(?!0°)\d+° butt", I)),
    "long": (("longitudinal attachment", "T-joint"), re.compile(r"longitudinal.*(attachment|stiffener|gusset)|out-of-plane gusset|^gusset", I),
             re.compile(r"in-plane|(?<!out-of-)plane gusset|intermittent|bulkhead|horizontal|crack|corrugat|rib", I)),
}
TIG = re.compile(r"^(TIG|TIG \(Robotized\))$")
HFMI = re.compile(r"^(HFMI|UIT|UP|UIT / UP|UIT S1|HiFIT S1|HFIP C\d)$")
NOT_ARC = re.compile(r"laser(?!.*(arc|MAG|MIG|hybrid))|electron|friction|FSW|resistance|flash|spot", I)      # other weld shape
OTHER_JOINT = re.compile(r"cope.?hole|girder|friction stir|\bFSW\b|cast steel|end plate|truss|\brail\b|additive", I)
BAD_SITE = ("weld root", "weld metal / nugget", "base metal", "other", "several sites")


def detail_of(r):
    j = r.joint
    if r.dataset == "HCY-welded":
        return {"transverse attachment": "trans", "T-joint": "tjoint", "butt weld": "butt", "longitudinal attachment": "long"}.get(r.detail)
    if r.dataset == "Ono2021-gusset":
        return "long"
    if r.detail == "cruciform joint":
        return "trans" if NLC.search(j) else None
    for k, (details, must, mustnot) in DETAIL.items():
        if r.detail in details and (must is None or must.search(j)) and not mustnot.search(j):
            return k
    return None


def load_of(r):
    if r.dataset == "HCY-welded":          # axially loaded specimens
        return "axial"
    if r.dataset == "Ono2021-gusset":
        return "axial" if r.notes.startswith("plate in axial tension") else None
    t = r.test
    if re.search(r"variable|\bVAL?\b|spectrum|random|block|underload|multilevel|compressive cycles|rotat|rotary|torsion|shear", t, I):
        return None
    b = bool(re.search(r"bend|flex|\dPB", t, I))
    a = bool(re.search(r"axial|tensi|tensile|pull|traction|pulsat", t, I))
    return "bending" if b and not a else "axial" if a and not b else None


def condition_of(r):
    if r.condition == "AW":
        return "aw"
    if TIG.match(r.condition) or (r.condition == "other treatment" and re.search(r"post-treatment: TIG (remelting|dressing)\s*$", r.notes, I)):
        return "tig"
    return "hfmi" if HFMI.match(r.condition) else None


def select():
    d = pd.read_csv(P / "sn.csv", low_memory=False)
    d = d[d.material_class.isin(["steel", "aluminium"]) & d.process.eq("welded")].copy()
    d["notes"] = d.notes.fillna("")
    d["joint"] = d.notes.str.extract(r"joint: (.*?); test:")[0].fillna("")
    d["test"] = d.notes.str.extract(r"; test: (.*?)(?:; |$)")[0].fillna("")
    d["weld"] = d.notes.str.extract(r"welding: (.*?); joint:")[0].fillna("")
    title = d.source_id.map(pd.read_csv(P / "sources.csv", low_memory=False).set_index("source_id")["title"]).fillna("")
    d = d[~d.weld.str.contains(NOT_ARC) & ~title.str.contains(OTHER_JOINT)]
    for c, f in (("k", detail_of), ("load", load_of), ("cond", condition_of)):
        d[c] = d.apply(f, axis=1)
    d = d[d.k.notna() & d.load.notna() & d.cond.notna()]
    d = d[(d.load == "axial") | (d.k == "tjoint")]
    d = d[d.material_class.eq("steel") | d.cond.ne("hfmi")]                     # HFMI classes are given for steel only
    d = d[~d.failure_location.isin(BAD_SITE) & ~(d.temp_C > 100)]
    d = d[~d.environment.fillna("").str.contains(r"corros|sea|salt|NaCl|water", case=False)]
    return d[(d.N >= 1e4) & (d.stress_range_MPa > 0)]


def export():
    d = select().sort_values(["material_class", "k", "load", "cond", "source_id"])
    src = pd.read_csv(P / "sources.csv", low_memory=False).set_index("source_id")
    meta = json.loads((P / "datasets.json").read_text())
    used = list(dict.fromkeys(d.source_id))
    num = lambda v, n=4: None if pd.isna(v) else float(f"{v:.{n}g}")
    S = src.reindex(used)
    text = lambda v: "" if pd.isna(v) else str(v)
    mats = sorted(set(d.material.fillna("")))
    sets = sorted(set(d.dataset))
    lic = {}
    for s in sets:
        m = meta.get(s, {}) if isinstance(meta, dict) else next((m for m in meta if m.get("id") == s or m.get("dataset") == s), {})
        lic[s] = m.get("licence", "")
    out = {
        "sources": [[text(a), text(b)] for a, b in zip(S["citation"], S["doi"])],
        "materials": mats, "datasets": [[s, lic[s]] for s in sets],
        "cols": ["S", "N", "runout", "t", "R", "fy", "source", "material", "dataset"], "groups": {},
    }
    si, mi, di = ({v: i for i, v in enumerate(x)} for x in (used, mats, sets))
    for (w, k, l, c), g in d.groupby(["material_class", "k", "load", "cond"]):
        out["groups"][f"{'al|' if w == 'aluminium' else ''}{k}|{l}|{c}"] = [[num(r.stress_range_MPa), num(r.N), int(bool(r.runout)), num(r.thickness_mm), num(r.R, 3), num(r.fy_MPa),
                                          si[r.source_id], mi["" if pd.isna(r.material) else r.material], di[r.dataset]] for r in g.itertuples()]
    (OUT / "local_tests.json").write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    print("local_tests.json:", len(d), "tests,", len(used), "publications", {k: len(v) for k, v in out["groups"].items()})


if __name__ == "__main__":
    export()
