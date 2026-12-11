import React, { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;

export type PageSize = { width: number; height: number };

type PdfjsCanvasProps = {
  data: ArrayBuffer | null;
  page: number;
  zoom: number;
  rotation: number;
  fitMode: boolean;
  onPageCount: (count: number) => void;
  onFitZoom?: (zoom: number) => void;
  onPageSize?: (size: PageSize) => void;
  overlay?: React.ReactNode;
};

const PdfjsCanvas: React.FC<PdfjsCanvasProps> = ({
  data,
  page,
  zoom,
  rotation,
  fitMode,
  onPageCount,
  onFitZoom,
  onPageSize,
  overlay,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [pageSize, setPageSize] = useState<PageSize>({ width: 0, height: 0 });

  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjs.PDFDocumentLoadingTask | null = null;
    let renderTask: pdfjs.RenderTask | null = null;

    async function render() {
      if (!data || !canvasRef.current) return;
      setLoading(true);
      setError(null);
      try {
        loadingTask = pdfjs.getDocument({ data: data.slice(0) });
        const pdf = await loadingTask.promise;
        if (cancelled) return;
        onPageCount(pdf.numPages);

        const pageIndex = Math.min(Math.max(page, 1), pdf.numPages);
        const pdfPage = await pdf.getPage(pageIndex);

        let scale = zoom;
        if (fitMode && containerRef.current) {
          const base = pdfPage.getViewport({ scale: 1, rotation: rotation });
          const width = containerRef.current.clientWidth || base.width;
          scale = Math.max(0.5, Math.min(3, (width - 24) / base.width));
          onFitZoom?.(Number(scale.toFixed(2)));
        }

        const viewport = pdfPage.getViewport({ scale, rotation });
        const canvas = canvasRef.current;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unsupported');

        // HiDPI: render into a denser bitmap, but keep CSS size = viewport so the
        // annotation overlay (CSS pixels) stays locked to the visible page.
        const outputScale = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
        const cssWidth = Math.floor(viewport.width);
        const cssHeight = Math.floor(viewport.height);
        canvas.width = Math.floor(cssWidth * outputScale);
        canvas.height = Math.floor(cssHeight * outputScale);
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, canvas.width, canvas.height);

        const size = { width: cssWidth, height: cssHeight };
        setPageSize(size);
        onPageSize?.(size);

        const transform =
          outputScale !== 1 ? ([outputScale, 0, 0, outputScale, 0, 0] as const) : undefined;

        renderTask = pdfPage.render({
          canvasContext: context,
          viewport,
          ...(transform ? { transform: [...transform] } : {}),
        });
        await renderTask.promise;
      } catch (err) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Failed to render PDF';
        if (!/cancelled/i.test(message)) setError(message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void render();
    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        /* ignore */
      }
      try {
        void loadingTask?.destroy();
      } catch {
        /* ignore */
      }
    };
  }, [data, page, zoom, rotation, fitMode, onPageCount, onFitZoom, onPageSize]);

  return (
    <div
      ref={containerRef}
      className="relative flex min-h-[320px] flex-1 items-start justify-center overflow-auto bg-gray-200 p-3 dark:bg-gray-950"
      data-testid="docviewer-canvas"
    >
      {loading && (
        <p className="absolute mt-4 text-sm text-gray-600 dark:text-gray-300" role="status">
          Loading document…
        </p>
      )}
      {error && (
        <p className="text-sm text-amber-700 dark:text-amber-300" role="alert">
          {error}
        </p>
      )}
      {/* No max-w-full: CSS shrink desyncs canvas from overlay and shifts marks on zoom. */}
      <div
        className="relative inline-block bg-white shadow"
        style={
          pageSize.width > 0
            ? { width: pageSize.width, height: pageSize.height }
            : undefined
        }
      >
        <canvas ref={canvasRef} className="block bg-white" />
        {pageSize.width > 0 && overlay}
      </div>
    </div>
  );
};

export default PdfjsCanvas;
