# S–N data of friction stir welded aluminium butt joints compiled from the literature

Dataset of the article "Between-study scatter in literature S–N data of friction stir welded aluminium butt joints: a hierarchical Bayesian re-analysis and comparison with Eurocode 9" by M. Kowalski. It contains the analysis set of the article: 918 constant-amplitude fatigue results (869 failures, 49 run-outs) in 95 series from 22 studies of friction stir welded butt joints in 5xxx and 6xxx aluminium alloys. Selection criteria are given in Section 2.1 of the article and the list of series in its Supplementary S1. The analysis code is available from the author on request.

## Files

- `fsw_sn_results.csv`: one row per fatigue result.
- `fsw_sn_series.csv`: one row per series, with the source publication, material, test conditions and acquisition method.
- `README.md`: this file.

Both CSV files are UTF-8, comma-separated, with a header row; logical values are `True`/`False`.

## Columns of `fsw_sn_results.csv`

| Column | Meaning |
|---|---|
| `result_id` | identifier of the result |
| `series_id` | series identifier, `<study_id>_F<n>`; F<n> is the series number in Supplementary Table S1.1 of the article |
| `study_id` | identifier (BibTeX key) of the source publication; one publication is one study |
| `dsig_MPa` | nominal stress range Δσ (MPa) |
| `R` | load ratio σ_min/σ_max |
| `N_cycles` | number of cycles to failure, or to the end of the test for a run-out |
| `runout` | `True` if the specimen did not fail (run-out, right-censored life) |
| `loading` | `axial` or `bending` |
| `surface` | surface condition: AW as welded, FR flash removed, MP machined or polished, OT other treatment, NS not stated |
| `variant` | FSW variant: SS single-sided conventional, DS double-sided, BT bobbin tool |
| `alloy_series` | `5xxx` or `6xxx` |
| `alloy_group` | `5xxx`, `6082` or `other 6xxx` |
| `thickness_mm` | plate thickness (mm) |
| `own_study` | `True` for the author's own study (omitted in sensitivity variant S2 of the article) |
| `secondary` | `True` for series that reproduce data first reported elsewhere (omitted in variant S7) |

## Columns of `fsw_sn_series.csv`

`series_id`, `study_id`, `series_no` (F<n>), the source (`authors`, `year`, `title`, `journal`, `doi`), `alloy` and `temper` as reported in the source, the series attributes as in the results file, `n_results`, `n_runouts`, `acquisition` (methods used for the series) and the numbers of results by method (`n_digitised`, `n_tabulated`, `n_text`). An empty `temper` means that the temper is part of the alloy designation or was not reported.

## Acquisition and accuracy

Each result was taken from the source publication: digitised from a figure (607 results), taken from a table or supplied by the authors of the source (297), or taken from the text (14). A series may combine methods; the method of each result within such a series is not recorded. Where the source reported the stress amplitude, the range is 2σ_a; where it reported the maximum stress, the range is σ_max(1 − R). Digitisation used in-house scripts whose accuracy was checked in a pilot: calibration residuals were within 1 pixel, one pixel spanned 1.3–1.7 % of N, and stress levels fell within ±0.3 MPa of the nominal values. Each digitised series was checked against an overlay on the source figure. N is given to the nearest cycle; digitised values carry the error above.

## Licence and attribution

The dataset is released under the Creative Commons Attribution 4.0 International licence (CC BY 4.0). The results are compiled from the 22 publications listed in `fsw_sn_series.csv`; when using the data, please cite this dataset, the article and the source publications of the series you use.

Cite as: M. Kowalski, S–N data of friction stir welded aluminium butt joints compiled from the literature [Data set], Zenodo, 2026. https://doi.org/10.5281/zenodo.25045133
