import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../../src/features/docviewer/DocViewerApp', () => ({
  default: ({ fileAssetId }: { fileAssetId: string }) => (
    <div data-testid="docviewer-app-mock">app:{fileAssetId}</div>
  ),
}));

import DocViewerPanel from '../../../src/features/docviewer/DocViewerPanel';

describe('DocViewerPanel', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <DocViewerPanel open={false} target={null} onClose={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('opens with remount key props and closes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <DocViewerPanel
        open
        target={{
          fileAssetId: '507f1f77bcf86cd799439011',
          submissionId: '507f1f77bcf86cd799439099',
          attempt: 1,
          title: 'Essay',
        }}
        onClose={onClose}
      />
    );
    expect(screen.getByTestId('docviewer-panel')).toBeInTheDocument();
    expect(screen.getByTestId('docviewer-app-mock')).toHaveTextContent(
      'app:507f1f77bcf86cd799439011'
    );
    await user.click(screen.getByTestId('docviewer-panel-close'));
    expect(onClose).toHaveBeenCalled();
  });
});
