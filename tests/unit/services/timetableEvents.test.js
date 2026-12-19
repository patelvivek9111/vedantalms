const { expandTimetableSlots } = require('../../../services/sis/timetableEvents');

describe('expandTimetableSlots', () => {
  const schedule = { periods: [{ index: 0, start: '08:30', end: '09:10', isBreak: false }] };
  const slots = [{
    _id: 'slot1',
    day: 1,
    periodIndex: 0,
    subject: 'Office Test Maths',
    teacherName: 'Radha Krishna',
    classLabel: '8-A',
    academicYear: '2026-27',
  }];

  it('places a Monday period on Monday only', () => {
    const events = expandTimetableSlots({
      schedule,
      slots,
      start: '2026-12-14',
      end: '2026-12-20',
      viewer: 'student',
    });
    expect(events).toHaveLength(1);
    expect(events[0].title).toBe('Office Test Maths · Radha Krishna');
    expect(events[0].source).toBe('timetable');
    expect(events[0].start.getFullYear()).toBe(2026);
    expect(events[0].start.getMonth()).toBe(11);
    expect(events[0].start.getDate()).toBe(14);
    expect(events[0].start.getHours()).toBe(8);
    expect(events[0].start.getMinutes()).toBe(30);
    expect(events[0].end.getHours()).toBe(9);
    expect(events[0].end.getMinutes()).toBe(10);
  });

  it('names the class for a teacher', () => {
    const events = expandTimetableSlots({
      schedule,
      slots,
      start: '2026-12-14',
      end: '2026-12-14',
      viewer: 'teacher',
    });
    expect(events[0].title).toBe('8-A · Office Test Maths');
  });
});
