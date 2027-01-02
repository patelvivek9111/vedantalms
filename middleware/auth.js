const { isPreReleaseRole, isPathAllowedForPreReleaseRole, permissionRole } = require('../utils/roles');
const jwt = require('jsonwebtoken');
const User = require('../models/user.model');
const Account = require('../models/account.model');
const { extractTokenFromRequest } = require('../utils/authCookie');
const { SUSPENDED_MESSAGE } = require('./tenant');
const { isTokenRevoked } = require('../services/tokenRevocation.service');
const { guardAnswerKeys } = require('../utils/answerKey');
const { withTenantFilter, setRequestTenant, runWithTenant, getTenantContext } = require('../utils/tenantContext');

function isPlatformAdmin(user) {
  return permissionRole(user) === 'platform_admin';
}

// Protect routes
exports.protect = async (req, res, next) => {
  const token = extractTokenFromRequest(req);

  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Not authorized to access this route',
    });
  }

  let tenantCtx;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Asked together, because every signed-in request waits for both.
    const [revoked, user] = await Promise.all([isTokenRevoked(token), User.findById(decoded.id)]);

    // Signed-out tokens stop working. If the check can't be made, the catch below answers 503 (fail closed).
    if (revoked) {
      return res.status(401).json({
        success: false,
        error: 'Session expired. Please sign in again.',
      });
    }

    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Not authorized to access this route',
      });
    }

    if (user.accountStatus === 'suspended') {
      return res.status(403).json({
        success: false,
        error: user.suspendedMessage(),
      });
    }

    const tokenVersion = decoded.tv ?? 0;
    if (tokenVersion !== (user.tokenVersion || 0)) {
      return res.status(401).json({
        success: false,
        error: 'Session expired. Please sign in again.',
      });
    }

    req.user = user;
    req.isPlatformAdmin = isPlatformAdmin(user);

    if (decoded.impersonatorId) {
      req.impersonatorId = decoded.impersonatorId;
      req.impersonationSessionId = decoded.impersonationSessionId;
      req.isImpersonating = true;
    }

    // Instructor Student View (course-scoped act-as Test Student) — separate from platform impersonation.
    if (decoded.studentView && decoded.studentView.instructorUserId) {
      const { isStudentViewEnabled } = require('../services/studentView/flags.service');
      if (!isStudentViewEnabled()) {
        return res.status(403).json({
          success: false,
          error: 'Student View is disabled on this platform',
        });
      }
      const StudentViewSession = require('../models/studentViewSession.model');
      const sessionId = decoded.studentView.sessionId;
      let sessionActive = true;
      if (sessionId) {
        const session = await StudentViewSession.findById(sessionId).select('active courseId').lean();
        if (!session || !session.active) {
          return res.status(401).json({
            success: false,
            error: 'Student View session has ended. Please sign in again or re-enter Student View.',
          });
        }
        if (
          decoded.studentView.courseId &&
          String(session.courseId) !== String(decoded.studentView.courseId)
        ) {
          return res.status(401).json({
            success: false,
            error: 'Student View session is invalid for this course.',
          });
        }
      }
      const instructor = await User.findById(decoded.studentView.instructorUserId);
      if (!instructor) {
        return res.status(401).json({
          success: false,
          error: 'Student View instructor not found',
        });
      }
      if (instructor.accountStatus === 'suspended') {
        return res.status(403).json({
          success: false,
          error: 'Your account has been suspended. Please contact an administrator.',
        });
      }
      // Phase 7 hardening: claim must bind to Test Student identity only (never a real student).
      const claimTestStudentId = decoded.studentView.testStudentUserId
        ? String(decoded.studentView.testStudentUserId)
        : null;
      if (!claimTestStudentId || String(decoded.id) !== claimTestStudentId) {
        return res.status(401).json({
          success: false,
          error: 'Student View token identity is invalid.',
        });
      }
      if (!user.isTestStudent || String(user._id) !== claimTestStudentId) {
        return res.status(401).json({
          success: false,
          error: 'Student View token must act as the course Test Student.',
        });
      }
      if (
        user.testStudentCourseId &&
        decoded.studentView.courseId &&
        String(user.testStudentCourseId) !== String(decoded.studentView.courseId)
      ) {
        return res.status(401).json({
          success: false,
          error: 'Student View token is not valid for this course.',
        });
      }
      req.isStudentView = true;
      req.studentViewClaim = decoded.studentView;
      req.studentViewInstructor = instructor;
      req.studentViewCourseId = decoded.studentView.courseId
        ? String(decoded.studentView.courseId)
        : undefined;
      // req.user remains the Test Student (decoded.id)
      void sessionActive;
    }

    // On the shared address (mysl8te.com) a request that names no school resolves to the
    // default school. That is a fallback, not a choice, so use the signed-in person's own school.
    // A school named by code, id or its own domain is a choice and must still match below.
    let ownSchool = null;
    if (
      !req.isPlatformAdmin &&
      ['marketing', 'default'].includes(req.tenantResolvedVia) &&
      user.rootAccountId &&
      String(user.rootAccountId) !== String(req.rootAccountId || '')
    ) {
      ownSchool = await Account.findOne({ _id: user.rootAccountId, parentAccountId: null, workflowState: 'active' });
      if (ownSchool) {
        req.rootAccountId = ownSchool._id;
        req.accountId = ownSchool._id;
      }
    }

    // Hard tenancy: non-platform users must match resolved root account
    // (impersonation tokens act as the target user and must also match)
    if (!req.isPlatformAdmin && user.rootAccountId && req.rootAccountId) {
      if (String(user.rootAccountId) !== String(req.rootAccountId)) {
        if (await Account.exists({ _id: user.rootAccountId, workflowState: 'suspended' })) {
          return res.status(403).json({ success: false, error: SUSPENDED_MESSAGE, code: 'INSTITUTION_SUSPENDED' });
        }
        return res.status(403).json({
          success: false,
          error: 'This account belongs to a different institution.',
        });
      }
    }

    // Platform admins may switch tenant via X-Account-Id already resolved in middleware;
    // stamp context flag for downstream.
    const ctx = getTenantContext() || {};
    const nextCtx = {
      ...ctx,
      ...(ownSchool ? { account: ownSchool, isMarketingPortal: false, resolvedVia: 'user' } : {}),
      rootAccountId: req.rootAccountId || user.rootAccountId || ctx.rootAccountId,
      accountId: req.accountId || req.rootAccountId || user.rootAccountId,
      isPlatformAdmin: req.isPlatformAdmin,
      // Marks a signed-in request so models scope queries to this school
      // (see models/plugins/tenantScope.plugin.js).
      authenticated: true,
    };
    setRequestTenant(req, nextCtx);
    tenantCtx = nextCtx;
  } catch (err) {
    const isTokenError =
      err && ['JsonWebTokenError', 'TokenExpiredError', 'NotBeforeError'].includes(err.name);
    if (!isTokenError) {
      // Database or other server-side failure: do not report it as a bad session,
      // which would sign the user out of the app during an outage.
      console.error('[auth.protect] Authentication check failed:', err && err.message);
      return res.status(503).json({
        success: false,
        error: 'Unable to verify your session right now. Please try again.',
      });
    }
    return res.status(401).json({
      success: false,
      error: 'Not authorized to access this route',
    });
  }

  // Accountant and Parent accounts can exist before their features ship. Until then they
  // may only use sign-in and notification routes, so they never reach handlers that
  // treat "anyone who is not a student" as staff.
  if (req.user && isPreReleaseRole(req.user.role) && !isPathAllowedForPreReleaseRole(req.originalUrl, req.user.role)) {
    return res.status(403).json({
      success: false,
      code: 'ROLE_NOT_AVAILABLE_YET',
      error: 'This part of MySl8te is not available for your role yet.',
    });
  }

  guardAnswerKeys(req, res);

  // Run the rest of the chain outside the auth try, so an error thrown by a later
  // handler is not mistaken for an authentication failure. Hand it to Express's
  // error handler instead of letting the promise reject (which would be unhandled).
  try {
    return runWithTenant(tenantCtx, () => next());
  } catch (err) {
    return next(err);
  }
};

// Grant access to specific roles
exports.authorize = (...roles) => {
  return (req, res, next) => {
    const allowedRoles = roles.flat();

    if (!req.user || !req.user.role) {
      return res.status(403).json({
        success: false,
        error: 'Not authorized to access this route',
      });
    }

    if (!allowedRoles.includes(permissionRole(req.user))) {
      return res.status(403).json({
        success: false,
        error: `User role ${req.user.role} is not authorized to access this route`,
      });
    }

    next();
  };
};

exports.isPlatformAdmin = isPlatformAdmin;
exports.withTenantFilter = withTenantFilter;
