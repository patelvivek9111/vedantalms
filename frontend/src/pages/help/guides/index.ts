import { everyoneGuides } from './everyone';
import { learningGuides } from './learning';
import { officeGuides } from './office';
import { parentGuides } from './parents';
import { setupGuides } from './setup';
import { teachingGuides } from './teaching';
import type { Audience, Guide, TopicId } from './types';

export type { Audience, Guide, GuideSection, TopicId } from './types';

export const GUIDES: Guide[] = [
  ...everyoneGuides,
  ...learningGuides,
  ...teachingGuides,
  ...parentGuides,
  ...officeGuides,
  ...setupGuides,
];

const bySlug = new Map(GUIDES.map((g) => [g.slug, g]));

export const findGuide = (slug: string | undefined): Guide | undefined => (slug ? bySlug.get(slug) : undefined);

export const TOPICS: { id: TopicId; label: string }[] = [
  { id: 'sign-in', label: 'Signing in' },
  { id: 'classwork', label: 'Courses and classwork' },
  { id: 'teaching', label: 'Teaching a course' },
  { id: 'parents', label: 'Parent app' },
  { id: 'office', label: 'Office work' },
  { id: 'setup', label: 'Setting up and running your school' },
  { id: 'account', label: 'Your account and messages' },
  { id: 'problems', label: 'When something goes wrong' },
];

export const AUDIENCES: { id: Audience; label: string; people: string }[] = [
  { id: 'student', label: 'Student', people: 'students' },
  { id: 'parent', label: 'Parent', people: 'parents' },
  { id: 'teacher', label: 'Teacher', people: 'teachers' },
  { id: 'office', label: 'Office staff', people: 'office staff' },
  { id: 'admin', label: 'School admin', people: 'school admins' },
];

/** Which set of guides suits a signed-in role. */
export function audienceForRole(role: string | null | undefined): Audience | null {
  switch (role) {
    case 'student':
    case 'parent':
    case 'teacher':
    case 'admin':
      return role;
    case 'teaching_assistant':
      return 'teacher';
    case 'registrar':
    case 'department_admin':
    case 'accountant':
      return 'office';
    default:
      return null;
  }
}

/** Topics with their guides for one kind of person, or for everyone. Empty topics are left out. */
export function topicsFor(audience: Audience | null) {
  return TOPICS.map((topic) => ({
    ...topic,
    guides: GUIDES.filter(
      (g) => g.topic === topic.id && (!audience || g.audience.length === 0 || g.audience.includes(audience))
    ),
  })).filter((topic) => topic.guides.length > 0);
}

/** "For teachers and school admins", or an empty string when it is for everyone. */
export function audienceText(guide: Guide): string {
  const names = AUDIENCES.filter((a) => guide.audience.includes(a.id)).map((a) => a.people);
  if (names.length === 0) return '';
  if (names.length === 1) return `For ${names[0]}`;
  return `For ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
