import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import PdfPreview from '../../../src/components/files/previews/PdfPreview';

/** DV-1-05 — Eye/modal PDF path must stay iframe-based (not DocViewer). */
describe('PdfPreview regression (DV-1-05)', () => {
  it('still embeds PDF via iframe toolbar=0', () => {
    render(<PdfPreview url="blob:http://localhost/fake" title="Submission PDF" />);
    const iframe = screen.getByTitle('Submission PDF');
    expect(iframe.tagName).toBe('IFRAME');
    expect(iframe.getAttribute('src')).toContain('#toolbar=0');
  });
});
