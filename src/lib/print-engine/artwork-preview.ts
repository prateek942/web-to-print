"use client";

import {
  normalizeSvgMarkup,
  type SupportedArtworkFormat,
} from "./index";

export interface PreparedArtworkAsset {
  artworkUrl?: string;
  naturalWidth: number;
  naturalHeight: number;
  previewMode: "png" | "svg" | "pdf_canvas" | "fallback";
  fallbackReason?: string;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not read file as data URL."));
      }
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error("Failed reading uploaded file."));
    reader.readAsDataURL(file);
  });
}

function measureImageDimensions(
  src: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth > 0 ? img.naturalWidth : 100,
        height: img.naturalHeight > 0 ? img.naturalHeight : 100,
      });
    };
    img.onerror = () => resolve({ width: 100, height: 100 });
    img.src = src;
  });
}

async function renderPdfFirstPageToDataUrl(
  arrayBuffer: ArrayBuffer
): Promise<{ dataUrl: string; width: number; height: number }> {
  const pdfjs = await import("pdfjs-dist");
  if (pdfjs.GlobalWorkerOptions) {
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  }

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(arrayBuffer),
    useWorkerFetch: false,
  });
  const pdf = await loadingTask.promise;
  const page = await pdf.getPage(1);

  const baseViewport = page.getViewport({ scale: 1 });
  const targetMaxPx = 900;
  const scale = Math.min(
    2.5,
    Math.max(0.5, targetMaxPx / Math.max(1, baseViewport.width, baseViewport.height))
  );
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("2D canvas context is unavailable for PDF rendering.");
  }

  await page.render({
    canvas,
    canvasContext: context,
    viewport,
  }).promise;

  const dataUrl = canvas.toDataURL("image/png");
  await loadingTask.destroy();

  return {
    dataUrl,
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Prepares an uploaded artwork file (PNG, SVG, PDF, or AI) for persistent visual
 * rendering on the designer SVG canvas and in saved proof snapshots.
 */
export async function prepareUploadedArtworkAsset(
  file: File,
  format: SupportedArtworkFormat
): Promise<PreparedArtworkAsset> {
  if (format === "PNG") {
    const dataUrl = await readFileAsDataUrl(file);
    const dims = await measureImageDimensions(dataUrl);
    return {
      artworkUrl: dataUrl,
      naturalWidth: dims.width,
      naturalHeight: dims.height,
      previewMode: "png",
    };
  }

  if (format === "SVG") {
    const svgText = await file.text();
    const normalized = normalizeSvgMarkup(svgText);
    return {
      artworkUrl: normalized.dataUrl,
      naturalWidth: normalized.width,
      naturalHeight: normalized.height,
      previewMode: "svg",
    };
  }

  if (format === "PDF") {
    try {
      const buffer = await file.arrayBuffer();
      const rendered = await renderPdfFirstPageToDataUrl(buffer);
      return {
        artworkUrl: rendered.dataUrl,
        naturalWidth: rendered.width,
        naturalHeight: rendered.height,
        previewMode: "pdf_canvas",
      };
    } catch (err) {
      return {
        naturalWidth: 140,
        naturalHeight: 100,
        previewMode: "fallback",
        fallbackReason:
          err instanceof Error
            ? err.message
            : "PDF preview could not be rendered in browser.",
      };
    }
  }

  // Adobe Illustrator (.ai): modern CS+ .ai files are PDF-compatible internally (%PDF-)
  try {
    const buffer = await file.arrayBuffer();
    const header = new TextDecoder("ascii").decode(
      new Uint8Array(buffer.slice(0, 8))
    );
    if (header.startsWith("%PDF-")) {
      const rendered = await renderPdfFirstPageToDataUrl(buffer);
      return {
        artworkUrl: rendered.dataUrl,
        naturalWidth: rendered.width,
        naturalHeight: rendered.height,
        previewMode: "pdf_canvas",
      };
    }
  } catch {
    // Legacy PostScript .ai or non-PDF .ai falls through cleanly to fallback card
  }

  return {
    naturalWidth: 140,
    naturalHeight: 100,
    previewMode: "fallback",
    fallbackReason:
      "PostScript .AI file — vector metadata attached; raster preview unavailable.",
  };
}
