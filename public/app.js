import { entries, entriesForRegion, filterEntries, regionByKey, regions } from './catalog.js';
import { preparePhoto, readPhotos, writePhoto } from './storage.js';

const $ = selector => document.querySelector(selector);
const icon = name => '<svg aria-hidden="true"><use href="#i-' + name + '"/></svg>';
const lidImage = entry => '.' + entry.art;
const escapeHtml = value => value.replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const pageSize = 24;
const collection = new Map();
const photoUrls = new Map();
const byId = new Map(entries.map(entry => [entry.id, entry]));
const featuredLid = $('.hero-lid');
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
    '<option value="' + region.key + '">' + region.name + ' · ' + entriesForRegion(region.key).length + '개</option>',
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

function notify(message) {
  const toast = $('#toast');
  clearTimeout(noticeTimer);
  toast.textContent = message;
  toast.hidden = false;
  noticeTimer = setTimeout(() => { toast.hidden = true; }, 3200);
}

function displayFeatured(entry) {
  const photoUrl = photoUrls.get(entry.id);
  const image = featuredLid.querySelector('img');
  featuredLid.dataset.entry = entry.id;
  image.src = photoUrl ?? lidImage(entry);
  image.alt = photoUrl ? '내가 등록한 ' + entry.city + ' 맨홀 사진' : entry.pokemon + ' · ' + entry.city + ' 맨홀';
  image.classList.toggle('user-photo', Boolean(photoUrl));
  $('#featured-number').textContent = entry.number;
  $('#featured-city').textContent = entry.city;
}

function setRecord(record) {
  if (!byId.has(record.id)) return;
  if (photoUrls.has(record.id)) URL.revokeObjectURL(photoUrls.get(record.id));
  collection.set(record.id, record);
  const photoUrl = URL.createObjectURL(record.blob);
  photoUrls.set(record.id, photoUrl);
  if (record.id === Number(featuredLid.dataset.entry)) displayFeatured(byId.get(record.id));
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
  const status = saved ? '수집 완료' : entry.planned ? '설치 예정' : '미수집';
  const statusClass = saved ? ' complete' : entry.planned ? ' planned' : '';
  const location = regionSelect.value === 'all' ? regionByKey.get(entry.region).name + ' · ' + entry.place : entry.place;
  const art = saved
    ? '<img class="user-photo" src="' + photoUrls.get(entry.id) + '" alt="" loading="lazy">'
    : '<img class="cover" src="' + lidImage(entry) + '" alt="" loading="lazy">';
  return '<button class="card" type="button" data-entry="' + entry.id + '">' +
    '<span class="card-art">' + art +
    '<span class="card-id">' + entry.number + '</span><span class="card-status' + statusClass + '">' +
    status + '</span></span>' +
    '<span class="card-body"><span><strong>' + escapeHtml(entry.city) + '</strong><small class="card-place">' + escapeHtml(location) +
    '</small><small>' + escapeHtml(entry.pokemon) + '</small></span>' + icon('arrow') + '</span></button>';
}

function renderCards() {
  const scope = entriesForRegion(regionSelect.value);
  const shown = filterEntries(scope, search.value, view === 'collection' ? 'saved' : filter, collection);
  const displayed = shown.slice(0, visibleLimit);
  $('#result-count').textContent = (displayed.length < shown.length ? displayed.length + ' / ' : '') + shown.length + '개';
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
  const title = noPhotos ? '아직 수집한 맨홀이 없어요' : fullyCollected ? '모든 맨홀을 수집했어요' : '검색 결과가 없어요';
  const hint = noPhotos ? '첫 사진을 등록해 도감의 첫 칸을 채워 보세요.' : fullyCollected ? '내 컬렉션에서 사진을 다시 볼 수 있어요.' : '다른 도시나 포켓몬 이름으로 검색해 보세요.';
  $('#cards').innerHTML = '<div class="empty">' + icon(noPhotos ? 'album' : 'search') + '<h3>' + title + '</h3><p>' + hint + '</p>' +
    (noPhotos ? '<button class="button button-primary" type="button" data-add>사진 등록</button>' :
      fullyCollected ? '<button class="button button-outline" type="button" data-view="collection">내 컬렉션</button>' : '') + '</div>';
}

function updateScope() {
  const region = regionByKey.get(regionSelect.value);
  $('#current-region').textContent = region?.name ?? '일본 전국';
  $('#catalog-title').textContent = view === 'collection' ? '내 컬렉션' : (region?.name ?? '전국') + ' 도감';
  visibleLimit = pageSize;
  updateProgress();
  renderCards();
}

