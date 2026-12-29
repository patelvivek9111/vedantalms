/**
 * Who may join a course from the catalog, and the seats and waitlist behind it.
 * The catalog page and the enroll route both ask joinRefusals / joinRefusal, so
 * the page never offers a button that the server would refuse.
 */
const mongoose = require('mongoose');
const Course = require('../models/course.model');
const CourseSection = require('../models/courseSection.model');
const CourseOffering = require('../models/courseOffering.model');
const AcademicTerm = require('../models/academicTerm.model');
const StudentHold = require('../models/studentHold.model');
const { selfEnrollRefusal } = require('../utils/courseSelfEnroll');
const { getCatalogSettings, classesOf, classOfStudent, same } = require('./catalogSettings.service');
const { completedCourseIds, prerequisitesOf, unmetPrerequisites, prerequisiteMessage } = require('./registrar/prerequisites.service');

const DAY = 24 * 60 * 60 * 1000;
const idOf = (value) => (value ? String(value._id || value) : null);
const sameId = (field, value) => ({ $eq: [field, value] });

/** Courses the catalog lists, plus any this person already belongs to or is waiting for. */
function catalogFilter(userId) {
  const listed = { published: true, operationalStatus: { $ne: 'archived' }, 'catalog.isPublic': true };
  if (!userId) return listed;
  return {
    $or: [
      listed,
      { students: userId },
      { 'waitlist.student': userId },
      { enrollmentRequests: { $elemMatch: { student: userId, status: 'pending' } } },
    ],
  };
}

function limitOf(course, sections) {
  const own = sections.filter((s) => idOf(s.lmsCourseId) === idOf(course) || idOf(s) === idOf(course.sectionId));
  // Cross-listed sections share one course, so their limits add up.
  const limit = own.length && own.every((s) => s.maxEnrollment != null)
    ? own.reduce((sum, s) => sum + s.maxEnrollment, 0)
    : course.catalog?.maxStudents;
  return limit > 0 ? limit : null;
}

/** Everything the join checks need for these courses, loaded once. */
async function loadContext(courses, user) {
  const sections = await CourseSection.find({
    status: { $ne: 'cancelled' },
    $or: [{ _id: { $in: courses.map((c) => c.sectionId).filter(Boolean) } }, { lmsCourseId: { $in: courses.map((c) => c._id) } }],
  })
    .select('enrollmentMethod maxEnrollment lmsCourseId meetingPattern')
    .lean();
  const rootAccountId = user?.rootAccountId || courses[0]?.rootAccountId;
  const [terms, offerings, settings] = await Promise.all([
    AcademicTerm.find({ _id: { $in: courses.map((c) => idOf(c.academicTermId)).filter(Boolean) } }).lean(),
    CourseOffering.find({ _id: { $in: courses.map((c) => c.offeringId).filter(Boolean) } }).select('prerequisites category').lean(),
    getCatalogSettings(rootAccountId),
  ]);
  const byId = (rows) => new Map(rows.map((row) => [idOf(row), row]));
  const ctx = { sections, sectionById: byId(sections), termById: byId(terms), offeringById: byId(offerings), settings, studentClass: null, hold: null, completed: null };
  if (user && rootAccountId) {
    ctx.hold = await StudentHold.hasBlockingHold(rootAccountId, user._id, { registration: true });
    if (user.role === 'student' && courses.some((c) => prerequisitesOf(c, ctx.offeringById.get(idOf(c.offeringId))).length)) {
      ctx.completed = await completedCourseIds(user._id, rootAccountId);
    }
    if (user.role === 'student' && settings.ownClassOnly && courses.some((c) => classesOf(c).length)) {
      ctx.studentClass = await classOfStudent(user._id, rootAccountId);
    }
  }
  return ctx;
}

/** Null when this student may take the course; otherwise the classes it is for. */
function closedToClass(course, ctx) {
  if (ctx.studentClass === null) return null;
  const classes = classesOf(course);
  return classes.length && !classes.some((c) => same(c, ctx.studentClass)) ? classes : null;
}

const sectionMethod = (course, ctx) => ctx.sectionById.get(idOf(course.sectionId))?.enrollmentMethod;

/** direct, approval or office. The stricter of the section's own method and the catalog rule wins. */
function catalogJoining(course, ctx) {
  const method = sectionMethod(course, ctx);
  const rule = course.catalog?.joining || ctx.settings.joining;
  if (method === 'sis_only' || method === 'registrar_only' || rule === 'office') return 'office';
  return method === 'approval' || rule === 'approval' ? 'approval' : 'direct';
}

const refusal = (joinState, message, extra = {}) => ({
  statusCode: 403,
  body: { success: false, joinState, message, ...extra },
});

