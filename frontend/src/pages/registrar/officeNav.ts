import type { InstitutionMode } from '../../services/academicApi';
import type { RegistrarNavId } from './registrarMode';

/** Optional Office sections a school switches on in Office settings. */
export type OfficeModule = 'transport' | 'hostel' | 'library' | 'stores' | 'college';

export const OFFICE_MODULES: { id: OfficeModule; label: string; hint: string }[] = [
  { id: 'transport', label: 'Transport', hint: 'Bus routes, stops, riders and live bus tracking.' },
  { id: 'hostel', label: 'Hostel', hint: 'Rooms and beds, mess menu and out-passes.' },
  { id: 'library', label: 'Library', hint: 'Book catalogue, loans and fines.' },
  { id: 'stores', label: 'Stores and assets', hint: 'Stock, purchase requests and school assets.' },
  { id: 'college', label: 'College academics', hint: 'Credits, electives, semesters and CGPA for colleges.' },
];

/** Window event fired when Office settings changes the mode or the optional sections. */
export const OFFICE_SETTINGS_CHANGED = 'office-settings-changed';

/** Saved choice wins; with none saved, extras are off except college academics for a college. */
export function resolveOfficeModules(mode: InstitutionMode | string | null | undefined, saved: string[] | null | undefined): OfficeModule[] {
  const known = new Set(OFFICE_MODULES.map((m) => m.id));
  if (Array.isArray(saved)) return saved.filter((m): m is OfficeModule => known.has(m as OfficeModule));
  return mode === 'college' ? ['college'] : [];
}

const ALL = ['admin', 'registrar', 'department_admin'] as const;
const OFFICE = ['admin', 'registrar'] as const;
const ADMIN = ['admin'] as const;

export type OfficeItem = {
  id: RegistrarNavId;
  to: string;
  label: string;
  roles: readonly string[];
  /** Shown only when the school has switched this section on. */
  module?: OfficeModule;
  /** Reachable by link, but left out of the menu (another item covers it). */
  menu?: 'hide-when-records';
};

/** One link in the menu. Its pages show as links along the top once it is open. */
export type OfficeArea = { id: string; label: string; items: OfficeItem[] };
export type OfficeSet = { id: string; label: string; areas: OfficeArea[] };

