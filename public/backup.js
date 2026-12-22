// Backup file: magic, JSON header length, JSON header, then the JPEG bytes back to back.
// Photos stay as Blob slices so hundreds of them never sit in memory as one string.
const magic = 'PKRT1\n';
const bad = () => new Error('백업 파일이 아니거나 손상됐어요.');

export function pack(records, wish) {
  const photos = records.map(({ id, memo, savedAt, visitedAt, blob }) => ({ id, memo, savedAt, visitedAt, size: blob.size }));
  const header = new TextEncoder().encode(JSON.stringify({ photos, wish }));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, header.length, true);
  return new Blob([magic, length, header, ...records.map(record => record.blob)], { type: 'application/octet-stream' });
}

// Checks the whole file before returning, so a bad file changes nothing.
export async function unpack(file) {
  const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  if (head.length < 10 || new TextDecoder().decode(head.subarray(0, 6)) !== magic) throw bad();
  const start = 10 + new DataView(head.buffer).getUint32(6, true);
  if (start > file.size) throw bad();
  let header;
  try {
    header = JSON.parse(await file.slice(10, start).text());
  } catch {
    throw bad();
  }
  if (!Array.isArray(header?.photos) || !Array.isArray(header.wish) || !header.wish.every(Number.isInteger)) throw bad();
  let offset = start;
  const photos = [];
  for (const { id, memo, savedAt, visitedAt, size } of header.photos) {
    if (!Number.isInteger(id) || typeof memo !== 'string' || !Number.isFinite(savedAt) || !Number.isInteger(size) || size < 2 ||
      (visitedAt !== undefined && !Number.isFinite(visitedAt))) throw bad();
    const blob = file.slice(offset, offset + size, 'image/jpeg');
    offset += size;
    const [first, second] = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (first !== 0xff || second !== 0xd8) throw bad();
    photos.push({ id, memo: memo.slice(0, 300), savedAt, ...(visitedAt && { visitedAt }), blob });
  }
  if (offset !== file.size) throw bad();
  return { photos, wish: header.wish };
}

// Call straight from a tap: share sheets refuse calls made after slow work.
export async function shareOrSave(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
