import { describe, it, expect } from 'vitest';
import { areaFor, buildOfficeMenu, OFFICE_SETS, resolveOfficeModules } from '@/pages/registrar/officeNav';
import { getRegistrarModeFlags } from '@/pages/registrar/registrarMode';

const menuFor = (role: string, mode: string, modules: string[] | undefined) => {
  const flags = getRegistrarModeFlags(mode);
  return buildOfficeMenu({ role, modeNav: flags.nav, modeLabels: flags.navLabels, modules: resolveOfficeModules(mode, modules) });
};
const labels = (m: ReturnType<typeof menuFor>) => m.sets.map((s) => `${s.label}: ${s.areas.map((a) => a.label).join(', ')}`);

const pages = (m: ReturnType<typeof menuFor>, area: string) => m.sets.flatMap((s) => s.areas).find((a) => a.id === area)?.items.map((i) => i.label);

describe('Office menu', () => {
  it('knows which link covers a page, including pages left out of the menu', () => {
    const m = menuFor('registrar', 'school', undefined);
    expect(areaFor(m, '/registrar/records/abc/leaving')?.label).toBe('Students');
    expect(areaFor(m, '/registrar/students/abc')?.label).toBe('Students');
    expect(areaFor(m, '/registrar/govt')?.label).toBe('Reports');
    expect(areaFor(m, '/registrar/dashboard')).toBeUndefined();
  });

  it('puts every Office page in one place only', () => {
    const ids = OFFICE_SETS.flatMap((s) => s.areas.flatMap((a) => a.items.map((i) => i.id)));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives a school admin a short, flat menu with the extras off by default', () => {
    const m = menuFor('admin', 'school', undefined);
    expect(labels(m)).toEqual([
      'Every day: Admissions, Students, Attendance, Fees, Notices, Help desk',
      'Through the year: Classes and timetable, Results, Year end',
      'Office: Staff, Reports, Set up',
    ]);
    // The old student accounts list stays reachable from Student records.
    expect(m.allowed.map((i) => i.to)).toContain('/registrar/students');
    expect(m.allowed.map((i) => i.to)).not.toContain('/registrar/hostel');
  });

  it('shows campus sections the school switched on', () => {
    const m = menuFor('admin', 'school', ['hostel', 'library']);
    expect(labels(m)).toContain('Campus: Hostel, Library');
  });

  it('turns college academics on by default only for a college', () => {
    expect(resolveOfficeModules('college', undefined)).toEqual(['college']);
    expect(resolveOfficeModules('mixed', undefined)).toEqual([]);
    expect(resolveOfficeModules('college', [])).toEqual([]);
    expect(resolveOfficeModules('school', ['college', 'nonsense'])).toEqual(['college']);
  });

  it('keeps registrar-only tools off for a department admin and keeps their Students list', () => {
    const m = menuFor('department_admin', 'school', ['hostel']);
    expect(labels(m)).toEqual(['Every day: Students', 'Through the year: Classes and timetable, Results', 'Office: Reports, Set up']);
    expect(pages(m, 'students')).toEqual(['Student accounts']);
    expect(pages(m, 'classes')).toEqual(['Course sections', 'Course catalog', 'Streams', 'Terms']);
  });

  it('hides payroll and accounts from a registrar', () => {
    expect(pages(menuFor('registrar', 'school', undefined), 'money')).toEqual(['Fees']);
    expect(pages(menuFor('admin', 'school', undefined), 'money')).toEqual(['Fees', 'Accounts']);
    expect(pages(menuFor('registrar', 'school', undefined), 'staff')).toEqual(['Staff']);
  });

  it('gives schools the Exams screen, and colleges mark by semester instead', () => {
    const exams = (mode: string) => menuFor('registrar', mode, undefined).allowed.map((i) => i.to).includes('/registrar/exams');
    expect([exams('school'), exams('mixed'), exams('college')]).toEqual([true, true, false]);
  });

  it('leaves year end by class out of a college office', () => {
    expect(menuFor('registrar', 'mixed', undefined).allowed.map((i) => i.to)).toContain('/registrar/year-end');
    expect(menuFor('registrar', 'college', undefined).allowed.map((i) => i.to)).not.toContain('/registrar/year-end');
  });

  it('gives a college semester end instead, and keeps it out of a school', () => {
    const areas = (mode: string, modules?: string[]) => menuFor('registrar', mode, modules).sets.flatMap((x) => x.areas.map((y) => y.label));
    expect(areas('college')).toContain('Semester end');
    expect(areas('school')).not.toContain('Semester end');
    expect(areas('mixed', ['college'])).toEqual(expect.arrayContaining(['Year end', 'Semester end']));
  });

  it('gives a registrar the school help desk', () => {
    expect(menuFor('registrar', 'college', undefined).allowed.map((i) => i.to)).toContain('/help/desk');
    expect(menuFor('department_admin', 'college', undefined).allowed.map((i) => i.to)).not.toContain('/help/desk');
  });
});
