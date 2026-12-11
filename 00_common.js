/**** 00_common.js — shared settings and functions ****************************
 * Salt Pond Marsh Recovery — Google Earth Engine workflow
 *
 * HOW TO USE
 *   Save this file in your GEE Code Editor repo as "00_common", then load it
 *   from the other scripts with:
 *     var C = require('users/<YOUR_USERNAME>/<YOUR_REPO>:00_common');
 *   (Or paste this whole block above the code in each script.)
 *
 * Everything that might change between runs lives in CONFIG, so record any
 * edit here in the Workflow Log "Run log" table.
 ******************************************************************************/

var CONFIG = {
  // Study area. Rough box over the Alviso, Eden Landing and Ravenswood
  // complexes [west, south, east, north]. Replace with your digitized pond
  // polygons once uploaded (see PONDS_ASSET).
  AOI_BOX: [-122.20, 37.42, -121.93, 37.64],

  // Path to an uploaded FeatureCollection of pond polygons, or null.
  // Expected property: 'pond_id' (e.g. 'A19', 'A20', 'A21', 'A17', ...).
  PONDS_ASSET: null, // e.g. 'projects/<your-cloud-project>/assets/saltpond_ponds'

  START_YEAR: 2003,
  END_YEAR: 2025,

  // Seasonal window (months, inclusive). Jun–Sep = peak marsh greenness, least cloud.
  SEASON_START_MONTH: 6,
  SEASON_END_MONTH: 9,

  MAX_SCENE_CLOUD: 40,   // % (CLOUD_COVER property); loose — AOI clear % is checked separately
  EXPORT_FOLDER: 'saltpond_gee',
  EXPORT_CRS: 'EPSG:32610', // UTM zone 10N, matches Landsat WRS-2 tiles here
  SCALE: 30
};

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------
function getAOI() {
  if (CONFIG.PONDS_ASSET) {
    return ee.FeatureCollection(CONFIG.PONDS_ASSET).geometry().bounds().buffer(500);
  }
  return ee.Geometry.Rectangle(CONFIG.AOI_BOX);
}

function getPonds() {
  return CONFIG.PONDS_ASSET ? ee.FeatureCollection(CONFIG.PONDS_ASSET) : null;
}

// ---------------------------------------------------------------------------
// Landsat Collection 2 Level-2 preprocessing
// ---------------------------------------------------------------------------
// Common band names after renaming, so TM/ETM+ and OLI line up.
var COMMON_BANDS = ['blue', 'green', 'red', 'nir', 'swir1', 'swir2'];

var SENSOR_BANDS = {
  LT05: ['SR_B1', 'SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B7'],
  LE07: ['SR_B1', 'SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B7'],
  LC08: ['SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6', 'SR_B7'],
  LC09: ['SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6', 'SR_B7']
};

var COLLECTIONS = {
  LT05: 'LANDSAT/LT05/C02/T1_L2',
  LE07: 'LANDSAT/LE07/C02/T1_L2',
  LC08: 'LANDSAT/LC08/C02/T1_L2',
  LC09: 'LANDSAT/LC09/C02/T1_L2'
};

// QA_PIXEL bits: 0 fill, 1 dilated cloud, 2 cirrus, 3 cloud, 4 cloud shadow, 5 snow.
function qaMask(img) {
  var qa = img.select('QA_PIXEL');
  var bad = (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5);
  var clear = qa.bitwiseAnd(bad).eq(0);
  // Drop saturated pixels too.
  var sat = img.select('QA_RADSAT').eq(0);
  return clear.and(sat);
}

// Scale to reflectance (C2 L2: DN * 0.0000275 - 0.2), rename, mask, add indices.
function prepLandsat(sensor) {
  return function (img) {
    var sr = img.select(SENSOR_BANDS[sensor])
      .multiply(0.0000275).add(-0.2)
      .rename(COMMON_BANDS);
    var mask = qaMask(img);
    var ndvi = sr.normalizedDifference(['nir', 'red']).rename('NDVI');
    var mndwi = sr.normalizedDifference(['green', 'swir1']).rename('MNDWI');
    return sr.addBands([ndvi, mndwi])
      .updateMask(mask)
      .copyProperties(img, ['system:time_start', 'system:index', 'CLOUD_COVER',
                            'LANDSAT_PRODUCT_ID', 'SPACECRAFT_ID',
                            'WRS_PATH', 'WRS_ROW', 'SCENE_CENTER_TIME', 'DATE_ACQUIRED'])
      .set('sensor', sensor);
  };
}

// Raw (unprocessed) collection for one sensor, filtered to AOI/season/years.
function rawCollection(sensor, aoi) {
  return ee.ImageCollection(COLLECTIONS[sensor])
    .filterBounds(aoi)
    .filter(ee.Filter.calendarRange(CONFIG.START_YEAR, CONFIG.END_YEAR, 'year'))
    .filter(ee.Filter.calendarRange(CONFIG.SEASON_START_MONTH, CONFIG.SEASON_END_MONTH, 'month'))
    .filter(ee.Filter.lt('CLOUD_COVER', CONFIG.MAX_SCENE_CLOUD));
}

// Merged, preprocessed Landsat 5/7/8/9 collection.
// Landsat 7 is limited to 2012 (gap year between L5 end and L8 start) because
// of SLC-off striping from mid-2003 onward. Set useL7AllYears = true to keep it.
function landsatCollection(aoi, useL7AllYears) {
  var l5 = rawCollection('LT05', aoi).map(prepLandsat('LT05'));
  var l7 = rawCollection('LE07', aoi);
  if (!useL7AllYears) {
    l7 = l7.filter(ee.Filter.calendarRange(2012, 2012, 'year'));
  }
  l7 = l7.map(prepLandsat('LE07'));
  var l8 = rawCollection('LC08', aoi).map(prepLandsat('LC08'));
  var l9 = rawCollection('LC09', aoi).map(prepLandsat('LC09'));
  return l5.merge(l7).merge(l8).merge(l9).sort('system:time_start');
}

// Fraction of AOI pixels that are clear (unmasked) in an image.
function clearFraction(img, aoi) {
  var valid = img.select('NDVI').mask().rename('clear');
  var frac = valid.reduceRegion({
    reducer: ee.Reducer.mean(),
    geometry: aoi,
    scale: 90,          // coarser than 30 m: fast, and plenty for a % estimate
    maxPixels: 1e9,
    bestEffort: true
  }).get('clear');
  return img.set('aoi_clear_pct', ee.Number(frac).multiply(100));
}

// Visualization presets
var VIS = {
  trueColor: {bands: ['red', 'green', 'blue'], min: 0, max: 0.25},
  falseColor: {bands: ['nir', 'red', 'green'], min: 0, max: 0.35},
  ndvi: {min: -0.2, max: 0.8, palette: ['#2166ac', '#f7f7f7', '#1a9850']},
  mndwi: {min: -0.6, max: 0.6, palette: ['#8c510a', '#f6e8c3', '#01665e']}
};

exports.CONFIG = CONFIG;
exports.getAOI = getAOI;
exports.getPonds = getPonds;
exports.prepLandsat = prepLandsat;
exports.landsatCollection = landsatCollection;
exports.clearFraction = clearFraction;
exports.COMMON_BANDS = COMMON_BANDS;
exports.VIS = VIS;