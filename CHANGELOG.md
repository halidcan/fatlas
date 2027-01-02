# Changelog

Versions follow `MAJOR.MINOR.PATCH`. A new minor version adds data or tools; a patch fixes data or text.
Each release is archived on Zenodo with its own DOI.

## 1.1.0 (2027-01-02)

- Local stress page: parameter study. One dimension of a 2D detail is varied, and the stress factors and the strength at
  2·10⁶ cycles are plotted for the toe and the root, with the value at which the failure site changes.
- Local stress page: aluminium, with the IIW classes for as-welded and TIG-dressed joints, and 383 tests of arc-welded
  aluminium joints in the S-N plots.
- Local stress page: 54 tests of load-carrying cruciform joints that failed from the weld root, with the notch stress of their
  own weld (data/external/weld_root, scripts/local_root_tests.py).
- Local stress page: calculation report with inputs, figures, classes, lives, limits and references, to print or save as PDF.
- Guided examples (docs/examples.html): nominal, hot spot and notch stress for one joint, root or toe failure, and HFMI
  treatment, each compared with tests.
- Home, About, Methods, README and citation texts describe the finite element models, the local stress approaches, the
  variable amplitude tools and the machine learning page.
- Local stress page: welds without full penetration. The unfused root face can be entered for the transverse attachment, the
  T-joint and the butt joint, and a load-carrying cruciform joint is added. The weld root has a keyhole notch with r = 1 mm
  and its own stress factor, class and life (docs/assets/fe/weldroot.py).
- Local stress page: the finite element mesh can be shown on the stress plots, with a 3D view for the longitudinal attachment.
- Local stress page: plots take the size of their panel again when the detail changes from 2D to 3D.
- Local stress page: the S-N plots show steel tests of the same detail, load and weld condition from FATLAS, converted with
  K_hs and K_n of the entered geometry, with filters for thickness, R and yield strength and the share of failures above
  the design curve (scripts/local_tests.py).
- Local stress page: structural hot spot stress and effective notch stress (r = 1 mm) of transverse and longitudinal
  attachments, T-joints and butt joints. The finite element models (scikit-fem) run in the browser through Pyodide, with
  IIW classes for as-welded, TIG-dressed and HFMI-treated steel, S-N plots, a shareable link and CSV/JSON download.
  Model and limits are described in methods-local.html. Tests: tests/local.test.js and tests/local-fe.test.js.
- Data explorer: every quick view can be narrowed above the plot to one material or to the parameters that matter most in
  it (detail, yield strength, R ratio, process, surface, heat treatment, source). High-entropy alloys of the same
  composition written in a different element order are listed under one name. The choice is kept in shared links.
- Material class of the welded joint data set of Deng et al. checked name by name: alloys filed under a wrong or no
  metal group are moved to the right one (list in scripts/load_open.py, DENG_CLASS), and two polymers are left out.
- Quick views of additively manufactured alloys show additively manufactured tests only.
- Machine learning page: strength at 2·10⁶ cycles predicted from the attributes of a joint or material by
  gradient-boosted quantile trees (5/50/95 %, validated by holding out whole publications, band calibrated to 90 %),
  with the S-N slope of the design rules; comparable published series ranked by similarity; data checks for points
  that disagree with their series, series that differ from comparable tests, and publications sharing identical points.
  The models run in the browser (scripts/train_ml.py, tests/ml.test.js).
- Site on phones: menu button, collapsible filter and input panels, tables scroll inside the page, legend below the plot.
- Sources: one entry per publication; 22 publications that were listed twice (same DOI) are merged. Every DOI was checked
  against the registry and citations of the AM and CMA data sets now name the first author as registered.
- Data: records with insufficient or implausible information for a constant amplitude analysis are excluded, and tests
  reported in two publications are kept once (2,254 publications, 59,791 S-N records).
- Downloads from the data explorer and the multiaxial page carry the citation, DOI and licence of each row.
- Page descriptions and link previews for sharing; dataset metadata for search engines (About page), sitemap and a 404 page.
- Footer on every page with version, build date and the Zenodo DOI; accessible names for all form fields.
- Data explorer: compare your own test series with the database (paste or open a CSV); the IIW, EN 1993-1-9
  and Bayesian checks report how many of your failures lie above the curve of the selected tests and which class
  your series gives on its own. Your data stay in the browser.
- Data explorer: "Copy link to this view" keeps filters, colours, methods and options in the link.
- Contribute page with a submission template (Excel) and the checks applied to contributed data.
- Sources page: data quality card for each dataset (field coverage, duplicates removed, known limitations).
- Build: duplicate control counts written to data/processed/build_report.json.
- Variable amplitude page: rainflow counting (ASTM E1049), Palmgren-Miner damage with EN 1993-1-9 and IIW
  (3rd edition) curves or an own curve, damage-equivalent stress range, and a check against 277 variable
  amplitude tests of steel welded joints with their block spectra (Deul et al. 2025, CC BY 4.0).

## 1.0.0 (2026-12-19)

First public release.

- Stress-life: 63,149 tests (welded high-strength steel as-welded, TIG and HFMI; mooring chain; additively
  manufactured alloys; complex concentrated alloys; friction stir welds; S460 cruciform joints; longitudinal
  gussets; welded joints from Deng et al. 2025; COST CA23109 uniaxial series).
- Strain-life: 4,274 tests. Crack growth: 41,419 da/dN points. Multiaxial: 1,957 tests (welded, COST CA23109,
  FatLim, Chen et al. 2024, Winther et al. 2026, 18Ni300).
- Data explorer with EN 1993-1-9, IIW, ASTM E739, Bayesian censored S-N regression and the yield
  correction framework; options for run-outs, mean stress and thickness corrections.
- Multiaxial page with nine equivalent-stress criteria and nominal, hot-spot and notch stress systems.
- Licences: data CC BY 4.0, code MIT; third-party collections keep their own terms.
