# FATLAS database coverage

Built from `scripts/build_db.py`. Totals: **20,301 S-N points**, **2,077 ε-N points**, **42,910 da/dN points**, from **865 sources**.

Crack-growth curves digitised with thousands of points are thinned to at most 60 points per curve, spread evenly along ΔK.

## Datasets

| dataset               | name                                                                                           | owner                                                                                                        | licence                                                  |
|:----------------------|:-----------------------------------------------------------------------------------------------|:-------------------------------------------------------------------------------------------------------------|:---------------------------------------------------------|
| HCY-welded            | Welded high-strength steel joints (AW, TIG, HFMI)                                              | H.C. Yildirim (compiled from literature)                                                                     | to be confirmed by owner                                 |
| HCY-TiAM              | Additively manufactured Ti-6Al-4V S-N series                                                   | Johnsen, Petersen, Pedersen & Yıldırım, Welding in the World 68(2) (2024) 361-409 (compiled from literature) | to be confirmed by owner                                 |
| HCY-mooring           | Mooring chain S-N data (corroded and new)                                                      | H.C. Yildirim (compiled from literature)                                                                     | to be confirmed by owner                                 |
| FatigueData-AM2022    | Fatigue database of additively manufactured alloys                                             | Zhang et al., Scientific Data 10, 249 (2023)                                                                 | article CC BY 4.0; dataset licence to verify on figshare |
| FatigueData-CMA2022   | Fatigue database of complex metallic alloys                                                    | Zhang et al., Scientific Data 10, 447 (2023)                                                                 | scripts MIT; dataset licence to verify on figshare       |
| HCY-multiaxial-welded | Welded steel joints under combined normal and shear loading                                    | H.C. Yildirim (compiled from literature, following Pedersen, Int J Fatigue 83 (2016) 269)                    | to be confirmed by owner                                 |
| Winther2026           | Tube-to-tube butt welds under frequency- and phase-shifted tension-torsion                     | Winther, Larsen, Jensen, Andreasen & Schjødt-Thomsen, Int J Fatigue 209 (2026) 109580                        | CC BY 4.0 (open access article, Table A.8)               |
| COST-CA23109          | Multiaxial fatigue of non-welded metals: benchmark data for multiaxial criteria (12 materials) | Morettini, Chiocca & Janssens, COST Action CA23109 (FABER) WG4.3, Zenodo (2026)                              | CC BY 4.0                                                |
| Virkler1979           | Virkler 2024-T3 aluminium crack growth replicates                                              | Virkler, Hillberry & Goel (1979)                                                                             | classic published dataset; check redistribution terms    |

## S-N (stress-life)

![S-N overview](figures/sn_overview.png)

| dataset             | material_class      |   points |   series |   sources |
|:--------------------|:--------------------|---------:|---------:|----------:|
| COST-CA23109        | cast iron           |       57 |        2 |         1 |
| COST-CA23109        | steel               |      202 |       12 |         5 |
| COST-CA23109        | titanium            |       21 |        4 |         1 |
| FatigueData-AM2022  | aluminium           |     2700 |      305 |        85 |
| FatigueData-AM2022  | cobalt              |      103 |       11 |         5 |
| FatigueData-AM2022  | copper              |       53 |        4 |         3 |
| FatigueData-AM2022  | high-entropy / MPEA |       62 |        7 |         3 |
| FatigueData-AM2022  | magnesium           |       33 |        6 |         2 |
| FatigueData-AM2022  | nickel              |     2328 |      249 |        70 |
| FatigueData-AM2022  | steel               |     3760 |      423 |       123 |
| FatigueData-AM2022  | titanium            |     6107 |      605 |       175 |
| FatigueData-CMA2022 | high-entropy / MPEA |      503 |       62 |        36 |
| FatigueData-CMA2022 | metallic glass      |      989 |      101 |        47 |
| HCY-TiAM            | titanium            |     1300 |      132 |        25 |
| HCY-mooring         | steel               |      176 |       13 |         3 |
| HCY-welded          | steel               |     1907 |      180 |        76 |

Run-outs flagged: COST-CA23109: 45, FatigueData-AM2022: 1851, FatigueData-CMA2022: 212, HCY-TiAM: 0, HCY-mooring: 0, HCY-welded: 137

### Welded steel joints by post-weld condition and detail

| cond   |   T-joint |   butt weld |   longitudinal attachment |   overlap joint |   transverse attachment |   transverse attachment (load-carrying) |
|:-------|----------:|------------:|--------------------------:|----------------:|------------------------:|----------------------------------------:|
| AW     |         0 |          31 |                       389 |               0 |                     149 |                                       0 |
| HFIP   |         0 |           0 |                        44 |               0 |                       0 |                                       0 |
| HFMI   |         0 |         157 |                       153 |               0 |                      44 |                                       0 |
| HiFIT  |         0 |          46 |                         0 |               0 |                       0 |                                       0 |
| TIG    |       151 |          74 |                       193 |              12 |                     241 |                                      12 |
| UIT    |        46 |          36 |                        71 |               0 |                      30 |                                       0 |
| UP     |         9 |           0 |                         7 |               0 |                       8 |                                       0 |

## ε-N (strain-life)

![e-N overview](figures/en_overview.png)

| dataset             | material_class      |   points |   series |   sources |
|:--------------------|:--------------------|---------:|---------:|----------:|
| FatigueData-AM2022  | aluminium           |      394 |       56 |        10 |
| FatigueData-AM2022  | nickel              |      398 |       52 |        14 |
| FatigueData-AM2022  | steel               |      483 |       62 |        25 |
| FatigueData-AM2022  | titanium            |      565 |       66 |        30 |
| FatigueData-CMA2022 | high-entropy / MPEA |      174 |       18 |        10 |
| FatigueData-CMA2022 | metallic glass      |       63 |        8 |         2 |

## da/dN-ΔK (crack growth)

![da/dN overview](figures/dadn_overview.png)

| dataset             | material_class      |   points |   series |   sources |
|:--------------------|:--------------------|---------:|---------:|----------:|
| FatigueData-AM2022  | aluminium           |     2853 |       61 |        14 |
| FatigueData-AM2022  | cobalt              |      337 |        6 |         2 |
| FatigueData-AM2022  | nickel              |     4776 |      105 |        24 |
| FatigueData-AM2022  | steel               |     6068 |      142 |        34 |
| FatigueData-AM2022  | titanium            |    14371 |      300 |        61 |
| FatigueData-CMA2022 | high-entropy / MPEA |     1998 |       43 |        14 |
| FatigueData-CMA2022 | metallic glass      |     1491 |       40 |        18 |
| Virkler1979         | aluminium           |    11016 |       68 |         1 |
