// Builds public/japan-map.js (one SVG path per prefecture) from Natural Earth (public domain):
// https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson
// node scripts/build-japan.mjs <that file>
import { readFile, writeFile } from 'node:fs/promises';
import { regions } from '../public/catalog.js';

const { features } = JSON.parse(await readFile(process.argv[2], 'utf8'));
const japan = features.filter(feature => feature.properties.adm0_a3 === 'JPN');
const scale = 36, squeeze = Math.cos(36 * Math.PI / 180);
// Far islands would shrink the mainland to a corner, so they are left out; Okinawa moves into an inset.
// Shimane's ring near 37.2N 131.9E (Dokdo) is left out too.
const keep = {
  tokyo: (lng, lat) => lat > 35, kagoshima: (lng, lat) => lat > 30, shimane: (lng, lat) => !(lng > 131.5 && lat > 37),
  okinawa: (lng, lat) => lng > 127 && lng < 129 && lat > 26 && lat < 27.2,
};
const inset = [2.5, 17.9];
const project = (lng, lat, key) => {
  if (key === 'okinawa') { lng += inset[0]; lat += inset[1]; }
  // Whole units: neighbours share their border points, so rounding leaves no gaps.
  return [Math.round((lng - 128.4) * squeeze * scale), Math.round((45.7 - lat) * scale)];
};
const area = ring => Math.abs(ring.reduce((sum, [x, y], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * y, 0)) / 2;
const middle = ring => [0, 1].map(axis => ring.reduce((sum, point) => sum + point[axis], 0) / ring.length);

const paths = {};
let width = 0, height = 0;
for (const region of regions) {
  const { geometry } = japan.find(feature => feature.properties.name_ja === region.japanese);
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const rings = polygons.map(polygon => polygon[0])
    .filter(ring => keep[region.key]?.(...middle(ring)) ?? true)
    .map(ring => ring.map(([lng, lat]) => project(lng, lat, region.key))
      .filter((point, i, all) => !i || point[0] !== all[i - 1][0] || point[1] !== all[i - 1][1]));
  const largest = Math.max(...rings.map(area));
  paths[region.key] = rings.filter(ring => area(ring) >= Math.min(4, largest)).map(ring => {
    for (const [x, y] of ring) { width = Math.max(width, x); height = Math.max(height, y); }
    return 'M' + ring.map(point => point.join(' ')).join('L') + 'Z';
  }).join('');
}
await writeFile(new URL('../public/japan-map.js', import.meta.url),
  '// Built by scripts/build-japan.mjs from Natural Earth (public domain).\n' +
  'export const viewBox = ' + JSON.stringify('0 0 ' + (width + 2) + ' ' + (height + 2)) + ';\n' +
  'export const paths = ' + JSON.stringify(paths) + ';\n');
console.log(Object.keys(paths).length, width, height);
