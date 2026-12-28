import { tidyName } from "./highlight-shot";

/**
 * Reads short names out of pictures, on this device. The reader is large, so it's only fetched when there
 * is something to read, and it comes from this site (see scripts/reader.mjs), never from anyone else's.
 */
export async function readNames(pictures: (HTMLCanvasElement | null)[], onName: (i: number, name: string) => void): Promise<void> {
  if (!pictures.some((p) => p)) return;
  const { createWorker, PSM } = await import("tesseract.js");
  const at = `${location.origin}/reader`;
  const worker = await createWorker("eng", 1, {
    workerPath: `${at}/worker.min.js`, workerBlobURL: false, corePath: `${at}/core.wasm.js`, langPath: at,
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, user_defined_dpi: "150" });
    for (const [i, p] of pictures.entries()) {
      if (!p) continue;
      const { data } = await worker.recognize(p);
      onName(i, tidyName(data.text, data.confidence));
      p.width = 0;
    }
  } finally { await worker.terminate(); }
}
