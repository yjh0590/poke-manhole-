import { entries, entriesForRegion, filterEntries, regions } from './catalog.js';

// Loaded from the CDN only when the map tab opens, so the dex keeps working offline.
const library = 'https://cdn.jsdelivr.net/npm/maplibre-gl@6.23.1/dist/maplibre-gl';
const koreanName = ['coalesce', ['get', 'name:ko'], ['get', 'name:latin'], ['get', 'name']];

async function koreanStyle() {
  const response = await fetch('https://tiles.openfreemap.org/styles/liberty');
  if (!response.ok) throw new Error('style ' + response.status);
  const style = await response.json();
  style.layers = style.layers.filter(layer => !layer.id.startsWith('poi'));
  for (const layer of style.layers) {
    // Road shields use "ref"; only replace labels that show a name.
    if (JSON.stringify(layer.layout?.['text-field'] ?? '').includes('name')) layer.layout['text-field'] = koreanName;
  }
  return style;
}

const lids = (collection, wish, shown = entries) => ({
  type: 'FeatureCollection',
  features: shown.map(({ id, city, coords: [lat, lng] }) => ({
    type: 'Feature',
    properties: { id, city, saved: collection.has(id), wish: wish.has(id) },
    geometry: { type: 'Point', coordinates: [lng, lat] },
  })),
});

// The first screen holds every area marker, Okinawa included.
const japan = maplibre => areas.reduce((bounds, area) => bounds.extend(area.center), new maplibre.LngLatBounds());

// Below this zoom the map shows areas; lid pins start here.
const areaZoom = 5.5;
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
// Hokkaido and Okinawa get their own marker; the rest follow the catalog groups.
const areaName = region => ({ hokkaido: '홋카이도', okinawa: '오키나와' })[region.key] ?? region.group.replace(/^홋카이도·|·오키나와$/g, '');
// Map.groupBy is missing on older iOS.
const members = new Map();
for (const region of regions) members.set(areaName(region), [...members.get(areaName(region)) ?? [], region]);
export const areas = [...members].map(([name, members]) => {
  const lids = members.flatMap(region => entriesForRegion(region.key));
  // The median keeps remote islands from pulling the marker out to sea.
  return { name, lids, center: [median(lids.map(entry => entry.coords[1])), median(lids.map(entry => entry.coords[0]))] };
});
// Screen offsets that keep neighbouring western markers apart on a phone.
const nudge = { 도호쿠: [34, 0], 간토: [34, 18], 주부: [0, -36], 간사이: [8, 36], 주고쿠: [-36, -30], 시코쿠: [-16, 46], 규슈: [-38, 4] };

// Haversine distance in metres between [lat, lng] pairs.
export function distance([lat1, lng1], [lat2, lng2]) {
  const rad = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * rad / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lng2 - lng1) * rad / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(a));
}

export const nearest = (items, from, limit = 20) =>
  items.map(entry => ({ entry, metres: distance(from, entry.coords) }))
    .sort((a, b) => a.metres - b.metres)
    .slice(0, limit);

const metresText = metres => metres < 1000 ? Math.round(metres / 10) * 10 + 'm' : (metres / 1000).toFixed(metres < 10000 ? 1 : 0) + 'km';

// Lid art as a round pin: a yellow ring once collected, grey art until then.
async function pin(entry, saved, wished) {
  const image = new Image();
  image.src = '.' + entry.art;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = saved ? '#ffd23f' : wished ? '#2f6fd0' : '#20262b';
  ctx.arc(48, 48, 48, 0, Math.PI * 2);
  ctx.fill();
  const inset = saved || wished ? 10 : 5;
  ctx.drawImage(image, inset, inset, 96 - inset * 2, 96 - inset * 2);
  const data = ctx.getImageData(0, 0, 96, 96);
  // Greyed by hand: older iOS Safari has no canvas filters.
  if (!saved) {
    for (let i = 0; i < data.data.length; i += 4) {
      const [r, g, b] = data.data.subarray(i, i + 3);
      data.data.fill(r * 0.3 + g * 0.59 + b * 0.11, i, i + 3);
    }
  }
  if (saved || !wished) return data;
  // The wish ring goes on after greying, or it loses its blue.
  ctx.putImageData(data, 0, 0);
  ctx.strokeStyle = '#2f6fd0';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(48, 48, 43, 0, Math.PI * 2);
  ctx.stroke();
  return ctx.getImageData(0, 0, 96, 96);
}

