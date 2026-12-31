// pdf.js, as the reader of an organization's files takes it
// (packages/own-content readPdf.ts): it opens a PDF in a worker of its own.
// Web only, as pickFiles.ts is. Neither file is in the app's JavaScript: the
// web export copies both to /pdfjs/ (scripts/export-web.mjs), and they load
// when the first PDF is read. A PDF made to take forever is stopped: the
// worker is ended, since pdf.js itself waits until a step is done.
import { PdfRefused, type OpenedPdf, type PdfImage } from '@langquest-next/own-content';
import type * as PdfJs from 'pdfjs-dist';

const CODE = '/pdfjs/pdf.min.mjs';
const WORKER = '/pdfjs/pdf.worker.min.mjs';
/** For the program to arrive, on a slow connection too: 1.9 MB, about 0.5 MB as it is sent. */
const LOAD_MS = 120_000;
/** To open a file, and what each page adds, up to the most one file may take. */
const FILE_MS = 20_000;
const PAGE_ADDS_MS = 1_000;
const FILE_MOST_MS = 300_000;
/** One page alone. */
const PAGE_MS = 15_000;
/** The longest side of a picture taken out of a PDF: more than any screen shows of it. */
const LONGEST = 2400;

const waited = <T,>(work: Promise<T>, ms: number): Promise<T> => new Promise((ok, no) => {
  const timer = setTimeout(() => no(new Error(`not there after ${ms} ms`)), ms);
  work.then(ok, no).finally(() => clearTimeout(timer));
});

let loading: Promise<typeof PdfJs> | null = null;
/** Its own module, which sets `pdfjsLib` for the page. */
function program(): Promise<typeof PdfJs> {
  const w = window as unknown as { pdfjsLib?: typeof PdfJs };
  loading ??= new Promise((ok, no) => {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = CODE;
    script.onload = () => (w.pdfjsLib ? ok(w.pdfjsLib) : no(new Error(`${CODE} is not in this build`)));
    script.onerror = () => { loading = null; script.remove(); no(new Error(`${CODE} could not load`)); };
    document.head.appendChild(script);
  });
  return loading;
}

/** A worker that has said it is ready. */
function worker(): Promise<Worker> {
  return new Promise((ok, no) => {
    const w = new Worker(WORKER, { type: 'module' });
    w.addEventListener('message', (e: MessageEvent<{ sourceName?: string; action?: string } | null>) => { if (e.data?.sourceName === 'worker' && e.data.action === 'ready') ok(w); });
    w.addEventListener('error', () => { w.terminate(); no(new Error(`${WORKER} could not start`)); });
  });
}

/** A picture's points as a file: a photo as JPEG, one that is see-through or of few colors as PNG. */
async function toFile({ width, height, kind, data }: PdfImage): Promise<{ bytes: Uint8Array<ArrayBuffer>; ext: 'png' | 'jpg' } | null> {
  const points = new Uint8ClampedArray(width * height * 4);
  const colors = new Set<number>();
  let clear = false;
  for (let i = 0; i < width * height; i++) {
    const at = i * 4;
    if (kind === 1) {
      const v = data[Math.floor(i / width) * ((width + 7) >> 3) + ((i % width) >> 3)]! & (0x80 >> ((i % width) & 7)) ? 255 : 0;
      points[at] = points[at + 1] = points[at + 2] = v;
      points[at + 3] = 255;
    } else {
      const from = i * (kind === 2 ? 3 : 4);
      points[at] = data[from]!; points[at + 1] = data[from + 1]!; points[at + 2] = data[from + 2]!;
      points[at + 3] = kind === 2 ? 255 : data[from + 3]!;
      if (points[at + 3]! < 255) clear = true;
    }
    if (colors.size <= 256) colors.add((points[at]! << 16) | (points[at + 1]! << 8) | points[at + 2]!);
  }
  const whole = new OffscreenCanvas(width, height);
  whole.getContext('2d')!.putImageData(new ImageData(points, width, height), 0, 0);
  const by = Math.min(1, LONGEST / Math.max(width, height));
  const canvas = by === 1 ? whole : new OffscreenCanvas(Math.round(width * by), Math.round(height * by));
  if (canvas !== whole) canvas.getContext('2d')!.drawImage(whole, 0, 0, canvas.width, canvas.height);
  const photo = !clear && colors.size > 256;
  const blob = await canvas.convertToBlob(photo ? { type: 'image/jpeg', quality: 0.9 } : { type: 'image/png' });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: photo ? 'jpg' : 'png' };
}

export async function openPdf(bytes: Uint8Array<ArrayBuffer>): Promise<OpenedPdf> {
  let pdfjs: typeof PdfJs, port: Worker;
  try {
    [pdfjs, port] = await waited(Promise.all([program(), worker()]), LOAD_MS);
  } catch (e) { throw new PdfRefused('pdf_reader', { cause: e }); }

  // From here the time is the file's own.
  const started = performance.now();
  let fileEnds = started + FILE_MS, pageEnds = Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: (e: PdfRefused) => void = () => {};
  const stopped = new Promise<never>((_ok, no) => { stop = (e) => { port.terminate(); no(e); }; });
  stopped.catch(() => {});
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stop(new PdfRefused('pdf_slow')), Math.max(0, Math.min(fileEnds, pageEnds) - performance.now()));
  };
  port.addEventListener('error', () => stop(new PdfRefused('pdf_reader')));
  const within = <T,>(work: Promise<T>): Promise<T> => Promise.race([work, stopped]);
  arm();

  // Its pictures come as points, not as a canvas or a browser's own picture, so that the same one is known again.
  const task = pdfjs.getDocument({
    data: bytes, disableFontFace: true, useSystemFonts: false, fontExtraProperties: true, isOffscreenCanvasSupported: false, isImageDecoderSupported: false,
    verbosity: pdfjs.VerbosityLevel.ERRORS, worker: new pdfjs.PDFWorker({ port: port as unknown as null })
  });
  // The worker is ended first, so nothing waits for a step it is still in.
  const close = async () => { clearTimeout(timer); port.terminate(); void task.destroy().catch(() => {}); };
  try {
    const doc = await within(task.promise);
    fileEnds = started + Math.min(FILE_MOST_MS, FILE_MS + PAGE_ADDS_MS * doc.numPages);
    return {
      doc: doc as unknown as OpenedPdf['doc'], ops: pdfjs.OPS, within, toFile, close,
      startPage: () => { pageEnds = performance.now() + PAGE_MS; arm(); }
    };
  } catch (e) {
    await close();
    if (e instanceof PdfRefused) throw e;
    throw new PdfRefused((e as Error).name === 'PasswordException' ? 'pdf_locked' : 'broken', { cause: e });
  }
}
