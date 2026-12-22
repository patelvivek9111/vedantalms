/**
 * Student records saved before sections were normalised can hold "a" instead of "A".
 * Classes always store sections in capitals, so those students did not match their class
 * (parent timetable, report card attendance, class lists). Trim and uppercase them.
 */
module.exports = {
  id: '007-uppercase-student-sections',
  description: 'Uppercase and trim StudentRecord.section so it matches ClassGroup.section',
  async up({ dryRun, log, addStats }) {
    const StudentRecord = require('../../../models/sis/studentRecord.model');
    const cursor = StudentRecord.collection.find({ section: { $type: 'string', $regex: /[a-z]|^\s|\s$/ } }, { projection: { section: 1 } });
    let scanned = 0;
    let updated = 0;
    for await (const row of cursor) {
      scanned += 1;
      const next = String(row.section || '').trim().toUpperCase();
      if (next === row.section) continue;
      if (!dryRun) await StudentRecord.collection.updateOne({ _id: row._id }, { $set: { section: next } });
      updated += 1;
    }
    addStats({ scanned, updated, dryRun });
    log(`Uppercased the section on ${updated} student records (scanned ${scanned})`);
  },
};
