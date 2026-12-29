const { permissionRole } = require('../utils/roles');
const express = require('express');
const router = express.Router();
const Course = require('../models/course.model');
const { protect } = require('../middleware/auth');
const catalogOffice = require('../controllers/catalogOffice.controller');
const AcademicTerm = require('../models/academicTerm.model');
const { catalogFilter, addJoinState } = require('../services/courseJoin.service');
const { shapeCatalogCourse } = require('../services/catalogBrowse.service');
const { withTenantFilter, rootAccountIdFromRequest } = require('../utils/tenantContext');
const { accountSubtreeFilter } = require('../services/tenancy/academicStructure.service');

router.get('/options', protect, catalogOffice.options);

// Public catalog endpoint (tenant-scoped; optional term / sub-account filters)
router.get('/', async (req, res) => {
  try {
    let token;
    let user = null;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
      try {
        const jwt = require('jsonwebtoken');
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const { isTokenRevoked } = require('../services/tokenRevocation.service');
        // Signed-out token (or a failed check, via the catch) = browse as a visitor.
        if (!(await isTokenRevoked(token))) {
          const User = require('../models/user.model');
          const found = await User.findById(decoded.id);
          // Same session rules as protect: suspended accounts and "signed out everywhere" sessions don't count.
          if (found && found.accountStatus !== 'suspended' && (decoded.tv ?? 0) === (found.tokenVersion || 0)) {
            user = found;
          }
        }
      } catch (err) {
        // Token is invalid, treat as unauthenticated
      }
    }

    const tenantId = rootAccountIdFromRequest(req);
    let filter = withTenantFilter(
      {
        'catalog.startDate': { $exists: true, $ne: null },
        'catalog.endDate': { $exists: true, $ne: null },
      },
      tenantId
    );

    if (req.query.accountId) {
      filter = {
        ...(await accountSubtreeFilter(tenantId, req.query.accountId)),
        'catalog.startDate': { $exists: true, $ne: null },
        'catalog.endDate': { $exists: true, $ne: null },
      };
    }
    filter.$and = [catalogFilter(user?._id)];
    if (req.query.termId) {
      filter.academicTermId = req.query.termId;
    }

    const courses = await Course.find(filter)
      // Public listing: never expose instructor emails to visitors (access-audit gap 8).
      .populate('instructor', 'firstName lastName')
      .populate('academicTermId', 'name code status enrollmentOpenDate enrollmentCloseDate')
      .select(
        'title description instructor catalog published students enrollmentRequests waitlist operationalStatus academicTermId sectionNumber accountId rootAccountId sectionId offeringId'
      )
      .lean();

    const userId = user?._id || user?.id;
    const now = new Date();
    const viewer = user && { _id: user._id, role: permissionRole(user), rootAccountId: user.rootAccountId };
    const shaped = (await addJoinState(courses, viewer, now)).map((course) => {
      const row = shapeCatalogCourse(course, userId);
      const term = course.academicTermId;
      row.academicTerm = term
        ? {
            id: term._id,
            name: term.name,
            code: term.code,
            status: term.status,
            enrollmentOpen: AcademicTerm.isEnrollmentOpen(term, now),
          }
        : null;
      row.sectionNumber = course.sectionNumber || null;
      row.accountId = course.accountId || null;
      return row;
    });

    res.json(shaped);
  } catch (err) {
    console.error('Get catalog error:', err);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching catalog',
      error: err.message,
    });
  }
});

module.exports = router;
