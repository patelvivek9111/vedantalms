const { permissionRole } = require('../utils/roles');
const User = require('../models/user.model');
const LoginActivity = require('../models/loginActivity.model');
const PasswordResetToken = require('../models/passwordResetToken.model');
const { validationResult } = require('express-validator');
const { validatePassword } = require('../utils/passwordPolicy');
const { isPublicRegistrationDisabled, getSecurityPolicy } = require('../services/securityPolicy.service');
const { setAuthCookie, clearAuthCookie, AUTH_COOKIE_NAME } = require('../utils/authCookie');
const { revokeToken, disconnectSockets } = require('../services/tokenRevocation.service');
const { sendEmail } = require('../utils/emailService');
const { resolveProfilePictureUrl } = require('../utils/profilePictureUrl');
const { withTenantFilter } = require('../utils/tenantContext');
const { ensureAccountMembership, findUserByLoginId } = require('../services/tenancy/accountMembership.service');
const academicAuditService = require('../services/academicAudit.service');

const SELF_REGISTER_ROLES = new Set(['student']);
const DEV_SELF_REGISTER_ROLES = new Set(['student', 'teacher']);

function isLegacyUserClaimEnabled() {
  const raw = process.env.ALLOW_LEGACY_USER_CLAIM;
  if (raw == null || raw === '') return true;
  return !['0', 'false', 'no', 'off'].includes(String(raw).trim().toLowerCase());
}

async function isDefaultRoot(rootAccountId) {
  const { resolveDefaultRootId } = require('../middleware/tenant');
  return String(await resolveDefaultRootId()) === String(rootAccountId);
}

function resolveRegistrationRole(requestedRole, rootAccountId) {
  if (isPublicRegistrationDisabled(rootAccountId)) {
    return null;
  }
  if (process.env.NODE_ENV === 'production') {
    return 'student';
  }
  if (requestedRole && DEV_SELF_REGISTER_ROLES.has(requestedRole)) {
    return requestedRole;
  }
  return 'student';
}

async function sendAuthResponse(res, statusCode, user) {
  const token = user.getSignedJwtToken();
  setAuthCookie(res, token, user.rootAccountId);
  const profilePicture = await resolveProfilePictureUrl(user.profilePicture || '', { userId: user._id });
  return res.status(statusCode).json({
    success: true,
    token,
    user: {
      id: user._id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      role: user.role,
      bio: user.bio || '',
      profilePicture,
      rootAccountId: user.rootAccountId || null,
    },
  });
}

async function claimLegacyUserForTenant(legacy, req, normalizedEmail) {
  const before = {
    rootAccountId: legacy.rootAccountId || null,
    accountId: legacy.accountId || null,
  };
  await User.updateOne(
    { _id: legacy._id },
    { $set: { rootAccountId: req.rootAccountId, accountId: req.rootAccountId } }
  );
  legacy.rootAccountId = req.rootAccountId;
  legacy.accountId = req.rootAccountId;

  await academicAuditService
    .recordAuditEvent({
      actorId: legacy._id,
      entityType: 'User',
      entityId: legacy._id,
      action: 'auth.legacy_user_claimed',
      before,
      after: {
        rootAccountId: req.rootAccountId,
        accountId: req.rootAccountId,
      },
      severity: 'warning',
      ip: req.ip || req.connection?.remoteAddress,
      requestId: req.id || req.requestId,
      rootAccountId: req.rootAccountId,
      metadata: {
        email: normalizedEmail,
        host: req.get?.('host') || req.tenantHost || null,
      },
    })
    .catch(() => {});
}

