import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { entries, regions, entriesForRegion, filterEntries } from '../public/catalog.js';
import { areas, nearest } from '../public/map.js';
import { pack, unpack } from '../public/backup.js';
import { badges, checkVisit, routeLinks } from '../public/trip.js';
import { dex } from '../public/dex-data.js';

test('all 50 Hokkaido entries have distinct official IDs and locations', () => {
  const entries = entriesForRegion('hokkaido');
  assert.equal(entries.length, 50);
  assert.equal(new Set(entries.map(entry => entry.id)).size, 50);
  assert.equal(new Set(entries.map(entry => entry.city)).size, 50);
  assert.ok(entries.every(entry => entry.place && entry.pokemon));
});

test('all 47 prefectures can be opened and every official lid belongs to one', () => {
  assert.equal(regions.length, 47);
  assert.equal(entries.length, 496);
  assert.equal(new Set(entries.map(entry => entry.id)).size, entries.length);
  assert.equal(new Set(entries.map(entry => entry.number)).size, entries.length);
  assert.equal(regions.reduce((count, region) => count + entriesForRegion(region.key).length, 0), entries.length);
  assert.equal(entriesForRegion('hiroshima').length, 0);
  assert.ok(entriesForRegion('tokyo').some(entry => entry.pokemon.includes('이상해씨')));
});

test('search matches Korean, Japanese, English, and catalog numbers', () => {
  for (const query of ['삿포로', '札幌', ' SAPPORO ', 'HK-001', '조잔케이']) {
    assert.deepEqual(filterEntries(entries, query, 'all', new Map()).map(entry => entry.id), [438]);
  }
  assert.ok(filterEntries(entries, '알로라 식스테일', 'all', new Map()).length > 20);
  assert.equal(filterEntries(entries, '알로라로콘', 'all', new Map()).length, filterEntries(entries, '알로라식스테일', 'all', new Map()).length);
});

test('every lid has a Korean name and venue, the Japanese address and an official-coordinate map link', () => {
  for (const entry of entries) {
    assert.match(entry.city, /^[가-힣 ]+$/u, entry.number);
    assert.match(entry.place, /[가-힣]/u, entry.number);
    assert.match(entry.pokemon, /[가-힣]/u, entry.number);
    assert.match(entry.addressKo, /^[가-힣0-9 .·()\-]+$/u, entry.number);
    assert.match(entry.addressJa, /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u, entry.number);
    const [lat, lng] = new URL(entry.map).searchParams.get('query').split(',').map(Number);
    assert.ok(lat > 20 && lat < 47 && lng > 120 && lng < 152, entry.number);
  }
});

test('corrected names, relocations, admission rules and the planned lid survive the data import', () => {
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  assert.equal(byId.get(188).pokemon, '알로라 식스테일');
  assert.match(byId.get(2).place, /긴쇼 옆 보도/u);
  assert.match(byId.get(2).visitNote, /2026년 7월 17일/u);
  assert.match(byId.get(184).visitNote, /12월 15일부터 29일까지/u);
  assert.match(byId.get(382).visitNote, /유료 입장권/u);
  assert.match(byId.get(461).visitNote, /설치를 확인/u);
  assert.equal(byId.get(489).planned, true);
});
test('collection filters apply after matching the search', () => {
  const collection = new Map([[438, {}]]);
  assert.equal(filterEntries(entries, '', 'saved', collection).length, 1);
  assert.equal(filterEntries(entries, '', 'missing', collection).length, entries.length - 1);
  assert.equal(filterEntries(entries, '오타루', 'saved', collection).length, 0);
  assert.equal(filterEntries(entriesForRegion('tokyo'), '', 'saved', collection).length, 0);
});

test('every map entry has its own bundled Poké Lid image', async () => {
  assert.equal(new Set(entries.map(entry => entry.art)).size, entries.length);
  for (const { id, art, region } of entries) {
    assert.equal(art, '/lid-' + id + (region === 'hokkaido' ? '.png' : '.webp'));
    const image = await readFile(new URL('../public' + art, import.meta.url));
    if (region === 'hokkaido') assert.equal(image.subarray(1, 4).toString(), 'PNG');
    else assert.equal(image.subarray(8, 12).toString(), 'WEBP');
  }
});

