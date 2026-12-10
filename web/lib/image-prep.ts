// Shrinks a picture the owner picked (often a 5–12 MB phone photo) to what
// the guest page needs, right in the browser, before it's uploaded: a 4:3 dish
// photo or a square logo, a few dozen KB as WebP. Upload is then quick on café
// Wi-Fi and guests' phones load the menu fast.

export const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

export type ImageShape =
  /** Menu photo: fills a 4:3 frame (cropped from the middle). */
  | { kind: "photo"; width: number; height: number }
  /** Logo: the whole picture fits inside a square, on a transparent background. */
  | { kind: "logo"; size: number }
  /** A payment receipt screenshot: all of it, uncropped, small enough to upload but still readable. */
  | { kind: "receipt"; maxSide: number };

export const PHOTO_SHAPE: ImageShape = { kind: "photo", width: 1000, height: 750 };
export const LOGO_SHAPE: ImageShape = { kind: "logo", size: 512 };
export const RECEIPT_SHAPE: ImageShape = { kind: "receipt", maxSide: 1600 };

export class ImagePrepError extends Error {}

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  // createImageBitmap also turns phone photos the right way up (EXIF).
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // fall back to <img> (e.g. Safari opening HEIC)
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new ImagePrepError("That picture couldn't be opened. Try a JPG or PNG.");
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Resize and crop a picked file for the guest page; resolves to the upload-ready image. */
export async function prepareImage(file: File, shape: ImageShape): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new ImagePrepError("Choose a picture (JPG, PNG or WebP).");
  if (file.size > MAX_SOURCE_BYTES) throw new ImagePrepError("That picture is too big. Choose one under 25 MB.");

  const img = await decode(file);
  try {
    if (!img.width || !img.height) throw new ImagePrepError("That picture couldn't be opened. Try a JPG or PNG.");
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ImagePrepError("This browser can't use pictures. Try another browser.");
    ctx.imageSmoothingQuality = "high";

    if (shape.kind === "photo") {
      // Cover: crop the middle of the picture to the frame's shape (4:3)…
      const ratio = shape.width / shape.height;
      let sw = img.width;
      let sh = img.height;
      if (sw / sh > ratio) sw = sh * ratio;
      else sh = sw / ratio;
      // …and shrink it to the frame, never enlarging a small photo.
      canvas.width = Math.max(1, Math.round(Math.min(shape.width, sw)));
      canvas.height = Math.max(1, Math.round(canvas.width / ratio));
      ctx.drawImage(img.source, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
    } else if (shape.kind === "receipt") {
      // The whole receipt, never enlarged: its numbers must stay readable.
      const scale = Math.min(1, shape.maxSide / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
    } else {
      // Contain: the whole logo, centred, with a little breathing room so the
      // round frame on the guest page doesn't clip its corners.
      const size = Math.min(shape.size, Math.max(img.width, img.height));
      canvas.width = size;
      canvas.height = size;
      const inner = size * 0.84;
      const scale = Math.min(inner / img.width, inner / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img.source, (size - w) / 2, (size - h) / 2, w, h);
    }

    // WebP keeps photos small and logos' transparency; browsers that can't
    // encode it fall back (JPEG for photos, PNG for logos).
    const webp = await toBlob(canvas, "image/webp", 0.82);
    if (webp && webp.type === "image/webp") return webp;
    const fallback = await toBlob(canvas, shape.kind === "logo" ? "image/png" : "image/jpeg", 0.85);
    if (!fallback) throw new ImagePrepError("We couldn't use that picture. Try another one.");
    return fallback;
  } finally {
    img.close();
  }
}