// @desc    Register user
// @route   POST /api/auth/register
// @access  Public
exports.register = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array().map((err) => ({
          field: err.param,
          message: err.msg,
        })),
      });
    }

    const { firstName, lastName, email, password, role, termsAccepted } = req.body;

    const mustAcceptTerms = process.env.NODE_ENV === 'production';
    if (mustAcceptTerms && !termsAccepted) {
      return res.status(400).json({
        success: false,
        message: 'You must accept the Terms of Service and Privacy Policy',
      });
    }

    const assignedRole = resolveRegistrationRole(role, req.rootAccountId);
    if (!assignedRole) {
      return res.status(403).json({
        success: false,
        message: 'Public registration is disabled. Contact your administrator.',
      });
    }

    if (getSecurityPolicy(req.rootAccountId).maintenanceMode) {
      return res.status(503).json({
        success: false,
        message: 'Registration is unavailable during maintenance.',
      });
    }

    if (role && !SELF_REGISTER_ROLES.has(role) && process.env.NODE_ENV === 'production') {
      return res.status(400).json({
        success: false,
        message: 'Invalid role for public registration',
      });
    }

    const passwordCheck = validatePassword(password);
    if (!passwordCheck.valid) {
      return res.status(400).json({
        success: false,
        message: passwordCheck.message,
      });
    }

    const existing = await User.findOne(
      withTenantFilter({ email }, req.rootAccountId)
    );
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'User with this email already exists',
      });
    }

    const user = await User.create({
      firstName,
      lastName,
      email,
      password,
      role: assignedRole,
      bio: '',
      privacyConsentAt: new Date(),
      rootAccountId: req.rootAccountId,
      accountId: req.rootAccountId,
    });

    try {
      await ensureAccountMembership({
        user,
        rootAccountId: req.rootAccountId,
        accountId: req.rootAccountId,
        role: assignedRole,
      });
    } catch (membershipErr) {
      // Don't leave a half-created user behind (it could never log in).
      await User.deleteOne({ _id: user._id });
      if (membershipErr.code === 'LOGIN_ID_CONFLICT') {
        return res.status(409).json({ success: false, message: 'An account with this email already exists' });
      }
      throw membershipErr;
    }

    return await sendAuthResponse(res, 201, user);
  } catch (err) {
    console.error('Registration error:', err.message);
    res.status(500).json({
      success: false,
      message: 'Server error during registration',
    });
  }
};

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Please provide an email and password' });
    }

    const policy = getSecurityPolicy(req.rootAccountId);
    const normalizedEmail = String(email).toLowerCase().trim();

    let user =
      (await findUserByLoginId(req.rootAccountId, normalizedEmail)) ||
      (await User.findOne(withTenantFilter({ email: normalizedEmail }, req.rootAccountId)).select(
        '+password'
      ));

    // Migration window: legacy users missing rootAccountId (env-gated; disable after backfill).
    // The claim into this school is applied only after the password is verified below,
    // so a failed login attempt can never move someone else's account.
    // Legacy rows come from the single-school days, so they may only be claimed into the
    // default school. Claiming into any school chosen at login (X-Account-Id, ?account=)
    // would let an old account, possibly a teacher or admin, join another school.
    let legacyClaimPending = false;
    if (!user && req.rootAccountId && isLegacyUserClaimEnabled() && (await isDefaultRoot(req.rootAccountId))) {
      const legacy = await User.findOne({
        email: normalizedEmail,
        $or: [{ rootAccountId: null }, { rootAccountId: { $exists: false } }],
      }).select('+password');
      if (legacy) {
        user = legacy;
        legacyClaimPending = true;
      }
    }

    if (!user) {
      // Canvas-style: email exists at another institution → wrong school, not bad password.
      let wrongSchool = false;
      if (req.rootAccountId) {
        const elsewhere = await User.findOne({
          email: normalizedEmail,
          rootAccountId: { $ne: req.rootAccountId },
        })
          .select('_id rootAccountId')
          .lean();
        wrongSchool = Boolean(elsewhere?.rootAccountId);
      }

      await LoginActivity.create({
        userId: null,
        ipAddress: req.ip || req.connection.remoteAddress,
        userAgent: req.get('User-Agent') || 'Unknown',
        success: false,
        failureReason: wrongSchool ? 'Wrong school' : 'User not found',
      });

      if (wrongSchool) {
        return res.status(401).json({
          message: 'Incorrect login details or school selected.',
          code: 'WRONG_SCHOOL',
        });
      }

      return res.status(401).json({ message: 'Incorrect login details or school selected.' });
    }

    if (policy.maintenanceMode && permissionRole(user) !== 'admin') {
      return res.status(503).json({
        message: 'The system is under maintenance. Please try again later.',
      });
    }

    // Lock out repeated failures from the same IP for this account. Counting failures from
    // every IP would let anyone lock a classmate or teacher out just by typing wrong passwords.
    // A much higher account-wide threshold still stops guessing spread across many IPs.
    const lockoutWindow = new Date(Date.now() - 15 * 60 * 1000);
    const clientIp = req.ip || req.connection.remoteAddress;
    const accountWideMultiplier = Math.max(
      1,
      parseInt(process.env.LOGIN_LOCKOUT_ACCOUNT_MULTIPLIER || '10', 10) || 10
    );
    const [failuresFromIp, failuresTotal] = await Promise.all([
      LoginActivity.countDocuments({
        userId: user._id,
        success: false,
        ipAddress: clientIp,
        timestamp: { $gte: lockoutWindow },
      }),
      LoginActivity.countDocuments({
        userId: user._id,
        success: false,
        timestamp: { $gte: lockoutWindow },
      }),
    ]);
    if (
      failuresFromIp >= policy.maxLoginAttempts ||
      failuresTotal >= policy.maxLoginAttempts * accountWideMultiplier
    ) {
      return res.status(429).json({
        message: 'Too many failed login attempts. Please try again in 15 minutes.',
      });
    }

    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      await LoginActivity.create({
        userId: user._id,
        ipAddress: req.ip || req.connection.remoteAddress,
        userAgent: req.get('User-Agent') || 'Unknown',
        success: false,
        failureReason: 'Invalid password',
      });
      return res.status(401).json({ message: 'Incorrect login details or school selected.' });
    }

    if (user.accountStatus === 'suspended') {
      await LoginActivity.create({
        userId: user._id,
        ipAddress: req.ip || req.connection.remoteAddress,
        userAgent: req.get('User-Agent') || 'Unknown',
        success: false,
        failureReason: 'Account suspended',
      });
      return res.status(403).json({
        message: 'Your account has been suspended. Please contact an administrator.',
      });
    }

    if (legacyClaimPending) {
      await claimLegacyUserForTenant(user, req, normalizedEmail);
    }

    await LoginActivity.create({
      userId: user._id,
      ipAddress: req.ip || req.connection.remoteAddress,
      userAgent: req.get('User-Agent') || 'Unknown',
      success: true,
    });

    user.lastLogin = new Date();
    await user.save();

    if (req.rootAccountId) {
      await ensureAccountMembership({
        user,
        rootAccountId: req.rootAccountId,
        accountId: req.rootAccountId,
        role: user.role,
      });
    }

    return await sendAuthResponse(res, 200, user);
  } catch (err) {
    if (err?.code === 'LOGIN_ID_CONFLICT') {
      console.warn('Login refused: login id belongs to another user', { rootAccountId: String(req.rootAccountId || '') });
      return res.status(409).json({
        message: 'This sign-in is linked to a different account. Please contact your school administrator.',
      });
    }
    console.error('Login error:', err.message);
    res.status(500).json({ message: 'Server error' });
  }
};

