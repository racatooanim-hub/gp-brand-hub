export const AVATAR_PX = 256;
const AVATAR_CHARS = 80000;

/** Обрезка по центру до квадрата 256x256 и сжатие в webp, пока data URL не уложится в лимит сервера. */
export async function avatarFromFile(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Нужна картинка PNG, JPG или WebP");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("Не удалось открыть картинку");
  }
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    for (const px of [AVATAR_PX, 192, 128]) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = px;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, px, px);
      for (const q of [0.88, 0.75, 0.6, 0.45]) {
        const url = canvas.toDataURL("image/webp", q);
        if (url.startsWith("data:image/webp") && url.length <= AVATAR_CHARS) return url;
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error("Аватарка получилась слишком тяжёлой, выберите другую картинку");
}
