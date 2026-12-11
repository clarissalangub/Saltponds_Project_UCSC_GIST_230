/**** 03_export_scenes.js ******************************************************
 * Step 4: export the scenes chosen by 02_tide_screen.R, plus an annual summer
 * median composite as a fallback for years with no usable low-tide scene.
 *
 * INPUT: paste the 'scene_id' values from selected_scenes.csv into SELECTED
 *        (Landsat product IDs, e.g. 'LT05_L2SP_044034_20060715_20200901_02_T1').
 * OUTPUT (Drive/saltpond_gee/):
 *   scene_<sensor>_<pathrow>_<date>.tif   bands: blue green red nir swir1 swir2 NDVI MNDWI
 *   composite_<year>.tif    same bands, summer median
 * Exports are Float32, UTM 10N, 30 m, clipped to the AOI. Masked pixels are
 * written as NoData (-9999).
 ******************************************************************************/

var C = require('users/clarissajoanlangub/saltponds:01_V2');
var CONFIG = C.CONFIG;

var aoi = C.getAOI();
Map.centerObject(aoi, 11);

// ---- 1. Selected scenes --------------------------------------------------
// Paste from selected_scenes.csv (column scene_id). Leave empty to skip.
var SELECTED = [
  'LT05_L2SP_044034_20040626_20200903_02_T1',
  'LT05_L2SP_044034_20050613_20200902_02_T1',
  'LT05_L2SP_044034_20060616_20200901_02_T1',
  'LT05_L2SP_044034_20070705_20200830_02_T1',
  'LT05_L2SP_044034_20080707_20200829_02_T1',
  'LT05_L2SP_044034_20080723_20200829_02_T1',
  'LT05_L2SP_044034_20090726_20200827_02_T1',
  'LT05_L2SP_044034_20090624_20200827_02_T1',
  'LT05_L2SP_044034_20100713_20200823_02_T1',
  'LT05_L2SP_044034_20100830_20200823_02_T1',
  'LT05_L2SP_044034_20110902_20200820_02_T1',
  'LT05_L2SP_044034_20110817_20200820_02_T1',
  'LE07_L2SP_044034_20120608_20200908_02_T1',
  'LE07_L2SP_044034_20120624_20200908_02_T1',
  'LC08_L2SP_044034_20140606_20200911_02_T1',
  'LC08_L2SP_044034_20160611_20200906_02_T1',
  'LC08_L2SP_044034_20160627_20200906_02_T1',
  'LC08_L2SP_044034_20170614_20200903_02_T1',
  'LC08_L2SP_044034_20170630_20200903_02_T1',
  'LC08_L2SP_044034_20180703_20200831_02_T1',
  'LC08_L2SP_044034_20180601_20200831_02_T1',
  'LC08_L2SP_044034_20190706_20200829_02_T1',
  'LC08_L2SP_044034_20190722_20200827_02_T1',
  'LC08_L2SP_044034_20200724_20200911_02_T1',
  'LC08_L2SP_044034_20200708_20200912_02_T1',
  'LC08_L2SP_044034_20210727_20210804_02_T1',
  'LC08_L2SP_044034_20210828_20210901_02_T1',
  'LC09_L2SP_044034_20220620_20230411_02_T1',
  'LC08_L2SP_044034_20220815_20220823_02_T1',
  'LC09_L2SP_044034_20230725_20230802_02_T1',
  'LC09_L2SP_044034_20240609_20240612_02_T1',
  'LC09_L2SP_044034_20240711_20240712_02_T1',
  'LC09_L2SP_044034_20250628_20250629_02_T1',
  'LC09_L2SP_044034_20250714_20250716_02_T1'
];
var EXPORT_BANDS = C.COMMON_BANDS.concat(['NDVI', 'MNDWI']);
var NODATA = -9999;

function exportImage(img, name) {
  Export.image.toDrive({
    image: img.select(EXPORT_BANDS).toFloat().unmask(NODATA).clip(aoi),
    description: name,
    folder: CONFIG.EXPORT_FOLDER,
    fileNamePrefix: name,
    region: aoi,
    scale: CONFIG.SCALE,
    crs: CONFIG.EXPORT_CRS,
    maxPixels: 1e10,
    formatOptions: {noData: NODATA}
  });
}

// Use the L7-all-years collection here so any L7 scene you picked is found.
var all = C.landsatCollection(aoi, true);

SELECTED.forEach(function (id) {
  var img = ee.Image(all.filter(ee.Filter.eq('LANDSAT_PRODUCT_ID', id)).first());
  // Short file name: sensor_pathrow_date, e.g. LT05_044034_20060715
  var parts = id.split('_');
  exportImage(img, 'scene_' + parts[0] + '_' + parts[2] + '_' + parts[3]);
});
print('Selected scenes queued:', SELECTED.length);

// ---- 2. Annual summer median composites (fallback) ------------------------
// Note: a median mixes tide stages. Use these only where no single low-tide
// scene exists, and flag those years in the Run log.
var EXPORT_COMPOSITES = false;
var COMPOSITE_YEARS = []; // e.g. [2004, 2012]; empty = every year

var l57 = C.landsatCollection(aoi, false);
var years = COMPOSITE_YEARS.length ? COMPOSITE_YEARS
  : ee.List.sequence(CONFIG.START_YEAR, CONFIG.END_YEAR).getInfo();

if (EXPORT_COMPOSITES) {
  years.forEach(function (y) {
    var comp = l57.filter(ee.Filter.calendarRange(y, y, 'year')).median()
      .set('year', y);
    exportImage(comp, 'composite_' + y);
  });
  print('Composites queued:', years.length);
}

// Preview the most recent composite.
var last = l57.filter(ee.Filter.calendarRange(CONFIG.END_YEAR, CONFIG.END_YEAR, 'year')).median();
Map.addLayer(last, C.VIS.falseColor, 'Composite ' + CONFIG.END_YEAR);
Map.addLayer(last.select('NDVI'), C.VIS.ndvi, 'NDVI ' + CONFIG.END_YEAR, false);

// Run all queued tasks from the Tasks tab (top right). Tip: the "Run all"
// button lives in browser extensions such as "GEE Batch Task Runner".