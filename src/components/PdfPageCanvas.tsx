import {useEffect, useRef, useState} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import type {ReaderTheme} from '../types/book';

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy | null;
  pageNumber: number; // 1-based
  theme: ReaderTheme;
}

export function PdfPageCanvas({pdfDoc, pageNumber, theme}: PdfPageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [rendering, setRendering] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let renderTask: {cancel: () => void; promise: Promise<void>} | null = null;

    async function render() {
      if (!pdfDoc || !canvasRef.current || !containerRef.current) return;
      if (pageNumber < 1 || pageNumber > pdfDoc.numPages) return;
      setRendering(true);
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const rect = containerRef.current.getBoundingClientRect();
        const availW = Math.max(260, rect.width - 16);
        const availH = Math.max(320, rect.height - 16);

        const baseViewport = page.getViewport({scale: 1});
        const fitScale = Math.min(availW / baseViewport.width, availH / baseViewport.height);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({scale: fitScale * dpr});

        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

        const task = page.render({canvasContext: ctx, viewport, canvas});
        renderTask = task;
        await task.promise;
        if (!cancelled) setRendering(false);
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
  }, [pdfDoc, pageNumber]);

  const filterStyle =
    theme === 'night' || theme === 'oled'
      ? 'invert(0.88) hue-rotate(180deg) sepia(0.18) contrast(0.92)'
      : theme === 'sepia'
        ? 'sepia(0.32) contrast(0.96)'
        : 'sepia(0.12)';

  return (
    <div
      ref={containerRef}
      className="relative flex h-full w-full items-center justify-center overflow-hidden p-2"
    >
      <canvas
        ref={canvasRef}
        style={{filter: filterStyle}}
        className={`max-h-full max-w-full rounded-[2px] shadow-xs transition-opacity duration-200 ${
          rendering ? 'opacity-50' : 'opacity-100'
        }`}
      />
    </div>
  );
}
