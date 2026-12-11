import React, { useEffect, useRef, useState } from 'react';
import type { DocumentAnnotation } from './api/docviewerApi';
import type { AnnotationTool } from './AnnotationToolbar';
import {
  COLOR_HEX,
  DEFAULT_DRAW_SIZE,
  DEFAULT_HIGHLIGHT_SIZE,
  STRAIGHTEN_HOLD_MS,
  clientToArea,
  clientToPagePoint,
  selectionToHighlightQuads,
  straightenStroke,
  strokeWidthPx,
  type AreaGeometry,
  type DrawGeometry,
  type FreetextGeometry,
  type NamedColor,
  type PointGeometry,
  type QuadsGeometry,
} from './geometry';

type AnnotationOverlayProps = {
  annotations: DocumentAnnotation[];
  page: number;
  tool: AnnotationTool;
  color: NamedColor;
  enabled: boolean;
  selectedId: string | null;
  pageWidth: number;
  pageHeight: number;
  freetextSize?: number;
  drawSize?: number;
  highlightSize?: number;
  onSelect: (id: string | null) => void;
  onCreatePoint: (geometry: PointGeometry) => void;
  onCreateArea: (geometry: AreaGeometry) => void;
  onCreateHighlight: (geometry: DrawGeometry) => void;
  onCreateStrikeout: (geometry: QuadsGeometry) => void;
  onCreateDraw: (geometry: DrawGeometry) => void;
  onCreateFreetext: (geometry: FreetextGeometry, text: string) => void;
};

function colorFor(name: string): string {
  return (COLOR_HEX as Record<string, string>)[name] || COLOR_HEX.Red;
}

function asQuads(geometry: DocumentAnnotation['geometry']): AreaGeometry[] {
  const g = geometry as QuadsGeometry & AreaGeometry;
  if (Array.isArray(g.quads)) return g.quads;
  if (g.w != null && g.h != null) {
    return [{ x: Number(g.x) || 0, y: Number(g.y) || 0, w: Number(g.w) || 0, h: Number(g.h) || 0 }];
  }
  return [];
}

function asStroke(geometry: DocumentAnnotation['geometry']): DrawGeometry {
  const g = geometry as DrawGeometry;
  return {
    points: Array.isArray(g.points) ? g.points : [],
    size: g.size,
    straight: g.straight,
  };
}