test('every Pokémon on every lid has game dex data and a bundled sprite', async () => {
  for (const name of new Set(entries.flatMap(entry => entry.pokemon.split(' · ')))) {
    assert.ok(dex[name]?.types.every(Boolean), name);
    const dots = await readFile(new URL('../public/dex-' + dex[name].id + '.png', import.meta.url));
    assert.equal(dots.subarray(1, 4).toString(), 'PNG', name);
    const render = await readFile(new URL('../public/dex-' + dex[name].id + '.webp', import.meta.url));
    assert.equal(render.subarray(8, 12).toString(), 'WEBP', name);
  }
  assert.deepEqual(dex['알로라 식스테일'].types, ['얼음']);
});

test('nearby lids are ordered by real distance', () => {
  const [first, second] = nearest(entries, [43.197, 140.994], 2);
  assert.equal(first.entry.id, 188); // Otaru station
  assert.ok(first.metres < 1000 && second.metres > first.metres);
});

test('dex pages carry weaknesses, stats and evolution', () => {
  assert.deepEqual(dex['라프라스'].weak.map(([type]) => type).sort(), ['격투', '바위', '전기', '풀'].sort());
  assert.ok(Object.values(dex).every(item => item.stats.length === 6 && item.genus && item.abilities.every(Boolean)));
  assert.deepEqual(dex['식스테일'].evolution, [['식스테일'], ['나인테일']]);
});

test('regional-only evolutions stay off the base form and map areas cover every lid', () => {
  assert.ok(!dex['나옹'].evolution.flat().includes('나이킹'));
  assert.deepEqual(dex['창파나이트'].evolution, [['가라르 파오리'], ['창파나이트']]);
  assert.deepEqual(areas.map(area => area.name), ['홋카이도', '도호쿠', '간토', '주부', '간사이', '주고쿠', '시코쿠', '규슈', '오키나와']);
  assert.equal(areas.reduce((sum, area) => sum + area.lids.length, 0), entries.length);
});

test('a backup round-trips and a damaged one is refused', async () => {
  const blob = new Blob([new Uint8Array([0xff, 0xd8, 1, 2, 3])]);
  const file = pack([{ id: 188, memo: '메모', savedAt: 5, visitedAt: 4, blob }, { id: 1, memo: '', savedAt: 6, blob }], [2]);
  const { photos, wish } = await unpack(file);
  assert.deepEqual(wish, [2]);
  assert.deepEqual(photos.map(({ blob: _, ...rest }) => rest), [{ id: 188, memo: '메모', savedAt: 5, visitedAt: 4 }, { id: 1, memo: '', savedAt: 6 }]);
  assert.deepEqual(new Uint8Array(await photos[1].blob.arrayBuffer()), new Uint8Array(await blob.arrayBuffer()));
  for (const damaged of [file.slice(0, file.size - 1), new Blob(['hello, world']), new Blob([file, 'x'])]) await assert.rejects(unpack(damaged));
});

test('badges skip empty prefectures and planned lids; routes and visits respect their limits', () => {
  const visitable = new Map(entries.filter(entry => !entry.planned).map(entry => [entry.id, {}]));
  assert.ok(badges(visitable).every(badge => badge.done && badge.total > 0));
  assert.equal(badges(new Map()).filter(badge => badge.done).length, 0);
  assert.ok(!badges(new Map()).some(badge => badge.key === 'hiroshima'));
  const routes = routeLinks(entries.slice(0, 9));
  assert.deepEqual(routes.map(route => route.stops.length), [4, 4, 1]);
  assert.equal(new URL(routes[0].url).searchParams.get('waypoints').split('|').length, 3);
  const lid = entries.find(entry => entry.id === 188);
  const [latitude, longitude] = lid.coords;
  assert.equal(checkVisit(lid, { latitude, longitude, accuracy: 20 }), '');
  assert.match(checkVisit(lid, { latitude: latitude + 0.01, longitude, accuracy: 20 }), /떨어져/);
  assert.match(checkVisit(lid, { latitude, longitude, accuracy: 900 }), /정확하지/);
});

test('the coloured map has an outline for every prefecture', async () => {
  const { paths } = await import('../public/japan-map.js');
  const { regions } = await import('../public/catalog.js');
  assert.deepEqual(Object.keys(paths), regions.map(region => region.key));
  assert.ok(Object.values(paths).every(d => d.startsWith('M') && d.endsWith('Z')));
});