/** The Office menu, sorted by how often staff need each part. */
export const OFFICE_SETS: OfficeSet[] = [
  {
    id: 'daily',
    label: 'Every day',
    areas: [
      { id: 'admissions', label: 'Admissions', items: [{ id: 'admissions', to: '/registrar/admissions', label: 'Admissions', roles: OFFICE }] },
      {
        id: 'students',
        label: 'Students',
        items: [
          { id: 'records', to: '/registrar/records', label: 'Student records', roles: OFFICE },
          // Login accounts list; staff who can see Student records reach it from there.
          { id: 'students', to: '/registrar/students', label: 'Student accounts', roles: ALL, menu: 'hide-when-records' },
          { id: 'certificates', to: '/registrar/certificates', label: 'Certificates', roles: OFFICE },
          { id: 'welfare', to: '/registrar/welfare', label: 'Welfare and health', roles: OFFICE },
        ],
      },
      { id: 'attendance', label: 'Attendance', items: [{ id: 'attendance', to: '/registrar/attendance', label: 'Attendance', roles: OFFICE }] },
      {
        id: 'money',
        label: 'Fees',
        items: [
          { id: 'fees', to: '/registrar/fees', label: 'Fees', roles: OFFICE },
          { id: 'books', to: '/registrar/books', label: 'Accounts', roles: ADMIN },
        ],
      },
      { id: 'notices', label: 'Notices', items: [{ id: 'circulars', to: '/registrar/circulars', label: 'Notices', roles: OFFICE }] },
      // Lives in the help section, which has its own page frame.
      { id: 'help-desk', label: 'Help desk', items: [{ id: 'help-desk', to: '/help/desk', label: 'Help desk', roles: OFFICE }] },
    ],
  },
  {
    id: 'year',
    label: 'Through the year',
    areas: [
      {
        id: 'classes',
        label: 'Classes and timetable',
        items: [
          { id: 'timetable', to: '/registrar/timetable', label: 'Classes and timetable', roles: OFFICE },
          { id: 'sections', to: '/registrar/sections', label: 'Course sections', roles: ALL },
          { id: 'catalog', to: '/registrar/catalog', label: 'Course catalog', roles: ALL },
          { id: 'programs', to: '/registrar/programs', label: 'Programs', roles: ALL },
          { id: 'terms', to: '/registrar/terms', label: 'Terms', roles: ALL },
        ],
      },
      { id: 'college', label: 'College academics', items: [{ id: 'college', to: '/registrar/college', label: 'College academics', roles: OFFICE, module: 'college' }] },
      {
        id: 'results',
        label: 'Results',
        items: [
          // Class exams and report cards, for schools. Year end reads these results.
          { id: 'exams', to: '/registrar/exams', label: 'Exams and marks', roles: OFFICE },
          { id: 'grades', to: '/registrar/grades', label: 'Grade sign-off', roles: ALL },
          { id: 'transcripts', to: '/registrar/transcripts', label: 'Transcripts', roles: OFFICE },
        ],
      },
      { id: 'year-end', label: 'Year end', items: [{ id: 'year-end', to: '/registrar/year-end', label: 'Year end', roles: OFFICE }] },
      { id: 'semester-end', label: 'Semester end', items: [{ id: 'semester-end', to: '/registrar/semester-end', label: 'Semester end', roles: OFFICE, module: 'college' }] },
    ],
  },
  {
    id: 'campus',
    label: 'Campus',
    areas: [
      { id: 'transport', label: 'Transport', items: [{ id: 'transport', to: '/registrar/transport', label: 'Transport', roles: OFFICE, module: 'transport' }] },
      { id: 'hostel', label: 'Hostel', items: [{ id: 'hostel', to: '/registrar/hostel', label: 'Hostel', roles: OFFICE, module: 'hostel' }] },
      { id: 'library', label: 'Library', items: [{ id: 'library', to: '/registrar/library', label: 'Library', roles: OFFICE, module: 'library' }] },
      { id: 'stores', label: 'Stores and assets', items: [{ id: 'stores', to: '/registrar/stores', label: 'Stores and assets', roles: OFFICE, module: 'stores' }] },
    ],
  },
  {
    id: 'office',
    label: 'Office',
    areas: [
      {
        id: 'staff',
        label: 'Staff',
        items: [
          { id: 'staff', to: '/registrar/staff', label: 'Staff', roles: OFFICE },
          { id: 'payroll', to: '/registrar/payroll', label: 'Payroll', roles: ADMIN },
        ],
      },
      {
        id: 'reports',
        label: 'Reports',
        items: [
          { id: 'overview', to: '/registrar/overview', label: 'School overview', roles: OFFICE },
          { id: 'insights', to: '/registrar/insights', label: 'Student lists', roles: OFFICE },
          { id: 'reports', to: '/registrar/reports', label: 'Grade reports', roles: ALL },
          { id: 'govt', to: '/registrar/govt', label: 'Govt returns', roles: OFFICE },
        ],
      },
      {
        id: 'setup',
        label: 'Set up',
        items: [
          { id: 'settings', to: '/registrar/settings', label: 'Office settings', roles: ALL },
          { id: 'sis', to: '/registrar/sis', label: 'Import and sync', roles: OFFICE },
          { id: 'operations', to: '/registrar/operations', label: 'Enrolment tools', roles: ALL },
        ],
      },
    ],
  },
];

export const OFFICE_HOME: OfficeItem = { id: 'dashboard', to: '/registrar/dashboard', label: 'Home', roles: ALL };

export type OfficeMenu = {
  /** Every page this person may open. */
  allowed: OfficeItem[];
  /** The sets to show in the menu, empty ones left out. */
  sets: OfficeSet[];
};

/**
 * What one person sees in the Office: their role, the institution mode (which hides
 * college-only or school-only tools) and the optional sections the school switched on.
 */
export function buildOfficeMenu(opts: {
  role: string;
  modeNav: readonly RegistrarNavId[];
  modeLabels: Partial<Record<RegistrarNavId, string>>;
  modules: readonly OfficeModule[];
}): OfficeMenu {
  const { role, modeNav, modeLabels, modules } = opts;
  const visible = (item: OfficeItem) =>
    item.roles.includes(role) &&
    (item.module ? modules.includes(item.module) : modeNav.includes(item.id));
  const label = (item: OfficeItem) => ({ ...item, label: modeLabels[item.id] || item.label });

  const allowed: OfficeItem[] = [OFFICE_HOME];
  const sets: OfficeSet[] = [];
  for (const set of OFFICE_SETS) {
    const areas: OfficeArea[] = [];
    for (const area of set.areas) {
      const items = area.items.filter(visible).map(label);
      allowed.push(...items);
      const hasRecords = items.some((i) => i.id === 'records');
      const shown = items.filter((i) => !(i.menu === 'hide-when-records' && hasRecords));
      if (shown.length) areas.push({ ...area, items: shown });
    }
    if (areas.length) sets.push({ ...set, areas });
  }
  return { allowed, sets };
}

/** The menu link that covers a page, including pages reached only by link. */
export function areaFor(menu: OfficeMenu, pathname: string): OfficeArea | undefined {
  const covers = OFFICE_SETS.flatMap((s) => s.areas).find((a) => a.items.some((i) => isPathIn(pathname, i.to)));
  return covers && menu.sets.flatMap((s) => s.areas).find((a) => a.id === covers.id);
}

export function isPathIn(pathname: string, to: string): boolean {
  return pathname === to || pathname.startsWith(`${to}/`);
}
