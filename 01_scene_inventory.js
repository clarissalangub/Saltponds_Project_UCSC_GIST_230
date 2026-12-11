/**** 01_scene_inventory.js ****************************************************
 * Step 2 of the workflow: list every candidate summer Landsat scene over the
 * study area, 2003–2025, with acquisition time and AOI clear-pixel %.
 *
 * OUTPUT: Drive/saltpond_gee/scene_inventory.csv
 *   columns: scene_id, sensor, date, time_utc, cloud_cover, aoi_clear_pct,
 *            wrs_path, wrs_row
 * NEXT: run 02_tide_screen.R on this CSV to keep low-tide scenes.
 ******************************************************************************/

var C = require('users/clarissajoanlangub/saltponds:01_V2');
var CONFIG = C.CONFIG;

var aoi = C.getAOI();
Map.centerObject(aoi, 11);
Map.addLayer(aoi, {color: 'yellow'}, 'AOI', true, 0.4);

var col = C.landsatCollection(aoi, false)
  .map(function (img) { return C.clearFraction(img, aoi); });

// Build a table: one row per scene.
var inventory = col.map(function (img) {
  var t = ee.Date(img.get('system:time_start'));
  return ee.Feature(null, {
    scene_id: img.get('LANDSAT_PRODUCT_ID'),
    sensor: img.get('sensor'),
    date: t.format('YYYY-MM-dd'),
    time_utc: t.format('YYYY-MM-dd HH:mm:ss'),
    year: t.get('year'),
    cloud_cover: img.get('CLOUD_COVER'),
    aoi_clear_pct: img.get('aoi_clear_pct'),
    wrs_path: img.get('WRS_PATH'),
    wrs_row: img.get('WRS_ROW')
  });
});

// Quick checks in the Console.
print('Candidate scenes:', inventory.size());
print('First 10 rows:', inventory.limit(10));
print('Scenes per year:',
  ui.Chart.feature.histogram(inventory, 'year', 25)
    .setOptions({title: 'Candidate summer scenes per year', hAxis: {format: '####'}}));

// Preview one scene so you can eyeball the mask and indices.
var preview = col.filter(ee.Filter.gt('aoi_clear_pct', 95)).first();
Map.addLayer(ee.Image(preview), C.VIS.falseColor, 'Preview scene (false color)');
Map.addLayer(ee.Image(preview).select('NDVI'), C.VIS.ndvi, 'Preview NDVI', false);
Map.addLayer(ee.Image(preview).select('MNDWI'), C.VIS.mndwi, 'Preview MNDWI', false);

Export.table.toDrive({
  collection: inventory,
  description: 'scene_inventory',
  folder: CONFIG.EXPORT_FOLDER,
  fileNamePrefix: 'scene_inventory',
  fileFormat: 'CSV',
  selectors: ['scene_id', 'sensor', 'date', 'time_utc', 'year',
              'cloud_cover', 'aoi_clear_pct', 'wrs_path', 'wrs_row']
});