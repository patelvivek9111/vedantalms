import React, { useCallback, useEffect, useState } from 'react';
import DocViewerNavBar from './DocViewerNavBar';
import PdfjsCanvas from './PdfjsCanvas';
import AnnotationToolbar, { type AnnotationTool } from './AnnotationToolbar';
import AnnotationOverlay from './AnnotationOverlay';
import CommentSidebar from './CommentSidebar';
import {
  addAnnotationComment,
  attachAnnotatedPdfToFeedback,
  createAnnotation,
  createDocViewerSession,
  deleteAnnotation,
  downloadAnnotatedPdf,
  fetchDocViewerDocumentBlob,
  listAnnotations,
  updateAnnotationComment,
  type AttachedFeedbackFile,
  type DocumentAnnotation,
  type DocViewerSession,
} from './api/docviewerApi';
import { clampPage, clampZoom, DEFAULT_ZOOM, rotateClockwise } from './viewerBounds';
import {
  DEFAULT_DRAW_SIZE,
  DEFAULT_HIGHLIGHT_SIZE,
  type AreaGeometry,
  type DrawGeometry,
  type FreetextGeometry,
  type NamedColor,
  type PointGeometry,
  type QuadsGeometry,
} from './geometry';

type DocViewerAppProps = {
  fileAssetId: string;
  submissionId?: string;
  attempt?: number;
  onFeedbackAttached?: (payload: {
    fileAsset: AttachedFeedbackFile;
    submissionId: string;
    teacherFeedbackFileAssetIds: string[];
  }) => void;
};

