import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FindSchool from '../../../src/pages/FindSchool';
import { getInstitutionByCode, searchInstitutions } from '../../../src/services/institutionDirectory';
import { getStoredInstitutionCode } from '../../../src/utils/institutionSession';

vi.mock('../../../src/services/institutionDirectory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/services/institutionDirectory')>()),
  searchInstitutions: vi.fn(),
  getInstitutionByCode: vi.fn(),
}));

const LoginProbe = () => {
  const { pathname, search } = useLocation();
  return <p>{`${pathname}${search}`}</p>;
};

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/find-school']}>
      <Routes>
        <Route path="/find-school" element={<FindSchool />} />
        <Route path="/login" element={<LoginProbe />} />
      </Routes>
    </MemoryRouter>
  );

const type = (value: string) => fireEvent.change(screen.getByRole('searchbox'), { target: { value } });

describe('FindSchool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    vi.mocked(getInstitutionByCode).mockResolvedValue(null);
  });

  it('does not search until two characters are typed', async () => {
    renderPage();
    type('n');
    expect(screen.getByText('Type at least 2 characters.')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(searchInstitutions).not.toHaveBeenCalled();
  });

  it('opens the chosen school sign-in page and remembers its code', async () => {
    vi.mocked(searchInstitutions).mockResolvedValue([{ name: 'North College', code: 'NORTH' }]);
    renderPage();
    type(' north ');
    fireEvent.click(await screen.findByRole('button', { name: /North College/ }));
    expect(await screen.findByText('/login?account=NORTH')).toBeInTheDocument();
    expect(searchInstitutions).toHaveBeenCalledWith('north');
    expect(getStoredInstitutionCode()).toBe('NORTH');
  });

  it('says so when nothing matches and when the search fails', async () => {
    vi.mocked(searchInstitutions).mockResolvedValueOnce([]);
    renderPage();
    type('zzz');
    await waitFor(() => expect(searchInstitutions).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/No schools matched/)).toBeInTheDocument();

    vi.mocked(searchInstitutions).mockRejectedValueOnce(new Error('offline'));
    type('zzzz');
    expect(await screen.findByText('Could not search schools. Try again.')).toBeInTheDocument();
  });
});
