/**
 * Phase 3 — Student View read-path visibility helpers (P3-T1–T4).
 */
const {
  treatAsStudent,
  studentModuleQuery,
  studentAssignmentListQuery,
  assertStudentModuleReadable,
  assertStudentPageReadable,
} = require('../../../services/studentView/visibility.service');

describe('studentView visibility.service (Phase 3)', () => {
  describe('treatAsStudent', () => {
    it('treats real students as student (P3-T4)', () => {
      expect(treatAsStudent({ user: { role: 'student' } })).toBe(true);
    });

    it('treats Student View claim as student even if role odd (P3-T1)', () => {
      expect(
        treatAsStudent({
          isStudentView: true,
          user: { role: 'student', isTestStudent: true },
        })
      ).toBe(true);
      expect(
        treatAsStudent({
          isStudentView: true,
          user: { role: 'teacher' },
        })
      ).toBe(true);
    });

    it('does not treat instructors as students', () => {
      expect(treatAsStudent({ user: { role: 'teacher' } })).toBe(false);
      expect(treatAsStudent({ user: { role: 'admin' } })).toBe(false);
    });
  });

  describe('list query fragments', () => {
    it('hides unpublished modules for students (P3-T1)', () => {
      expect(studentModuleQuery(true)).toEqual({ published: true });
      expect(studentModuleQuery(false)).toEqual({});
    });

    it('hides unpublished / not-yet-available assignments for students (P3-T1)', () => {
      const now = new Date('2026-06-01T00:00:00.000Z');
      expect(studentAssignmentListQuery(true, now)).toEqual({
        published: true,
        $or: [
          { availableFrom: null },
          { availableFrom: { $lte: now } },
        ],
      });
      expect(studentAssignmentListQuery(false, now)).toEqual({});
    });

    it('published filters remain empty for instructors after Leave (P3-T1 leave path)', () => {
      expect(studentModuleQuery(false)).toEqual({});
      expect(studentAssignmentListQuery(false)).toEqual({});
    });
  });

  describe('detail gates', () => {
    it('denies unpublished module detail for Test Student / student (P3-T1)', () => {
      expect(
        assertStudentModuleReadable(true, { published: false })
      ).toMatchObject({ ok: false, status: 404 });
    });

    it('allows published module detail in SV (P3-T3)', () => {
      expect(assertStudentModuleReadable(true, { published: true })).toEqual({
        ok: true,
      });
    });

    it('allows instructor to open unpublished module after Leave', () => {
      expect(assertStudentModuleReadable(false, { published: false })).toEqual({
        ok: true,
      });
    });

    it('opens and closes a module page with its module (P3-T1, P3-T3)', () => {
      const page = { module: 'm1', published: false };
      expect(assertStudentPageReadable(true, page, { published: true })).toEqual({ ok: true });
      expect(
        assertStudentPageReadable(true, { ...page, published: true }, { published: false })
      ).toMatchObject({ ok: false, status: 404 });
      expect(assertStudentPageReadable(true, page, null)).toMatchObject({ ok: false, status: 404 });
      expect(assertStudentPageReadable(false, page, { published: false })).toEqual({ ok: true });
    });

    it('keeps an unpublished group page closed to students', () => {
      expect(
        assertStudentPageReadable(true, { groupSet: 'g1', published: false }, null)
      ).toMatchObject({ ok: false, status: 404 });
    });
  });
});
