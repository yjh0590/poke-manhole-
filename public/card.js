// Draws the share card. The memo stays out because it may be private.
export async function makeCard({ photo, place, where, pokemon, date, visited }) {
  await Promise.all([document.fonts.load('700 60px Galmuri', place), document.fonts.load('40px Galmuri', where + pokemon)]).catch(() => {});
  const image = await createImageBitmap(photo);
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#c42f3c';
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.fillStyle = '#f3f5ef';
  ctx.fillRect(40, 40, 1000, 1270);
  // Fill the square frame, cropping the longer side.
  const side = Math.min(image.width, image.height);
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 90, 90, 900, 900);
  image.close();
  ctx.fillStyle = '#20262b';
  ctx.textBaseline = 'top';
  let y = 1014;
  // Wrap the place name between words. Names needing a third line at 54px get smaller type.
  const wrap = size => {
    ctx.font = '700 ' + size + 'px Galmuri, sans-serif';
    const lines = [''];
    for (const word of place.split(' ')) {
      const line = lines.at(-1);
      if (line && ctx.measureText(line + ' ' + word).width > 900) lines.push(word);
      else lines[lines.length - 1] = (line && line + ' ') + word;
    }
    return lines;
  };
  let lines = wrap(54);
  if (lines.length > 2) lines = wrap(44);
  lines.forEach((line, i) => ctx.fillText(line, 90, y + i * 64, 900));
  y += (lines.length - 1) * 64;
  ctx.font = '34px Galmuri, sans-serif';
  ctx.fillText(where, 90, y + 78, 900);
  ctx.fillText(pokemon, 90, y + 122, 900);
  ctx.fillStyle = '#56616a';
  ctx.fillText(date + (visited ? ' 현장 방문' : ''), 90, y + 166, 900);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('card')), 'image/jpeg', 0.9));
}
