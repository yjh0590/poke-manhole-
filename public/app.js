import { entries, entriesForRegion, filterEntries, regionByKey, regions } from './catalog.js';
import { dex } from './dex-data.js';
import { preparePhoto, readPhotos, writePhoto } from './storage.js';
import { pack, shareOrSave, unpack } from './backup.js';
import { makeCard } from './card.js';
import { paths, viewBox } from './japan-map.js';
import { badges, checkVisit, routeLinks } from './trip.js';

const $ = selector => document.querySelector(selector);
const icon = name => '<svg aria-hidden="true"><use href="#i-' + name + '"/></svg>';
const lidImage = entry => '.' + entry.art;
// ' · ' is only the data separator; people see commas.
const pokemonList = entry => entry.pokemon.replaceAll(' · ', ', ');
const escapeHtml = value => value.replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const pageSize = 50;
const collection = new Map();
const photoUrls = new Map();
const byId = new Map(entries.map(entry => [entry.id, entry]));
const preview = $('#preview');
const dialog = $('#entry-dialog');
const dialogContent = $('#dialog-content');
const search = $('#search');
const regionSelect = $('#region-select');
const moreCards = $('#more-cards');
const groupedRegions = new Map();
for (const region of regions) {
  if (!groupedRegions.has(region.group)) groupedRegions.set(region.group, []);
  groupedRegions.get(region.group).push(region);
}
const regionOptions = [...groupedRegions].map(([group, groupRegions]) =>
  '<optgroup label="' + group + '">' + groupRegions.map(region =>
    '<option value="' + region.key + '">' + region.name + ' (' + entriesForRegion(region.key).length + '개)</option>',
  ).join('') + '</optgroup>',
).join('');
let view = 'catalog';
let filter = 'all';
let catalogRegion = 'all';
let visibleLimit = pageSize;
let noticeTimer;
let previewUrl;
let opener;
let saving = false;
let lidMap;
let shownList = entries; // the list the previous and next buttons walk
// Each view change is a history step, so back and forward work in the app and on the phone.
let at = 0;
let last = 0;
history.replaceState({ at, view }, '');
const wishKey = 'poke-route:wish';
const wish = new Set();
try {
  for (const id of JSON.parse(localStorage.getItem(wishKey) ?? '[]')) if (byId.has(id)) wish.add(id);
} catch { /* A broken or blocked store just means an empty list. */ }

function storeWish() {
  try {
    localStorage.setItem(wishKey, JSON.stringify([...wish]));
  } catch {
    notify('가고 싶은 곳을 저장할 수 없어요. 브라우저 설정을 확인해 주세요.');
  }
}

const day = time => new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium' }).format(time);
const wishLabel = id => icon('star') + (wish.has(id) ? ' 가고 싶은 곳에 담김' : ' 가고 싶은 곳에 담기');

// The prefecture picked on the coloured map.
let picked = '';
const colourMap = $('#colour-map svg');
colourMap.setAttribute('viewBox', viewBox);
// An SVG with only a viewBox collapses inside a grid, so it gets its shape here.
colourMap.style.aspectRatio = viewBox.split(' ').slice(2).join(' / ');
// Okinawa sits in a box, away from its real place.
colourMap.innerHTML = '<path class="inset" d="M2 2H118V92H2Z"/>' + Object.entries(paths)
  .map(([key, d]) => '<path data-key="' + key + '" role="button" tabindex="0" d="' + d + '"/>').join('');

function renderColourMap(all) {
  const byKey = new Map(all.map(badge => [badge.key, badge]));
  const text = key => {
    const badge = byKey.get(key);
    return regionByKey.get(key).name + (badge ? ' ' + badge.found + '/' + badge.total + (badge.done ? ', 완주' : '') : ', 맨홀 없음');
  };
  for (const path of colourMap.querySelectorAll('[data-key]')) {
    const badge = byKey.get(path.dataset.key);
    path.dataset.level = !badge ? 'none' : badge.done ? 'done' : !badge.found ? 'empty' : badge.found * 2 >= badge.total ? 'half' : 'started';
    path.setAttribute('aria-label', text(path.dataset.key));
    path.classList.toggle('picked', path.dataset.key === picked);
  }
  $('#colour-title').textContent = '색칠 지도 ' + all.filter(badge => badge.found).length + '/' + all.length + '현';
  $('#colour-pick').textContent = picked ? text(picked) : '현을 누르면 모은 수가 보여요.';
  $('#colour-open').hidden = !byKey.has(picked);
}

