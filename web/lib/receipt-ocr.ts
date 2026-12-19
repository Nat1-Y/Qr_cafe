import type { Worker } from "tesseract.js";

let workerPromise: Promise<Worker> | null = null;
let queue: Promise<unknown> = Promise.resolve();

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, PSM } = await import("tesseract.js");
      const worker = await createWorker("eng");
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
        user_defined_dpi: "300",
      });
      return worker;
    })();
  }
  return workerPromise;
}

async function receiptCanvas(file: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file);
  const scale = Math.max(2, 1200 / Math.max(1, bmp.width));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bmp.close();
    throw new Error("Couldn't read this picture.");
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas;
}

/** Reads the printed words on a receipt screenshot. Empty string when OCR can't run. */
export async function ocrReceipt(file: Blob): Promise<string> {
  const run = queue.then(async () => {
    const canvas = await receiptCanvas(file);
    const worker = await getWorker();
    const { data } = await worker.recognize(canvas);
    return data.text ?? "";
  });
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  try {
    return await run;
  } catch {
    return "";
  }
}
