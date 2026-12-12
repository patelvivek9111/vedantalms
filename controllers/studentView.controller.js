const studentViewService = require('../services/studentView/studentView.service');
const { isStudentViewEnabled } = require('../services/studentView/flags.service');
const { setAuthCookie } = require('../utils/authCookie');

function handleError(res, err) {
  const status = err.statusCode || err.status || 500;
  return res.status(status).json({
    success: false,
    message: err.message || 'Student View error',
  });
}

function claimFromRequest(req) {
  return req.studentViewClaim || null;
}

function rootAccountIdForCookie(req, data) {
  return (
    req.studentViewInstructor?.rootAccountId ||
    req.user?.rootAccountId ||
    data?.session?.rootAccountId ||
    null
  );
}

exports.getStatus = async (req, res) => {
  try {
    if (!isStudentViewEnabled()) {
      return res.status(403).json({
        success: false,
        message: 'Student View is disabled on this platform',
      });
    }
    const data = await studentViewService.getStudentViewStatus({
      actor: req.studentViewInstructor || req.user,
      courseId: req.params.id,
      studentViewClaim: claimFromRequest(req),
    });
    return res.json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
};

exports.enter = async (req, res) => {
  try {
    if (!isStudentViewEnabled()) {
      return res.status(403).json({
        success: false,
        message: 'Student View is disabled on this platform',
      });
    }
    // Enter must use the real instructor identity (not an existing SV token)
    const instructor = req.studentViewInstructor || req.user;
    if (req.isStudentView && req.studentViewInstructor) {
      // Already in SV — re-enter is idempotent using instructor from claim
    } else if (instructor?.isTestStudent) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to enter Student View',
      });
    }

    const data = await studentViewService.enterStudentView({
      instructor,
      courseId: req.params.id,
      ip: req.ip,
      requestId: req.requestId,
    });
    if (data?.token) {
      setAuthCookie(res, data.token, rootAccountIdForCookie(req, data) || instructor?.rootAccountId);
    }
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
};

exports.leave = async (req, res) => {
  try {
    if (!isStudentViewEnabled()) {
      return res.status(403).json({
        success: false,
        message: 'Student View is disabled on this platform',
      });
    }
    const data = await studentViewService.leaveStudentView({
      actor: req.studentViewInstructor || req.user,
      courseId: req.params.id,
      studentViewClaim: claimFromRequest(req),
      ip: req.ip,
      requestId: req.requestId,
    });
    if (data?.token) {
      const rid =
        data.instructor?.rootAccountId ||
        req.studentViewInstructor?.rootAccountId ||
        req.user?.rootAccountId ||
        null;
      setAuthCookie(res, data.token, rid);
    }
    return res.json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
};

/**
 * POST /api/courses/:id/test_student/reset
 * Wipe non-interactive Test Student history. Session may remain active.
 */
exports.resetTestStudent = async (req, res) => {
  try {
    if (!isStudentViewEnabled()) {
      return res.status(403).json({
        success: false,
        message: 'Student View is disabled on this platform',
      });
    }
    const data = await studentViewService.resetTestStudentHistory({
      actor: req.studentViewInstructor || req.user,
      courseId: req.params.id,
      studentViewClaim: claimFromRequest(req),
      ip: req.ip,
      requestId: req.requestId,
    });
    return res.json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
};
