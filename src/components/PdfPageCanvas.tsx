import {useEffect, useRef, useState} from 'react';
import type {PDFDocumentProxy, PDFPageProxy} from 'pdfjs-dist';
import {Loader2} from 'lucide-react';
import type {ReaderTheme} from '../types/book';

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy | null;
  pageNumber: number; // 1-based
  theme: ReaderTheme;
  paperBg: string;
  inkColor: string;
  zoom?: number;
}

interface CropBox {
  left: number; // normalized [0..1]
  top: number;
  right: number;
  bottom: number;
}

const FULL_CROP: CropBox = {left: 0, top: 0, right: 1, bottom: 1};

// Per-document WeakMap cache for detected editorial crop boxes (auto-freed when PDF closes)
const cropBoxCache = new WeakMap<PDFDocumentProxy, Map<number, CropBox>>();
const cropProbeInFlight = new WeakMap<PDFDocumentProxy, Map<number, Promise<CropBox>>>();

// Precompute crisp print-ink contrast LUT once:
// - Snaps near-white scan/margin fog (>= 242) to pure paper (1.0)
// - Deepens thin anti-aliased Arabic strokes & diacritics (gamma 1.45) so text is crisp, not fuzzy
const INK_CRISP_LUT = (() => {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    if (i >= 242) {
      lut[i] = 1;
    } else if (i <= 36) {
      lut[i] = 0;
    } else {
      const n = (i - 36) / (242 - 36);
      lut[i] = Math.pow(n, 1.45);
    }
  }
  return lut;
})();

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [248, 242, 228];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/**
 * Fast low-res ink bounding-box probe (~10ms, cached per page) to trim excessive Word/A4 whitespace
 * margins so PDF book text fills the reading sheet comfortably without over-zooming short pages.
 */
