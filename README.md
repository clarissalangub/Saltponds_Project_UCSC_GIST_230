# From Salt Pond to Tidal Marsh

Code for a Landsat time-series assessment of vegetation recovery in five breached former salt ponds (A6, A17, A19, A20, A21) in the Alviso pond complex, South San Francisco Bay, 2004–2025.

Author: Clarissa Langub (UC Santa Cruz, M.A. GISTAR). Remote sensing course final project, Track A research paper, December 2026.

## What the workflow does

1. **Google Earth Engine (GEE)** inventories summer Landsat 5/7/8/9 Collection 2 Level-2 scenes over the study area, masks clouds, and computes NDVI and MNDWI.
2. **R** matches each scene's overpass time to NOAA tide predictions (station 9414575, Coyote Creek) and keeps low-tide scenes (≤ 1.0 m above MLLW, ≥ 80% clear).
3. **GEE** exports the selected scenes, plus summer composites for years with no usable low-tide scene. Training points and pond boundaries are digitized on NAIP imagery.
4. **R** classifies every image into water, mudflat, vegetated marsh, and levee/upland with a random forest, assesses accuracy, calculates marsh cover per pond per year, fits logistic recovery curves, and compares recovery with pond elevation (USGS 3DEP).

GEE replaced ArcGIS Pro for data access and digitizing, with instructor approval.

## Repository layout

All files are in the top level of the repository:

```
*.js                          Google Earth Engine scripts (JavaScript, run in the Code Editor)
*.R                           R scripts (run from a project folder; see Data below)
ponds.*                       Pond boundaries (shapefile; fields pond_id, breach_yr)
training_points_<year>.*      Training/validation points for 2009, 2010, 2016, 2022 (fields class, year)
```

## Scripts, in run order

| Step | Script | Platform | Purpose |
| --- | --- | --- | --- |
| – | `00_common.js` | GEE | Shared settings, Landsat scaling, cloud masking, NDVI and MNDWI. Loaded by the other GEE scripts with `require()`; not run on its own |
| 1 | `01_scene_inventory.js` | GEE | Lists summer Landsat scenes with overpass time and clear-pixel %; exports `scene_inventory.csv` |
| 2 | `02_tide_screen.R` | R | Adds NOAA tide height to each scene; writes `selected_scenes.csv` and a paste-ready scene list |
| 3 | `03_export_scenes.js` | GEE | Exports the 34 selected scenes and composites for 2003, 2013, 2015 |
| 4 | `04_reference_data.js` | GEE | Exports the 3DEP DEM (and optional NAIP and Sentinel-2) |
| 5 | `04b_training_points.js` | GEE | Digitize training/validation points on NAIP, one year at a time (2009, 2010, 2016, 2022) |
| 6 | `04c_ponds.js` | GEE | Digitize the five pond boundaries and export them with breach years |
| 7 | `05_classify.R` | R | Random forest classification of every image; accuracy assessment |
| 8 | `06_recovery_curves.R` | R | Marsh cover per pond per year, logistic recovery curves, elevation analysis |
| 9 | `07_figures.R` | R | Study-area map and classified-map figures |

## How to run

**GEE.** Copy each file in `` into a Code Editor repository as a script with the same name (no `.js`). In the author's GEE repository, `00_common.js` is saved as `01_V2`, so the `require()` line in each script points to `users/clarissajoanlangub/saltponds:01_V2`. Change it to your own repository path and script name. The original GEE scripts can be opened at https://code.earthengine.google.com/?accept_repo=users/clarissajoanlangub/saltponds. Exports go to the Google Drive folder `saltpond_gee`, and each must be started from the **Tasks** tab. Training points and pond outlines are drawn as Geometry Imports, so they are not part of the code; the exported shapefiles are included in this repository.

**R.** Requires R ≥ 4.2 and the packages `terra`, `sf`, `randomForest`, and `ggplot2`:

```r
install.packages(c("terra", "sf", "randomForest", "ggplot2"))
```

## Data

The R scripts expect this layout inside a project folder:

```
data/scenes/      scene_*.tif and composite_*.tif   (exported by 03_export_scenes.js)
data/reference/   dem_3dep_5m.tif                   (exported by 04_reference_data.js)
data/vector/      ponds.* and training_points_<year>.*   (included in this repository)
```

The Landsat GeoTIFFs and the DEM are too large for GitHub; re-create them by running the GEE scripts. Class codes: 0 = open water, 1 = mudflat, 2 = vegetated marsh, 3 = levee/upland.

Set the working directory to the project folder and run the R scripts in order with `source()`.

## Key settings

| Setting | Value | Where |
| --- | --- | --- |
| Study years | 2003–2025 (analysis 2004–2025) | `00_common.js` |
| Season | June–September | `00_common.js` |
| Tide threshold | ≤ 1.0 m above MLLW | `02_tide_screen.R` |
| Minimum clear pixels in AOI | 80% | `02_tide_screen.R` |
| Classifier | Random forest, 500 trees, 70/30 split by point | `05_classify.R` |
| Images excluded from analysis | 2003, 2013, 2015 composites; 2012 Landsat 7 scenes | `06_recovery_curves.R` |
| Curve fit | Logistic, post-breach years only, 12 starting points | `06_recovery_curves.R` |

## Data sources

- Landsat Collection 2 Level-2 surface reflectance (USGS), via GEE: `LANDSAT/LT05/C02/T1_L2`, `LANDSAT/LE07/C02/T1_L2`, `LANDSAT/LC08/C02/T1_L2`, `LANDSAT/LC09/C02/T1_L2`
- NAIP aerial imagery (USDA), via GEE: `USDA/NAIP/DOQQ`
- USGS 3D Elevation Program DEM, via GEE: `USGS/3DEP/1m`, `USGS/3DEP/10m`
- NOAA CO-OPS tide predictions, station 9414575 (Coyote Creek, CA), via the CO-OPS API
- Pond breach dates: South Bay Salt Pond Restoration Project; Valoppi (2018), USGS Open-File Report 2018–1039