/** Every distinct login token this request carries (Bearer header and auth cookie). */
function tokensOnRequest(req) {
  const tokens = new Set();
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const t = header.slice(7).trim();
    if (t) tokens.add(t);
  }
  if (req.cookies && req.cookies[AUTH_COOKIE_NAME]) tokens.add(req.cookies[AUTH_COOKIE_NAME]);
  return [...tokens];
}

// @desc    Logout: sign this session's token out on the server and clear the auth cookie
// @route   POST /api/auth/logout
// @access  Public (the token being signed out is the credential)
exports.logout = async (req, res) => {
  clearAuthCookie(res);
  try {
    for (const token of tokensOnRequest(req)) {
      await revokeToken(token, { reason: 'logout' });
    }
    return res.json({ success: true, message: 'Logged out' });
  } catch (err) {
    console.error('[auth.logout] Could not record sign-out:', err && err.message);
    return res.status(503).json({
      success: false,
      message: 'You were signed out on this device, but the server could not confirm it. Please try again.',
    });
  }
};

// @desc    Sign out of every device: ends all of this user's sessions
// @route   POST /api/auth/logout-all
// @access  Private
exports.logoutAll = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(401).json({ success: false, message: 'Not authorized' });
    await user.invalidateSessions();
    for (const token of tokensOnRequest(req)) {
      await revokeToken(token, { reason: 'logout_all' });
    }
    await disconnectSockets({ userId: user._id });
    clearAuthCookie(res);
    return res.json({ success: true, message: 'Signed out of all devices' });
  } catch (err) {
    console.error('[auth.logoutAll] failed:', err && err.message);
    return res.status(503).json({ success: false, message: 'Could not sign out everywhere right now. Please try again.' });
  }
};