function setView(nextView) {
  if (view !== nextView) regionSelect.value = nextView === 'collection' ? 'all' : catalogRegion;
  view = nextView;
  const isCatalog = view === 'catalog';
  $('#hero').hidden = !isCatalog;
  $('.filter-group').hidden = !isCatalog;
  $('#catalog-description').textContent = isCatalog
    ? '도도부현을 고르거나 전국에서 포켓몬을 찾아보세요.'
    : '직접 찍어 등록한 맨홀 사진을 모아 볼 수 있어요.';
  for (const button of $('.navigation').querySelectorAll('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  search.value = '';
  updateScope();
  window.scrollTo(0, 0);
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
  showDialog('<div class="dialog-body">' + dialogHeading(city + ' 맨홀', entry.number + ' · ' + region.name) +
    (record ? '<img class="dialog-photo" src="' + photoUrls.get(entry.id) + '" alt="내가 등록한 ' + city + ' 맨홀 사진">'
      : '<img class="dialog-photo dialog-design" src="' + lidImage(entry) + '" alt="' + city + ' 맨홀 공식 디자인">') +
    '<dl class="detail-meta"><div><dt>설치 장소</dt><dd><strong>' + escapeHtml(entry.place) + '</strong><br>' +
    escapeHtml(entry.addressKo) + '<br><span class="address-ja" lang="ja">' + escapeHtml(entry.addressJa) + '</span></dd></div>' +
    '<div><dt>등장 포켓몬</dt><dd>' + escapeHtml(entry.pokemon) + '</dd></div>' +
    (entry.visitNote ? '<div><dt>방문 안내</dt><dd>' + escapeHtml(entry.visitNote) +
      (entry.visitSource ? '<br><a class="visit-source" href="' + entry.visitSource + '" target="_blank" rel="noopener">현지 공지 보기</a>' : '') + '</dd></div>' : '') +
    (record ? '<div><dt>내 기록</dt><dd><time></time><p class="memo"></p></dd></div>' : '') + '</dl>' +
    '<div class="dialog-actions"><a class="button button-outline" href="' + entry.map + '" target="_blank" rel="noopener">' + icon('pin') + ' 지도에서 찾기</a>' +
    '<a class="button button-outline" href="' + entry.official + '" target="_blank" rel="noopener">공식 맨홀 보기 ' + icon('external') + '</a></div>' +
    '<div class="dialog-actions"><button class="button button-primary" type="button" data-add="' + entry.id + '">' +
    icon('camera') + (record ? ' 사진 바꾸기' : ' 사진 등록') + '</button>' +
    (record ? '<a class="button button-outline" href="' + photoUrls.get(entry.id) + '" download="poke-route-' + entry.number + '.jpg">' + icon('download') + ' 사진 다운로드</a>' : '') + '</div></div>');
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
      ? '저장하면 이 맨홀의 기존 사진과 메모가 바뀝니다.'
      : '사진은 이 기기의 브라우저에 저장됩니다.';
  }

  function updateCaptureEntries(selectedId) {
    const available = entriesForRegion(captureRegion.value);
    const prompt = !captureRegion.value ? '지역을 먼저 선택하세요' : available.length ? '맨홀을 선택하세요' : '등록된 맨홀이 없어요';
    select.innerHTML = '<option value="">' + prompt + '</option>' + available.map(item =>
      '<option value="' + item.id + '">' + item.number + ' · ' + escapeHtml(item.city + ' · ' + item.pokemon) + '</option>',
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
    updateProgress();
    renderCards();
    showEntry(target);
    notify(target.city + ' 맨홀을 도감에 등록했어요!');
  });
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-view')) setView(button.dataset.view);
  if (button.hasAttribute('data-entry')) showEntry(byId.get(Number(button.dataset.entry)));
  if (button.hasAttribute('data-browse')) {
    const current = entries.findIndex(entry => entry.id === Number(featuredLid.dataset.entry));
    const step = button.dataset.browse === 'previous' ? -1 : 1;
    const entry = entries[(current + step + entries.length) % entries.length];
    displayFeatured(entry);
    $('#featured-announcement').textContent = entry.number + ' ' + entry.city + ' 맨홀';
  }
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
dialog.addEventListener('close', () => {
  resetPreview();
  if (opener?.isConnected) opener.focus();
  else if (opener?.dataset.entry) $('button[data-entry="' + opener.dataset.entry + '"]')?.focus();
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
