function toBlob(canvas: HTMLCanvasElement, quality = 0.85): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not process the image.'))), 'image/jpeg', quality),
  );
}

async function load(file: File): Promise<ImageBitmap> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose a photo (JPG, PNG or WebP).');
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error('This photo could not be opened. Try a JPG or PNG.');
  }
}

/** Center square crop, resized for directory photos. */
export async function squarePhoto(file: File, size = 512): Promise<Blob> {
  const img = await load(file);
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  img.close();
  return toBlob(canvas);
}

/** Shrinks large phone photos so uploads work on slow mobile data. */
export async function fitPhoto(file: File, maxSide = 1600): Promise<Blob> {
  const img = await load(file);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return toBlob(canvas, 0.88);
}