export async function createMap(container, collection, onSelect, panel, wish) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = library + '.css';
  document.head.append(css);
  const [maplibre, style] = await Promise.all([import(library + '.mjs'), koreanStyle()]);
  const map = new maplibre.Map({
    container, style, bounds: japan(maplibre), fitBoundsOptions: { padding: { top: 40, left: 36, right: 56, bottom: 96 } },
    dragRotate: false, pitchWithRotate: false,
    locale: {
      'NavigationControl.ZoomIn': '확대', 'NavigationControl.ZoomOut': '축소',
      'GeolocateControl.FindMyLocation': '내 위치 보기', 'GeolocateControl.LocationNotAvailable': '위치를 알 수 없어요',
    },
  });
  container.map = map; // lets the phone check find pins on screen
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibre.NavigationControl({ showCompass: false }));
  const locate = new maplibre.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true });
  map.addControl(locate);
  // Back to the whole country from wherever the map has wandered.
  const home = document.createElement('div');
  home.className = 'maplibregl-ctrl maplibregl-ctrl-group';
  home.innerHTML = '<button type="button" class="map-home" aria-label="전국 보기">전국</button>';
  home.firstChild.addEventListener('click', () => fitJapan());
  map.addControl({ onAdd: () => home, onRemove: () => home.remove() });
  map.setMissingStyleImageResolver(async id => {
    const [kind, number, saved, wished] = id.split('-');
    if (kind !== 'pin') return;
    const image = await pin(entries.find(entry => entry.id === Number(number)), saved === 'true', wished === 'true');
    if (!map.hasImage(id)) map.addImage(id, image, { pixelRatio: 2 });
  });
  await new Promise(resolve => map.once('load', resolve));

  const font = ['Noto Sans Bold'];
  const single = ['!', ['has', 'point_count']];
  map.addSource('lids', { type: 'geojson', data: lids(collection, wish), cluster: true, clusterRadius: 40, clusterMaxZoom: 15 });
  map.addLayer({ id: 'clusters', type: 'circle', source: 'lids', filter: ['has', 'point_count'], minzoom: areaZoom,
    paint: { 'circle-color': '#c42f3c', 'circle-radius': 20, 'circle-stroke-width': 3, 'circle-stroke-color': '#fff' } });
  map.addLayer({ id: 'cluster-count', type: 'symbol', source: 'lids', filter: ['has', 'point_count'], minzoom: areaZoom,
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': font, 'text-size': 14, 'text-allow-overlap': true },
    paint: { 'text-color': '#fff' } });
  map.addLayer({ id: 'lids', type: 'symbol', source: 'lids', filter: single, minzoom: areaZoom,
    layout: { 'icon-image': ['concat', 'pin-', ['get', 'id'], '-', ['get', 'saved'], '-', ['get', 'wish']], 'icon-allow-overlap': true,
      'text-field': ['get', 'city'], 'text-font': font, 'text-size': 13, 'text-offset': [0, 2], 'text-anchor': 'top', 'text-optional': true },
    paint: { 'text-color': '#20262b', 'text-halo-color': '#fff', 'text-halo-width': 2 } });

  const [button, note, list] = panel.children;
  const openArea = area => { aroundMe = false; map.easeTo({ center: area.center, zoom: 7 }); };
  const progress = area => area.lids.filter(entry => collection.has(entry.id)).length + '/' + area.lids.length;
  const markers = areas.map(area => {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'area';
    element.addEventListener('click', () => openArea(area));
    new maplibre.Marker({ element, offset: nudge[area.name] ?? [0, 0] }).setLngLat(area.center).addTo(map);
    return { area, element };
  });
  const showMarkers = () => {
    for (const { area, element } of markers) {
      element.hidden = Boolean(found) || map.getZoom() >= areaZoom;
      element.innerHTML = '<strong>' + area.name + '</strong>' + progress(area);
    }
  };
  let shown;
  let here;
  // true after the button: nearest lids nationwide, until the user moves the map.
  let aroundMe = false;
  // Lids matching the search box; null while it is empty.
  let found = null;
  const search = document.querySelector('#map-search');
  function renderList() {
    showMarkers();
    // Rebuilding rows on every GPS tick would swallow taps, so skip when nothing changed.
    const changed = key => key !== shown && (shown = key, true);
    if (map.getZoom() < areaZoom && !aroundMe && !found) {
      note.textContent = '지역을 누르면 맨홀이 보여요.';
      if (!changed('areas ' + areas.map(progress))) return;
      list.replaceChildren(...areas.map(area => {
        const row = document.createElement('li');
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'area-row';
        open.innerHTML = '<strong>' + area.name + '</strong><small>' + progress(area) + '</small>';
        open.addEventListener('click', () => openArea(area));
        row.append(open);
        return row;
      }));
      return;
    }
    const bounds = map.getBounds();
    const visible = entries.filter(({ coords: [lat, lng] }) => bounds.contains([lng, lat]));
    const center = map.getCenter();
    const inView = here && bounds.contains([here[1], here[0]]);
    // A search lists every match, nearest first, wherever the map is.
    const rows = found ? nearest(found, here ?? [center.lat, center.lng], 50)
      : aroundMe ? nearest(entries, here) : nearest(visible, inView ? here : [center.lat, center.lng]);
    const fromMe = found ? Boolean(here) : aroundMe || inView;
    note.textContent = found ? (found.length ? '검색 결과 ' + found.length + '곳' + (found.length > rows.length ? ' 중 ' + rows.length + '곳' : '') : '검색 결과가 없어요.')
      : aroundMe ? '내 위치에서 가까운 ' + rows.length + '곳'
      : rows.length ? '지도에 보이는 ' + visible.length + '곳 중 ' + (fromMe ? '내 위치' : '지도 가운데') + '에서 가까운 ' + rows.length + '곳'
      : '이 화면에는 맨홀이 없어요. 지도를 넓혀 보세요.';
    if (!changed(rows.map(({ entry, metres }) => [entry.id, fromMe ? metresText(metres) : '', collection.has(entry.id), wish.has(entry.id)]).join(';'))) return;
    list.replaceChildren(...rows.map(({ entry, metres }) => {
      const row = document.createElement('li');
      const open = document.createElement('button');
      open.type = 'button';
      open.innerHTML = '<img alt="" width="48" height="48" loading="lazy"><span><strong></strong><small></small></span>';
      open.querySelector('img').src = '.' + entry.art;
      open.querySelector('img').classList.toggle('saved', collection.has(entry.id));
      open.querySelector('strong').textContent = entry.place;
      open.querySelector('small').textContent = (fromMe ? metresText(metres) + ', ' : '') + entry.city + (collection.has(entry.id) ? ', 수집 완료' : '') + (wish.has(entry.id) ? ', 가고 싶은 곳' : '');
      open.addEventListener('click', () => onSelect(entry.id));
      const route = document.createElement('a');
      route.className = 'button';
      route.textContent = '길찾기';
      route.href = 'https://www.google.com/maps/dir/?api=1&destination=' + entry.coords.join(',');
      route.target = '_blank';
      route.rel = 'noopener';
      row.append(open, route);
      return row;
    }));
  }
  const fitJapan = () => map.fitBounds(japan(maplibre), { padding: { top: 40, left: 36, right: 56, bottom: 96 } });
  // A search shows its pins at every zoom; otherwise areas stand in for them when zoomed out.
  const showPins = () => {
    map.getSource('lids').setData(lids(collection, wish, found ?? entries));
    for (const id of ['clusters', 'cluster-count', 'lids']) map.setLayerZoomRange(id, found ? 0 : areaZoom, 24);
  };
  function runSearch() {
    const query = search.value.trim();
    found = query ? filterEntries(entries, query, 'all', collection) : null;
    aroundMe = false;
    showPins();
    if (found?.length) {
      const bounds = found.reduce((box, { coords: [lat, lng] }) => box.extend([lng, lat]), new maplibre.LngLatBounds());
      map.fitBounds(bounds, { padding: 60, maxZoom: 13 });
    }
    renderList();
  }
  const clearSearch = () => { if (found) { search.value = ''; found = null; showPins(); } };
  search.addEventListener('input', runSearch);
  button.hidden = false;
  let asked = false;
  function denied() {
    asked = false;
    note.textContent = '위치를 알 수 없어요. 브라우저의 위치 권한을 확인해 주세요.';
  }
  button.addEventListener('click', () => {
    clearSearch();
    // trigger() toggles tracking off when it is already on, so only call it for the first fix.
    if (here) {
      aroundMe = true;
      map.easeTo({ center: [here[1], here[0]], zoom: 12 });
      renderList();
      return;
    }
    asked = true;
    note.textContent = '내 위치를 확인하는 중이에요.';
    // false when the browser has already refused location.
    if (!locate.trigger()) denied();
  });
  locate.on('geolocate', ({ coords }) => {
    here = [coords.latitude, coords.longitude];
    if (asked) aroundMe = true;
    asked = false;
    renderList();
  });
  home.addEventListener('click', () => { aroundMe = false; clearSearch(); renderList(); });
  for (const type of ['dragstart', 'zoomstart']) map.on(type, event => { if (event.originalEvent) aroundMe = false; });
  map.on('click', 'clusters', () => { aroundMe = false; });
  locate.on('error', denied);
  map.on('moveend', renderList);
  // Text typed while the map was still loading.
  if (search.value) runSearch(); else renderList();

  map.on('click', 'clusters', async event => {
    const [cluster] = event.features;
    const zoom = await map.getSource('lids').getClusterExpansionZoom(cluster.properties.cluster_id);
    map.easeTo({ center: cluster.geometry.coordinates, zoom });
  });
  map.on('click', 'lids', event => onSelect(event.features[0].properties.id));
  return { map, nearMe: () => button.click(), refresh: () => { showPins(); renderList(); } };
}
