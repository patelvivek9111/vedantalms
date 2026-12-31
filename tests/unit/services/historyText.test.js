// The Change history on a student record: saved entries put into words.
const { Types } = require('mongoose');
const { describe: inWords } = require('../../../services/sis/historyText');

const updated = (before, after, names) => inWords({ entityType: 'sis.student', action: 'sis.student.updated', before, after }, names);
const lines = (e) => e.changes.map((c) => (c.note ? `${c.field} ${c.note}` : `${c.field}: ${c.from} > ${c.to}`));

describe('student history in words', () => {
  it('lists each changed detail on its own, from entries already saved', () => {
    const govt = { motherTongue: '', religion: '', minority: false, bpl: false, cwsn: false, nationality: 'Indian', boardSubjects: [] };
    const address = { line1: '', line2: '', city: '', pincode: '', country: 'India' };
    const e = updated(
      { govt, address, socialCategory: 'undisclosed', bloodGroup: '', admissionDate: new Date('2026-12-30'), previousSchool: '', house: '', updatedAt: new Date(1) },
      {
        govt: { ...govt, motherTongue: 'Marathi', cwsn: true, boardSubjects: [{ code: '041', name: 'Mathematics' }] },
        address: { ...address, line1: '11 Station Road', pincode: '380009' },
        socialCategory: 'obc', bloodGroup: 'B+', admissionDate: new Date('2026-04-02'), previousSchool: 'Green Field School', house: 'Blue', updatedAt: new Date(2),
      }
    );
    expect(lines(e).sort()).toEqual([
      'Address:  > 11 Station Road', 'Admission date: 30 Dec 2026 > 2 Apr 2026', 'Blood group:  > B+', 'Board subjects:  > 041 Mathematics',
      'Category: Not stated > OBC', 'Child with special needs: No > Yes', 'House:  > Blue', 'Mother tongue:  > Marathi', 'PIN code:  > 380009',
      'Previous school:  > Green Field School',
    ]);
  });

  it('does not count a field the older entry never had as a change', () => {
    expect(updated({ firstName: 'Asha' }, { firstName: 'Asha', classYear: '', govt: { nationality: 'Indian', bpl: false }, address: { country: 'India' }, college: { semester: 0 } }).changes).toEqual([]);
  });

  it('never shows ids or medical notes', () => {
    const [a, b, gone] = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
    const e = updated({ userId: null, photoFileId: a, programId: a, medical: null }, { userId: b, photoFileId: null, programId: gone, medical: '[restricted]' }, { programs: new Map([[String(a), 'BSc Physics']]) });
    expect(lines(e)).toEqual(['Student login added', 'Photo removed', 'Program: BSc Physics > A program since deleted', 'Medical notes changed']);
  });

  it('names every other kind of entry', () => {
    const say = (action, after = {}, before = null) => {
      const e = inWords({ entityType: 'sis.student', action, before, after });
      return [e.text, e.detail, ...lines(e)].filter(Boolean).join(' | ');
    };
    expect(say('sis.student.login_granted', { created: true })).toBe('Student login created');
    expect(say('sis.student.login_granted', { created: false })).toBe('Existing login connected');
    expect(say('sis.student.document_saved', { type: 'Birth certificate', status: 'verified' })).toBe('Paper saved | Birth certificate: Checked');
    expect(say('sis.student.dues_reminder_sent', { due: 1250000 })).toBe('Accountant asked to clear the fees | ₹12,500 due');
    expect(say('sis.govt.apaar_updated', { status: 'linked', apaarId: '123456789012' }, { status: 'pending', apaarId: '' })).toBe('APAAR details changed | APAAR status: Requested > Linked | APAAR ID:  > 123456789012');
    expect(say('sis.exams.promotion_undone', { classLevel: '5', section: 'A' }, { result: 'promoted', toClass: '6' })).toBe('Year-end decision undone | was promoted, back in class 5-A');
    expect(say('sis.college.semester_moved', { semester: 3, term: 'Monsoon 2026', backlogs: 1 }, { semester: 2 })).toBe('Moved to semester 3 | Monsoon 2026 · 1 backlog');
    // One nobody has written words for yet.
    expect(say('sis.student.bus_pass_given')).toBe('Bus pass given');
  });

  it('says which parent, and what changed for them', () => {
    const id = new Types.ObjectId();
    const link = { studentId: new Types.ObjectId(), guardianId: id, relationship: 'mother', canPickUp: true };
    const e = inWords({ entityType: 'sis.guardian_link', action: 'sis.guardian_link.updated', before: link, after: { ...link, canPickUp: false } }, { guardians: new Map([[String(id), 'Meera Shah']]) });
    expect([e.detail, ...lines(e)]).toEqual(['Meera Shah (mother)', 'Can pick up: Yes > No']);
  });
});
