import { describe, it, expect } from 'vitest';
import { buildOfficeMenu, resolveOfficeModules } from '@/pages/registrar/officeNav';
import { getRegistrarModeFlags } from '@/pages/registrar/registrarMode';

const menuFor = (role: string, mode: string, modules: string[] | undefined) => {
  const flags = getRegistrarModeFlags(mode);
  return buildOfficeMenu({ role, modeNav: flags.nav, modeLabels: flags.navLabels, modules: resolveOfficeModules(mode, modules) });
};
const labels = (m: ReturnType<typeof menuFor>) => m.groups.map((g) => `${g.label}: ${g.items.map((i) => i.label).join(', ')}`);

describe('Office menu', () => {
  it('groups a school admin menu and leaves the extras off by default', () => {
    const m = menuFor('admin', 'school', undefined);
    expect(labels(m)).toEqual([
      'Students: Student records, Admissions, Certificates, Welfare and health',
      'Classes: Classes, Course catalog, Streams, Terms, Timetable',
      'Attendance: Attendance',
      'Results: Exams and marks, Grade sign-off, Report cards',
      'Year end: Year end',
      'Fees and money: Fees, Payroll, Accounts',
      'Staff: Staff',
      'Notices: Notices',
      'Help desk: Help desk',
      'Reports and setup: Reports, Student lists, Govt returns, Enrolment tools, Import and sync, Office settings',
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
    expect(labels(m)).toEqual([
      'Students: Students',
      'Classes: Classes, Course catalog, Streams, Terms',
      'Results: Grade sign-off',
      'Reports and setup: Reports, Enrolment tools, Office settings',
    ]);
  });

  it('hides payroll and accounts from a registrar', () => {
    const m = menuFor('registrar', 'school', undefined);
    expect(labels(m)).toContain('Fees and money: Fees');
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
    expect(labels(menuFor('registrar', 'college', undefined))).toContain('Year end: Semester end');
    expect(menuFor('registrar', 'school', undefined).allowed.map((i) => i.to)).not.toContain('/registrar/semester-end');
    expect(labels(menuFor('registrar', 'mixed', ['college']))).toContain('Year end: Year end, Semester end');
  });

  it('gives a registrar the school help desk', () => {
    expect(menuFor('registrar', 'college', undefined).allowed.map((i) => i.to)).toContain('/help/desk');
    expect(menuFor('department_admin', 'college', undefined).allowed.map((i) => i.to)).not.toContain('/help/desk');
  });
});
