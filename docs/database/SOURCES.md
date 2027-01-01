# Raw inputs

| Raw path | Origin | Used for |
|---|---|---|
| `welded/Fatigue_Data_v2.xlsx` | H.C. Yildirim database (sheets `AW (Alain+Mine)`, `HFMI`) | Welded S-N, as-welded and HFMI/UIT/HiFIT/HFIP/UP |
| `welded/TIG_data.xlsx` | Reproduction package of Mülkoglu, Kandemir & Yildirim (2026), sheets `OLD`, `NEW` | Welded S-N, TIG dressed |
| `ti_am/AllData.mat` | highlight: 2023 paper on key factors in AM fatigue strength | AM Ti-6Al-4V S-N series |
| `mooring/Extracted_datasets_V2.xlsx` | highlight: 2025 corroded mooring chains paper | Mooring chain S-N |
| `am/FatigueData-AM2022.json` | Zhang et al. 2023, figshare 10.6084/m9.figshare.22337629 | AM alloys S-N, ε-N, da/dN |
| `cma/FatigueData-CMA2022.json` | Zhang et al. 2023, figshare 10.6084/m9.figshare.23007362 | MPEA and metallic glass S-N, ε-N, da/dN |
| `crack/Virkler_Data_v2.xlsx` | Virkler, Hillberry & Goel 1979 replicate tests | 2024-T3 da/dN |
| `multiaxial/MultiaxialFatigueData.xlsx` | 362 multiaxial tests on welded steel joints from 12 studies (sheets per specimen type, plus hot-spot factors) | bending/tension + torsion/shear |
| `fatlim/FatLim4Metals21data.xlsx` | FatLim database of multiaxial fatigue limits of metals (J. Papuga, www.pragtic.com), sheet "Base": 295 load cases in 40 test groups; groups Hei, HRZ, FLB, TAK and BKL are taken from the COST CA23109 workbooks instead | fatigue limits, tension/bending + torsion (+ internal pressure) |
| `multiaxial/MultiAx_database.xlsx` | IIW XIII WG3 catalogue of 229 multiaxial test series (metadata only, no test points) | literature catalogue |

## Conventions applied

- Welded references are written once per study block; they are filled down, and sub-series
  labels in the same column (`S700 VAL R = -1`, `UIT at Smax`, `Kn from Pedersen`) go to `notes`.
- Welded run-outs: negative life (TIG convention) or `Location` containing "run".
- `HCY-TiAM` run-outs are not flagged yet (the coded `Fail` field needs its legend).
- Not yet included: the multiaxial datasets, the 2025 MPEA file (a subset of CMA2022), and the
  crack-propagation FE data from the 2025 ML paper (simulation fields, not da/dN).

## Chen et al. (2024) tension-torsion data of 40 metals

`chen/` (raw, not committed): Chen, Bai, Zhou & Yang (2024), A deep learning dataset for metal multiaxial fatigue
life prediction, Materials Cloud Archive 2024.105, doi:10.24435/materialscloud:wt-98, CC BY 4.0. Each test is a
sampled load path (σ, τ or ε, γ over one cycle) and log10 N. `scripts/load_open.py` takes the mean, half range and
first-harmonic phase of each channel; paths whose dominant harmonic holds less than 97 % of the variance are
marked "not sinusoidal". Stress-controlled tests (253) go to `mx.csv` (dataset `Chen2024`); strain-controlled
tests (910) go to `mx_strain.csv`, and their fully reversed axial tests also to `en.csv`. Sources are the papers
listed in the data set's material sheet. The yield strength of the 5 % Cr work roll steel is listed above its
tensile strength and is left out of the yield correction study.

## Kowalski (2026) friction stir welded aluminium

`data/external/kowalski2026_fsw/`: M. Kowalski, S–N data of friction stir welded aluminium butt joints compiled
from the literature, Zenodo, doi:10.5281/zenodo.25045133, CC BY 4.0. 918 results in 95 series from 22 studies;
the 30 results flagged `secondary` (data first reported elsewhere) are left out. Yield strengths are nominal
minimum values of the base alloy and temper (EN 485-2, EN 755-2, ASTM B209), not of the joint.

## Al Khazali, Malikova, Lesiuk & Seitl (2025) S460NL

`data/external/seitl2025_s460/`: Zenodo doi:10.5281/zenodo.17054222, CC BY 4.0. Cruciform welded joints and base
metal round specimens at R = 0.1 (σa = 0.45 σmax); tests stopped at 10^7 cycles are run-outs.

## Deul, Slange, den Besten & Maljaars (2025) variable amplitude tests