async function detectEditorialCropBox(
  pdfDoc: PDFDocumentProxy,
  page: PDFPageProxy,
  pageNumber: number,
): Promise<CropBox> {
  let docMap = cropBoxCache.get(pdfDoc);
  if (!docMap) {
    docMap = new Map<number, CropBox>();
    cropBoxCache.set(pdfDoc, docMap);
  }
  const cached = docMap.get(pageNumber);
  if (cached) return cached;

  let inflightMap = cropProbeInFlight.get(pdfDoc);
  if (!inflightMap) {
    inflightMap = new Map<number, Promise<CropBox>>();
    cropProbeInFlight.set(pdfDoc, inflightMap);
  }
  const existingPromise = inflightMap.get(pageNumber);
  if (existingPromise) return existingPromise;

  const probePromise = (async (): Promise<CropBox> => {
    try {
    const baseVp = page.getViewport({scale: 1});
    const probeScale = Math.min(0.4, 240 / Math.max(1, baseVp.width));
    const probeVp = page.getViewport({scale: probeScale});
    const pw = Math.max(16, Math.ceil(probeVp.width));
    const ph = Math.max(16, Math.ceil(probeVp.height));

    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = pw;
    probeCanvas.height = ph;
    const pctx = probeCanvas.getContext('2d', {willReadFrequently: true});
    if (!pctx) {
      docMap.set(pageNumber, FULL_CROP);
      return FULL_CROP;
    }

    pctx.fillStyle = '#FFFFFF';
    pctx.fillRect(0, 0, pw, ph);
    await page.render({canvasContext: pctx, viewport: probeVp, canvas: probeCanvas}).promise;

    const {data} = pctx.getImageData(0, 0, pw, ph);

    // Ignore outermost 2.5% border strip so faint scan edges/lines never block margin trimming
    const insetX = Math.max(2, Math.floor(pw * 0.025));
    const insetY = Math.max(2, Math.floor(ph * 0.025));

    const rowDark = new Uint16Array(ph);
    const colDark = new Uint16Array(pw);
    let totalDark = 0;

    for (let y = insetY; y < ph - insetY; y++) {
      const rowOffset = y * pw * 4;
      for (let x = insetX; x < pw - insetX; x++) {
        const idx = rowOffset + x * 4;
        const lum = (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
        if (lum < 228) {
          rowDark[y]++;
          colDark[x]++;
          totalDark++;
        }
      }
    }

    // Blank page or almost no ink
    if (totalDark < 16) {
      docMap.set(pageNumber, FULL_CROP);
      return FULL_CROP;
    }

    let minX = pw;
    let maxX = 0;
    let minY = ph;
    let maxY = 0;

    for (let x = insetX; x < pw - insetX; x++) {
      if (colDark[x] >= 2) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    for (let y = insetY; y < ph - insetY; y++) {
      if (rowDark[y] >= 2) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }

    if (maxX <= minX || maxY <= minY) {
      docMap.set(pageNumber, FULL_CROP);
      return FULL_CROP;
    }

    const rawLeft = minX / pw;
    const rawRight = (maxX + 1) / pw;
    const rawTop = minY / ph;
    const rawBottom = (maxY + 1) / ph;
    const rawW = rawRight - rawLeft;
    const rawH = rawBottom - rawTop;

    // Full-bleed cover or already tightly-framed scan -> keep untouched
    if (rawW > 0.91 && rawH > 0.89) {
      docMap.set(pageNumber, FULL_CROP);
      return FULL_CROP;
    }

    // Generous editorial breathing margins around detected ink
    let left = Math.max(0, rawLeft - 0.032);
    let right = Math.min(1, rawRight + 0.032);
    let top = Math.max(0, rawTop - 0.03);
    let bottom = Math.min(1, rawBottom + 0.032);

    // Prevent sparse pages (chapter title / short poem) from over-zooming into oversized letters
    const minCropW = 0.62;
    if (right - left < minCropW) {
      const centerX = (left + right) / 2;
      left = Math.max(0, centerX - minCropW / 2);
      right = Math.min(1, left + minCropW);
      left = Math.max(0, right - minCropW);
    }

    // Keep short chapter-end pages anchored naturally near the top at consistent body font size
    const minCropH = 0.72;
    if (bottom - top < minCropH) {
      bottom = Math.min(1, top + minCropH);
      if (bottom - top < minCropH) {
        top = Math.max(0, bottom - minCropH);
      }
    }

      const box: CropBox = {left, top, right, bottom};
      docMap.set(pageNumber, box);
      return box;
    } catch {
      docMap.set(pageNumber, FULL_CROP);
      return FULL_CROP;
    } finally {
      inflightMap.delete(pageNumber);
    }
  })();

  inflightMap.set(pageNumber, probePromise);
  return probePromise;
}

/**
 * Single-pass archival paper & ink shader:
 * - Maps neutral text/paper pixels through INK_CRISP_LUT directly between inkColor and paperBg
 *   (crystal-clear dark strokes, zero fuzzy gray halos, zero white box on all 4 themes).
 * - Preserves colored book covers/diagrams cleanly without distorting their hues.
 */
function applyArchivalPaperAndInk(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  paperBg: string,
  inkColor: string,
  isDarkTheme: boolean,
) {
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const [bgR, bgG, bgB] = parseHexRgb(paperBg);
  const [inkR, inkG, inkB] = parseHexRgb(inkColor);
  const diffR = bgR - inkR;
  const diffG = bgG - inkG;
  const diffB = bgB - inkB;
  const bgScaleR = bgR / 255;
  const bgScaleG = bgG / 255;
  const bgScaleB = bgB / 255;

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];

    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;

    if (maxC - minC < 28) {
      // Text & monochrome ink: sharpen stroke contrast & map cleanly onto exact book paper/ink
      const lum = (r * 77 + g * 150 + b * 29) >> 8;
      const t = INK_CRISP_LUT[lum];
      d[i] = (inkR + diffR * t + 0.5) | 0;
      d[i + 1] = (inkG + diffG * t + 0.5) | 0;
      d[i + 2] = (inkB + diffB * t + 0.5) | 0;
    } else if (isDarkTheme) {
      // Colored artwork/headings on dark paper: soften brightness while keeping readable hue
      d[i] = Math.min(255, bgR + ((255 - r) * 0.72) | 0);
      d[i + 1] = Math.min(255, bgG + ((255 - g) * 0.72) | 0);
      d[i + 2] = Math.min(255, bgB + ((255 - b) * 0.72) | 0);
    } else {
      // Colored artwork/headings on cream/sepia paper: gently warm onto book paper tone
      d[i] = (r * bgScaleR + 0.5) | 0;
      d[i + 1] = (g * bgScaleG + 0.5) | 0;
      d[i + 2] = (b * bgScaleB + 0.5) | 0;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

export function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  theme,
  paperBg,
  inkColor,
  zoom = 1,
}: PdfPageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [rendering, setRendering] = useState(true);
  const [hasPaintedOnce, setHasPaintedOnce] = useState(false);
  const [containerSize, setContainerSize] = useState({width: 0, height: 0});

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      if (nextW > 60 && nextH > 80) {
        setContainerSize((prev) =>
          Math.abs(prev.width - nextW) > 2 || Math.abs(prev.height - nextH) > 2
            ? {width: nextW, height: nextH}
            : prev,
        );
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let renderTask: {cancel: () => void; promise: Promise<void>} | null = null;

    async function render() {
      if (!pdfDoc || !canvasRef.current || !containerRef.current) return;
      if (pageNumber < 1 || pageNumber > pdfDoc.numPages) return;
      if (containerSize.width < 60 || containerSize.height < 80) return;

      setRendering(true);
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        // 1. Detect & cache smart editorial crop box (trims oversized A4/Word margins)
        const crop = await detectEditorialCropBox(pdfDoc, page, pageNumber);
        if (cancelled) return;

        const padX = zoom > 1 ? 8 : 14;
        const padY = zoom > 1 ? 6 : 10;
        const availW = Math.max(220, containerSize.width - padX);
        const availH = Math.max(280, containerSize.height - padY);

        const baseViewport = page.getViewport({scale: 1});
        const cropWFrac = Math.max(0.1, crop.right - crop.left);
        const cropHFrac = Math.max(0.1, crop.bottom - crop.top);
        const cropPtW = baseViewport.width * cropWFrac;
        const cropPtH = baseViewport.height * cropHFrac;

        const fitScale = Math.min(availW / cropPtW, availH / cropPtH) * zoom;
        const displayW = Math.max(1, Math.round(cropPtW * fitScale));
        const displayH = Math.max(1, Math.round(cropPtH * fitScale));

        // 2. High-DPI vector supersampling (minimum 2.75x even on 1x displays) for razor-sharp Arabic dots & curves
        const nativeDpr = window.devicePixelRatio || 1;
        const targetDpr = Math.min(3, Math.max(nativeDpr * 1.35, 2.75));
        const maxDimCap = Math.min(2400 / displayW, 3200 / displayH);
        const renderDpr = Math.max(1.5, Math.min(targetDpr, maxDimCap));

        const totalScale = fitScale * renderDpr;
        const pixelW = Math.max(1, Math.ceil(displayW * renderDpr));
        const pixelH = Math.max(1, Math.ceil(displayH * renderDpr));
        const offsetX = -Math.round(crop.left * baseViewport.width * totalScale);
        const offsetY = -Math.round(crop.top * baseViewport.height * totalScale);

        const viewport = page.getViewport({
          scale: totalScale,
          offsetX,
          offsetY,
        });

        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d', {alpha: false, willReadFrequently: true});
        if (!ctx) return;

        canvas.width = pixelW;
        canvas.height = pixelH;
        canvas.style.width = `${displayW}px`;
        canvas.style.height = `${displayH}px`;

        // Paint pure white base before PDF.js vector rasterization
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, pixelW, pixelH);
        ctx.restore();

        const task = page.render({canvasContext: ctx, viewport, canvas});
        renderTask = task;
        await task.promise;
        if (cancelled) return;

        // 3. Apply crisp print-ink contrast & exact Waraq book paper tinting
        const isDarkTheme = theme === 'night' || theme === 'oled';
        applyArchivalPaperAndInk(ctx, pixelW, pixelH, paperBg, inkColor, isDarkTheme);

        setHasPaintedOnce(true);
        setRendering(false);

        // Pre-warm next page & its crop box in background for instant page turns
        if (pageNumber < pdfDoc.numPages) {
          void pdfDoc
            .getPage(pageNumber + 1)
            .then((nextPage) => detectEditorialCropBox(pdfDoc, nextPage, pageNumber + 1))
            .catch(() => {});
        }
      } catch {
        if (!cancelled) setRendering(false);
      }
    }

    void render();
    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // ignore cancel errors
      }
    };
  }, [pdfDoc, pageNumber, containerSize.width, containerSize.height, zoom, theme, paperBg, inkColor]);

  const isZoomed = zoom > 1.02;

  return (
    <div
      ref={containerRef}
      className={`relative flex h-full w-full px-1.5 py-1 ${
        isZoomed
          ? 'overflow-auto items-start justify-start touch-pan-x touch-pan-y'
          : 'overflow-hidden items-center justify-center'
      }`}
    >
      {(!pdfDoc || (!hasPaintedOnce && rendering)) && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 opacity-65">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--accent-primary)]" />
          <span className="text-xs">جارٍ تجهيز الصفحة بدقة عالية...</span>
        </div>
      )}
      <canvas
        ref={canvasRef}
        className={`transition-opacity duration-150 ${
          isZoomed ? 'shrink-0 m-auto' : 'max-h-full max-w-full'
        } ${rendering && !hasPaintedOnce ? 'opacity-0' : rendering ? 'opacity-85' : 'opacity-100'}`}
      />
    </div>
  );
}

