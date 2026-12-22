import { entries } from './catalog.js';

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

const lids = collection => ({
  type: 'FeatureCollection',
  features: entries.map(({ id, city, coords: [lat, lng] }) => ({
    type: 'Feature',
    properties: { id, city, saved: collection.has(id) },
    geometry: { type: 'Point', coordinates: [lng, lat] },
  })),
});

// Every lid on the first screen, Okinawa included.
const japan = maplibre => entries.reduce((bounds, { coords: [lat, lng] }) => bounds.extend([lng, lat]), new maplibre.LngLatBounds());

export async function createMap(container, collection, onSelect) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = library + '.css';
  document.head.append(css);
  const [maplibre, style] = await Promise.all([import(library + '.mjs'), koreanStyle()]);
  const map = new maplibre.Map({
    container, style, bounds: japan(maplibre), fitBoundsOptions: { padding: 28 },
    dragRotate: false, pitchWithRotate: false,
    locale: {
      'NavigationControl.ZoomIn': '확대', 'NavigationControl.ZoomOut': '축소',
      'GeolocateControl.FindMyLocation': '내 위치 보기', 'GeolocateControl.LocationNotAvailable': '위치를 알 수 없어요',
    },
  });
  container.map = map; // lets the phone check find pins on screen
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibre.NavigationControl({ showCompass: false }));
  map.addControl(new maplibre.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }));
  await new Promise(resolve => map.once('load', resolve));

  const font = ['Noto Sans Bold'];
  const single = ['!', ['has', 'point_count']];
  map.addSource('lids', { type: 'geojson', data: lids(collection), cluster: true, clusterRadius: 44, clusterMaxZoom: 15 });
  map.addLayer({ id: 'clusters', type: 'circle', source: 'lids', filter: ['has', 'point_count'],
    paint: { 'circle-color': '#c42f3c', 'circle-radius': 20, 'circle-stroke-width': 3, 'circle-stroke-color': '#fff' } });
  map.addLayer({ id: 'cluster-count', type: 'symbol', source: 'lids', filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': font, 'text-size': 14, 'text-allow-overlap': true },
    paint: { 'text-color': '#fff' } });
  map.addLayer({ id: 'lids', type: 'circle', source: 'lids', filter: single,
    paint: { 'circle-color': ['case', ['get', 'saved'], '#ffd23f', '#48535a'], 'circle-radius': 14, 'circle-stroke-width': 3, 'circle-stroke-color': '#20262b' } });
  map.addLayer({ id: 'lid-names', type: 'symbol', source: 'lids', filter: single,
    layout: { 'text-field': ['get', 'city'], 'text-font': font, 'text-size': 13, 'text-offset': [0, 1.3], 'text-anchor': 'top' },
    paint: { 'text-color': '#20262b', 'text-halo-color': '#fff', 'text-halo-width': 2 } });

  map.on('click', 'clusters', async event => {
    const [cluster] = event.features;
    const zoom = await map.getSource('lids').getClusterExpansionZoom(cluster.properties.cluster_id);
    map.easeTo({ center: cluster.geometry.coordinates, zoom });
  });
  map.on('click', 'lids', event => onSelect(event.features[0].properties.id));
  return { map, refresh: () => map.getSource('lids').setData(lids(collection)) };
}
