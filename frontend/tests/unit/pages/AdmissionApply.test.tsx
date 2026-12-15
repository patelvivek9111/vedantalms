import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
import axios from 'axios';
import { AdmissionApply } from '@/pages/public/AdmissionApply';

const mocked = axios as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> };

function open() {
  return render(
    <MemoryRouter initialEntries={['/apply/tok_abcdefghijklmnopqrstu']}>
      <Routes>
        <Route path="/apply/:token" element={<AdmissionApply />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('Online admission form', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends an application and shows the application number', async () => {
    mocked.get.mockResolvedValue({ data: { data: { schoolName: 'Sunrise School', cycleName: '2027-28', intro: '', classes: ['Nursery', '1'], requiredDocuments: ['birth_certificate'] } } });
    mocked.post.mockResolvedValue({ data: { data: { applicationNumber: 'APP-0007' } } });
    open();
    expect(await screen.findByText('Admission application 2027-28')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Asha' } });
    fireEvent.change(screen.getByLabelText('Class applying for'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Meera Rao' } });
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '9876543210' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send application' }));
    expect(await screen.findByText('APP-0007')).toBeTruthy();
    expect(screen.getByText(/Birth certificate/)).toBeTruthy();
    const [, body] = mocked.post.mock.calls[0];
    expect(body).toMatchObject({ classLevel: '1', applicant: { firstName: 'Asha' }, guardian: { name: 'Meera Rao', phone: '9876543210' }, website: '' });
  });

  it('says the form is closed for a bad link', async () => {
    mocked.get.mockRejectedValue(new Error('404'));
    open();
    expect(await screen.findByText('This application form is not open')).toBeTruthy();
  });
});