function pick(event) {
  const key = event.target.dataset.key;
  if (!key || (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  picked = key;
  renderColourMap(badges(collection));
}
colourMap.addEventListener('click', pick);
colourMap.addEventListener('keydown', pick);
$('#colour-open').addEventListener('click', () => {
  catalogRegion = picked;
  filter = 'all';
  visibleLimit = pageSize;
  for (const tab of $('.filter-group').children) tab.setAttribute('aria-pressed', String(tab.dataset.filter === 'all'));
  go('catalog');
  regionSelect.value = picked;
  updateScope();
  window.scrollTo({ top: 0 });
});

function renderBadges() {
  const all = badges(collection);
  renderColourMap(all);
  const done = all.filter(badge => badge.done).length;
  all.sort((a, b) => Number(b.done) - Number(a.done) || b.found / b.total - a.found / a.total);
  $('#badges summary').textContent = '지역 완주 배지 ' + done + '/' + all.length;
  $('#badges ul').innerHTML = all.map(badge => '<li class="' + (badge.done ? 'done' : badge.found ? 'started' : '') + '">' +
    (badge.done ? icon('star') : '') + '<strong>' + badge.name + '</strong>' + badge.found + '/' + badge.total + '</li>').join('');
}

function renderRoute(shown) {
  const box = $('#route');
  const left = shown.filter(entry => !collection.has(entry.id));
  box.hidden = !(view === 'catalog' && filter === 'wish' && left.length);
  if (box.hidden) return;
  box.innerHTML = '<p>아직 수집하지 않은 곳을 가까운 순서로 4곳씩 구글 지도 경로를 만들어요.</p>' + routeLinks(left).map(({ url, stops }, i) =>
    '<a class="button button-outline" href="' + url + '" target="_blank" rel="noopener">' + icon('pin') + ' 경로 ' + (i + 1) + ', ' + stops.length + '곳</a>').join('');
}

async function restore(file) {
  const status = $('#backup-status');
  status.textContent = '백업을 확인하는 중이에요.';
  let added = 0, kept = 0, unknown = 0;
  saving = true;
  try {
    const backup = await unpack(file);
    for (const item of backup.photos) {
      if (!byId.has(item.id)) { unknown++; continue; }
      const current = collection.get(item.id);
      if (current && current.savedAt >= item.savedAt) { kept++; continue; }
      // Copy the bytes so the stored photo does not depend on the picked file.
      const record = { ...item, visitedAt: item.visitedAt ?? current?.visitedAt, blob: new Blob([await item.blob.arrayBuffer()], { type: 'image/jpeg' }) };
      await writePhoto(record);
      setRecord(record);
      added++;
      status.textContent = added + '장 불러왔어요.';
    }
    for (const id of backup.wish) if (byId.has(id)) wish.add(id);
    storeWish();
    status.textContent = '사진 ' + added + '장을 불러왔어요.' + (kept ? ' 더 새 사진이 있는 ' + kept + '장은 그대로 뒀어요.' : '') +
      (unknown ? ' 알 수 없는 ' + unknown + '장은 건너뛰었어요.' : '');
    navigator.storage?.persist?.();
  } catch (error) {
    status.textContent = error.message?.startsWith('백업') ? error.message
      : '불러오는 중에 멈췄어요. ' + added + '장까지 저장됐어요. 저장 공간을 확인해 주세요.';
  } finally {
    saving = false;
    updateProgress();
    renderCards();
    lidMap?.then(created => created?.refresh());
  }
}

function showCard(entry) {
  const record = collection.get(entry.id);
  showDialog('<div class="dialog-body">' + dialogHeading('도감 카드') + '<p id="card-status" role="status">카드를 만드는 중이에요.</p>' +
    '<img class="dialog-photo card-preview" alt="공유할 도감 카드" hidden><div class="dialog-actions"><button class="button button-primary" type="button" id="share-card" disabled>' +
    icon('download') + ' 공유하거나 저장하기</button></div></div>');
  const image = dialogContent.querySelector('.card-preview');
  const button = dialogContent.querySelector('#share-card');
  makeCard({
    photo: record.blob, place: entry.place, where: regionByKey.get(entry.region).name + ' ' + entry.city + ' ' + entry.number,
    pokemon: pokemonList(entry), date: day(record.savedAt), visited: Boolean(record.visitedAt),
  }).then(blob => {
    if (!image.isConnected) return;
    previewUrl = URL.createObjectURL(blob);
    image.src = previewUrl;
    image.hidden = false;
    dialogContent.querySelector('#card-status').textContent = '';
    button.disabled = false;
    button.addEventListener('click', () => shareOrSave(blob, 'poke-route-' + entry.number + '-card.jpg'));
  }).catch(() => {
    const status = dialogContent.querySelector('#card-status');
    if (status) status.textContent = '카드를 만들 수 없어요. 다시 시도해 주세요.';
  });
}

function notify(message) {
  const toast = $('#toast');
  clearTimeout(noticeTimer);
  toast.textContent = message;
  toast.hidden = false;
  noticeTimer = setTimeout(() => { toast.hidden = true; }, 3200);
}

// Each Pokémon stands on a card tinted by its first type, drawn as game dots or a 3D render.
const artKey = 'poke-route:art';
let art3d = false;
try { art3d = localStorage.getItem(artKey) === '3d'; } catch { /* storage blocked: dots */ }
const artSrc = id => './dex-' + id + (art3d ? '.webp' : '.png');
const artToggle = '<div class="art-switch" role="group" aria-label="포켓몬 그림 방식"><button type="button" data-art="dot">도트</button><button type="button" data-art="3d">3D</button></div>';
const sprite = name => '<span class="mon" data-type="' + dex[name].types[0] + '"><img class="sprite" data-id="' + dex[name].id + '" src="' + artSrc(dex[name].id) + '" alt="" width="96" height="96">' + '</span>';

function markArtButtons() {
  for (const button of document.querySelectorAll('[data-art]')) button.setAttribute('aria-pressed', String((button.dataset.art === '3d') === art3d));
}

function setArt(choice) {
  art3d = choice === '3d';
  try { localStorage.setItem(artKey, choice); } catch { /* keeps working until reload */ }
  for (const image of document.querySelectorAll('.mon img')) image.src = artSrc(image.dataset.id);
  markArtButtons();
}

function showPreview(entry) {
  const photoUrl = photoUrls.get(entry.id);
  const image = preview.querySelector('.preview-lid');
  preview.dataset.entry = entry.id;
  image.src = photoUrl ?? lidImage(entry);
  image.classList.toggle('user-photo', Boolean(photoUrl));
  preview.querySelector('.preview-sprites').innerHTML = entry.pokemon.split(' · ').map(sprite).join('');
  $('#preview-number').textContent = entry.number;
  $('#preview-city').textContent = entry.city;
  $('#preview-pokemon').textContent = pokemonList(entry);
  preview.querySelector('.preview-open').setAttribute('aria-label', entry.city + ' 맨홀 열기, ' + pokemonList(entry));
}

const typeChip = (type, factor) => '<span class="type" data-type="' + type + '">' + type + (factor > 2 ? ' ×4' : '') + '</span>';
const statNames = ['HP', '공격', '방어', '특수공격', '특수방어', '스피드'];

function dexMore(name, open) {
  const { genus, abilities, weak, evolution, stats } = dex[name];
  const rows = [
    ['분류', escapeHtml(genus ?? '')],
    ['특성', escapeHtml(abilities.filter(Boolean).join(', '))],
    ['약점', weak.map(([type, factor]) => typeChip(type, factor)).join(' ')],
    ['진화', evolution.length > 1 ? evolution.map((stage, i) => '<span class="stage">' + (i + 1) + '단계 ' + escapeHtml(stage.join(', ')) + '</span>').join('') : ''],
  ].filter(([, value]) => value);
  return '<details class="more-info"' + (open ? ' open' : '') + '><summary>자세한 정보</summary><dl>' +
    rows.map(([term, value]) => '<div><dt>' + term + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>' +
    '<table><caption>능력치, 합계 ' + stats.reduce((sum, value) => sum + value, 0) + '</caption>' +
    stats.map((value, i) => '<tr><th scope="row">' + statNames[i] + '</th><td>' + value + '</td><td><meter min="0" max="180" value="' + value + '" aria-hidden="true"></meter></td></tr>').join('') +
    '</table></details>';
}

function dexPage(name, index, all) {
  const { no, types, height, weight, text } = dex[name];
  return '<li>' + sprite(name) + '<div><h3><span>No.' + String(no).padStart(4, '0') + '</span> ' + escapeHtml(name) + '</h3>' +
    '<p class="types">' + types.map(type => typeChip(type)).join('') + '</p>' +
    '<p class="size">키 ' + height + 'm, 몸무게 ' + weight + 'kg</p></div>' +
    (text ? '<p class="flavor">' + escapeHtml(text) + '</p>' : '') + dexMore(name, all.length === 1) + '</li>';
}

function setRecord(record) {
  if (!byId.has(record.id)) return;
  if (photoUrls.has(record.id)) URL.revokeObjectURL(photoUrls.get(record.id));
  collection.set(record.id, record);
  const photoUrl = URL.createObjectURL(record.blob);
  photoUrls.set(record.id, photoUrl);
}

function updateProgress() {
  const percent = Math.round(1000 * collection.size / entries.length) / 10;
  $('#saved-count').textContent = collection.size;
  $('#nav-count').textContent = collection.size;
  greet();
  $('#total-count').textContent = entries.length;
  $('#percent').textContent = percent + '%';
  $('#progress-bar').setAttribute('aria-valuenow', percent);
  $('#progress-bar span').style.width = percent + '%';
  const progress = $('#region-progress');
  const key = regionSelect.value;
  progress.hidden = key === 'all';
  if (key !== 'all') {
    const regionEntries = entriesForRegion(key);
    const saved = regionEntries.filter(entry => collection.has(entry.id)).length;
    progress.textContent = saved + ' / ' + regionEntries.length + '개 수집';
  }
}

function card(entry) {
  const saved = collection.has(entry.id);
  const location = regionSelect.value === 'all' ? regionByKey.get(entry.region).name + ' ' + entry.city : entry.city;
  const art = saved
    ? '<img class="user-photo" src="' + photoUrls.get(entry.id) + '" alt="" loading="lazy">'
    : '<img class="cover" src="' + lidImage(entry) + '" alt="" loading="lazy">';
  return '<button class="card' + (saved ? ' complete' : '') + '" type="button" data-entry="' + entry.id + '">' +
    '<span class="card-id">' + entry.number + '</span><span class="card-art">' + art + '</span>' +
    '<span class="card-body"><strong>' + escapeHtml(entry.place) + '</strong><small>' + escapeHtml(location) + '</small><small>' + escapeHtml(pokemonList(entry)) + '</small></span>' +
    '<span class="marks">' + (wish.has(entry.id) ? '<span class="star" role="img" aria-label="가고 싶은 곳">' + icon('star') + '</span>' : '') +
    (saved ? '<span class="ball" role="img" aria-label="수집 완료"></span>' : entry.planned ? '<span class="planned">설치 예정</span>' : '') + '</span>' +
    '</button>';
}

function renderCards() {
  const scope = entriesForRegion(regionSelect.value);
  const wanted = view === 'catalog' && filter === 'wish';
  const shown = filterEntries(scope, search.value, view === 'collection' ? 'saved' : wanted ? 'all' : filter, collection)
    .filter(entry => !wanted || wish.has(entry.id));
  shownList = shown;
  renderRoute(shown);
  $('#collection-tools').hidden = view !== 'collection';
  if (view === 'collection') renderBadges();
  const displayed = shown.slice(0, visibleLimit);
  $('#result-count').textContent = shown.length + '개';
  preview.hidden = !shown.length;
  if (shown.length) showPreview(shown[0]);
  moreCards.hidden = displayed.length === shown.length;
  if (shown.length) {
    $('#cards').innerHTML = displayed.map(card).join('');
    return;
  }
  if (!scope.length) {
    $('#cards').innerHTML = '<div class="empty">' + icon('pin') + '<h3>공식 목록에 등록된 맨홀이 없어요</h3><p>다른 도도부현의 도감을 둘러볼 수 있어요.</p></div>';
    return;
  }
  if (wanted && !search.value.trim()) {
    $('#cards').innerHTML = '<div class="empty">' + icon('star') + '<h3>담아 둔 맨홀이 없어요</h3><p>맨홀을 열고 가고 싶은 곳에 담아 보세요.</p></div>';
    return;
  }
  const noPhotos = !search.value.trim() && (view === 'collection' || filter === 'saved');
  const fullyCollected = !search.value.trim() && !noPhotos;
  const title = noPhotos ? '아직 등록한 사진이 없어요' : fullyCollected ? '모든 맨홀을 수집했어요' : '검색 결과가 없어요';
  const hint = noPhotos ? '맨홀을 찍어 등록하면 여기에 모여요.' : fullyCollected ? '내 사진에서 사진을 다시 볼 수 있어요.' : '다른 도시나 포켓몬 이름으로 검색해 보세요.';
  $('#cards').innerHTML = '<div class="empty">' + icon(noPhotos ? 'album' : 'search') + '<h3>' + title + '</h3><p>' + hint + '</p>' +
    (noPhotos ? '<button class="button button-primary" type="button" data-add>사진 등록</button>' :
      fullyCollected ? '<button class="button button-outline" type="button" data-view="collection">내 사진</button>' : '') + '</div>';
}

function updateScope() {
  const region = regionByKey.get(regionSelect.value);
  $('#catalog-title').textContent = view === 'collection' ? '내 사진' : (region?.name ?? '전국') + ' 도감';
  visibleLimit = pageSize;
  updateProgress();
  renderCards();
}

async function showMap() {
  const container = $('#map');
  const status = $('#map-status');
  if (lidMap) {
    (await lidMap)?.refresh();
    return;
  }
  status.textContent = '지도를 불러오는 중이에요.';
  lidMap = import('./map.js')
    .then(module => module.createMap(container, collection, id => showEntry(byId.get(id)), $('#nearby'), wish))
    .then(created => { status.textContent = ''; return created; })
    .catch(() => {
      lidMap = undefined;
      container.replaceChildren();
      status.innerHTML = '지도를 불러올 수 없어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요. ' +
        '<a href="https://data.pokefuta.com/ko/map.html" target="_blank" rel="noopener">외부 지도 열기</a>';
    });
}

function setView(nextView) {
  if (view !== nextView) regionSelect.value = nextView === 'collection' ? 'all' : catalogRegion;
  view = nextView;
  $('main').dataset.view = view;
  $('#map-view').hidden = view !== 'map';
  $('.filter-group').hidden = view !== 'catalog';
  for (const button of $('.navigation').querySelectorAll('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  search.value = '';
  updateScope();
  greet();
  window.scrollTo(0, 0);
  if (view === 'map') showMap();
}

const tips = [
  '맨홀 300m 안에서 방문 인증을 하면 기록이 남아로토!',
  '가고 싶은 곳에 담으면 지도 경로를 만들어 줄게로토!',
  '사진은 이 기기에만 있어. 백업을 잊지 마로토!',
  '포켓몬 카드 구석 버튼을 누르면 3D 모습이 보여로토!',
];
let tip = 0;
const say = line => { $('#rotom-say').textContent = line; };

// What Rotom says on its own, from where the user is and how far they have got.
function greet() {
  if (view === 'collection') say(collection.size ? '모은 기록이야로토! 백업도 잊지 마로토.' : '아직 기록이 없어로토. 첫 사진을 등록해 보자!');
  else say(collection.size ? collection.size + '곳 발견했어로토! 다음은 어디로 갈까?' : '안녕! 첫 맨홀을 찾으러 가 보자로토!');
}

async function askRotom(choice) {
  if (choice === 'talk') {
    say(tips[tip++ % tips.length]);
  } else if (choice === 'near') {
    go('map');
    (await lidMap)?.nearMe();
  } else {
    const left = entries.filter(entry => !entry.planned && !collection.has(entry.id));
    const pick = left[Math.floor(Math.random() * left.length)];
    if (!pick) return say('전부 발견했어로토! 대단해!');
    say(pick.city + ' 맨홀은 어때로토?');
    showEntry(pick);
  }
}

function updateHistoryButtons() {
  $('[data-nav="back"]').disabled = at === 0;
  $('[data-nav="forward"]').disabled = at >= last;
}

function go(nextView) {
  if (nextView !== view) {
    last = ++at;
    history.pushState({ at, view: nextView }, '');
    updateHistoryButtons();
  }
  setView(nextView);
}

function goHome() {
  filter = 'all';
  catalogRegion = 'all';
  visibleLimit = pageSize;
  for (const tab of $('.filter-group').children) tab.setAttribute('aria-pressed', String(tab.dataset.filter === 'all'));
  go('catalog');
  regionSelect.value = 'all';
  updateScope();
}

function stepList(id) {
  return shownList.some(entry => entry.id === id) ? shownList : entries;
}

function stepper(entry) {
  const list = stepList(entry.id);
  const index = list.findIndex(item => item.id === entry.id);
  const button = (step, label, content) => {
    const target = list[index + step];
    return '<button class="button" type="button" data-step="' + (target?.id ?? '') + '" data-direction="' + step + '" aria-label="' + label + '"' + (target ? '' : ' disabled') + '>' + content + '</button>';
  };
  return '<div class="stepper">' + button(-1, '이전 맨홀', icon('back') + ' 이전') + '<span>' + (index + 1) + ' / ' + list.length + '</span>' +
    button(1, '다음 맨홀', '다음 ' + icon('next')) + '</div>';
}

function showStep(button) {
  const { direction } = button.dataset;
  showEntry(byId.get(Number(button.dataset.step)));
  dialog.scrollTop = 0;
  const same = dialogContent.querySelector('[data-direction="' + direction + '"]');
  if (!same.disabled) same.focus();
}

function resetPreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
}

function showDialog(html) {
  resetPreview();
  dialogContent.innerHTML = html;
  if (!dialog.open) {
    opener = document.activeElement;
    dialog.showModal();
    // The phone's back button should close the dialog, not leave the app.
    history.pushState({ at, view, dialog: true }, '');
    last = at;
    updateHistoryButtons();
  }
  dialogContent.querySelector('[data-close]').focus();
}

function dialogHeading(title, number = '') {
  return '<div class="dialog-heading"><div>' + (number ? '<p>' + number + '</p>' : '') +
    '<h2 id="dialog-title">' + title + '</h2></div>' +
    '<button class="icon-button" type="button" data-close aria-label="닫기">' + icon('close') + '</button></div>';
}

function showEntry(entry) {
  const record = collection.get(entry.id);
  const city = escapeHtml(entry.city);
  const region = regionByKey.get(entry.region);
  showDialog('<div class="dialog-body">' + dialogHeading(escapeHtml(entry.place), region.name + ' ' + city + ' ' + entry.number) + stepper(entry) +
    '<div class="lid-frame">' + (record ? '<img class="dialog-photo" src="' + photoUrls.get(entry.id) + '" alt="내가 등록한 ' + city + ' 맨홀 사진">'
      : '<img class="dialog-photo dialog-design" src="' + lidImage(entry) + '" alt="' + city + ' 맨홀 공식 디자인">') + artToggle + '</div>' +
    '<dl class="detail-meta"><div><dt>설치 장소</dt><dd><strong>' + escapeHtml(entry.place) + '</strong><br>' +
    escapeHtml(entry.addressKo) + '<br><span class="address-ja" lang="ja">' + escapeHtml(entry.addressJa) + '</span></dd></div>' +
    (entry.visitNote ? '<div><dt>방문 안내</dt><dd>' + escapeHtml(entry.visitNote) +
      (entry.visitSource ? '<br><a class="visit-source" href="' + entry.visitSource + '" target="_blank" rel="noopener">현지 공지 보기</a>' : '') + '</dd></div>' : '') +
    (record ? '<div><dt>내 기록</dt><dd><time></time>' + (record.visitedAt ? '<p>현장 방문 인증 ' + day(record.visitedAt) + '</p>' : '') + '<p class="memo"></p></dd></div>' : '') + '</dl>' +
    '<div class="dialog-actions"><button class="button button-outline wish" type="button" data-wish="' + entry.id + '" aria-pressed="' + wish.has(entry.id) + '">' + wishLabel(entry.id) + '</button>' +
    (record ? '<button class="button button-outline" type="button" data-card="' + entry.id + '">' + icon('album') + ' 도감 카드 만들기</button>' : '') + '</div>' +
    '<div class="dialog-actions"><a class="button button-outline" href="' + entry.map + '" target="_blank" rel="noopener">' + icon('pin') + ' 지도에서 찾기</a>' +
    '<a class="button button-outline" href="' + entry.official + '" target="_blank" rel="noopener">공식 맨홀 보기</a></div>' +
    '<div class="dialog-actions"><button class="button button-primary" type="button" data-add="' + entry.id + '">' +
    icon('camera') + (record ? ' 사진 바꾸기' : ' 사진 등록') + '</button>' +
    (record ? '<a class="button button-outline" href="' + photoUrls.get(entry.id) + '" download="poke-route-' + entry.number + '.jpg">' + icon('download') + ' 사진 다운로드</a>' : '') + '</div>' +
    '<ul class="dex-pages">' + entry.pokemon.split(' · ').map(dexPage).join('') + '</ul></div>');
  markArtButtons();
  if (record) {
    dialogContent.querySelector('time').textContent = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium' }).format(record.savedAt);
    dialogContent.querySelector('.memo').textContent = record.memo;
  }
}

function showUpload(entry) {
  showDialog('<form class="dialog-body" id="capture-form">' + dialogHeading('사진 등록') +
    '<label class="dialog-field">지역<select id="capture-region" required><option value="">도도부현을 선택하세요</option>' + regionOptions + '</select></label>' +
    '<label class="dialog-field">등록할 맨홀<select id="capture-entry" required></select></label>' +
    '<div class="upload-frame"><span id="upload-placeholder">' + icon('camera') + '사진 미리보기</span><img class="dialog-photo" id="photo-preview" alt="등록할 맨홀 사진 미리보기" hidden></div>' +
    '<div class="dialog-actions">' +
    '<button class="button button-outline" type="button" data-picker="camera-file">' + icon('camera') + ' 사진 찍기</button>' +
    '<button class="button button-outline" type="button" data-picker="album-file">' + icon('album') + ' 앨범에서 선택</button>' +
    '<input id="camera-file" type="file" accept="image/*" capture="environment" hidden><input id="album-file" type="file" accept="image/*" hidden></div>' +
    '<label class="dialog-field">여행 메모 (선택)<textarea id="capture-memo" rows="2" maxlength="300" placeholder="이곳에서 기억하고 싶은 것"></textarea></label>' +
    '<div class="dialog-actions"><button class="button button-outline" type="button" id="verify-visit">' + icon('pin') + ' 현장 방문 인증</button></div>' +
    '<p class="dialog-note" id="visit-note" role="status">맨홀 300m 안에서 누르면 방문 표시가 남아요. 안 눌러도 저장돼요.</p>' +
    '<p class="dialog-note" id="capture-note"></p><p class="notice" id="capture-notice" role="alert"></p>' +
    '<button class="button button-primary" type="submit" id="save-photo">' + icon('check') + ' 도감에 저장</button></form>');

  const select = $('#capture-entry');
  const captureRegion = $('#capture-region');
  const memo = $('#capture-memo');
  const notice = $('#capture-notice');
  const submit = $('#save-photo');
  const preview = $('#photo-preview');
  const placeholder = $('#upload-placeholder');
  let photo;
  let selection = 0;

  const visitNote = $('#visit-note');
  let visit;

  $('#verify-visit').addEventListener('click', () => {
    const target = byId.get(Number(select.value));
    if (!target) { visitNote.textContent = '맨홀을 먼저 선택해 주세요.'; return; }
    const failed = () => { visitNote.textContent = '위치를 알 수 없어요. 브라우저의 위치 권한을 확인해 주세요.'; };
    if (!navigator.geolocation) return failed();
    visitNote.textContent = '내 위치를 확인하는 중이에요.';
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (Number(select.value) !== target.id) return;
      const problem = checkVisit(target, coords);
      // Only the time is kept, never the position.
      visit = problem ? undefined : { id: target.id, at: Date.now() };
      visitNote.textContent = problem || '현장 방문을 확인했어요. 저장하면 표시가 남아요.';
    }, failed, { enableHighAccuracy: true, timeout: 10000 });
  });

  function updateNote() {
    if (visit && visit.id !== Number(select.value)) {
      visit = undefined;
      visitNote.textContent = '맨홀을 바꿨으니 다시 인증해 주세요.';
    }
    const existing = collection.get(Number(select.value));
    memo.value = existing?.memo ?? '';
    $('#capture-note').textContent = existing
      ? '저장하면 이 맨홀의 기존 사진과 메모가 바뀌어요.'
      : '사진은 이 기기의 브라우저에 저장돼요.';
  }

  function updateCaptureEntries(selectedId) {
    const available = entriesForRegion(captureRegion.value);
    const prompt = !captureRegion.value ? '지역을 먼저 선택하세요' : available.length ? '맨홀을 선택하세요' : '등록된 맨홀이 없어요';
    select.innerHTML = '<option value="">' + prompt + '</option>' + available.map(item =>
      '<option value="' + item.id + '">' + item.number + ' ' + escapeHtml(item.city + ', ' + pokemonList(item)) + '</option>',
    ).join('');
    if (selectedId) select.value = selectedId;
    updateNote();
  }

  captureRegion.value = entry?.region ?? (regionSelect.value === 'all' ? '' : regionSelect.value);
  updateCaptureEntries(entry?.id);
  captureRegion.addEventListener('change', () => updateCaptureEntries());
  select.addEventListener('change', updateNote);

  for (const input of dialogContent.querySelectorAll('[type=file]')) {
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      const active = ++selection;
      resetPreview();
      photo = undefined;
      preview.hidden = true;
      preview.removeAttribute('src');
      placeholder.hidden = false;
      notice.textContent = '';
      submit.disabled = true;
      try {
        const prepared = await preparePhoto(file);
        if (selection !== active || !preview.isConnected || !dialog.open) return;
        photo = prepared;
        previewUrl = URL.createObjectURL(photo);
        preview.src = previewUrl;
        preview.hidden = false;
        placeholder.hidden = true;
      } catch (error) {
        if (selection === active) notice.textContent = error.message;
      } finally {
        if (selection === active) submit.disabled = false;
      }
    });
  }

  $('#capture-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!photo) {
      notice.textContent = '등록할 사진을 먼저 선택해 주세요.';
      return;
    }
    const target = byId.get(Number(select.value));
    if (!target || target.region !== captureRegion.value || saving) return;
    const visitedAt = visit?.id === target.id ? visit.at : collection.get(target.id)?.visitedAt;
    const record = { id: target.id, blob: photo, memo: memo.value.trim(), savedAt: Date.now(), ...(visitedAt && { visitedAt }) };
    const wasDone = badges(collection).find(badge => badge.key === target.region)?.done;
    saving = true;
    const controls = [...event.currentTarget.querySelectorAll('button, select, textarea')];
    controls.forEach(control => { control.disabled = true; });
    try {
      await writePhoto(record);
    } catch {
      notice.textContent = '사진을 저장할 수 없어요. 브라우저의 저장 공간이나 설정을 확인한 뒤 다시 시도해 주세요.';
      return;
    } finally {
      saving = false;
      controls.forEach(control => { control.disabled = false; });
    }
    setRecord(record);
    navigator.storage?.persist?.();
    lidMap?.then(created => created?.refresh());
    updateProgress();
    renderCards();
    showEntry(target);
    const badge = badges(collection).find(badge => badge.key === target.region);
    notify(badge?.done && !wasDone ? badge.name + ' 완주! 배지를 받았어요.' : target.city + ' 맨홀을 도감에 등록했어요.');
  });
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-view')) go(button.dataset.view);
  if (button.dataset.nav === 'back') history.back();
  if (button.dataset.nav === 'forward') history.forward();
  if (button.dataset.nav === 'home') goHome();
  if (button.dataset.step) showStep(button);
  if (button.dataset.rotom) askRotom(button.dataset.rotom);
  if (button.id === 'to-top') window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  if (button.hasAttribute('data-guide')) showDialog('<div class="dialog-body guide">' + dialogHeading('사용법') + $('#guide').innerHTML + '</div>');
  if (button.classList.contains('card')) showEntry(byId.get(Number(button.dataset.entry)));
  if (button.classList.contains('preview-open')) showEntry(byId.get(Number(preview.dataset.entry)));
  if (button.dataset.art) setArt(button.dataset.art);
  if (button.hasAttribute('data-add')) showUpload(byId.get(Number(button.dataset.add)));
  if (button.hasAttribute('data-picker')) document.getElementById(button.dataset.picker).click();
  if (button.hasAttribute('data-card')) showCard(byId.get(Number(button.dataset.card)));
  if (button.hasAttribute('data-wish')) {
    const id = Number(button.dataset.wish);
    if (!wish.delete(id)) wish.add(id);
    storeWish();
    button.setAttribute('aria-pressed', String(wish.has(id)));
    button.innerHTML = wishLabel(id);
    renderCards();
    lidMap?.then(created => created?.refresh());
  }
  if (button.id === 'export-backup') {
    if (!collection.size && !wish.size) $('#backup-status').textContent = '백업할 기록이 아직 없어요.';
    else shareOrSave(pack([...collection.values()], [...wish]), 'manhole-dex-' + new Date().toLocaleDateString('sv') + '.pokeroute');
  }
  if (button.hasAttribute('data-close') && !saving) dialog.close();
  if (button.hasAttribute('data-filter')) {
    filter = button.dataset.filter;
    visibleLimit = pageSize;
    for (const tab of $('.filter-group').children) tab.setAttribute('aria-pressed', String(tab === button));
    renderCards();
  }
});

