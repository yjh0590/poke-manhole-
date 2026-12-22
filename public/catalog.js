import { nationalLocations } from './national-data.js';

const prefectures = [
  ['hokkaido', '홋카이도', '北海道'], ['aomori', '아오모리', '青森県'], ['iwate', '이와테', '岩手県'],
  ['miyagi', '미야기', '宮城県'], ['akita', '아키타', '秋田県'], ['yamagata', '야마가타', '山形県'], ['fukushima', '후쿠시마', '福島県'],
  ['ibaraki', '이바라키', '茨城県'], ['tochigi', '도치기', '栃木県'], ['gunma', '군마', '群馬県'],
  ['saitama', '사이타마', '埼玉県'], ['chiba', '지바', '千葉県'], ['tokyo', '도쿄', '東京都'], ['kanagawa', '가나가와', '神奈川県'],
  ['niigata', '니가타', '新潟県'], ['toyama', '도야마', '富山県'], ['ishikawa', '이시카와', '石川県'],
  ['fukui', '후쿠이', '福井県'], ['yamanashi', '야마나시', '山梨県'], ['nagano', '나가노', '長野県'], ['gifu', '기후', '岐阜県'],
  ['shizuoka', '시즈오카', '静岡県'], ['aichi', '아이치', '愛知県'], ['mie', '미에', '三重県'],
  ['shiga', '시가', '滋賀県'], ['kyoto', '교토', '京都府'], ['osaka', '오사카', '大阪府'], ['hyogo', '효고', '兵庫県'],
  ['nara', '나라', '奈良県'], ['wakayama', '와카야마', '和歌山県'],
  ['tottori', '돗토리', '鳥取県'], ['shimane', '시마네', '島根県'], ['okayama', '오카야마', '岡山県'],
  ['hiroshima', '히로시마', '広島県'], ['yamaguchi', '야마구치', '山口県'],
  ['tokushima', '도쿠시마', '徳島県'], ['kagawa', '가가와', '香川県'], ['ehime', '에히메', '愛媛県'], ['kochi', '고치', '高知県'],
  ['fukuoka', '후쿠오카', '福岡県'], ['saga', '사가', '佐賀県'], ['nagasaki', '나가사키', '長崎県'],
  ['kumamoto', '구마모토', '熊本県'], ['oita', '오이타', '大分県'], ['miyazaki', '미야자키', '宮崎県'],
  ['kagoshima', '가고시마', '鹿児島県'], ['okinawa', '오키나와', '沖縄県'],
];

const regionGroups = [
  [7, '홋카이도·도호쿠'], [14, '간토'], [23, '주부'], [30, '간사이'],
  [35, '주고쿠'], [39, '시코쿠'], [47, '규슈·오키나와'],
];

export const regions = prefectures.map(([key, name, japanese], index) => ({
  key, name, japanese, group: regionGroups.find(([last]) => index < last)[1],
}));
export const regionByKey = new Map(regions.map(region => [region.key, region]));

// Keep display numbers already issued by the Hokkaido catalog. Photo records use official IDs.
const hokkaidoOrder = [
  438, 188, 187, 214, 216, 215, 324, 142, 217, 190,
  67, 303, 445, 444, 443, 442, 441, 440, 439, 307,
  306, 305, 304, 302, 278, 221, 220, 219, 218, 193,
  192, 191, 189, 143, 141, 140, 73, 72, 71, 70,
  69, 68, 66, 65, 64, 63, 62, 61, 60, 59,
];
const hokkaidoRanks = new Map(hokkaidoOrder.map((id, index) => [id, index]));
const visitSources = {
  2: 'https://ibusuki.or.jp/news/2026/07/17/29983.html',
  167: 'https://service.kijo.jp/~yurara/',
  461: 'https://www.town.ono.fukushima.jp/soshiki/2/assets/%E5%BA%83%E5%A0%B1%E3%81%8A%E3%81%AE%E3%81%84%E3%82%8D5%E6%9C%88%E5%8F%B7P%EF%BC%91%EF%BD%9E%EF%BC%95.pdf#page=2',
};

export const entries = nationalLocations.map(
  ([id, region, city, japanese, english, place, addressKo, addressJa, pokemon, pokemonJa, coords, visitNote, planned]) => {
    const rank = hokkaidoRanks.get(id);
    const number = rank === undefined
      ? 'JP-' + String(id).padStart(3, '0')
      : 'HK-' + String(rank + 1).padStart(3, '0');
    return {
      id, region, city, japanese, english, place, addressKo, addressJa, pokemon, pokemonJa, visitNote, planned, number,
      coords,
      visitSource: visitSources[id],
      art: '/lid-' + id + (region === 'hokkaido' ? '.png' : '.webp'),
      official: 'https://local.pokemon.jp/manhole/desc/' + id + '/?is_modal=1',
      map: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(coords.join(',')),
    };
  },
).sort((a, b) => (hokkaidoRanks.get(a.id) ?? hokkaidoOrder.length) - (hokkaidoRanks.get(b.id) ?? hokkaidoOrder.length));

const entriesByRegion = new Map(regions.map(region => [region.key, []]));
for (const entry of entries) entriesByRegion.get(entry.region).push(entry);

export function entriesForRegion(key) {
  return key === 'all' ? entries : entriesByRegion.get(key) ?? [];
}

export function filterEntries(entries, query, filter, collection) {
  const normalize = value => value.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
  const term = normalize(query).replace(/로콘/gu, '식스테일').replace(/죠잔케이/gu, '조잔케이');
  return entries.filter(entry => {
    const saved = collection.has(entry.id);
    if ((filter === 'saved' && !saved) || (filter === 'missing' && saved)) return false;
    const region = regionByKey.get(entry.region);
    return [entry.city, entry.japanese, entry.english, entry.place, entry.addressKo, entry.addressJa, entry.pokemon,
      entry.pokemonJa, entry.number,
      region.name, region.japanese, region.key]
      .some(value => normalize(value).includes(term));
  });
}
