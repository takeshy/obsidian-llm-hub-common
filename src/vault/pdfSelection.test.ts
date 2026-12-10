import { readFileSync } from "node:fs";
import { PDFDocument, PDFName } from "pdf-lib";
import * as obsidian from "obsidian";
import { afterEach, expect, it, vi } from "vitest";
import { slicePdfPages } from "./pdfSelection.js";

afterEach(() => vi.restoreAllMocks());

async function linkedPdf() {
  const source = await PDFDocument.create();
  const selected = source.addPage(), outside = source.addPage();
  const link = source.context.obj({ Type: "Annot", Subtype: "Link", Dest: [outside.ref, "Fit"] });
  selected.node.set(PDFName.of("Annots"), source.context.obj([source.context.register(link)]));
  return source.save();
}

it.each(["encrypted", "linked"])("exports %s pages through the PDF.js editor", async kind => {
  const input = kind === "linked" ? await linkedPdf() : readFileSync(new URL("./fixtures/readable-encrypted.pdf", import.meta.url));
  const output = await PDFDocument.create();
  output.addPage().drawText("Selected page");
  const saved = await output.save();
  const extractPages = vi.fn(async () => saved);
  const destroy = vi.fn(async () => {});
  vi.spyOn(obsidian, "loadPdfJs").mockResolvedValue({
    getDocument: () => ({ promise: Promise.resolve({ numPages: 2, getAttachments: async () => null, extractPages }), destroy }),
  });
  expect(await slicePdfPages(input, 1, 1)).toEqual({ bytes: saved, from: 1, to: 1 });
  expect(extractPages).toHaveBeenCalledWith([{ document: null, includePages: [[0, 0]] }]);
  expect(destroy).toHaveBeenCalledOnce();
});