`data/external/deul2025_va/VA_Fatigue_database.mat` and `README.pdf`: Zenodo doi:10.5281/zenodo.17183982, CC BY 4.0,
supplement to Structural Engineering International doi:10.1080/10168664.2025.2610472. 24 series, 277 tests of
steel welded joints, each with its block spectrum (`ds_i` stress range levels, `n_i` cycles per level, as defined in
the README), life, run-out flag, failure location and EN 1993-1-9, DASt mean, BS 7608 and AASHTO categories.
`load_deul_va` in `scripts/load_open.py` writes `va.csv` and `va_spectra.json`. The two Rörup & Petershagen (2000)
series at R = −1 and −3 list levels down to 0 and −40 MPa, so they are not stress ranges; the website leaves them
out of the Miner sum statistics.

## Ono, Baptista, Kinoshita, Yıldırım & Nussbaumer (2021) longitudinal gussets

`data/external/ono2021_gusset/Data_reanalysis_As-weld.xlsx`: reanalysis database of Int J Fatigue 152 (2021)
106167, doi:10.1016/j.ijfatigue.2021.106167. Sheets `P-U` (plates, unloaded gusset), `P-FL and P-PL` (plates with
the gusset fully or partly loaded; N at the FL/PL criterion) and `B` (beams). The other sheets regroup the same
points and are not read; the Fisher et al. W = 864 mm block is left out. Each `Number` is mapped to the Annex A
reference of the paper (`ONO_REFS` in `scripts/load_open.py`); series 63 (B) and 69 (P-FL/PL) are not yet
identified. Weld length L, gusset width W, plate thickness T, weld end type and failure criterion are kept in
`notes`; `thickness_mm` = T. Tests already in FATLAS (same stress range within 1 %, log N within 0.01, R within
0.05) are dropped from this set, and the Deng et al. rows are checked against it.

## Karolczuk & Kurek (2025) LPBF 18Ni300

`data/external/karolczuk2025_18ni300/MS1_FatigueData.xlsx`: Mendeley Data doi:10.17632/sfkgmjnf37.1, CC BY 4.0,
data of Int J Fatigue 198 (2025) 109023. 313 tests on 22 axial-torsional stress paths; `Crack? = 0` is taken as a
run-out. All tests go to `mx.csv`; axial-only paths (1, 7, 8) also to `sn.csv`.

## Deng et al. (2025) welded joints

`deng/Weld-Fatigue-Database.xlsx` (figshare 29254265): A dataset of fatigue properties for welded joints,
Scientific Data (2025), doi:10.1038/s41597-025-06067-5. The article is CC BY-NC-ND 4.0 and the figshare record
gives no licence; the rows are published labelled CC BY-NC-ND 4.0 (non-commercial use, cite the original), and the
raw workbook is not committed. `build_db.py --no-deng` leaves them out. Normalisation in `scripts/load_open.py`:
material class from the base material name (non-metals dropped), joint type, post-weld treatment (AW, HFMI incl.
UIT/HiFIT/PIT, TIG, ground, PWHT, peened, FSP, other) and welding process; points with S outside 1 to 3000 MPa or
N outside 10 to 10^10 are dropped. Duplicate control (`dedupe_deng`), applied paper by paper:
1. Papers already in FATLAS (same DOI, same title, or same first author and year as a source without DOI):
   Deng rows of a treatment group that FATLAS already holds for that paper are dropped (the curated rows are kept);
   rows of other treatment groups are kept unless they repeat a FATLAS point of the paper.
2. A failure repeated in another Deng series of the same paper (Δσ within 1 %, log N within 0.01) is dropped.
3. A failure reprinted in a later paper (same material class, R and material token, Δσ within 0.5 %,
   log N within 0.002) is kept only in the earliest paper.
4. Data of a FATLAS welded source reprinted in another paper (reviews, re-analyses): when at least 4 failures of
   a Deng paper, or 3 that are at least 30 % of its failures, repeat failures of one FATLAS welded source, those
   rows are dropped.
Repeated run-outs are kept. Exactly repeated ε-N points within a paper are dropped. Values were extracted automatically by the authors (text,
tables and figures), so check the source paper before relying on single points.

## Winther et al. (2026) multiaxial tests

`data/external/winther2026_tableA8.csv`: Table A.8 of Winther, Larsen, Jensen, Andreasen & Schjødt-Thomsen,
Multiaxial fatigue testing of welded steel joints under frequency- and phase-shifted non-proportional loading,
Int J Fatigue 209 (2026) 109580, doi:10.1016/j.ijfatigue.2026.109580, open access under CC BY 4.0. Extracted from the
PDF table as printed; two misprints (W203, second W000) are corrected in `scripts/build_db.py` and noted per row.
