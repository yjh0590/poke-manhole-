import { entries, entriesForRegion, filterEntries, regionByKey, regions } from './catalog.js';
import { dex } from './dex-data.js';
import { preparePhoto, readPhotos, writePhoto } from './storage.js';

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

function notify(message) {
  const toast = $('#toast');
  clearTimeout(noticeTimer);
  toast.textContent = message;
  toast.hidden = false;
  noticeTimer = setTimeout(() => { toast.hidden = true; }, 3200);
}

const sprite = name => '<img class="sprite" src="./dex-' + dex[name].id + '.png" alt="" width="96" height="96">';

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
  preview.setAttribute('aria-label', entry.city + ' 맨홀 열기, ' + pokemonList(entry));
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
    (saved ? '<span class="ball" role="img" aria-label="수집 완료"></span>' : entry.planned ? '<span class="planned">설치 예정</span>' : '<span></span>') +
    '</button>';
}

function renderCards() {
  const scope = entriesForRegion(regionSelect.value);
  const shown = filterEntries(scope, search.value, view === 'collection' ? 'saved' : filter, collection);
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
    .then(module => module.createMap(container, collection, id => showEntry(byId.get(id)), $('#nearby')))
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
  window.scrollTo(0, 0);
  if (view === 'map') showMap();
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
    history.pushState({ dialog: true }, '');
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
  showDialog('<div class="dialog-body">' + dialogHeading(escapeHtml(entry.place), region.name + ' ' + city + ' ' + entry.number) +
    (record ? '<img class="dialog-photo" src="' + photoUrls.get(entry.id) + '" alt="내가 등록한 ' + city + ' 맨홀 사진">'
      : '<img class="dialog-photo dialog-design" src="' + lidImage(entry) + '" alt="' + city + ' 맨홀 공식 디자인">') +
    '<dl class="detail-meta"><div><dt>설치 장소</dt><dd><strong>' + escapeHtml(entry.place) + '</strong><br>' +
    escapeHtml(entry.addressKo) + '<br><span class="address-ja" lang="ja">' + escapeHtml(entry.addressJa) + '</span></dd></div>' +
    (entry.visitNote ? '<div><dt>방문 안내</dt><dd>' + escapeHtml(entry.visitNote) +
      (entry.visitSource ? '<br><a class="visit-source" href="' + entry.visitSource + '" target="_blank" rel="noopener">현지 공지 보기</a>' : '') + '</dd></div>' : '') +
    (record ? '<div><dt>내 기록</dt><dd><time></time><p class="memo"></p></dd></div>' : '') + '</dl>' +
    '<div class="dialog-actions"><a class="button button-outline" href="' + entry.map + '" target="_blank" rel="noopener">' + icon('pin') + ' 지도에서 찾기</a>' +
    '<a class="button button-outline" href="' + entry.official + '" target="_blank" rel="noopener">공식 맨홀 보기</a></div>' +
    '<div class="dialog-actions"><button class="button button-primary" type="button" data-add="' + entry.id + '">' +
    icon('camera') + (record ? ' 사진 바꾸기' : ' 사진 등록') + '</button>' +
    (record ? '<a class="button button-outline" href="' + photoUrls.get(entry.id) + '" download="poke-route-' + entry.number + '.jpg">' + icon('download') + ' 사진 다운로드</a>' : '') + '</div>' +
    '<ul class="dex-pages">' + entry.pokemon.split(' · ').map(dexPage).join('') + '</ul></div>');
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

  function updateNote() {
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
    const record = { id: target.id, blob: photo, memo: memo.value.trim(), savedAt: Date.now() };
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
    notify(target.city + ' 맨홀을 도감에 등록했어요.');
  });
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-view')) setView(button.dataset.view);
  if (button.classList.contains('card')) showEntry(byId.get(Number(button.dataset.entry)));
  if (button.id === 'preview') showEntry(byId.get(Number(button.dataset.entry)));
  if (button.hasAttribute('data-add')) showUpload(byId.get(Number(button.dataset.add)));
  if (button.hasAttribute('data-picker')) document.getElementById(button.dataset.picker).click();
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
window.addEventListener('popstate', () => {
  if (!dialog.open) return;
  if (saving) history.pushState({ dialog: true }, '');
  else dialog.close();
});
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
