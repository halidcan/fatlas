# FATLAS

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25418534.svg)](https://doi.org/10.5281/zenodo.25418534)

An open hub for fatigue data of metallic structures: stress-life (S-N), strain-life (ε-N) and
crack growth (da/dN-ΔK), with tools for S-N assessment to Eurocode 3, IIW and Bayesian inference.

Website: **https://halidcan.github.io/fatlas/** (served from `docs/`).

- **Data explorer** (`docs/explorer.html`): filter S-N, ε-N and da/dN data by dataset, material,
  process, post-treatment, welded detail and R ratio, and plot them.
- **Assessment methods** (`docs/assets/methods.js`), run in the browser on the pooled selection or per
  colour group, and offered only where they apply: IIW (FAT class), Eurocode 3 EN 1993-1-9:2025 (detail
  category), ASTM E739, Bayesian regression with censored run-outs, Paris law with IIW reference laws,
  and IIW / EN 1993-1-9:2025 design curve overlays.

## Data

| File | Contents |
|---|---|
| `data/processed/sn.csv` | S-N points, one row per specimen (stress range and amplitude, R, N, run-out flag, material, process, post-treatment, detail) |
| `data/processed/en.csv` | ε-N points, one row per specimen |
| `data/processed/dadn.csv` | da/dN-ΔK points (curves thinned to ≤60 points) |
| `data/processed/va.csv`, `va_spectra.json` | Variable amplitude tests (one row per test) and the block spectrum of each test |
| `data/processed/sources.csv` | One row per publication (citation, title, year, DOI) |
| `data/processed/datasets.json` | The source datasets, their owners and licence status |

See [docs/database/COVERAGE.md](docs/database/COVERAGE.md) for what is in the database, and
[docs/database/SOURCES.md](docs/database/SOURCES.md) for where each input comes from.

## Rebuild

```bash
pip install pandas numpy scipy openpyxl matplotlib tabulate scikit-learn
python scripts/build_db.py --raw /path/to/raw --out data/processed
python scripts/coverage_report.py
python scripts/export_web.py        # writes docs/data/*.json for the website
python scripts/train_ml.py          # machine learning page: models, series table, data checks
node tests/methods.test.js          # checks the assessment methods
node tests/multiaxial.test.js       # checks the multiaxial criteria against Pedersen (2016)
node tests/ml.test.js               # checks that the page reproduces the trained models
```

Preview the site locally with `python -m http.server -d docs` and open http://localhost:8000.

The raw inputs are not committed; `docs/database/SOURCES.md` lists them and the expected folder layout.
Openly licensed inputs are kept in `data/external/`: Winther et al. (2026) Table A.8, Kowalski (2026) friction
stir welded aluminium (Zenodo 10.5281/zenodo.25045133), Al Khazali et al. (2025) S460NL (Zenodo
10.5281/zenodo.17054222), the Ono et al. (2021) longitudinal gusset database, the Deul et al. (2025) variable
amplitude database (Zenodo 10.5281/zenodo.17183982, CC BY 4.0), and the COST Action
CA23109 WG4.3 workbooks in `data/external/cost_ca23109/` (CC BY 4.0), cited as:

Morettini, G., Chiocca, A., & Janssens, K. (2026). Multiaxial Fatigue Dataset for Benchmark and Verification
of Multiaxial Criteria (COST Action CA23109 - WG4.3 - Fatigue Estimation. Load Multiaxiality Effect)
[Dataset]. Zenodo. https://doi.org/10.5281/zenodo.23083493

Chen et al. (2024, Materials Cloud, doi 10.24435/materialscloud:wt-98, CC BY 4.0) and Deng et al. (2025,
Scientific Data, doi 10.1038/s41597-025-06067-5, CC BY-NC-ND 4.0) are read from the raw folder (`chen/`,
`deng/`) by `scripts/load_open.py`. The Deng rows are for non-commercial use only.

Multiaxial fatigue limits of plain specimens come from the FatLim database (FatLim4Metals21) of
J. Papuga, https://www.pragtic.com/. The workbook is read from the raw folder and not committed.

## Units

Stress in MPa, strain in mm/mm, ΔK in MPa·m^0.5, da/dN in m/cycle, temperature in °C.
`stress_range_MPa = 2 × stress_amp_MPa` for every row; for welded joints the range is the
nominal stress range as reported.

Plotly.js (MIT licence) is vendored in `docs/vendor/`.

## Licence

Code: MIT licence (`LICENSE`). Data compiled for FATLAS: CC BY 4.0 (`LICENSE-DATA`). Third-party collections keep
their own terms and must be cited as listed in `data/processed/datasets.json` and on the Sources page.

## How to cite

Yıldırım, H.C. (2026). FATLAS: Fatigue atlas of metallic structures [Dataset]. Zenodo.
https://doi.org/10.5281/zenodo.25418534

This DOI always resolves to the latest version; each release has its own DOI on Zenodo
(v1.0.0: https://doi.org/10.5281/zenodo.25418535). Please also cite the original sources of the data you use.