async function refusalFor(course, user, ctx, enrollmentSource, now) {
  const basic = selfEnrollRefusal({
    userRole: user.role,
    userRootAccountId: user.rootAccountId,
    course,
    enrollmentSource,
    now,
  });
  if (basic) return basic;

  const classes = enrollmentSource === 'catalog' ? closedToClass(course, ctx) : null;
  if (classes) {
    const names = classes.map((c) => (/^\d/.test(c) ? `Class ${c}` : c)).join(', ');
    return ctx.studentClass
      ? refusal('other_class', `This course is for ${names}`)
      : refusal('class_not_set', `This course is for ${names}. Ask the school office to add you to your class`);
  }

  const term = ctx.termById.get(idOf(course.academicTermId));
  if (term && !AcademicTerm.isEnrollmentOpen(term, now)) {
    const opens = term.enrollmentOpenDate && now < new Date(term.enrollmentOpenDate) && !['closed', 'archived'].includes(term.status);
    return opens
      ? refusal('term_enrollment_not_open', `Enrollment for ${term.name} opens on ${new Date(term.enrollmentOpenDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`)
      : refusal('term_enrollment_closed', `Enrollment is closed for term ${term.name}`);
  }

  const end = course.catalog?.endDate ? new Date(course.catalog.endDate).getTime() : NaN;
  if (enrollmentSource === 'catalog' && now.getTime() >= end + DAY) {
    return refusal('course_ended', 'This course has ended');
  }

  if (ctx.hold) {
    return refusal('hold_blocks_registration', `Registration hold: ${ctx.hold.reason}`, { holdType: ctx.hold.holdType });
  }

  if (user.role !== 'student') return null;
  const enrollmentMethod = sectionMethod(course, ctx);
  const officeOnly = enrollmentMethod === 'sis_only' || enrollmentMethod === 'registrar_only';
  if (officeOnly || (enrollmentSource === 'catalog' && catalogJoining(course, ctx) === 'office')) {
    return refusal('enrollment_method_blocked', 'The school office adds students to this course', { enrollmentMethod });
  }

  // A join code is an invitation the teacher still approves, so prerequisites only apply in the catalog.
  if (enrollmentSource === 'catalog' && ctx.completed) {
    const prerequisites = prerequisitesOf(course, ctx.offeringById.get(idOf(course.offeringId)));
    const unmet = await unmetPrerequisites(prerequisites, ctx.completed, user._id);
    if (unmet.missing.length || unmet.belowMinGrade.length) {
      return refusal('prerequisites_not_met', prerequisiteMessage(unmet), unmet);
    }
  }
  return null;
}

/** Refusal (or null), seat limit and approval need for one course and person. */
async function joinCheck(course, user, { enrollmentSource = 'catalog', now = new Date() } = {}) {
  const ctx = await loadContext([course], user);
  return {
    refusal: await refusalFor(course, user, ctx, enrollmentSource, now),
    limit: limitOf(course, ctx.sections),
    needsApproval:
      user.role === 'student' &&
      (enrollmentSource === 'catalog' ? catalogJoining(course, ctx) : sectionMethod(course, ctx)) === 'approval',
  };
}

/** Whether this person is in the course, waiting for a place, or waiting for approval. */
function belongs(course, userId) {
  const mine = (row) => idOf(row?.student) === String(userId);
  return (
    (course.students || []).some((s) => idOf(s) === String(userId)) ||
    (course.waitlist || []).some(mine) ||
    (course.enrollmentRequests || []).some((r) => mine(r) && r.status === 'pending')
  );
}

/**
 * Adds what the catalog page needs to lean course rows: joinBlock, needsApproval, real limit and
 * prerequisites. Leaves out courses for another class than the student's own.
 */
async function addJoinState(courses, user, now = new Date()) {
  const ctx = await loadContext(courses, user);
  const shown = courses.filter((c) => !ctx.studentClass || !closedToClass(c, ctx) || belongs(c, user._id));
  return Promise.all(
    shown.map(async (course) => {
      const block = user ? await refusalFor(course, user, ctx, 'catalog', now) : null;
      return {
        ...course,
        catalog: {
          ...course.catalog,
          maxStudents: limitOf(course, ctx.sections),
          prerequisites: prerequisitesOf(course, ctx.offeringById.get(idOf(course.offeringId))).map((p) =>
            p.minGrade ? `${p.courseCode} (${p.minGrade} or better)` : p.courseCode
          ),
        },
        joinBlock: block ? { state: block.body.joinState, message: block.body.message } : null,
        needsApproval: catalogJoining(course, ctx) === 'approval',
        term: ctx.termById.get(idOf(course.academicTermId))?.name || '',
        times: ctx.sectionById.get(idOf(course.sectionId))?.meetingPattern || '',
        courseType: ctx.offeringById.get(idOf(course.offeringId))?.category || '',
      };
    })
  );
}

const hasRoom = (limit) => ({ $lt: [{ $size: { $ifNull: ['$students', []] } }, limit] });

/** Take a place in one step, so people joining together can't pass the limit. Null when there is no place. */
function claimSeat(courseId, userId, limit) {
  return Course.findOneAndUpdate(
    { _id: courseId, students: { $ne: userId }, ...(limit ? { $expr: hasRoom(limit) } : {}) },
    { $addToSet: { students: userId } },
    { returnDocument: 'after' }
  );
}

