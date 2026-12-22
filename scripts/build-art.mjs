// Builds public/dex-<id>.png (96px game dots) and .webp (384px HOME renders) from PokeAPI. Run after build-dex.mjs.
// Chrome does the resizing: start it with --headless=new --remote-debugging-port=9231 about:blank first.
import { writeFile } from 'node:fs/promises';
import { dex } from '../public/dex-data.js';

const targets = await (await fetch('http://127.0.0.1:9231/json')).json();
const socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
await new Promise(resolve => socket.onopen = resolve);
let lastId = 0;
const pending = new Map();
socket.onmessage = event => { const message = JSON.parse(event.data); pending.get(message.id)?.(message); };
const run = expression => new Promise((resolve, reject) => {
  pending.set(++lastId, ({ result }) => result.exceptionDetails ? reject(new Error(result.exceptionDetails.exception.description)) : resolve(result.result.value));
  socket.send(JSON.stringify({ id: lastId, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
});
// Every picture stands on the same spot of its card: body centred, feet on the shadow line (86% down).
const convert = (id, path, size, type, fit) => run(`(async () => {
  const response = await fetch('https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${path}${id}.png');
  if (!response.ok) throw new Error(response.status + ' for ${id}');
  const source = await createImageBitmap(await response.blob());
  const read = document.createElement('canvas');
  read.width = source.width; read.height = source.height;
  const rx = read.getContext('2d', { willReadFrequently: true });
  rx.drawImage(source, 0, 0);
  const pixels = rx.getImageData(0, 0, source.width, source.height).data;
  let left = source.width, right = 0, top = source.height, bottom = 0, weight = 0, sum = 0;
  for (let y = 0; y < source.height; y++) for (let x = 0; x < source.width; x++) if (pixels[(y * source.width + x) * 4 + 3] > 40) {
    weight++; sum += x + 0.5;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  const width = right - left + 1, height = bottom - top + 1, ground = Math.round(${size} * 0.86);
  // Dots are only moved; renders are also sized to fill the card evenly.
  const scale = ${fit} ? Math.min(${size} * 0.92 / width, ${size} * 0.82 / height) : 1;
  const w = Math.round(width * scale), h = Math.round(height * scale);
  const x = Math.min(${size} - w, Math.max(0, Math.round(${size} / 2 - (sum / weight - left) * scale)));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ${size};
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(read, left, top, width, height, x, Math.max(0, Math.max(ground, h) - h), w, h);
  return canvas.toDataURL('${type}', 0.9).split(',')[1];
})()`);

const ids = [...new Set(Object.values(dex).map(item => item.id))];
for (let i = 0; i < ids.length; i += 12) {
  await Promise.all(ids.slice(i, i + 12).flatMap(id => [
    convert(id, '', 96, 'image/png', false).then(data => writeFile(new URL('../public/dex-' + id + '.png', import.meta.url), Buffer.from(data, 'base64'))),
    convert(id, 'other/home/', 384, 'image/webp', true).then(data => writeFile(new URL('../public/dex-' + id + '.webp', import.meta.url), Buffer.from(data, 'base64'))),
  ]));
}
console.log(ids.length, 'pokemon, dots and renders');
socket.close();
