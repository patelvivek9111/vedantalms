/** Adds what the tour needs on top of scripts/seedVisualE2e.js: known student passwords and a parent with a child. */
const path = require('path');
const root = path.join(__dirname, '../..');
const load = (file) => require(path.join(root, file));
const mongoose = load('node_modules/mongoose');

async function main() {
  if (!/127\.0\.0\.1|localhost/.test(process.env.MONGODB_URI || '')) throw new Error('This only runs against a local test database.');
  await mongoose.connect(process.env.MONGODB_URI);
  const { ensureDefaultRootAccount } = load('services/tenancy/ensureDefaultRootAccount.service');
  const { ensureAccountMembership } = load('services/tenancy/accountMembership.service');
  const User = load('models/user.model');
  const account = await ensureDefaultRootAccount();
  const school = { rootAccountId: account._id, accountId: account._id };

  for (const user of await User.find({ role: 'student' })) {
    user.password = 'password123';
    await user.save();
  }

  const email = 'parent@vidyalms.com';
  if (!(await User.exists({ email }))) {
    const parent = await User.create({ firstName: 'Meera', lastName: 'Nair', email, password: 'password123', role: 'parent', ...school });
    await ensureAccountMembership({ user: parent, rootAccountId: account._id, role: 'parent' });
    const teacher = await User.findOne({ role: 'teacher' });
    const place = { classLevel: '5', section: 'B' };
    await load('models/sis/classGroup.model').create({ ...school, ...place, academicYear: '2026-27', classTeacherId: teacher._id });
    const group = await load('models/sis/classGroup.model').findOne({ rootAccountId: account._id, ...place });
    const childLogin = await User.findOne({ email: /^riya\.nair@/ });
    const child = await load('models/sis/studentRecord.model').create({
      ...school, ...place, userId: childLogin._id, admissionNumber: 'G-1042', firstName: 'Riya', lastName: 'Nair', rollNumber: '12',
    });
    const guardian = await load('models/sis/guardian.model').create({ ...school, firstName: 'Meera', lastName: 'Nair', email, userId: parent._id });
    await load('models/sis/guardianLink.model').create({ ...school, studentId: child._id, guardianId: guardian._id, relationship: 'mother' });
    const course = await load('models/course.model').findOne({ students: childLogin._id });
    await load('models/enrollment.model').create({
      ...school, studentId: childLogin._id, lmsCourseId: course._id, role: 'student', status: 'active',
    });
    await load('models/sis/dailyAttendance.model').create({
      ...school, classGroupId: group._id, academicYear: '2026-27', period: -1, markedBy: teacher._id,
      date: new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`), entries: [{ studentId: child._id, status: 'present' }],
    });
  }
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