const DocViewerApp: React.FC<DocViewerAppProps> = ({
  fileAssetId,
  submissionId,
  attempt,
  onFeedbackAttached,
}) => {
  const [session, setSession] = useState<DocViewerSession | null>(null);
  const [pdfData, setPdfData] = useState<ArrayBuffer | null>(null);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [rotation, setRotation] = useState(0);
  const [fitMode, setFitMode] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [tool, setTool] = useState<AnnotationTool>('point');
  const [color, setColor] = useState<NamedColor>('Red');
  const [freetextSize, setFreetextSize] = useState(14);
  const [drawSize, setDrawSize] = useState(DEFAULT_DRAW_SIZE);
  const [highlightSize, setHighlightSize] = useState(DEFAULT_HIGHLIGHT_SIZE);
  const [annotations, setAnnotations] = useState<DocumentAnnotation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState({ width: 0, height: 0 });
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [attachBusy, setAttachBusy] = useState(false);
  const [attachDone, setAttachDone] = useState(false);

  const canAnnotate = Boolean(session?.enableAnnotations);
  // Students can reply whenever a session loaded (read ACL enforced server-side).
  const canComment = Boolean(session);

  const refreshAnnotations = useCallback(async (sessionId: string) => {
    const rows = await listAnnotations(sessionId);
    setAnnotations(rows);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      setBooting(true);
      setError(null);
      setPdfData(null);
      setAnnotations([]);
      setSelectedId(null);
      try {
        const created = await createDocViewerSession({
          fileAssetId,
          submissionId,
          attempt,
        });
        if (cancelled) return;
        setSession(created);
        const blob = await fetchDocViewerDocumentBlob(created.id);
        if (cancelled) return;
        const buffer = await blob.arrayBuffer();
        if (cancelled) return;
        setPdfData(buffer);
        setPage(1);
        setRotation(0);
        await refreshAnnotations(created.id);
      } catch (err: unknown) {
        if (cancelled) return;
        const ax = err as { response?: { data?: { message?: string } }; message?: string };
        setError(ax.response?.data?.message || ax.message || 'Failed to open DocViewer session');
      } finally {
        if (!cancelled) setBooting(false);
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [fileAssetId, submissionId, attempt, refreshAnnotations]);

  const onPageCount = useCallback((count: number) => {
    setPageCount(count);
    setPage((p) => clampPage(p, count));
  }, []);

  const onFitZoom = useCallback((next: number) => {
    setZoom(clampZoom(next));
  }, []);

  const onPageSize = useCallback((size: { width: number; height: number }) => {
    setPageSize(size);
  }, []);

  const createMark = async (
    type: string,
    geometry: Record<string, unknown>,
    text?: string
  ) => {
    if (!session || !canAnnotate) return;
    try {
      const created = await createAnnotation(session.id, {
        type,
        page,
        color,
        geometry,
        text,
      });
      setAnnotations((prev) => [...prev, created]);
      setAttachDone(false);
      setSelectedId(created.uuid);
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      setError(ax.response?.data?.message || ax.message || `Failed to create ${type}`);
    }
  };

  const handleCreatePoint = (geometry: PointGeometry) => {
    void createMark('point', geometry);
  };

  const handleCreateArea = (geometry: AreaGeometry) => {
    void createMark('area', geometry);
  };

  const handleCreateHighlight = (geometry: DrawGeometry) => {
    void createMark('highlight', geometry);
  };

  const handleCreateStrikeout = (geometry: QuadsGeometry) => {
    void createMark('strikeout', geometry);
  };

  const handleCreateDraw = (geometry: DrawGeometry) => {
    void createMark('draw', geometry);
  };

  const handleCreateFreetext = (geometry: FreetextGeometry, text: string) => {
    void createMark('freetext', geometry, text);
  };

  const handleDelete = async (id: string) => {
    if (!session || !canAnnotate) return;
    try {
      await deleteAnnotation(session.id, id);
      setAnnotations((prev) => prev.filter((a) => a.uuid !== id));
      setAttachDone(false);
      if (selectedId === id) setSelectedId(null);
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      setError(ax.response?.data?.message || ax.message || 'Failed to delete annotation');
    }
  };

  const handleAddComment = async (id: string, body: string) => {
    if (!session) return;
    const updated = await addAnnotationComment(session.id, id, body);
    setAnnotations((prev) => prev.map((a) => (a.uuid === id ? updated : a)));
    setAttachDone(false);
  };

  const handleEditComment = async (annotationId: string, commentId: string, body: string) => {
    if (!session) return;
    const updated = await updateAnnotationComment(session.id, annotationId, commentId, body);
    setAnnotations((prev) => prev.map((a) => (a.uuid === annotationId ? updated : a)));
  };

  const handleDownload = async () => {
    if (!session || downloadBusy) return;
    setDownloadBusy(true);
    try {
      const blob = await downloadAnnotatedPdf(session.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const base = String(session.originalName || 'document').replace(/\.[^.]+$/, '');
      a.href = url;
      a.download = `${base}-annotated.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      setError(ax.response?.data?.message || ax.message || 'Failed to download annotated PDF');
    } finally {
      setDownloadBusy(false);
    }
  };

  const handleAttachFeedback = async () => {
    if (!session || attachBusy || !session.canAttachFeedback) return;
    setAttachBusy(true);
    setError(null);
    try {
      const result = await attachAnnotatedPdfToFeedback(session.id);
      setAttachDone(true);
      onFeedbackAttached?.(result);
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } }; message?: string };
      setError(
        ax.response?.data?.message || ax.message || 'Failed to add annotated PDF to student feedback'
      );
    } finally {
      setAttachBusy(false);
    }
  };

  return (
    <div
      className="flex h-full min-h-[70vh] flex-col overflow-hidden rounded border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900"
      data-testid="docviewer-app"
    >
      <DocViewerNavBar
        page={page}
        pageCount={pageCount}
        zoom={zoom}
        rotation={rotation}
        fitMode={fitMode}
        fileName={session?.originalName}
        onPageChange={(p) => setPage(clampPage(p, pageCount))}
        onZoomChange={(z) => {
          setFitMode(false);
          setZoom(clampZoom(z));
        }}
        onRotate={() => setRotation((r) => rotateClockwise(r))}
        onToggleFit={() => setFitMode((v) => !v)}
        onDownload={session ? handleDownload : undefined}
        downloadBusy={downloadBusy}
        onAttachFeedback={
          session?.canAttachFeedback ? handleAttachFeedback : undefined
        }
        attachFeedbackBusy={attachBusy}
        attachFeedbackDone={attachDone}
      />

      <AnnotationToolbar
        tool={tool}
        color={color}
        enabled={canAnnotate}
        freetextSize={freetextSize}
        drawSize={drawSize}
        highlightSize={highlightSize}
        onToolChange={setTool}
        onColorChange={setColor}
        onFreetextSizeChange={setFreetextSize}
        onDrawSizeChange={setDrawSize}
        onHighlightSizeChange={setHighlightSize}
      />

      {booting && (
        <p className="p-4 text-sm text-gray-600 dark:text-gray-300" role="status">
          Starting DocViewer…
        </p>
      )}
      {error && (
        <p className="p-4 text-sm text-red-700 dark:text-red-300" role="alert">
          {error}
        </p>
      )}
      {!booting && !error && (
        <div className="flex min-h-0 flex-1">
          <PdfjsCanvas
            data={pdfData}
            page={page}
            zoom={zoom}
            rotation={rotation}
            fitMode={fitMode}
            onPageCount={onPageCount}
            onFitZoom={onFitZoom}
            onPageSize={onPageSize}
            overlay={
              pageSize.width > 0 ? (
                <AnnotationOverlay
                  annotations={annotations}
                  page={page}
                  tool={tool}
                  color={color}
                  enabled={canAnnotate}
                  selectedId={selectedId}
                  pageWidth={pageSize.width}
                  pageHeight={pageSize.height}
                  freetextSize={freetextSize}
                  drawSize={drawSize}
                  highlightSize={highlightSize}
                  onSelect={setSelectedId}
                  onCreatePoint={handleCreatePoint}
                  onCreateArea={handleCreateArea}
                  onCreateHighlight={handleCreateHighlight}
                  onCreateStrikeout={handleCreateStrikeout}
                  onCreateDraw={handleCreateDraw}
                  onCreateFreetext={handleCreateFreetext}
                />
              ) : null
            }
          />
          <CommentSidebar
            annotations={annotations}
            selectedId={selectedId}
            pageCount={pageCount}
            canAnnotate={canAnnotate}
            canComment={canComment}
            onSelect={(id) => {
              setSelectedId(id);
              const mark = annotations.find((a) => a.uuid === id);
              if (mark?.page) setPage(clampPage(mark.page, pageCount));
            }}
            onDelete={handleDelete}
            onAddComment={handleAddComment}
            onEditComment={handleEditComment}
          />
        </div>
      )}
    </div>
  );
};

export default DocViewerApp;
