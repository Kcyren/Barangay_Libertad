/**
 * Checks an ID photo on the device before it is sent:
 * - plain white background (the top and the sides around the head),
 * - sharp enough (not blurry),
 * - upright and big enough.
 * It cannot tell if the face looks straight at the camera; the sample and
 * the staff review cover that.
 */
export type PhotoCheck = {
  ok: boolean;
  white: number;          // 0..1 share of white background pixels
  sharp: boolean;
  problems: string[];     // block sending
  warnings: string[];     // shown, but allowed
  blob: Blob;             // resized JPEG to upload
  url: string;            // preview
};

export async function checkIdPhoto(file: File, t: (en: string, fil: string) => string): Promise<PhotoCheck> {
  if (!file.type.startsWith('image/')) throw new Error(t('Please choose a photo (JPG or PNG).', 'Pumili ng litrato (JPG o PNG).'));
  const bmp = await createImageBitmap(file);
  const problems: string[] = [];
  const warnings: string[] = [];
  if (Math.min(bmp.width, bmp.height) < 300) problems.push(t('The photo is too small. Use a clearer, bigger photo.', 'Masyadong maliit ang litrato. Gumamit ng mas malinaw at mas malaki.'));
  if (bmp.width > bmp.height * 1.15) problems.push(t('Use an upright (portrait) photo, not sideways.', 'Gumamit ng nakatayong (portrait) na litrato, hindi pahiga.'));

  // Small copy for the checks
  const W = 240;
  const H = Math.round((bmp.height / bmp.width) * W);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const px = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    return [d[i]!, d[i + 1]!, d[i + 2]!] as const;
  };

  // Background: the top band and the side strips in the upper 60% (not the shoulders).
  let white = 0;
  let total = 0;
  const top = Math.round(H * 0.1);
  const side = Math.round(W * 0.12);
  for (let y = 0; y < Math.round(H * 0.6); y += 2) {
    for (let x = 0; x < W; x += 2) {
      if (y > top && x > side && x < W - side) continue;
      const [r, g, b] = px(x, y);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      total++;
      if (min >= 170 && max - min <= 38) white++;
    }
  }
  const share = total ? white / total : 0;
  if (share < 0.55) problems.push(t('The background must be plain white. Stand in front of a white wall or a white sheet.', 'Dapat puting-puti ang background. Tumayo sa harap ng puting pader o puting tela.'));
  else if (share < 0.75) warnings.push(t('The background is not fully white. A plain white wall works best.', 'Hindi buong puti ang background. Mas maganda ang puting pader.'));

  // Sharpness: variance of the Laplacian on the middle of the photo.
  const gray = (x: number, y: number) => {
    const [r, g, b] = px(x, y);
    return 0.299 * r + 0.587 * g + 0.114 * b;
  };
  let sum = 0;
  let sum2 = 0;
  let n = 0;
  for (let y = Math.round(H * 0.15); y < Math.round(H * 0.85); y++) {
    for (let x = Math.round(W * 0.2); x < Math.round(W * 0.8); x++) {
      const lap = 4 * gray(x, y) - gray(x - 1, y) - gray(x + 1, y) - gray(x, y - 1) - gray(x, y + 1);
      sum += lap;
      sum2 += lap * lap;
      n++;
    }
  }
  const variance = n ? sum2 / n - (sum / n) ** 2 : 0;
  const sharp = variance >= 40;
  if (!sharp) warnings.push(t('The photo looks blurry. Hold the phone steady and tap the face to focus.', 'Mukhang malabo ang litrato. Huwag galawin ang phone at i-tap ang mukha para mag-focus.'));

  // Upload copy: up to 900 px on the long side.
  const scale = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
  const out = document.createElement('canvas');
  out.width = Math.round(bmp.width * scale);
  out.height = Math.round(bmp.height * scale);
  out.getContext('2d')!.drawImage(bmp, 0, 0, out.width, out.height);
  bmp.close();
  const blob = await new Promise<Blob>((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('Could not process the photo.'))), 'image/jpeg', 0.9));
  return { ok: problems.length === 0, white: share, sharp, problems, warnings, blob, url: URL.createObjectURL(blob) };
}
