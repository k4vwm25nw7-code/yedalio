// Web-only photo pipeline: pick a file, cover-crop it to a 512x512 JPEG under
// 300 KB on a canvas, upload it through api.ts. Call from a click handler only.
import { colors } from '@/components/theme';

import { uploadAvatar } from './api';
import { AVATAR_MAX_BYTES, AVATAR_SIZE, AVATAR_TYPES, coverCrop, isAllowedImageType } from './domain';

// A failure with a Hebrew message to show as is.
export class AvatarError extends Error {}

// Resolves with the chosen file, or null when the picker is cancelled.
function pickFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = AVATAR_TYPES.join(',');
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}

async function toJpeg(file: File): Promise<Blob> {
  if (!isAllowedImageType(file.type)) throw new AvatarError('יש לבחור תמונה מסוג JPEG, PNG או WebP');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new AvatarError('לא הצלחנו לקרוא את התמונה');
  }
  const { sx, sy, size } = coverCrop(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new AvatarError('הדפדפן לא תומך בעיבוד תמונות');
  // JPEG has no transparency: a transparent PNG gets a white background.
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  ctx.drawImage(bitmap, sx, sy, size, size, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  bitmap.close();
  for (let step = 0; step <= 7; step++) {
    const quality = 0.85 - step * 0.05;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size < AVATAR_MAX_BYTES) return blob;
  }
  throw new AvatarError('התמונה גדולה מדי');
}

// Lets the tutor choose a photo and uploads it; returns the new photo_url, or
// null when no file was chosen.
export async function chooseAndUploadAvatar(userId: string): Promise<string | null> {
  const file = await pickFile();
  if (!file) return null;
  return uploadAvatar(userId, await toJpeg(file));
}
