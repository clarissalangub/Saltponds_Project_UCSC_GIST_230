/**** 04_reference_data.js *****************************************************
 * Step 5: reference datasets.
 *   a) NAIP mosaics (for digitizing training / validation points)
 *   b) USGS 3DEP 1 m DEM (pond elevation, Hypothesis 2)
 *   c) Sentinel-2 summer composites (10 m resolution check)
 *
 * NAIP at 1 m over the full AOI is large (several GB per year). Export only
 * the years you need, or digitize directly in GEE with the geometry tools
 * and export the points instead (section d).
 ******************************************************************************/

var C = require('users/clarissajoanlangub/saltponds:01_V2');
var CONFIG = C.CONFIG;

var aoi = C.getAOI();
Map.centerObject(aoi, 11);

// ---- a) NAIP ---------------------------------------------------------------
var naip = ee.ImageCollection('USDA/NAIP/DOQQ').filterBounds(aoi);

// Which NAIP years exist here?
var naipYears = naip.aggregate_array('system:time_start')
  .map(function (t) { return ee.Date(t).get('year'); }).distinct().sort();
print('NAIP years available over AOI:', naipYears);

var NAIP_YEARS_TO_EXPORT = []; // e.g. [2010, 2016, 2022]
var NAIP_EXPORT_SCALE = 1;     // m; use 2 to cut file size by ~4x

NAIP_YEARS_TO_EXPORT.forEach(function (y) {
  var mosaic = naip.filter(ee.Filter.calendarRange(y, y, 'year')).mosaic();
  Export.image.toDrive({
    image: mosaic.select(['R', 'G', 'B', 'N']).clip(aoi),
    description: 'naip_' + y,
    folder: CONFIG.EXPORT_FOLDER,
    fileNamePrefix: 'naip_' + y,
    region: aoi,
    scale: NAIP_EXPORT_SCALE,
    crs: CONFIG.EXPORT_CRS,
    maxPixels: 1e13
  });
});

// Show the latest NAIP year for digitizing.
var latestNaip = naip.filter(ee.Filter.calendarRange(2022, 2025, 'year')).mosaic();
Map.addLayer(latestNaip, {bands: ['N', 'R', 'G'], min: 0, max: 255}, 'NAIP 2022+ (CIR)');

// ---- b) 3DEP 1 m DEM --------------------------------------------------------
var dem1m = ee.ImageCollection('USGS/3DEP/1m').filterBounds(aoi).mosaic().select('elevation');
// 10 m seamless DEM as a backup where 1 m tiles are missing.
var dem10m = ee.Image('USGS/3DEP/10m').select('elevation');
var dem = dem1m.unmask(dem10m.resample('bilinear'));

Map.addLayer(dem, {min: -2, max: 4, palette: ['#08306b', '#4292c6', '#deebf7', '#fdae6b', '#a63603']},
  'Elevation (m, NAVD88)', false);

Export.image.toDrive({
  image: dem.toFloat().clip(aoi),
  description: 'dem_3dep_5m',
  folder: CONFIG.EXPORT_FOLDER,
  fileNamePrefix: 'dem_3dep_5m',
  region: aoi,
  scale: 5,            // 5 m keeps file size sane; pond-mean elevation is unaffected
  crs: CONFIG.EXPORT_CRS,
  maxPixels: 1e12
});

// Note: LiDAR over open water / wet mud is unreliable. Use the pre-breach or
// low-tide-flown tiles, and check dates in the 3DEP tile metadata.

// ---- c) Sentinel-2 summer composites ---------------------------------------
var S2_YEARS = [2018, 2020, 2022, 2024];

function maskS2(img) {
  // SCL classes to drop: 3 shadow, 8/9 cloud, 10 cirrus, 11 snow.
  var scl = img.select('SCL');
  var ok = scl.neq(3).and(scl.neq(8)).and(scl.neq(9)).and(scl.neq(10)).and(scl.neq(11));
  var sr = img.select(['B2', 'B3', 'B4', 'B8', 'B11', 'B12'])
    .divide(10000)
    .rename(['blue', 'green', 'red', 'nir', 'swir1', 'swir2']);
  var ndvi = sr.normalizedDifference(['nir', 'red']).rename('NDVI');
  var mndwi = sr.normalizedDifference(['green', 'swir1']).rename('MNDWI');
  return sr.addBands([ndvi, mndwi]).updateMask(ok)
    .copyProperties(img, ['system:time_start']);
}

S2_YEARS.forEach(function (y) {
  var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
    .filterBounds(aoi)
    .filter(ee.Filter.calendarRange(y, y, 'year'))
    .filter(ee.Filter.calendarRange(CONFIG.SEASON_START_MONTH, CONFIG.SEASON_END_MONTH, 'month'))
    .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 30))
    .map(maskS2)
    .median();
  Export.image.toDrive({
    image: s2.toFloat().clip(aoi),
    description: 's2_composite_' + y,
    folder: CONFIG.EXPORT_FOLDER,
    fileNamePrefix: 's2_composite_' + y,
    region: aoi,
    scale: 10,
    crs: CONFIG.EXPORT_CRS,
    maxPixels: 1e12
  });
});

// ---- d) Training / validation points digitized in GEE ---------------------
// In the Code Editor, use the geometry tools to make four FeatureCollection
// imports named water, mudflat, marsh, upland, then set each one's property
// 'class' (0 water, 1 mudflat, 2 marsh, 3 upland) in the import settings.
// Uncomment once they exist:
//
// var points = water.merge(mudflat).merge(marsh).merge(upland)
//   .randomColumn('rand', 42)
//   .map(function (f) { return f.set('split', ee.Number(f.get('rand')).lt(0.7)); });
// Export.table.toDrive({
//   collection: points,
//   description: 'training_points',
//   folder: CONFIG.EXPORT_FOLDER,
//   fileFormat: 'SHP'
// });