const others = (field, student, extra = []) => ({
  $filter: { input: { $ifNull: [field, []] }, as: 'row', cond: { $not: [{ $and: [sameId('$$row.student', student), ...extra] }] } },
});
const withoutWaitlistRequest = (student) => others('$enrollmentRequests', student, [sameId('$$row.status', 'waitlisted')]);

/** Add someone to the end of the waitlist. Null when they are already on it or in the course. */
function joinWaitlist(courseId, userId) {
  const student = new mongoose.Types.ObjectId(String(userId));
  const now = new Date();
  return Course.findOneAndUpdate(
    { _id: courseId, students: { $ne: student }, 'waitlist.student': { $ne: student } },
    [
      {
        $set: {
          waitlist: {
            $concatArrays: [
              { $ifNull: ['$waitlist', []] },
              [{ _id: new mongoose.Types.ObjectId(), student, position: { $add: [{ $size: { $ifNull: ['$waitlist', []] } }, 1] }, addedDate: now }],
            ],
          },
          enrollmentRequests: {
            $concatArrays: [withoutWaitlistRequest(student), [{ _id: new mongoose.Types.ObjectId(), student, status: 'waitlisted', requestDate: now }]],
          },
        },
      },
    ],
    { returnDocument: 'after', updatePipeline: true }
  );
}

/** Take someone off the waitlist and move the rest up. Null when they are not on it. */
function leaveWaitlist(courseId, userId) {
  const student = new mongoose.Types.ObjectId(String(userId));
  return Course.findOneAndUpdate(
    { _id: courseId, 'waitlist.student': student },
    [
      { $set: { waitlist: others('$waitlist', student), enrollmentRequests: withoutWaitlistRequest(student) } },
      {
        $set: {
          waitlist: {
            $map: {
              input: { $range: [0, { $size: '$waitlist' }] },
              as: 'i',
              in: { $mergeObjects: [{ $arrayElemAt: ['$waitlist', '$$i'] }, { position: { $add: ['$$i', 1] } }] },
            },
          },
        },
      },
    ],
    { returnDocument: 'after', updatePipeline: true }
  );
}

/** When a place has opened, give it to the first person waiting. Returns their id, or null. */
async function promoteNext(courseId, actorId) {
  const course = await Course.findById(courseId).lean();
  const next = course?.waitlist?.[0]?.student;
  if (!next) return null;
  const { sections } = await loadContext([course], null);
  if (!(await claimSeat(courseId, next, limitOf(course, sections)))) return null;
  await leaveWaitlist(courseId, next);
  try {
    const { activateEnrollment } = require('./registrar/enrollmentWrite.service');
    await activateEnrollment({ course, studentId: next, actorId, source: 'system', mirrorCourseStudents: false });
  } catch (err) {
    console.warn('Enrollment record for waitlist promotion failed:', err.message);
  }
  const Todo = require('../models/todo.model');
  const User = require('../models/user.model');
  const person = await User.findById(next).select('firstName lastName').lean();
  if (person) {
    await Todo.create({
      title: `Student ${person.firstName} ${person.lastName} has been promoted from waitlist to "${course.title}"`,
      dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
      user: course.instructor,
      type: 'waitlist_promotion',
      courseId: course._id,
      studentId: next,
      action: 'completed',
    }).catch((err) => console.error('Error noting waitlist promotion:', err));
  }
  return String(next);
}

/** Lean courses as the Office sees them: listed or not, why not, and whether students can join now. */
async function describeForOffice(courses, now = new Date()) {
  const ctx = await loadContext(courses, null);
  return courses.map((course) => {
    const catalog = course.catalog || {};
    const term = ctx.termById.get(idOf(course.academicTermId));
    const deadline = catalog.enrollmentDeadline ? new Date(catalog.enrollmentDeadline).getTime() : NaN;
    const hidden = [
      !catalog.isPublic && 'setting_off',
      !course.published && 'not_published',
      !(catalog.startDate && catalog.endDate) && 'no_dates',
    ].filter(Boolean);
    let closed = null;
    if (term && !AcademicTerm.isEnrollmentOpen(term, now)) closed = 'term_closed';
    else if (now.getTime() >= new Date(catalog.endDate || NaN).getTime() + DAY) closed = 'ended';
    else if (now.getTime() >= deadline + DAY) closed = 'deadline_passed';
    return {
      _id: course._id,
      title: course.title,
      courseCode: catalog.courseCode || '',
      subject: catalog.subject || '',
      levels: catalog.levels || [],
      instructor: [course.instructor?.firstName, course.instructor?.lastName].filter(Boolean).join(' '),
      term: term?.name || '',
      isPublic: Boolean(catalog.isPublic),
      hidden,
      closed,
      joining: catalog.joining || '',
      /** What actually applies once the section's own method is counted. */
      joiningNow: catalogJoining(course, ctx),
      studentCount: (course.students || []).length,
      limit: limitOf(course, ctx.sections),
    };
  });
}

module.exports = { catalogFilter, describeForOffice, joinCheck, addJoinState, claimSeat, joinWaitlist, leaveWaitlist, promoteNext };