function pathD(points: PointGeometry[], pageWidth: number, pageHeight: number): string {
  return points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x * pageWidth} ${p.y * pageHeight}`)
    .join(' ');
}

const AnnotationOverlay: React.FC<AnnotationOverlayProps> = ({
  annotations,
  page,
  tool,
  color,
  enabled,
  selectedId,
  pageWidth,
  pageHeight,
  freetextSize = 14,
  drawSize = DEFAULT_DRAW_SIZE,
  highlightSize = DEFAULT_HIGHLIGHT_SIZE,
  onSelect,
  onCreatePoint,
  onCreateArea,
  onCreateHighlight,
  onCreateStrikeout,
  onCreateDraw,
  onCreateFreetext,
}) => {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [dragStart, setDragStart] = useState<PointGeometry | null>(null);
  const [dragCurrent, setDragCurrent] = useState<PointGeometry | null>(null);
  const [inkPoints, setInkPoints] = useState<PointGeometry[]>([]);
  const inkPointsRef = useRef<PointGeometry[]>([]);
  const inkStraightRef = useRef(false);
  const straightenTimerRef = useRef<number | null>(null);

  const setStraight = (value: boolean) => {
    inkStraightRef.current = value;
  };

  const pageMarks = annotations.filter((a) => a.page === page);
  const boxDragTools = tool === 'area' || tool === 'strikeout';
  const inkTools = tool === 'draw' || tool === 'highlight';

  const clearStraightenTimer = () => {
    if (straightenTimerRef.current != null) {
      window.clearTimeout(straightenTimerRef.current);
      straightenTimerRef.current = null;
    }
  };

  const scheduleStraighten = () => {
    clearStraightenTimer();
    straightenTimerRef.current = window.setTimeout(() => {
      setInkPoints((prev) => {
        if (prev.length < 2) return prev;
        const next = straightenStroke(prev);
        inkPointsRef.current = next;
        return next;
      });
      setStraight(true);
    }, STRAIGHTEN_HOLD_MS);
  };

  useEffect(() => () => clearStraightenTimer(), []);

  const pointerPos = (e: React.PointerEvent): PointGeometry | null => {
    const el = layerRef.current;
    if (!el) return null;
    return clientToPagePoint(e.clientX, e.clientY, el.getBoundingClientRect());
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!enabled) return;
    if (tool === 'selection') return;
    e.preventDefault();
    const pos = pointerPos(e);
    if (!pos) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);

    if (tool === 'point') {
      onCreatePoint(pos);
      return;
    }
    if (tool === 'freetext') {
      const text = window.prompt('Enter freetext annotation');
      if (text == null || !String(text).trim()) return;
      onCreateFreetext({ ...pos, size: freetextSize }, String(text).trim());
      return;
    }
    if (inkTools) {
      inkPointsRef.current = [pos];
      setInkPoints([pos]);
      setStraight(false);
      setDragStart(pos);
      setDragCurrent(pos);
      scheduleStraighten();
      return;
    }
    if (boxDragTools) {
      setDragStart(pos);
      setDragCurrent(pos);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const pos = pointerPos(e);
    if (!pos) return;

    if (inkTools && dragStart) {
      setDragCurrent(pos);
      if (inkStraightRef.current) {
        // Hold snapped to straight; moving again resumes freehand (wave)
        setStraight(false);
        const next = [inkPointsRef.current[0] || dragStart, pos];
        inkPointsRef.current = next;
        setInkPoints(next);
      } else {
        setInkPoints((prev) => {
          const last = prev[prev.length - 1];
          if (last && Math.hypot(last.x - pos.x, last.y - pos.y) < 0.003) return prev;
          const base = [...prev, pos].slice(0, 2000);
          inkPointsRef.current = base;
          return base;
        });
      }
      scheduleStraighten();
      return;
    }

    if (!dragStart) return;
    setDragCurrent(pos);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!dragStart) return;
    const pos = pointerPos(e) || dragCurrent;

    if (inkTools) {
      const wasStraight = inkStraightRef.current;
      clearStraightenTimer();
      const raw =
        inkPointsRef.current.length >= 2
          ? inkPointsRef.current
          : pos
            ? [...inkPointsRef.current, pos]
            : inkPointsRef.current;
      const points = wasStraight && raw.length >= 2 ? straightenStroke(raw) : raw;
      const size = tool === 'highlight' ? highlightSize : drawSize;
      setDragStart(null);
      setDragCurrent(null);
      setInkPoints([]);
      setStraight(false);
      inkPointsRef.current = [];
      if (points.length < 2) return;
      const geometry: DrawGeometry = { points, size };
      if (wasStraight) geometry.straight = true;
      if (tool === 'highlight') onCreateHighlight(geometry);
      else onCreateDraw(geometry);
      return;
    }

    setDragStart(null);
    setDragCurrent(null);
    if (!pos || !boxDragTools) return;
    if (tool === 'area') {
      const area = clientToArea(dragStart, pos);
      if (area.w < 0.01 || area.h < 0.01) return;
      onCreateArea(area);
      return;
    }
    if (tool === 'strikeout') {
      const quads = selectionToHighlightQuads(dragStart, pos);
      if (!quads.quads.length) return;
      onCreateStrikeout(quads);
    }
  };

  const draftArea =
    dragStart && dragCurrent && tool === 'area' ? clientToArea(dragStart, dragCurrent) : null;
  const draftQuads =
    dragStart && dragCurrent && tool === 'strikeout'
      ? selectionToHighlightQuads(dragStart, dragCurrent).quads
      : [];

  const draftInk = inkTools && inkPoints.length > 1 ? inkPoints : [];
  const draftInkWidth =
    tool === 'highlight'
      ? strokeWidthPx(highlightSize, pageHeight, DEFAULT_HIGHLIGHT_SIZE)
      : strokeWidthPx(drawSize, pageHeight, DEFAULT_DRAW_SIZE);

  return (
    <div
      ref={layerRef}
      data-testid="docviewer-annotation-overlay"
      className="absolute left-0 top-0"
      style={{
        width: pageWidth,
        height: pageHeight,
        cursor: enabled && tool !== 'selection' ? 'crosshair' : 'default',
        pointerEvents: 'auto',
        touchAction: 'none',
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <svg width={pageWidth} height={pageHeight} className="absolute inset-0 overflow-visible">
        {pageMarks.map((mark) => {
          const c = colorFor(mark.color);
          const selected = selectedId === mark.uuid;
          const selectMark = (ev: React.MouseEvent) => {
            ev.stopPropagation();
            onSelect(mark.uuid);
          };

          if (mark.type === 'point') {
            const x = (Number(mark.geometry.x) || 0) * pageWidth;
            const y = (Number(mark.geometry.y) || 0) * pageHeight;
            return (
              <g key={mark.uuid} data-annotation-id={mark.uuid} onClick={selectMark} style={{ cursor: 'pointer' }}>
                <circle
                  cx={x}
                  cy={y}
                  r={selected ? 10 : 8}
                  fill={c}
                  stroke={selected ? '#fff' : '#111'}
                  strokeWidth={2}
                />
              </g>
            );
          }

          if (mark.type === 'area') {
            const x = (Number(mark.geometry.x) || 0) * pageWidth;
            const y = (Number(mark.geometry.y) || 0) * pageHeight;
            const w = (Number(mark.geometry.w) || 0) * pageWidth;
            const h = (Number(mark.geometry.h) || 0) * pageHeight;
            return (
              <rect
                key={mark.uuid}
                data-annotation-id={mark.uuid}
                x={x}
                y={y}
                width={w}
                height={h}
                fill={`${c}33`}
                stroke={c}
                strokeWidth={selected ? 3 : 2}
                onClick={selectMark}
                style={{ cursor: 'pointer' }}
              />
            );
          }

          if (mark.type === 'highlight') {
            const stroke = asStroke(mark.geometry);
            if (stroke.points.length >= 2) {
              const sw = strokeWidthPx(stroke.size, pageHeight, DEFAULT_HIGHLIGHT_SIZE);
              return (
                <path
                  key={mark.uuid}
                  data-annotation-id={mark.uuid}
                  d={pathD(stroke.points, pageWidth, pageHeight)}
                  fill="none"
                  stroke={c}
                  strokeWidth={selected ? sw + 2 : sw}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.45}
                  onClick={selectMark}
                  style={{ cursor: 'pointer', mixBlendMode: 'multiply' }}
                />
              );
            }
            // Legacy quad highlights
            return (
              <g
                key={mark.uuid}
                data-annotation-id={mark.uuid}
                onClick={selectMark}
                style={{ cursor: 'pointer', mixBlendMode: 'multiply' }}
              >
                {asQuads(mark.geometry).map((q, i) => {
                  const wh = Math.max(1, q.h * pageHeight);
                  const ww = Math.max(1, q.w * pageWidth);
                  const radius = Math.min(wh / 2, ww / 2);
                  return (
                    <rect
                      key={`${mark.uuid}-q${i}`}
                      x={q.x * pageWidth}
                      y={q.y * pageHeight}
                      width={ww}
                      height={wh}
                      rx={radius}
                      ry={radius}
                      fill={`${c}99`}
                      stroke={selected ? c : 'none'}
                      strokeWidth={selected ? 1.5 : 0}
                    />
                  );
                })}
              </g>
            );
          }

          if (mark.type === 'strikeout') {
            return (
              <g key={mark.uuid} data-annotation-id={mark.uuid} onClick={selectMark} style={{ cursor: 'pointer' }}>
                {asQuads(mark.geometry).map((q, i) => {
                  const yMid = (q.y + q.h / 2) * pageHeight;
                  return (
                    <line
                      key={`${mark.uuid}-s${i}`}
                      x1={q.x * pageWidth}
                      y1={yMid}
                      x2={(q.x + q.w) * pageWidth}
                      y2={yMid}
                      stroke={c}
                      strokeWidth={selected ? 3 : 2}
                    />
                  );
                })}
              </g>
            );
          }

          if (mark.type === 'draw') {
            const stroke = asStroke(mark.geometry);
            if (stroke.points.length < 2) return null;
            const sw = strokeWidthPx(stroke.size, pageHeight, DEFAULT_DRAW_SIZE);
            return (
              <path
                key={mark.uuid}
                data-annotation-id={mark.uuid}
                d={pathD(stroke.points, pageWidth, pageHeight)}
                fill="none"
                stroke={c}
                strokeWidth={selected ? sw + 1 : sw}
                strokeLinecap="round"
                strokeLinejoin="round"
                onClick={selectMark}
                style={{ cursor: 'pointer' }}
              />
            );
          }

          if (mark.type === 'freetext') {
            const x = (Number(mark.geometry.x) || 0) * pageWidth;
            const y = (Number(mark.geometry.y) || 0) * pageHeight;
            const size = Number((mark.geometry as FreetextGeometry).size) || 14;
            return (
              <text
                key={mark.uuid}
                data-annotation-id={mark.uuid}
                x={x}
                y={y}
                fill={c}
                fontSize={size}
                fontWeight={selected ? 700 : 500}
                onClick={selectMark}
                style={{ cursor: 'pointer', userSelect: 'none' }}
              >
                {mark.text || 'Text'}
              </text>
            );
          }

          return null;
        })}

        {draftArea && (
          <rect
            x={draftArea.x * pageWidth}
            y={draftArea.y * pageHeight}
            width={draftArea.w * pageWidth}
            height={draftArea.h * pageHeight}
            fill={`${colorFor(color)}33`}
            stroke={colorFor(color)}
            strokeWidth={2}
            strokeDasharray="4 2"
          />
        )}

        {draftQuads.length > 0 && (
          <g>
            {draftQuads.map((q, i) => {
              const yMid = (q.y + q.h / 2) * pageHeight;
              return (
                <line
                  key={`draft-so-${i}`}
                  x1={q.x * pageWidth}
                  y1={yMid}
                  x2={(q.x + q.w) * pageWidth}
                  y2={yMid}
                  stroke={colorFor(color)}
                  strokeWidth={2}
                  strokeDasharray="4 2"
                />
              );
            })}
          </g>
        )}

        {draftInk.length > 1 && (
          <path
            d={pathD(draftInk, pageWidth, pageHeight)}
            fill="none"
            stroke={colorFor(color)}
            strokeWidth={draftInkWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={tool === 'highlight' ? 0.45 : 0.85}
            style={tool === 'highlight' ? { mixBlendMode: 'multiply' } : undefined}
          />
        )}
      </svg>
    </div>
  );
};

export default AnnotationOverlay;
