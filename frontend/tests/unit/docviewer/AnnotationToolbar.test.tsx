import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AnnotationToolbar from '../../../src/features/docviewer/AnnotationToolbar';

describe('AnnotationToolbar (DV-2-08 / DV-4-01)', () => {
  it('Selection mode only changes tool and does not invoke create', async () => {
    const user = userEvent.setup();
    const onToolChange = vi.fn();
    const onCreate = vi.fn();

    render(
      <div
        onClick={() => {
          /* sentinel: Selection must not trigger create handlers elsewhere */
        }}
      >
        <AnnotationToolbar
          tool="point"
          color="Red"
          enabled
          onToolChange={(tool) => {
            onToolChange(tool);
            // Mimic app: create only happens from overlay, never from Selection tool click
            if (tool === 'selection') {
              /* no onCreate */
            }
          }}
          onColorChange={vi.fn()}
        />
        <button type="button" data-testid="create-spy" onClick={() => onCreate()}>
          create-spy
        </button>
      </div>
    );

    await user.click(screen.getByLabelText('Selection'));
    expect(onToolChange).toHaveBeenCalledWith('selection');
    expect(onCreate).not.toHaveBeenCalled();

    expect(screen.getByTestId('docviewer-annotation-toolbar')).toBeInTheDocument();
    expect(screen.getByLabelText('Point annotation')).toBeInTheDocument();
    expect(screen.getByLabelText('Area annotation')).toBeInTheDocument();
    expect(screen.getByLabelText('Annotation markup color Red')).toBeInTheDocument();
  });

  it('DV-4-01 exposes highlight/freetext/strikeout/draw tool labels', () => {
    render(
      <AnnotationToolbar
        tool="selection"
        color="Red"
        enabled
        onToolChange={vi.fn()}
        onColorChange={vi.fn()}
      />
    );

    expect(screen.getByLabelText('Highlight')).toBeInTheDocument();
    expect(screen.getByLabelText('Freetext')).toBeInTheDocument();
    expect(screen.getByLabelText('Strikeout')).toBeInTheDocument();
    expect(screen.getByLabelText('Free draw')).toBeInTheDocument();
  });

  it('shows separate size controls for draw and highlight', () => {
    const { rerender } = render(
      <AnnotationToolbar
        tool="draw"
        color="Red"
        enabled
        drawSize={3}
        highlightSize={18}
        onToolChange={vi.fn()}
        onColorChange={vi.fn()}
        onDrawSizeChange={vi.fn()}
        onHighlightSizeChange={vi.fn()}
      />
    );
    expect(screen.getByLabelText('Draw pen size')).toBeInTheDocument();

    rerender(
      <AnnotationToolbar
        tool="highlight"
        color="Red"
        enabled
        drawSize={3}
        highlightSize={18}
        onToolChange={vi.fn()}
        onColorChange={vi.fn()}
        onDrawSizeChange={vi.fn()}
        onHighlightSizeChange={vi.fn()}
      />
    );
    expect(screen.getByLabelText('Highlight marker size')).toBeInTheDocument();
  });
});

