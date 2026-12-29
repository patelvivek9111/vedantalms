import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import api, { getImageUrl } from '../../../src/services/api';
import { fetchAuthenticatedFile } from '../../../src/services/fileUploadApi';
import FileAttachmentChips from '../../../src/components/files/FileAttachmentChips';

vi.mock('../../../src/config', async (original) => ({
  ...(await original<typeof import('../../../src/config')>()),
  API_URL: '',
  getBackendOrigin: () => 'https://backend.example',
}));

const ID = 'a'.repeat(24);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('private files in a newly opened tab', () => {
  it('uses the site address, so the sign-in cookie is sent', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ data: { data: { token: 't' } } });
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);
    await fetchAuthenticatedFile(ID, 'stream');
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/files/${ID}/stream?token=t`);
  });

  it('still loads public images straight from the server', () => {
    expect(getImageUrl(`/api/files/${ID}/public`)).toBe(`https://backend.example/api/files/${ID}/public`);
  });
});

describe('attachments listed by id', () => {
  it('shows the file name instead of the id', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ data: { data: [{ fileAssetId: ID, originalName: 'notes.pdf' }] } });
    render(<FileAttachmentChips files={[ID]} />);
    expect(await screen.findByText('notes.pdf')).toBeInTheDocument();
    expect(screen.queryByText(ID)).toBeNull();
  });
});
