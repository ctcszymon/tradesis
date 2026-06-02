/**
 * Wczytanie / kompresja obrazów do notatki dziennika (base64 w HTML).
 */

const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MAX_EDGE_PX = 1920;
const JPEG_QUALITY = 0.86;

export type PreparedJournalImage = {
  src: string;
  alt: string;
  width: number | null;
};

export function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name);
}

/**
 * Kompresuje i zwraca data URL (JPEG/PNG/WebP zachowane gdy sensowne).
 */
export async function prepareJournalImageFile(file: File): Promise<PreparedJournalImage> {
  if (!isImageFile(file)) {
    throw new Error("Wybierz plik graficzny (PNG, JPG, WebP…).");
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("Obraz jest za duży (max ok. 12 MB przed kompresją).");
  }

  const bitmap = await createImageBitmap(file);
  let width = bitmap.width;
  let height = bitmap.height;
  const scale = Math.min(1, MAX_EDGE_PX / Math.max(width, height, 1));
  width = Math.max(1, Math.round(width * scale));
  height = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("Nie udało się przetworzyć obrazu.");
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const useJpeg = file.type === "image/jpeg" || file.type === "image/jpg" || file.type === "image/webp";
  const mime = useJpeg ? "image/jpeg" : "image/png";
  const src = canvas.toDataURL(mime, useJpeg ? JPEG_QUALITY : undefined);
  const alt = file.name.replace(/\.[^.]+$/, "") || "Screenshot";

  return { src, alt, width: width < 720 ? width : Math.min(width, 640) };
}

export async function prepareJournalImageFiles(files: FileList | File[]): Promise<PreparedJournalImage[]> {
  const list = Array.from(files).filter(isImageFile);
  const out: PreparedJournalImage[] = [];
  for (const file of list) {
    out.push(await prepareJournalImageFile(file));
  }
  return out;
}