// @desc    Get current logged in user
// @route   GET /api/auth/me
// @access  Private
exports.getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    const profilePicture = await resolveProfilePictureUrl(user.profilePicture || '', { userId: user._id });
    res.json({
      success: true,
      user: {
        id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: user.role,
        bio: user.bio || '',
        profilePicture,
        rootAccountId: user.rootAccountId || null,
        isTestStudent: Boolean(user.isTestStudent),
        // The school's student ID (admission number), shown on the student's own account page.
        admissionNumber: user.role === 'student' ? user.studentProfile?.admissionNumber || '' : undefined,
        // Course-scoped Student View claim (present only while acting as Test Student)
        studentView: req.isStudentView && req.studentViewClaim ? req.studentViewClaim : null,
      },
    });
  } catch (err) {
    console.error('Get me error:', err.message);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Get user login activity
// @route   GET /api/auth/login-activity
// @access  Private
exports.getLoginActivity = async (req, res) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const skip = (page - 1) * limit;

    const days = parseInt(req.query.days, 10) || 150;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const query = {
      userId: req.user.id,
      timestamp: { $gte: startDate },
    };

    const activities = await LoginActivity.find(query)
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(limit);

    const total = await LoginActivity.countDocuments(query);

    res.json({
      success: true,
      data: activities,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
      filter: {
        days,
        startDate: startDate.toISOString(),
      },
    });
  } catch (err) {
    console.error('Login activity error:', err.message);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Request password reset email
// @route   POST /api/auth/forgot-password
// @access  Public
exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required' });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    // Emails are unique per school, not globally: prefer the account at the school this
    // request resolved to, and only fall back to the previous global lookup when there is
    // no account here (for example a reset started from the marketing site).
    const user =
      (req.rootAccountId
        ? await User.findOne(withTenantFilter({ email: normalizedEmail }, req.rootAccountId))
        : null) || (await User.findOne({ email: normalizedEmail }));
    const genericResponse = {
      success: true,
      message: 'If an account exists for that email, a reset link has been sent.',
    };

    if (!user) {
      return res.json(genericResponse);
    }

    const { rawToken } = await PasswordResetToken.createForUser(user._id);
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const resetUrl = `${frontendUrl.replace(/\/$/, '')}/reset-password?token=${rawToken}`;

    await sendEmail(
      user.email,
      'Reset your password',
      `Hello ${user.firstName},

We received a request to reset your password. Open this link (valid for 1 hour):

${resetUrl}

If you did not request this, you can ignore this email.`
    );

    return res.json(genericResponse);
  } catch (err) {
    console.error('Forgot password error:', err.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// @desc    Reset password with token
// @route   POST /api/auth/reset-password
// @access  Public
exports.resetPassword = async (req, res) => {
  try {
    const { token, password, confirmPassword } = req.body;
    if (!token || !password || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Token, password, and confirm password are required',
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Passwords do not match',
      });
    }

    const passwordCheck = validatePassword(password);
    if (!passwordCheck.valid) {
      return res.status(400).json({ success: false, message: passwordCheck.message });
    }

    const tokenHash = PasswordResetToken.hashToken(token);
    const resetRecord = await PasswordResetToken.findOne({
      tokenHash,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    });

    if (!resetRecord) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset token' });
    }

    const user = await User.findById(resetRecord.user).select('+password');
    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset token' });
    }

    user.password = password;
    await user.invalidateSessions();
    resetRecord.usedAt = new Date();
    await resetRecord.save();

    return res.json({ success: true, message: 'Password reset successfully. Please sign in.' });
  } catch (err) {
    console.error('Reset password error:', err.message);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
