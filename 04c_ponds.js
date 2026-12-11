/**** Start of imports. If edited, may not auto-convert in the playground. ****/
var A17 = /* color: #9999ff */ee.FeatureCollection(
        [ee.Feature(
            ee.Geometry.Polygon(
                [[[-121.97443306477787, 37.458663015457894],
                  [-121.97494804890873, 37.45402991344878],
                  [-121.96911156209232, 37.449532804667555],
                  [-121.96825325520756, 37.4515769785403],
                  [-121.96653664143803, 37.453348550710004],
                  [-121.96825325520756, 37.455120080920004],
                  [-121.96825325520756, 37.45757289963091],
                  [-121.96602165730717, 37.46002563789506]]]),
            {
              "system:index": "0"
            })]),
    A19 = /* color: #ffff99 */ee.FeatureCollection(
        [ee.Feature(
            ee.Geometry.Polygon(
                [[[-121.96602165730717, 37.467519617458],
                  [-121.96722328694584, 37.46329583043801],
                  [-121.96087181599857, 37.46384084862349],
                  [-121.95228874715092, 37.46234203905366],
                  [-121.95177376302006, 37.47119820527039],
                  [-121.95434868367435, 37.47405920396938],
                  [-121.95589363606693, 37.47419543927105],
                  [-121.9570952657056, 37.47092572349231]]]),
            {
              "system:index": "0"
            })]),
    A20 = /* color: #99ffff */ee.FeatureCollection(
        [ee.Feature(
            ee.Geometry.Polygon(
                [[[-121.9735747578931, 37.4682008510808],
                  [-121.97254478963139, 37.46452211576845],
                  [-121.9735747578931, 37.46288706419168],
                  [-121.97014153035404, 37.46343208535684],
                  [-121.96859657796146, 37.464794620888256],
                  [-121.96842491658451, 37.46683837762731]]]),
            {
              "system:index": "0"
            })]),
    A21 = /* color: #ff99ff */ee.FeatureCollection(
        [ee.Feature(
            ee.Geometry.Polygon(
                [[[-121.97786629231693, 37.46901832323371],
                  [-121.98232948811771, 37.46588463143514],
                  [-121.98696434529545, 37.46397710254911],
                  [-121.98198616536381, 37.46288706419168],
                  [-121.97597801717045, 37.461660752044274],
                  [-121.97546303303959, 37.46356834002737],
                  [-121.97546303303959, 37.46806460485286]]]),
            {
              "system:index": "0"
            })]),
    A6 = /* color: #d63000 */ee.FeatureCollection(
        [ee.Feature(
            ee.Geometry.Polygon(
                [[[-122.0293323084092, 37.446025254097435],
                  [-122.02486911260841, 37.446570398151366],
                  [-122.01989093267677, 37.446434112510275],
                  [-122.0216075464463, 37.45025001661456],
                  [-122.01937594854591, 37.45392945408509],
                  [-122.0216075464463, 37.45883508915737],
                  [-122.02332416021584, 37.4623778476955],
                  [-122.02727237188576, 37.46224159085548],
                  [-122.03328052007912, 37.46074274922738],
                  [-122.03534045660255, 37.45829003448443],
                  [-122.03757205450295, 37.456109776065745],
                  [-122.03825870001076, 37.45420199780866],
                  [-122.03242221319435, 37.452839269259414],
                  [-122.02898898565529, 37.45052257374526]]]),
            {
              "system:index": "0"
            })]);
/***** End of imports. If edited, may not auto-convert in the playground. *****/
/**** 04c_ponds.js *************************************************************
 * Digitize study-pond polygons in GEE and export them as ponds.shp
 * (fields: pond_id, breach_yr) for 06_recovery_curves.R.
 *
 * HOW TO USE
 *   1. Run once to load the NAIP background.
 *   2. For each pond: Geometry Imports -> "+ new layer". Gear icon:
 *        name   = the pond ID, e.g. A19   (letters/numbers only, start with a
 *                 letter, no spaces or dashes)
 *        Import as: Geometry
 *      Select the polygon tool (the shape icon next to the line tool) and
 *      click around the INSIDE edge of the pond's levee. Close the shape by
 *      clicking the first vertex again.
 *   3. Add one line per pond to the PONDS list below: id, its layer, breach year.
 *   4. Run. Check the outlines and the table in the Console, then start the
 *      'ponds' task in the Tasks tab.
 *
 * OUTPUT: Drive/saltpond_gee/ponds.shp -> put in data/vector/
 ******************************************************************************/

var C = require('users/clarissajoanlangub/saltponds:01_V2');
var CONFIG = C.CONFIG;

// ---- One entry per pond -------------------------------------------------------
// id:        text written to pond_id (match the layer name for clarity)
// geom:      the Geometry Import layer for that pond (no quotes)
// breach_yr: year breached, from South Bay Salt Pond Restoration Project
//            records (replace null). Unbreached comparison pond: use 2030.
// Uncomment / add lines as you draw each pond.
var PONDS = [
  {id: 'A19', geom: A19, breach_yr: 2006},
  {id: 'A20', geom: A20, breach_yr: 2006},
  {id: 'A21', geom: A21, breach_yr: 2006},
  {id: 'A6',  geom: A6,  breach_yr: 2010},
  {id: 'A17', geom: A17, breach_yr: 2012},
];
// ---- Background for tracing ---------------------------------------------------
var aoi = C.getAOI();
Map.centerObject(aoi, 12);
var naip = ee.ImageCollection('USDA/NAIP/DOQQ').filterBounds(aoi)
  .filter(ee.Filter.calendarRange(2020, 2025, 'year')).mosaic();
Map.addLayer(naip, {bands: ['R', 'G', 'B'], min: 0, max: 255}, 'NAIP recent (true color)');
Map.addLayer(naip, {bands: ['N', 'R', 'G'], min: 0, max: 255}, 'NAIP recent (color IR)', false);

// ---- Build, check, export -----------------------------------------------------
if (PONDS.length === 0) {
  print('No ponds listed yet. Draw a pond, then add it to the PONDS list and Run.');
} else {
  var problems = PONDS.filter(function (p) { return !(p.breach_yr > 1900); });
  if (problems.length) {
    print('Fill in breach_yr for:', problems.map(function (p) { return p.id; }));
  }

  var ponds = ee.FeatureCollection(PONDS.map(function (p) {
    var g = ee.FeatureCollection(p.geom).geometry();  // works for Geometry or FC imports
    return ee.Feature(g, {pond_id: p.id, breach_yr: p.breach_yr});
  }));

  // Area check: a pond of a few hectares means a mis-drawn shape.
  var withArea = ponds.map(function (f) {
    return f.set('area_ha', f.geometry().area(1).divide(10000).round());
  });
  print('Ponds (check IDs, breach years, and areas in hectares):',
        withArea.select(['pond_id', 'breach_yr', 'area_ha'], null, false));

  Map.addLayer(ee.Image().paint(ponds, 0, 3), {palette: ['ffff00']}, 'Pond outlines');

  Export.table.toDrive({
    collection: ponds,
    description: 'ponds',
    folder: CONFIG.EXPORT_FOLDER,
    fileNamePrefix: 'ponds',
    fileFormat: 'SHP',
    selectors: ['pond_id', 'breach_yr']
  });
}

