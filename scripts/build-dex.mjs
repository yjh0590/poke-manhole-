// Builds public/dex-data.js and public/dex-<id>.png from PokeAPI. Run: node scripts/build-dex.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { entries } from '../public/catalog.js';

const api = 'https://raw.githubusercontent.com/PokeAPI/';
async function download(path) {
  const response = await fetch(api + path);
  if (!response.ok) throw new Error(response.status + ' ' + path);
  return Buffer.from(await response.arrayBuffer());
}
// RFC 4180: flavor text has quoted commas and newlines.
async function csv(name) {
  const text = (await download('pokeapi/master/data/v2/csv/' + name + '.csv')).toString();
  const rows = [[]];
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^,"\r\n]*))(,|\r?\n|$)/g)) {
    rows.at(-1).push(quoted?.replaceAll('""', '"') ?? plain);
    if (end && end !== ',') rows.push([]);
  }
  const [head, ...body] = rows;
  return body.filter(row => row.length === head.length).map(row => Object.fromEntries(head.map((key, i) => [key, row[i]])));
}

const [pokemon, names, flavors, types, typeNames, species_, abilities, abilityNames, stats, efficacy] = await Promise.all(
  ['pokemon', 'pokemon_species_names', 'pokemon_species_flavor_text', 'pokemon_types', 'type_names',
    'pokemon_species', 'pokemon_abilities', 'ability_names', 'pokemon_stats', 'type_efficacy'].map(csv));
const korean = row => row.local_language_id === '3' || row.language_id === '3';
const speciesByName = new Map(names.filter(korean).map(row => [row.name, row.pokemon_species_id]));
const typeName = new Map(typeNames.filter(korean).map(row => [row.type_id, row.name]));
const flavor = new Map(flavors.filter(korean)
  .sort((a, b) => a.version_id - b.version_id)
  .map(row => [row.species_id, row.flavor_text.replace(/\s+/g, ' ').trim()]));
const genus = new Map(names.filter(korean).map(row => [row.pokemon_species_id, row.genus]));
const speciesName = new Map(names.filter(korean).map(row => [row.pokemon_species_id, row.name]));
const abilityName = new Map(abilityNames.filter(korean).map(row => [row.ability_id, row.name]));
const speciesById = new Map(species_.map(row => [row.id, row]));
// Species that only evolve from a regional form, and that form's Korean prefix. The CSVs do not say this reliably.
const fromRegional = { 862: '가라르', 863: '가라르', 864: '가라르', 865: '가라르', 866: '가라르', 867: '가라르',
  902: '히스이', 903: '히스이', 904: '히스이', 980: '팔데아' };
// Evolution family as stages: [[base], [second...], [third...]].
function evolution(id) {
  const chain = speciesById.get(id).evolution_chain_id;
  let family = species_.filter(row => row.evolution_chain_id === chain && (!fromRegional[row.id] || row.id === id));
  const region = fromRegional[id];
  if (region) {
    // Show only its own line, naming the regional parent.
    const line = [speciesById.get(id)];
    while (line.at(-1).evolves_from_species_id) line.push(speciesById.get(line.at(-1).evolves_from_species_id));
    family = line;
  }
  const stages = [];
  for (const row of family.sort((a, b) => a.id - b.id)) {
    let depth = 0;
    for (let at = row; at.evolves_from_species_id; at = speciesById.get(at.evolves_from_species_id)) depth++;
    const parentOfRegional = region && row.id === speciesById.get(id).evolves_from_species_id;
    (stages[depth] ??= []).push((parentOfRegional ? region + ' ' : '') + speciesName.get(row.id));
  }
  return stages;
}
// [type name, multiplier] for every attacking type that does more than normal damage.
const weaknesses = own => typeNames.filter(korean).map(({ type_id, name }) => [name, own.reduce((total, target) =>
  total * (efficacy.find(row => row.damage_type_id === type_id && row.target_type_id === target)?.damage_factor ?? 100) / 100, 1)])
  .filter(([, factor]) => factor > 1).sort((a, b) => b[1] - a[1]);
const regional = { 알로라: 'alola', 가라르: 'galar', 히스이: 'hisui' };

const dex = {};
const missing = [];
for (const name of new Set(entries.flatMap(entry => entry.pokemon.split(' · ')))) {
  const [prefix, ...rest] = name.split(' ');
  const region = regional[prefix];
  const species = speciesByName.get(region ? rest.join(' ') : name);
  const found = pokemon.find(row => row.species_id === species && (region
    ? row.identifier.includes('-' + region) : row.is_default === '1'));
  if (!found) { missing.push(name); continue; }
  dex[name] = {
    id: Number(found.id),
    no: Number(species),
    types: types.filter(row => row.pokemon_id === found.id).sort((a, b) => a.slot - b.slot).map(row => typeName.get(row.type_id)),
    weak: weaknesses(types.filter(row => row.pokemon_id === found.id).map(row => row.type_id)),
    genus: genus.get(species),
    abilities: abilities.filter(row => row.pokemon_id === found.id).sort((a, b) => a.slot - b.slot)
      .map(row => abilityName.get(row.ability_id) + (row.is_hidden === '1' ? ' (숨겨진 특성)' : '')),
    // HP, attack, defense, special attack, special defense, speed.
    stats: stats.filter(row => row.pokemon_id === found.id).sort((a, b) => a.stat_id - b.stat_id).map(row => Number(row.base_stat)),
    // Regional forms evolve differently from the base chain, so they get none.
    evolution: region ? [] : evolution(species),
    height: found.height / 10,
    weight: found.weight / 10,
    // Flavor text is keyed by species and describes the base form, so regional forms get none.
    text: region ? '' : flavor.get(species) ?? '',
  };
}
if (missing.length) throw new Error('Unmatched names: ' + missing.join(', '));

// 479 is Rotom, the app's own mascot.
const ids = [...new Set([479, ...Object.values(dex).map(item => item.id)])];
for (let i = 0; i < ids.length; i += 20) {
  await Promise.all(ids.slice(i, i + 20).map(async id =>
    writeFile(new URL('../public/dex-' + id + '.png', import.meta.url), await download('sprites/master/sprites/pokemon/' + id + '.png'))));
}
await writeFile(new URL('../public/dex-data.js', import.meta.url),
  '// Generated by scripts/build-dex.mjs from PokeAPI. Do not edit by hand.\nexport const dex = ' + JSON.stringify(dex) + ';\n');
const without = Object.entries(dex).filter(([, item]) => !item.text).map(([name]) => name);
console.log(Object.keys(dex).length, 'names,', ids.length, 'sprites,', without.length, 'without Korean text:', without.join(', '));
