import { entriesForRegion, regions } from './catalog.js';
import { distance } from './map.js';

// Google Maps accepts only 3 waypoints on phones, so each link holds 4 stops.
const stopsPerRoute = 4;

export function routeLinks(entries) {
  // Visit the closest remaining lid next, starting from the first one listed.
  const rest = [...entries];
  const ordered = rest.splice(0, 1);
  while (rest.length) {
    const from = ordered.at(-1).coords;
    const next = rest.reduce((best, entry, i) => distance(from, entry.coords) < distance(from, rest[best].coords) ? i : best, 0);
    ordered.push(...rest.splice(next, 1));
  }
  const links = [];
  for (let i = 0; i < ordered.length; i += stopsPerRoute) {
    const stops = ordered.slice(i, i + stopsPerRoute);
    const url = new URL('https://www.google.com/maps/dir/?api=1');
    url.searchParams.set('destination', stops.at(-1).coords.join(','));
    if (stops.length > 1) url.searchParams.set('waypoints', stops.slice(0, -1).map(entry => entry.coords.join(',')).join('|'));
    links.push({ url: url.href, stops });
  }
  return links;
}

// One badge per prefecture that has lids to visit. Planned lids do not count.
export const badges = collection => regions.map(region => {
  const lids = entriesForRegion(region.key).filter(entry => !entry.planned);
  const found = lids.filter(entry => collection.has(entry.id)).length;
  return { key: region.key, name: region.name, found, total: lids.length, done: found === lids.length };
}).filter(badge => badge.total > 0);

// Within 300m of the lid, with a fix good enough to mean something.
export function checkVisit(entry, { latitude, longitude, accuracy }) {
  if (accuracy > 200) return '위치가 정확하지 않아요. 하늘이 트인 곳에서 다시 눌러 주세요.';
  const metres = distance([latitude, longitude], entry.coords);
  return metres <= 300 ? '' : '맨홀에서 ' + (metres < 1000 ? Math.round(metres) + 'm' : Math.round(metres / 1000) + 'km') + ' 떨어져 있어요. 300m 안에서 인증할 수 있어요.';
}
