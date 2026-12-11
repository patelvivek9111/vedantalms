import React from 'react';
import {
  COLOR_HEX,
  DEFAULT_DRAW_SIZE,
  DEFAULT_HIGHLIGHT_SIZE,
  MAX_STROKE_SIZE,
  MIN_STROKE_SIZE,
  NAMED_COLORS,
  type NamedColor,
} from './geometry';

export type AnnotationTool =
  | 'selection'
  | 'point'
  | 'area'
  | 'highlight'
  | 'freetext'
  | 'strikeout'
  | 'draw';

type AnnotationToolbarProps = {
  tool: AnnotationTool;
  color: NamedColor;
  enabled: boolean;
  freetextSize?: number;
  drawSize?: number;
  highlightSize?: number;
  onToolChange: (tool: AnnotationTool) => void;
  onColorChange: (color: NamedColor) => void;
  onFreetextSizeChange?: (size: number) => void;
  onDrawSizeChange?: (size: number) => void;
  onHighlightSizeChange?: (size: number) => void;
};

const TOOLS: { id: AnnotationTool; label: string; short: string }[] = [
  { id: 'selection', label: 'Selection', short: 'Select' },
  { id: 'point', label: 'Point annotation', short: 'Point' },
  { id: 'area', label: 'Area annotation', short: 'Area' },
  { id: 'highlight', label: 'Highlight', short: 'Highlight' },
  { id: 'freetext', label: 'Freetext', short: 'Freetext' },
  { id: 'strikeout', label: 'Strikeout', short: 'Strikeout' },
  { id: 'draw', label: 'Free draw', short: 'Draw' },
];

const AnnotationToolbar: React.FC<AnnotationToolbarProps> = ({
  tool,
  color,
  enabled,
  freetextSize = 14,
  drawSize = DEFAULT_DRAW_SIZE,
  highlightSize = DEFAULT_HIGHLIGHT_SIZE,
  onToolChange,
  onColorChange,
  onFreetextSizeChange,
  onDrawSizeChange,
  onHighlightSizeChange,
}) => {
  return (
    <div
      className="flex flex-wrap items-center gap-2 border-b border-gray-800 bg-gray-900 px-3 py-2 text-xs text-gray-100"
      data-testid="docviewer-annotation-toolbar"
      role="toolbar"
      aria-label="Annotation tools"
    >
      {TOOLS.map((t) => (
        <button
          key={t.id}
          type="button"
          title={t.label}
          aria-label={t.label}
          aria-pressed={tool === t.id}
          disabled={!enabled && t.id !== 'selection'}
          data-tool={t.id}
          className={`rounded px-2 py-1 ${
            tool === t.id ? 'bg-gray-700 text-white' : 'hover:bg-gray-800'
          } disabled:opacity-40`}
          onClick={() => onToolChange(t.id)}
        >
          {t.short}
        </button>
      ))}

      <div className="mx-1 h-5 w-px bg-gray-600" aria-hidden />

      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Annotation markup colors">
        {NAMED_COLORS.map((name) => (
          <button
            key={name}
            type="button"
            disabled={!enabled}
            title={name}
            aria-label={`Annotation markup color ${name}`}
            aria-pressed={color === name}
            className={`h-5 w-5 rounded-sm border ${
              color === name ? 'border-white ring-1 ring-white' : 'border-gray-600'
            } disabled:opacity-40`}
            style={{ backgroundColor: COLOR_HEX[name] }}
            onClick={() => onColorChange(name)}
          />
        ))}
      </div>

      {tool === 'freetext' && enabled && (
        <label className="ml-2 flex items-center gap-1 text-gray-300">
          <span>Size</span>
          <input
            type="number"
            min={8}
            max={48}
            value={freetextSize}
            aria-label="Freetext size"
            className="w-14 rounded border border-gray-600 bg-gray-800 px-1 py-0.5"
            onChange={(e) => onFreetextSizeChange?.(Number(e.target.value) || 14)}
          />
        </label>
      )}

      {tool === 'draw' && enabled && (
        <label className="ml-2 flex items-center gap-1 text-gray-300">
          <span>Pen size</span>
          <input
            type="range"
            min={MIN_STROKE_SIZE}
            max={Math.min(20, MAX_STROKE_SIZE)}
            value={drawSize}
            aria-label="Draw pen size"
            className="w-24 accent-gray-300"
            onChange={(e) => onDrawSizeChange?.(Number(e.target.value) || DEFAULT_DRAW_SIZE)}
          />
          <span className="tabular-nums text-gray-400">{drawSize}</span>
        </label>
      )}

      {tool === 'highlight' && enabled && (
        <label className="ml-2 flex items-center gap-1 text-gray-300">
          <span>Marker size</span>
          <input
            type="range"
            min={8}
            max={MAX_STROKE_SIZE}
            value={highlightSize}
            aria-label="Highlight marker size"
            className="w-24 accent-gray-300"
            onChange={(e) =>
              onHighlightSizeChange?.(Number(e.target.value) || DEFAULT_HIGHLIGHT_SIZE)
            }
          />
          <span className="tabular-nums text-gray-400">{highlightSize}</span>
        </label>
      )}

      {!enabled && (
        <span className="ml-2 text-gray-400" role="status">
          View only
        </span>
      )}
    </div>
  );
};

export default AnnotationToolbar;
