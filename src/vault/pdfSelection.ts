import { loadPdfJs, type App, type TFile } from "obsidian";
import { PDFDocument } from "pdf-lib";

interface Bookmark {
  title: string;
  dest: string | unknown[] | null;
  items: Bookmark[];
}

interface Viewport { width: number; height: number }
interface DocumentProxy {
  numPages: number;
  getOutline(): Promise<Bookmark[] | null>;
  getDestination(name: string): Promise<unknown[] | null>;
  getPageIndex(ref: object): Promise<number>;
  getAttachments(): Promise<Record<string, unknown> | Map<string, unknown> | null>;
  extractPages?(ranges: { document: null; includePages: number[][] }[]): Promise<Uint8Array | null>;
  getPage(number: number): Promise<{
    view: number[];
    getViewport(options: { scale: number }): Viewport;
    render(options: { canvas: HTMLCanvasElement; canvasContext: CanvasRenderingContext2D; viewport: Viewport; background: string }): { promise: Promise<void> };
    cleanup(): void;
  }>;
}

async function withPdfJs<T>(bytes: Uint8Array, read: (doc: DocumentProxy) => Promise<T>): Promise<T> {
  const lib = await loadPdfJs() as {
    getDocument(options: { data: Uint8Array }): { promise: Promise<DocumentProxy>; destroy(): Promise<void> };
  };
  const task = lib.getDocument({ data: Uint8Array.from(bytes) });
  try {
    return await read(await task.promise);
  } finally {
    await task.destroy();
  }
}

// Older Obsidian PDF.js versions have no page editor. Rendering preserves scans,
// diagrams and decrypted page content without following outbound link destinations.
async function renderPages(doc: DocumentProxy, from: number, to: number) {
  const excerpt = await PDFDocument.create();
  for (let i = from; i <= to; i++) {
    const page = await doc.getPage(i);
    const canvas = document.createElement("canvas");
    try {
      const { width, height } = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2, 2400 / Math.max(width, height)) });
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not render PDF page " + i);
      await page.render({ canvas, canvasContext: context, viewport, background: "white" }).promise;
      const image = await excerpt.embedJpg(canvas.toDataURL("image/jpeg", 0.94));
      excerpt.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
    } finally {
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
  }
  return excerpt.save();
}

interface PageSource {
  totalPages: number;
  extract(from: number, to: number): Promise<Uint8Array>;
}

/** Open once for consumers that split an entire document into consecutive chunks. */
export async function withPdfPageSource<T>(bytes: Uint8Array, read: (source: PageSource) => Promise<T>): Promise<T> {
  const plain = await PDFDocument.load(bytes).catch(() => null);
  if (plain && plain.getPages().every(page => !page.node.Annots()?.size())) {
    return read({
      totalPages: plain.getPageCount(),
      async extract(from, to) {
        const excerpt = await PDFDocument.create();
        const indices = Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i);
        for (const page of await excerpt.copyPages(plain, indices)) excerpt.addPage(page);
        return excerpt.save();
      },
    });
  }
  return withPdfJs(bytes, async doc => {
    const attachments = doc.extractPages ? await doc.getAttachments() : null;
    const hasAttachments = attachments instanceof Map ? attachments.size > 0 : Object.keys(attachments ?? {}).length > 0;
    return read({
      totalPages: doc.numPages,
      async extract(from, to) {
        if (doc.extractPages && !hasAttachments) {
          try {
            const data = await doc.extractPages([{ document: null, includePages: [[from - 1, to - 1]] }]);
            if (data?.length) return data;
          } catch {
            // Some host versions can display a page that their editor cannot export.
          }
        }
        return renderPages(doc, from, to);
      },
    });
  });
}

export async function slicePdfPages(bytes: Uint8Array, startPage?: number, endPage?: number) {
  return withPdfPageSource(bytes, async source => {
    const from = startPage ?? 1;
    const to = Math.min(endPage ?? source.totalPages, source.totalPages);
    if (from > source.totalPages) throw new RangeError(`startPage ${from} exceeds the PDF's ${source.totalPages} pages`);
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) throw new RangeError("Invalid PDF page range");
    return { bytes: await source.extract(from, to), from, to };
  });
}

async function bookmarkLocation(doc: DocumentProxy, bookmark: Bookmark) {
  const dest = typeof bookmark.dest === "string" ? await doc.getDestination(bookmark.dest) : bookmark.dest;
  const target = dest?.[0];
  const index = typeof target === "object" && target !== null ? await doc.getPageIndex(target) : target;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= doc.numPages) {
    throw new Error("The PDF bookmark has no readable page destination. Try a page range.");
  }
  const mode = (dest?.[1] as { name?: string } | null)?.name;
  const top = mode === "XYZ" ? dest?.[3] : mode === "FitH" || mode === "FitBH" ? dest?.[2] : undefined;
  return { page: index + 1, top: typeof top === "number" ? top : undefined };
}

function normalizeTitle(title: string) {
  return title.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Bound a section by the next bookmark at the same or a shallower level. */
export async function findPdfSection(app: App, file: TFile, section: string): Promise<{ startPage: number; endPage: number }> {
  return withPdfJs(new Uint8Array(await app.vault.readBinary(file)), async doc => {
    const tree = await doc.getOutline();
    if (!tree?.length) throw new Error("The PDF has no bookmarks. Read the contents page or specify a page range.");
    const entries: { item: Bookmark; depth: number }[] = [];
    const pending = tree.map(item => ({ item, depth: 0 })).reverse();
    while (pending.length) {
      const entry = pending.pop()!;
      entries.push(entry);
      for (let i = entry.item.items.length - 1; i >= 0; i--) pending.push({ item: entry.item.items[i], depth: entry.depth + 1 });
    }
    const wanted = normalizeTitle(section);
    let matches = entries.filter(({ item }) => normalizeTitle(item.title) === wanted);
    if (!matches.length) {
      matches = entries.filter(({ item }) => normalizeTitle(item.title).replace(/^(?:chapter\s+)?\d+(?:\.\d+)*[.:)]?\s+/, "") === wanted);
    }
    if (matches.length !== 1) throw new Error(matches.length
      ? "Multiple PDF bookmarks match this section. Specify a page range."
      : "No PDF bookmark matches this section. Read the contents page or specify a page range.");
    const match = matches[0];
    const index = entries.indexOf(match);
    const next = entries.slice(index + 1).find(entry => entry.depth <= match.depth);
    const { page: startPage } = await bookmarkLocation(doc, match.item);
    if (!next) return { startPage, endPage: doc.numPages };
    const boundary = await bookmarkLocation(doc, next.item);
    if (boundary.page < startPage) throw new Error("The PDF bookmarks are out of page order. Specify a page range.");
    // An explicit destination partway down a page may share it with the preceding section.
    let endPage = Math.max(startPage, boundary.page - 1);
    if (boundary.top !== undefined && boundary.page > startPage) {
      const page = await doc.getPage(boundary.page);
      if (boundary.top < page.view[3]) endPage = boundary.page;
    }
    return { startPage, endPage };
  });
}
