// photo.js: turns a chosen picture into a small JPEG (longest side 800 px), so the photo shown on the board is the one
// that was attached. The demo keeps it with the record in this browser (a data: URL); a real hotel uploads the same
// JPEG (photoBlob) to its private Storage bucket and keeps only the object's path.
export const MAX_SIDE = 800;
export const MAX_BYTES = 15 * 1024 * 1024; // refuse anything bigger before decoding it

export async function readPhoto(file, { maxSide = MAX_SIDE, quality = 0.72 } = {}) {
  if (!file || !/^image\//.test(file.type || '')) throw new Error('That file is not a picture.');
  if (file.size > MAX_BYTES) throw new Error('That picture is too large (over 15 MB).');
  const name = String(file.name || 'photo').slice(0, 60);
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('That picture could not be read.'); }
  const k = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * k));
  const h = Math.max(1, Math.round(bitmap.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return { name, src: canvas.toDataURL('image/jpeg', quality), width: w, height: h, uploaded: true };
}

// The JPEG bytes of a picture read by readPhoto(), for an upload.
export function photoBlob(photo) {
  const [head, b64] = String(photo?.src || '').split(',');
  if (!/^data:image\/jpeg;base64$/.test(head || '') || !b64) throw new Error('That picture could not be read.');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: 'image/jpeg' });
}
