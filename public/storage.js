let database;

function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('poke-route', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('photos', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      database = undefined;
      reject(request.error);
    };
  });
  return database;
}

async function transact(mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('photos', mode);
    const request = action(tx.objectStore('photos'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? request.error);
  });
}

export const readPhotos = () => transact('readonly', store => store.getAll());
export const writePhoto = record => transact('readwrite', store => store.put(record));

export async function preparePhoto(file) {
  if (!file.type.startsWith('image/') && file.type !== '') throw new Error('이미지 파일을 선택해 주세요.');
  if (file.size > 30 * 1024 * 1024) throw new Error('30MB 이하의 사진을 선택해 주세요.');

  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error('이 사진을 열 수 없어요. JPG, PNG, WebP 사진으로 다시 시도해 주세요.');
  }

  try {
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .86));
    if (!blob) throw new Error('사진을 변환할 수 없어요. 다른 사진으로 다시 시도해 주세요.');
    return blob;
  } finally {
    image.close();
  }
}
