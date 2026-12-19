import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import FileAuditTimeline from '@/components/admin/FileAuditTimeline';
import { fetchFileAuditTimeline } from '@/services/recoveryApi';

vi.mock('@/services/recoveryApi', () => ({
  fetchFileAuditTimeline: vi.fn(),
}));

const fetchTimeline = vi.mocked(fetchFileAuditTimeline);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('FileAuditTimeline', () => {
  beforeEach(() => {
    fetchTimeline.mockReset();
  });

  it('shows who acted, why, and flags suspicious access', async () => {
    fetchTimeline.mockResolvedValue({
      success: true,
      data: {
        events: [
          {
            _id: 'e1',
            action: 'ferpa_suspicious_access',
            severity: 'critical',
            createdAt: '2026-01-02T15:04:00.000Z',
            actor: { firstName: 'Ada', lastName: 'Lovelace' },
            metadata: { reason: 'invalid_file_download_token' },
          },
        ],
        suspicious: [{ _id: 'e1', action: 'ferpa_suspicious_access', createdAt: '2026-01-02T15:04:00.000Z' }],
      },
    });

    render(<FileAuditTimeline fileAssetId="file-1" />);

    expect(await screen.findByText('ferpa_suspicious_access')).toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('invalid_file_download_token')).toBeInTheDocument();
    expect(screen.getByText('Suspicious')).toBeInTheDocument();
  });

  it('shows events from a successful load', async () => {
    fetchTimeline.mockResolvedValue({
      success: true,
      data: { events: [{ _id: 'e1', action: 'file_recovery_restored', severity: 'info', createdAt: '2026-01-02T15:04:00.000Z' }] },
    });

    render(<FileAuditTimeline fileAssetId="file-1" />);

    expect(await screen.findByText('file_recovery_restored')).toBeInTheDocument();
    expect(screen.getByText('(info)')).toBeInTheDocument();
    expect(fetchTimeline).toHaveBeenCalledWith('file-1');
  });

  it('shows an error and retry when the load fails', async () => {
    fetchTimeline.mockRejectedValueOnce(new Error('network'));
    fetchTimeline.mockResolvedValueOnce({
      success: true,
      data: { events: [{ _id: 'e2', action: 'file_quarantined', createdAt: '2026-01-03T12:00:00.000Z' }] },
    });

    render(<FileAuditTimeline fileAssetId="file-1" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the audit timeline.');
    expect(screen.queryByText('No audit events recorded.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('file_quarantined')).toBeInTheDocument();
    expect(fetchTimeline).toHaveBeenCalledTimes(2);
  });

  it('ignores a response for a file that is no longer selected', async () => {
    const first = deferred<{ success: boolean; data: { events: { _id: string; action: string; createdAt: string }[] } }>();
    const second = deferred<{ success: boolean; data: { events: { _id: string; action: string; createdAt: string }[] } }>();
    fetchTimeline.mockImplementation((id: string) => (id === 'file-a' ? first.promise : second.promise));

    const { rerender } = render(<FileAuditTimeline fileAssetId="file-a" />);
    rerender(<FileAuditTimeline fileAssetId="file-b" />);

    second.resolve({
      success: true,
      data: { events: [{ _id: 'b1', action: 'file_b_event', createdAt: '2026-02-01T00:00:00.000Z' }] },
    });

    expect(await screen.findByText('file_b_event')).toBeInTheDocument();

    first.resolve({
      success: true,
      data: { events: [{ _id: 'a1', action: 'file_a_event', createdAt: '2026-01-01T00:00:00.000Z' }] },
    });

    await waitFor(() => expect(fetchTimeline).toHaveBeenCalledWith('file-b'));
    expect(screen.getByText('file_b_event')).toBeInTheDocument();
    expect(screen.queryByText('file_a_event')).not.toBeInTheDocument();
  });

  it('reloads when refreshKey changes', async () => {
    fetchTimeline.mockResolvedValue({
      success: true,
      data: { events: [{ _id: 'e1', action: 'file_recovery_restored', createdAt: '2026-01-02T15:04:00.000Z' }] },
    });

    const { rerender } = render(<FileAuditTimeline fileAssetId="file-1" refreshKey={0} />);
    await screen.findByText('file_recovery_restored');

    fetchTimeline.mockResolvedValue({
      success: true,
      data: { events: [{ _id: 'e3', action: 'file_quarantined', createdAt: '2026-01-04T15:04:00.000Z' }] },
    });
    rerender(<FileAuditTimeline fileAssetId="file-1" refreshKey={1} />);

    expect(await screen.findByText('file_quarantined')).toBeInTheDocument();
    expect(screen.queryByText('file_recovery_restored')).not.toBeInTheDocument();
  });
});
