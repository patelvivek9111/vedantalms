const mongoose = require('mongoose');
const { tenantScopePlugin, scopeRootAccountId } = require('./tenantScope.plugin');

/**
 * When a signed-in request is scoped to one school, refuse to attach a record to a
 * course (or module/assignment) that exists only in another school. Without this, a
 * School B user could create rows under School A's course id: the scoped parent
 * lookup finds nothing, and the row is stamped with School B's id but points at A.
 * A parent id that does not exist anywhere keeps the old behaviour.
 */
async function assertParentInScope(modelName, id) {
  if (!id || !scopeRootAccountId() || !mongoose.isValidObjectId(id)) return;
  let Model;
  try {
    Model = mongoose.model(modelName);
  } catch {
    return;
  }
  const visible = await Model.exists({ _id: id });
  if (visible) return;
  const anywhere = await Model.exists({ _id: id }).setOptions({ skipTenantScope: true });
  if (!anywhere) return;
  const err = new Error(`${modelName} not found`);
  err.status = 404;
  err.statusCode = 404;
  err.code = 'CROSS_TENANT_PARENT';
  throw err;
}

/**
 * Stamp rootAccountId from a related Course (or Module/Assignment chain) when missing.
 */
function courseChildTenantPlugin(schema, options = {}) {
  schema.plugin(tenantScopePlugin, options);

  const coursePath = options.coursePath || 'course';
  const modulePath = options.modulePath || null;

  schema.pre('validate', async function () {
    const refs = [];
    if (coursePath && this[coursePath] && (this.isNew || this.isModified(coursePath))) refs.push(['Course', this[coursePath]]);
    if (modulePath && this[modulePath] && (this.isNew || this.isModified(modulePath))) {
      refs.push([modulePath === 'assignment' || modulePath === 'assignmentId' ? 'Assignment' : 'Module', this[modulePath]]);
    }
    for (const [name, id] of refs) {
      // eslint-disable-next-line no-await-in-loop
      await assertParentInScope(name, id?._id || id);
    }
  });

  schema.pre('validate', async function (next) {
    try {
      if (this.rootAccountId) return next();

      let courseId = coursePath && this[coursePath] ? this[coursePath] : null;

      if (!courseId && modulePath && this[modulePath]) {
        const refId = this[modulePath];
        // Assignment → Module → Course
        if (modulePath === 'assignment' || modulePath === 'assignmentId') {
          try {
            const Assignment = mongoose.model('Assignment');
            const asg = await Assignment.findById(refId).select('module rootAccountId').lean();
            if (asg?.rootAccountId) {
              this.rootAccountId = asg.rootAccountId;
              this.accountId = this.accountId || asg.rootAccountId;
              return next();
            }
            if (asg?.module) {
              const Module = mongoose.model('Module');
              const mod = await Module.findById(asg.module).select('course rootAccountId').lean();
              if (mod?.rootAccountId) {
                this.rootAccountId = mod.rootAccountId;
                this.accountId = this.accountId || mod.rootAccountId;
                return next();
              }
              courseId = mod?.course;
            }
          } catch {
            /* model may not be registered yet */
          }
        } else {
          try {
            const Module = mongoose.model('Module');
            const mod = await Module.findById(refId).select('course rootAccountId').lean();
            if (mod?.rootAccountId) {
              this.rootAccountId = mod.rootAccountId;
              this.accountId = this.accountId || mod.rootAccountId;
              return next();
            }
            courseId = mod?.course;
          } catch {
            /* ignore */
          }
        }
      }

      if (courseId) {
        try {
          const Course = mongoose.model('Course');
          const course = await Course.findById(courseId).select('rootAccountId accountId').lean();
          if (course?.rootAccountId) {
            this.rootAccountId = course.rootAccountId;
            this.accountId = this.accountId || course.accountId || course.rootAccountId;
          }
        } catch {
          /* ignore */
        }
      }
      return next();
    } catch (err) {
      return next(err);
    }
  });
}

module.exports = { courseChildTenantPlugin, assertParentInScope };