dialog.addEventListener('cancel', event => {
  if (saving) event.preventDefault();
});
window.addEventListener('popstate', event => {
  if (dialog.open) {
    if (saving) history.pushState({ at, view, dialog: true }, '');
    else dialog.close();
    return;
  }
  at = event.state?.at ?? 0;
  updateHistoryButtons();
  if (event.state?.view && event.state.view !== view) setView(event.state.view);
});
dialog.addEventListener('keydown', event => {
  if (event.target.closest('input, select, textarea')) return;
  const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  const button = direction && dialogContent.querySelector('[data-direction="' + direction + '"]:enabled');
  if (button) showStep(button);
});
// The name in the header is home too, without reloading the page.
$('.topbar h1 a').addEventListener('click', event => {
  event.preventDefault();
  goHome();
});
window.addEventListener('scroll', () => { $('#to-top').hidden = window.scrollY < 600 || view === 'map'; }, { passive: true });
dialog.addEventListener('close', () => {
  if (history.state?.dialog) history.back();
  resetPreview();
  if (opener?.isConnected) opener.focus();
  else if (opener?.dataset.entry) $('button[data-entry="' + opener.dataset.entry + '"]')?.focus();
});
for (const type of ['pointerover', 'focusin']) {
  $('#cards').addEventListener(type, event => {
    // A touch that resizes the preview would shift the rows under the finger.
    if (event.pointerType === 'touch') return;
    const row = event.target.closest('.card');
    if (row && row.dataset.entry !== preview.dataset.entry) showPreview(byId.get(Number(row.dataset.entry)));
  });
}
$('#backup-file').addEventListener('change', event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (file && !saving) restore(file);
});
search.addEventListener('input', () => {
  visibleLimit = pageSize;
  renderCards();
});
document.addEventListener('error', event => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || image.hidden || !image.matches('.card-art .cover, .dialog-design')) return;
  image.hidden = true;
  image.insertAdjacentHTML('afterend', '<span class="image-missing">온라인에서 이미지를 볼 수 있어요.</span>');
}, true);
regionSelect.insertAdjacentHTML('beforeend', regionOptions);
regionSelect.addEventListener('change', () => {
  if (view === 'catalog') catalogRegion = regionSelect.value;
  updateScope();
});
moreCards.addEventListener('click', () => {
  const firstNew = visibleLimit;
  visibleLimit += pageSize;
  renderCards();
  $('#cards').children[firstNew]?.focus();
});

markArtButtons();
updateScope();
try {
  (await readPhotos()).forEach(setRecord);
  updateProgress();
  renderCards();
} catch {
  notify('이 브라우저에서 저장된 기록을 불러올 수 없어요.');
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register(new URL('./sw.js', import.meta.url), { type: 'module' }).catch(() => {});
}
