import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import CommentSidebar from '../../../src/features/docviewer/CommentSidebar';
import type { DocumentAnnotation } from '../../../src/features/docviewer/api/docviewerApi';

const mark = (uuid: string, over: Partial<DocumentAnnotation>): DocumentAnnotation => ({
  id: uuid, uuid, type: 'point', page: 1, color: 'Red', geometry: {}, text: '', comments: [],
  submissionId: 's', attempt: 1, fileAssetId: 'f', createdBy: 'u', ...over,
});
const show = (annotations: DocumentAnnotation[], selectedId: string | null = null) =>
  render(
    <CommentSidebar annotations={annotations} selectedId={selectedId} canAnnotate canComment onSelect={vi.fn()}
      onDelete={vi.fn()} onAddComment={vi.fn()} onEditComment={vi.fn()} />
  );

describe('CommentSidebar', () => {
  it("leaves out the student's answers and lists the teacher's marks", () => {
    show([
      mark('a', { type: 'freetext', text: '2/6', fromStudent: true }),
      mark('b', { type: 'freetext', text: 'Good', fromStudent: false }),
    ]);
    expect(screen.getByText('Comments (1)')).toBeInTheDocument();
    expect(screen.getByText('Good')).toBeInTheDocument();
    expect(screen.queryByText('2/6')).not.toBeInTheDocument();
  });

  it('lists an answer the teacher commented on, with the comment', () => {
    const c = { id: 'c', uuid: 'c', authorId: 't', body: 'Shade one more', fromStudent: false };
    show([mark('a', { fromStudent: true, comments: [c] })]);
    expect(screen.getByText('Shade one more')).toBeInTheDocument();
  });

  it('still opens a student answer picked on the page, so the teacher can comment on it', () => {
    show([mark('a', { fromStudent: true })], 'a');
    expect(screen.getByText('No teacher comments yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create comment' })).toBeInTheDocument();
  });
});
