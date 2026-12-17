import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@/pages/registrar/registrarApi', () => ({ registrarGet: vi.fn() }));

import { registrarGet } from '@/pages/registrar/registrarApi';
import { CoursePicker, StudentAccountChips, type AccountMatch, type CourseMatch } from '@/pages/registrar/OfficePickers';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => vi.clearAllMocks());

function OneCourse() {
  const [c, setC] = useState<CourseMatch | null>(null);
  return (
    <>
      <CoursePicker label="Course" picked={c} onPick={setC} />
      <output>{c?._id || 'none'}</output>
    </>
  );
}

describe('Office search boxes', () => {
  it('finds a course by name and keeps its id, showing the title and code instead', async () => {
    get.mockResolvedValue({ data: [{ _id: 'c1', title: 'Maths 9A', catalog: { courseCode: 'MATH9A' }, instructor: { firstName: 'Meena', lastName: 'Rao' } }] });
    render(<OneCourse />);
    fireEvent.change(screen.getByLabelText('Course'), { target: { value: 'math' } });
    fireEvent.click(await screen.findByRole('button', { name: 'MATH9A · Maths 9A with Meena Rao' }));
    expect(get).toHaveBeenCalledWith('/api/registrar/courses/search', { q: 'math' });
    expect(screen.getByRole('status').textContent).toBe('c1');
    expect(screen.getByText('MATH9A · Maths 9A with Meena Rao')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('status').textContent).toBe('none');
  });

  it('does not search for one letter and says when nothing matches', async () => {
    get.mockResolvedValue({ data: [] });
    render(<OneCourse />);
    fireEvent.change(screen.getByLabelText('Course'), { target: { value: 'm' } });
    await new Promise((r) => setTimeout(r, 350));
    expect(get).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Course'), { target: { value: 'zz' } });
    expect(await screen.findByText('No matches.')).toBeTruthy();
  });

  it('collects several students as chips', async () => {
    get.mockResolvedValue({ data: [{ _id: 's1', firstName: 'Asha', lastName: 'Rao', email: 'asha@x.in', studentProfile: { admissionNumber: 'ADM-0001' } }] });
    const seen: AccountMatch[][] = [];
    function Many() {
      const [p, setP] = useState<AccountMatch[]>([]);
      return <StudentAccountChips label="Students" picked={p} onChange={(n) => (seen.push(n), setP(n))} />;
    }
    render(<Many />);
    fireEvent.change(screen.getByLabelText('Students'), { target: { value: 'asha' } });
    fireEvent.click(await screen.findByRole('button', { name: /Asha Rao/ }));
    await waitFor(() => expect(screen.getByLabelText('Chosen students').textContent).toContain('Adm ADM-0001'));
    fireEvent.click(screen.getByRole('button', { name: /Remove Asha Rao/ }));
    expect(seen.at(-1)).toEqual([]);
  });
});
