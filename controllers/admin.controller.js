const { everyWord } = require('../utils/wordSearch');
const { permissionRole } = require('../utils/roles');
const { isEmail, academicSettingsProblem } = require('../utils/fieldChecks');
const mongoose = require('mongoose');
const User = require('../models/user.model');
const Course = require('../models/course.model');
const Assignment = require('../models/Assignment');
const Thread = require('../models/thread.model');
const Submission = require('../models/Submission');
const Module = require('../models/module.model');
const LoginActivity = require('../models/loginActivity.model');
const SystemSettings = require('../models/systemSettings.model');
const Account = require('../models/account.model');
const AccountInvite = require('../models/accountInvite.model');
const { ACCOUNT_INVITE_ROLES } = require('../models/accountInvite.model');
const fs = require('fs');
const path = require('path');
const { deleteUserAndRelatedData } = require('../services/userDeleteCascade.service');
const { withTenantFilter, rootAccountIdFromRequest } = require('../utils/tenantContext');
const { ensureAccountMembership, retireLoginId } = require('../services/tenancy/accountMembership.service');
const { accountSubtreeFilter } = require('../services/tenancy/academicStructure.service');
const { validatePassword } = require('../utils/passwordPolicy');
const { sendEmail } = require('../utils/emailService');
const { buildAccountInviteEmail } = require('../utils/inviteEmailTemplate');

const { SCHOOL_ROLES, DUTIES, isSchoolRole, isLegacyRole, roleLabel, legacyRoleTarget } = require('../utils/roles');

/** Roles a school admin can list. Legacy roles stay listable until every account is moved. */
const SCHOOL_MANAGED_ROLES = [
  ...SCHOOL_ROLES,
  'teaching_assistant',
  'designer',
  'observer',
  'department_admin',
];

/** 400 body for a role that can no longer be given to anyone, or null when the role is fine. */
function retiredRoleError(role) {
  if (!role || !isLegacyRole(role)) return null;
  const target = legacyRoleTarget(role);
  return {
    success: false,
    code: 'ROLE_RETIRED',
    message: `The ${role} role is no longer available. Use ${roleLabel(target)} instead.`,
  };
}

function assertSameTenantUser(user, req) {
  if (!user?.rootAccountId || !req.rootAccountId) return true;
  if (permissionRole(req.user) === 'platform_admin') return true;
  return String(user.rootAccountId) === String(req.rootAccountId);
}

function rejectPlatformAdminTarget(user, res) {
  if (permissionRole(user) === 'platform_admin') {
    res.status(403).json({
      success: false,
      message: 'Platform administrators cannot be managed from school admin',
    });
    return true;
  }
  return false;
}

// Get system statistics
exports.getSystemStats = async (req, res) => {
  try {
    // Count total users by role
    const totalUsers = await User.countDocuments();
    const totalStudents = await User.countDocuments({ role: 'student' });
    const totalTeachers = await User.countDocuments({ role: 'teacher' });
    const totalAdmins = await User.countDocuments({ role: 'admin' });

    // Active users = distinct users with a successful login in the last 7 days
    // (merge LoginActivity with User.lastLogin so counts stay correct if one source lags)
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const recentLoginUserIds = await LoginActivity.distinct('userId', {
      timestamp: { $gte: sevenDaysAgo },
      success: true
    });
    const activeFromActivity = recentLoginUserIds
      .filter((id) => id != null)
      .map((id) => id.toString());

    const usersWithRecentFieldLogin = await User.find({
      lastLogin: { $ne: null, $gte: sevenDaysAgo }
    })
      .select('_id')
      .lean();
    const activeFromUserDoc = usersWithRecentFieldLogin.map((u) => u._id.toString());

    const activeUsers = new Set([...activeFromActivity, ...activeFromUserDoc]).size;

    // Count courses
    const totalCourses = await Course.countDocuments();
    const publishedCourses = await Course.countDocuments({ published: true });
    
    // Count assignments
    const totalAssignments = await Assignment.countDocuments();
    
    // Count threads/discussions
    const totalThreads = await Thread.countDocuments();
    
    // Count submissions
    const totalSubmissions = await Submission.countDocuments();

    // Calculate storage (approximate based on uploaded files)
    // This is a simplified calculation - in production, you'd want to track actual file sizes
    const uploadsDir = path.join(__dirname, '../uploads');
    let storageUsed = 0;
    
    // Helper function to recursively calculate directory size
    const calculateDirSize = (dirPath) => {
      try {
        if (!fs.existsSync(dirPath)) {
          return 0;
        }
        
        let totalSize = 0;
        const items = fs.readdirSync(dirPath, { withFileTypes: true });
        
        for (const item of items) {
          const itemPath = path.join(dirPath, item.name);
          try {
            if (item.isDirectory()) {
              totalSize += calculateDirSize(itemPath);
            } else if (item.isFile()) {
              const stats = fs.statSync(itemPath);
              totalSize += stats.size;
            }
          } catch (err) {
            // Skip files/directories that can't be accessed
            continue;
          }
        }
        
        return totalSize;
      } catch (err) {
        console.error(`Error calculating size for ${dirPath}:`, err);
        return 0;
      }
    };
    
    try {
      storageUsed = calculateDirSize(uploadsDir);
    } catch (err) {
      console.error('Error calculating storage:', err);
      // Default to 0 if calculation fails
    }

    // Convert bytes to GB
    const storageUsedGB = parseFloat((storageUsed / (1024 * 1024 * 1024)).toFixed(2));
    const storageTotalGB = 1000; // Default 1TB

    // Determine system health based on various factors
    let systemHealth = 'good';
    const storagePercentage = (storageUsedGB / storageTotalGB) * 100;
    
    if (storagePercentage > 90) {
      systemHealth = 'critical';
    } else if (storagePercentage > 75) {
      systemHealth = 'warning';
    } else if (storagePercentage < 50) {
      systemHealth = 'excellent';
    }

    res.json({
      success: true,
      data: {
        totalUsers,
        totalStudents,
        totalTeachers,
        totalAdmins,
        activeUsers,
        totalCourses,
        publishedCourses,
        totalAssignments,
        totalThreads,
        totalSubmissions,
        systemHealth,
        storageUsed: storageUsedGB,
        storageTotal: storageTotalGB
      }
    });
  } catch (error) {
    console.error('Error fetching system stats:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch system statistics',
      error: error.message
    });
  }
};

// Get recent activity
exports.getRecentActivity = async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 10;
    const activities = [];

    // Get recent user registrations
    const recentUsers = await User.find()
      .sort({ createdAt: -1 })
      .limit(5)
      .select('firstName lastName role createdAt');

    recentUsers.forEach(user => {
      activities.push({
        id: user._id.toString(),
        type: 'user_registration',
        description: `New ${user.role} registered: ${user.firstName} ${user.lastName}`,
        timestamp: user.createdAt,
        severity: 'low'
      });
    });

    // Get recent course creations
    const recentCourses = await Course.find()
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('instructor', 'firstName lastName')
      .select('title instructor createdAt');

    recentCourses.forEach(course => {
      const instructorName = course.instructor 
        ? `${course.instructor.firstName} ${course.instructor.lastName}`
        : 'Unknown';
      activities.push({
        id: course._id.toString(),
        type: 'course_creation',
        description: `New course created: ${course.title} by ${instructorName}`,
        timestamp: course.createdAt,
        severity: 'medium'
      });
    });

    // Get recent assignment submissions
    const recentSubmissions = await Submission.find()
      .sort({ submittedAt: -1 })
      .limit(5)
      .populate('student', 'firstName lastName')
      .populate('assignment', 'title')
      .select('student assignment submittedAt');

    recentSubmissions.forEach(submission => {
      if (submission.student && submission.assignment) {
        activities.push({
          id: submission._id.toString(),
          type: 'assignment_submission',
          description: `${submission.student.firstName} ${submission.student.lastName} submitted: ${submission.assignment.title}`,
          timestamp: submission.submittedAt || submission.createdAt,
          severity: 'low'
        });
      }
    });

    // Sort all activities by timestamp (newest first) and limit
    activities.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    const limitedActivities = activities.slice(0, limit);

    // Format timestamps to relative time
    const formatRelativeTime = (date) => {
      const now = new Date();
      const diffMs = now - new Date(date);
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMs / 3600000);
      const diffDays = Math.floor(diffMs / 86400000);

      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins} minute${diffMins !== 1 ? 's' : ''} ago`;
      if (diffHours < 24) return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
      if (diffDays < 7) return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
      return new Date(date).toLocaleDateString();
    };

    const formattedActivities = limitedActivities.map(activity => ({
      ...activity,
      timestamp: formatRelativeTime(activity.timestamp),
      timestampRaw: activity.timestamp
    }));

    res.json({
      success: true,
      data: formattedActivities
    });
  } catch (error) {
    console.error('Error fetching recent activity:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch recent activity',
      error: error.message
    });
  }
};

// Get analytics data
exports.getAnalytics = async (req, res) => {
  try {
    const { timeRange = '30d' } = req.query;
    
    // Calculate date range
    const now = new Date();
    let startDate = new Date();
    
    switch (timeRange) {
      case '7d':
        startDate.setDate(now.getDate() - 7);
        break;
      case '30d':
        startDate.setDate(now.getDate() - 30);
        break;
      case '90d':
        startDate.setDate(now.getDate() - 90);
        break;
      case '1y':
        startDate.setFullYear(now.getFullYear() - 1);
        break;
      default:
        startDate.setDate(now.getDate() - 30);
    }

    // User growth by month
    const countUserGrowth = () => Promise.all([5, 4, 3, 2, 1, 0].map(async (i) => {
      const monthDate = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const nextMonth = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const monthName = monthDate.toLocaleDateString('en-US', { month: 'short' });
      
      const count = await User.countDocuments({
        createdAt: { $gte: monthDate, $lt: nextMonth }
      });
      
      return { month: monthName, users: count };
    }));

    // Course engagement
    const loadCourseEngagement = async () => {
      const courses = await Course.find({ published: true })
        .populate('instructor', 'firstName lastName')
        .select('title students')
        .limit(10);
    
      return Promise.all(courses.map(async (course) => {
        // Get modules for this course
        const modules = await Module.find({ course: course._id }).select('_id');
        const moduleIds = modules.map(m => m._id);
      
        const assignmentCount = await Assignment.countDocuments({
          module: { $in: moduleIds }
        });
      
        return {
          course: course.title,
          students: course.students?.length || 0,
          assignments: assignmentCount
        };
      }));
    };

    // System usage (daily active users for last 7 days)
    const countSystemUsage = () => Promise.all([6, 5, 4, 3, 2, 1, 0].map(async (i) => {
      const date = new Date();
      date.setDate(date.getDate() - i);
      date.setHours(0, 0, 0, 0);
      const nextDate = new Date(date);
      nextDate.setDate(nextDate.getDate() + 1);
      
      const activeUsers = await User.countDocuments({
        $or: [
          { lastLogin: { $gte: date, $lt: nextDate } },
          { createdAt: { $gte: date, $lt: nextDate } }
        ]
      });
      
      return {
        date: date.toISOString().split('T')[0],
        activeUsers: activeUsers
      };
    }));

    // None of these depends on another, so they run together.
    const [userGrowth, courseEngagement, systemUsage, topCourses, recentUser, recentCourse, recentSubmission, publishedCourses] =
      await Promise.all([
        countUserGrowth(),
        loadCourseEngagement(),
        countSystemUsage(),
        // Top courses by enrollment
        Course.find({ published: true }).select('title students').sort({ students: -1 }).limit(10).lean(),
        User.findOne().sort({ createdAt: -1 }).select('firstName lastName role createdAt'),
        Course.findOne()
          .sort({ createdAt: -1 })
          .populate('instructor', 'firstName lastName')
          .select('title instructor createdAt'),
        Submission.findOne().sort({ submittedAt: -1 }).populate('assignment', 'title').select('assignment submittedAt'),
        Course.countDocuments({ published: true }),
      ]);

    const topCoursesData = topCourses.map(course => ({
      name: course.title,
      enrollment: course.students?.length || 0,
      completion: 0 // This would require more complex logic to calculate
    }));

    // Recent activity - simplified version
    const recentActivity = [];
    
    if (recentUser) {
      recentActivity.push({
        type: 'user_registration',
        description: `New ${recentUser.role} registered`,
        timestamp: 'recent'
      });
    }
    
    if (recentCourse) {
      recentActivity.push({
        type: 'course_creation',
        description: `New course created: ${recentCourse.title}`,
        timestamp: 'recent'
      });
    }
    
    if (recentSubmission && recentSubmission.assignment) {
      recentActivity.push({
        type: 'assignment_submission',
        description: `High submission rate detected`,
        timestamp: 'recent'
      });
    }

    res.json({
      success: true,
      data: {
        userGrowth,
        courseEngagement,
        publishedCourses,
        systemUsage,
        topCourses: topCoursesData,
        recentActivity
      }
    });
  } catch (error) {
    console.error('Error fetching analytics:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch analytics data',
      error: error.message
    });
  }
};

// Get all users for admin management (tenant-scoped; never lists platform_admin)
exports.getAllUsers = async (req, res) => {
  try {
    const { role, status, search } = req.query;
    const tenantId = rootAccountIdFromRequest(req);

    const query = withTenantFilter(
      {
        // Platform operators are not school-directory users.
        role: { $ne: 'platform_admin' },
      },
      tenantId
    );
    if (role && role !== 'all') {
      if (role === 'platform_admin' || !SCHOOL_MANAGED_ROLES.includes(role)) {
        return res.json({
          success: true,
          data: [],
          pagination: { page: 1, limit: 50, total: 0, totalPages: 0 },
        });
      }
      query.role = role;
    }
    if (search) {
      query.$and = [...(query.$and || []), ...everyWord(search, ['firstName', 'lastName', 'email'])];
    }
    
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const [users, total] = await Promise.all([
      User.find(query)
        .select('firstName lastName email role accountStatus createdAt lastLogin profilePicture')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      User.countDocuments(query),
    ]);
    
    // Older accounts may lack User.lastLogin: take their latest successful sign-in from LoginActivity,
    // one row per user (not their whole history).
    const idsWithoutLastLogin = users.filter((u) => !u.lastLogin).map((u) => u._id);
    const lastLoginMap = new Map();
    if (idsWithoutLastLogin.length > 0) {
      const latest = await LoginActivity.aggregate([
        { $match: { userId: { $in: idsWithoutLastLogin }, success: true } },
        { $group: { _id: '$userId', last: { $max: '$timestamp' } } },
      ]);
      latest.forEach((row) => lastLoginMap.set(String(row._id), row.last));
    }

    // Map users to include status and lastLogin (from LoginActivity if not in User model)
    const usersWithStatus = users.map((user) => {
      let lastLoginDate = user.lastLogin ? new Date(user.lastLogin) : null;

      if (!lastLoginDate) {
        const activityLogin = lastLoginMap.get(user._id.toString());
        if (activityLogin) {
          lastLoginDate = new Date(activityLogin);
        }
      }
      
      // Determine status based on last login (30 days threshold)
      let status = 'active';
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      
      // If user was created recently (within 30 days) and never logged in, consider active
      const createdAt = new Date(user.createdAt);
      const daysSinceCreation = (new Date().getTime() - createdAt.getTime()) / (1000 * 60 * 60 * 24);
      
      if (lastLoginDate) {
        // Has logged in - check if recent
        if (lastLoginDate < thirtyDaysAgo) {
          status = 'inactive';
        }
      } else {
        // Never logged in
        if (daysSinceCreation > 30) {
          status = 'inactive';
        }
        // If created recently (within 30 days), keep as active
      }

      // An explicit admin suspension overrides the login-recency heuristic.
      if (user.accountStatus === 'suspended') {
        status = 'suspended';
      }
      
      return {
        _id: user._id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: user.role,
        status: status,
        lastLogin: lastLoginDate,
        createdAt: user.createdAt,
        profilePicture: user.profilePicture
      };
    });
    
    // Filter by status if provided
    let filteredUsers = usersWithStatus;
    if (status && status !== 'all') {
      filteredUsers = usersWithStatus.filter(u => u.status === status);
    }

    res.json({
      success: true,
      data: filteredUsers,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch users',
      error: error.message
    });
  }
};

// Delete a user (admin only). Guards: cannot delete self; cannot remove the last admin.
exports.deleteUser = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID format' });
    }

    const requesterId = req.user._id ? req.user._id.toString() : String(req.user.id);
    if (id === requesterId) {
      return res
        .status(400)
        .json({ success: false, message: 'You cannot delete your own account' });
    }

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (!assertSameTenantUser(user, req)) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (rejectPlatformAdminTarget(user, res)) return;

    if (permissionRole(user) === 'admin') {
      const adminCount = await User.countDocuments(
        withTenantFilter({ role: 'admin' }, rootAccountIdFromRequest(req))
      );
      if (adminCount <= 1) {
        return res
          .status(400)
          .json({ success: false, message: 'Cannot delete the last remaining admin account' });
      }
    }

    const result = await deleteUserAndRelatedData(id, {
      actorId: req.user._id || req.user.id,
    });

    if (!result.ok) {
      if (result.reason === 'user_instructs_courses') {
        return res.status(400).json({ success: false, message: result.message });
      }
      if (result.reason === 'user_not_found') {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      return res.status(400).json({ success: false, message: result.reason || 'Delete failed' });
    }

    return res.json({
      success: true,
      message: 'User and related data deleted successfully',
      data: { _id: id, deleted: result.deleted },
    });
  } catch (error) {
    console.error('Error deleting user:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete user',
      error: error.message,
    });
  }
};

/** Says what is wrong with the name or email typed for a user, or nothing. Fields left out are not checked. */
function userFormProblem({ firstName, lastName, email }) {
  for (const [label, value] of [['First name', firstName], ['Last name', lastName]]) {
    if (value === undefined) continue;
    if (typeof value !== 'string' || !value.trim()) return `${label} is required`;
    if (value.trim().length > 100) return `${label} is too long (up to 100 characters)`;
  }
  if (email !== undefined && (typeof email !== 'string' || !email.trim() || !isEmail(email))) return 'Enter a valid email address';
  return '';
}

// Update a user's profile fields (admin only): firstName, lastName, email, role.
// Account status is managed separately via updateUserStatus.
exports.updateUser = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID format' });
    }

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (!assertSameTenantUser(user, req)) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (rejectPlatformAdminTarget(user, res)) return;

    const { firstName, lastName, email, role } = req.body;
    const wrong = userFormProblem({ firstName, lastName, email });
    if (wrong) return res.status(400).json({ success: false, message: wrong });

    // Keeping an account's current legacy role is allowed; giving it a new one is not.
    if (role && role !== user.role) {
      const retired = retiredRoleError(role);
      if (retired) return res.status(400).json(retired);
      if (!isSchoolRole(role)) {
        return res.status(400).json({ success: false, message: 'Invalid role' });
      }
    }
    // Guard: don't demote the last remaining admin.
    if (role && role !== 'admin' && permissionRole(user) === 'admin') {
      const adminCount = await User.countDocuments(
        withTenantFilter({ role: 'admin' }, rootAccountIdFromRequest(req))
      );
      if (adminCount <= 1) {
        return res
          .status(400)
          .json({ success: false, message: 'Cannot change the role of the last remaining admin account' });
      }
    }

    let oldEmail = '';
    if (typeof email === 'string' && email.trim()) {
      const normalized = email.trim().toLowerCase();
      if (normalized !== String(user.email).toLowerCase()) {
        const existing = await User.findOne(
          withTenantFilter({ email: normalized, _id: { $ne: id } }, rootAccountIdFromRequest(req))
        );
        if (existing) {
          return res.status(409).json({ success: false, message: 'Email already in use' });
        }
        oldEmail = user.email;
        user.email = normalized;
      }
    }
    if (typeof firstName === 'string' && firstName.trim()) user.firstName = firstName.trim();
    if (typeof lastName === 'string' && lastName.trim()) user.lastName = lastName.trim();
    if (role) user.role = role;

    // Extra duties are switches on a person, never new roles.
    if (req.body.duties !== undefined) {
      const duties = Array.isArray(req.body.duties) ? req.body.duties.map(String) : null;
      if (!duties || duties.some((d) => !DUTIES.includes(d))) {
        return res.status(400).json({ success: false, message: `Duties must be a list of: ${DUTIES.join(', ')}` });
      }
      user.duties = Array.from(new Set(duties));
    }
    // Office staff can be limited to one branch or department (an account in this school).
    if (req.body.branchAccountId !== undefined) {
      const branchId = req.body.branchAccountId;
      if (branchId === null || branchId === '') {
        user.branchAccountId = null;
      } else {
        if (!mongoose.Types.ObjectId.isValid(branchId)) {
          return res.status(400).json({ success: false, message: 'Invalid branch account ID' });
        }
        const branch = await Account.findOne({ _id: branchId, rootAccountId: rootAccountIdFromRequest(req) })
          .select('_id')
          .lean();
        if (!branch) {
          return res.status(400).json({ success: false, message: 'Branch not found in this school' });
        }
        user.branchAccountId = branch._id;
      }
    }

    await user.save();

    if (req.rootAccountId) {
      await ensureAccountMembership({
        user,
        rootAccountId: req.rootAccountId,
        accountId: req.rootAccountId,
        role: user.role,
      });
      // The old address must stop working once the new one is in place.
      if (oldEmail) await retireLoginId({ userId: user._id, rootAccountId: req.rootAccountId, uniqueId: oldEmail });
    }

    const safe = user.toObject();
    delete safe.password;

    return res.json({ success: true, message: 'User updated', data: safe });
  } catch (error) {
    console.error('Error updating user:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update user',
      error: error.message,
    });
  }
};

// Suspend or reactivate a user (admin only). Guard: cannot suspend yourself.
exports.updateUserStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID format' });
    }
    if (!['active', 'suspended'].includes(status)) {
      return res
        .status(400)
        .json({ success: false, message: "status must be 'active' or 'suspended'" });
    }

    const requesterId = req.user._id ? req.user._id.toString() : String(req.user.id);
    if (id === requesterId && status === 'suspended') {
      return res
        .status(400)
        .json({ success: false, message: 'You cannot suspend your own account' });
    }

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (!assertSameTenantUser(user, req)) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (rejectPlatformAdminTarget(user, res)) return;

    user.accountStatus = status;
    user.suspendedReason = '';
    if (status === 'suspended') {
      await user.invalidateSessions();
    } else {
      await user.save();
    }

    return res.json({
      success: true,
      message: status === 'suspended' ? 'User suspended' : 'User reactivated',
      data: { _id: id, accountStatus: status },
    });
  } catch (error) {
    console.error('Error updating user status:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update user status',
      error: error.message,
    });
  }
};

/**
 * Create a user inside the current institution (does NOT log the admin in as that user).
 * @route POST /api/admin/users
 */
exports.createInstitutionUser = async (req, res) => {
  try {
    const tenantId = rootAccountIdFromRequest(req);
    if (!tenantId) {
      return res.status(400).json({ success: false, message: 'Institution context required' });
    }

    const { firstName, lastName, email, password, role } = req.body || {};
    if (!firstName || !lastName || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'First name, last name, email and password are required',
      });
    }
    const wrong = userFormProblem({ firstName, lastName, email });
    if (wrong) return res.status(400).json({ success: false, message: wrong });
    if (role && !isSchoolRole(role) && !retiredRoleError(role)) {
      return res.status(400).json({ success: false, message: 'Choose a role from the list' });
    }

    const retiredCreate = retiredRoleError(role);
    if (retiredCreate) return res.status(400).json(retiredCreate);
    const assignedRole = isSchoolRole(role) ? role : 'student';
    if (assignedRole === 'platform_admin') {
      return res.status(403).json({ success: false, message: 'Cannot create platform admins here' });
    }

    const passwordCheck = validatePassword(password);
    if (!passwordCheck.valid) {
      return res.status(400).json({ success: false, message: passwordCheck.message });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const existing = await User.findOne(withTenantFilter({ email: normalizedEmail }, tenantId));
    if (existing) {
      return res.status(409).json({ success: false, message: 'User with this email already exists' });
    }

    try {
      const { assertSeatAvailable } = require('../services/tenancy/accountQuota.service');
      await assertSeatAvailable(tenantId, { additional: 1 });
    } catch (seatErr) {
      return res.status(seatErr.statusCode || seatErr.status || 403).json({
        success: false,
        message: seatErr.message,
        code: seatErr.code,
      });
    }

    const user = await User.create({
      firstName: String(firstName).trim(),
      lastName: String(lastName).trim(),
      email: normalizedEmail,
      password,
      role: assignedRole,
      rootAccountId: tenantId,
      accountId: tenantId,
      privacyConsentAt: new Date(),
    });

    try {
      await ensureAccountMembership({
        user,
        rootAccountId: tenantId,
        accountId: tenantId,
        role: assignedRole,
      });
    } catch (membershipErr) {
      // Don't leave a half-created user behind (it could never log in).
      await User.deleteOne({ _id: user._id });
      if (membershipErr.code === 'LOGIN_ID_CONFLICT') {
        return res.status(409).json({ success: false, message: 'User with this email already exists' });
      }
      throw membershipErr;
    }

    const safe = user.toObject();
    delete safe.password;

    return res.status(201).json({
      success: true,
      message: 'User created',
      data: safe,
    });
  } catch (error) {
    console.error('Error creating institution user:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to create user',
      error: error.message,
    });
  }
};

/**
 * Invite a user by email (Canvas-style account invitation).
 * @route POST /api/admin/invites
 */
exports.createAccountInvite = async (req, res) => {
  try {
    const tenantId = rootAccountIdFromRequest(req);
    const { email, role } = req.body || {};
    if (typeof email !== 'string' || !email.trim() || !isEmail(email)) {
      return res.status(400).json({ success: false, message: 'Enter a valid email address' });
    }
    const retiredInvite = retiredRoleError(role);
    if (retiredInvite) return res.status(400).json(retiredInvite);
    const inviteRole = isSchoolRole(role) && ACCOUNT_INVITE_ROLES.includes(role) ? role : 'student';

    try {
      const { assertSeatAvailable } = require('../services/tenancy/accountQuota.service');
      await assertSeatAvailable(tenantId, { additional: 1 });
    } catch (seatErr) {
      return res.status(seatErr.statusCode || seatErr.status || 403).json({
        success: false,
        message: seatErr.message,
        code: seatErr.code,
      });
    }

    const { invite, rawToken } = await AccountInvite.createInvite({
      rootAccountId: tenantId,
      accountId: tenantId,
      email,
      role: inviteRole,
      invitedBy: req.user._id || req.user.id,
    });

    const frontendBase = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
    const inviteUrl = `${frontendBase}/accept-invite?token=${encodeURIComponent(rawToken)}`;
    const accountName = req.account?.name || 'MySl8te';
    const mail = buildAccountInviteEmail({
      accountName,
      role: inviteRole,
      inviteUrl,
      expiresAt: invite.expiresAt,
    });

    try {
      await sendEmail(
        String(email).toLowerCase().trim(),
        mail.subject,
        mail.html,
        mail.text,
        { schoolId: tenantId }
      );
    } catch (mailErr) {
      console.warn('Invite email failed:', mailErr.message);
    }

    return res.status(201).json({
      success: true,
      data: {
        id: invite._id,
        email: invite.email,
        role: invite.role,
        expiresAt: invite.expiresAt,
        inviteUrl: process.env.NODE_ENV === 'production' ? undefined : inviteUrl,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Accept an invitation (public).
 * @route POST /api/auth/accept-invite
 */
exports.acceptAccountInvite = async (req, res) => {
  try {
    const { token, firstName, lastName, password } = req.body || {};
    if (!token || !password) {
      return res.status(400).json({
        success: false,
        message: 'token and password are required',
      });
    }

    const passwordCheck = validatePassword(password);
    if (!passwordCheck.valid) {
      return res.status(400).json({ success: false, message: passwordCheck.message });
    }

    const tokenHash = AccountInvite.hashToken(token);
    const invite = await AccountInvite.findOne({ tokenHash, acceptedAt: null });
    if (!invite || invite.expiresAt < new Date()) {
      return res.status(400).json({ success: false, message: 'Invitation is invalid or expired' });
    }

    const existing = await User.findOne(
      withTenantFilter({ email: invite.email }, invite.rootAccountId)
    );

    // Pre-provisioned activation: set password only — roster-verified name must not change.
    if (existing) {
      if (!existing.pendingPasswordSetup) {
        return res.status(409).json({ success: false, message: 'A user with this email already exists' });
      }
      existing.password = password;
      existing.pendingPasswordSetup = false;
      existing.privacyConsentAt = existing.privacyConsentAt || new Date();
      await existing.save();

      invite.acceptedAt = new Date();
      invite.acceptedUserId = existing._id;
      await invite.save();

      const safe = existing.toObject();
      delete safe.password;
      return res.status(200).json({ success: true, data: safe });
    }

    if (!firstName || !lastName) {
      return res.status(400).json({
        success: false,
        message: 'token, firstName, lastName, and password are required',
      });
    }

    const user = await User.create({
      firstName: String(firstName).trim(),
      lastName: String(lastName).trim(),
      email: invite.email,
      password,
      role: invite.role,
      rootAccountId: invite.rootAccountId,
      accountId: invite.accountId || invite.rootAccountId,
      privacyConsentAt: new Date(),
    });

    await ensureAccountMembership({
      user,
      rootAccountId: invite.rootAccountId,
      accountId: invite.accountId || invite.rootAccountId,
      role: invite.role,
    });

    invite.acceptedAt = new Date();
    invite.acceptedUserId = user._id;
    await invite.save();

    const safe = user.toObject();
    delete safe.password;
    return res.status(201).json({ success: true, data: safe });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Preview invite (public).
 * @route GET /api/auth/invites/:token
 */
exports.getAccountInvite = async (req, res) => {
  try {
    const tokenHash = AccountInvite.hashToken(req.params.token);
    const invite = await AccountInvite.findOne({ tokenHash, acceptedAt: null }).lean();
    if (!invite || invite.expiresAt < new Date()) {
      return res.status(404).json({ success: false, message: 'Invitation not found or expired' });
    }

    const existing = await User.findOne(
      withTenantFilter({ email: invite.email }, invite.rootAccountId)
    )
      .select('firstName lastName pendingPasswordSetup')
      .lean();

    const pendingPasswordSetup = Boolean(existing?.pendingPasswordSetup);
    const school = await Account.findById(invite.rootAccountId).select('name code').lean();

    return res.json({
      success: true,
      data: {
        email: invite.email,
        // Signing in on the shared address needs the school's code.
        school: school ? { name: school.name, code: school.code } : null,
        role: invite.role,
        rootAccountId: invite.rootAccountId,
        expiresAt: invite.expiresAt,
        pendingPasswordSetup,
        ...(pendingPasswordSetup
          ? {
              firstName: existing.firstName || '',
              lastName: existing.lastName || '',
            }
          : {}),
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Get all courses for admin oversight (tenant-scoped)
exports.getAllCourses = async (req, res) => {
  try {
    const { status, published, search, termId, accountId } = req.query;
    const tenantId = rootAccountIdFromRequest(req);

    let query = withTenantFilter({}, tenantId);
    if (accountId) {
      query = await accountSubtreeFilter(tenantId, accountId);
    }
    if (termId) {
      query.academicTermId = termId;
    }
    if (published && published !== 'all') {
      query.published = published === 'published';
    }
    if (search) {
      query.$or = [
        { title: { $regex: search, $options: 'i' } },
        { 'catalog.courseCode': { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
    }
    
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const [courses, total] = await Promise.all([
      Course.find(query)
        .populate('instructor', 'firstName lastName')
        .select('title description instructor published students updatedAt createdAt modules catalog operationalStatus')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limit),
      Course.countDocuments(query),
    ]);

    const courseIds = courses.map((course) => course._id);
    const modules = courseIds.length
      ? await Module.find({ course: { $in: courseIds } }).select('_id course').lean()
      : [];
    const moduleIds = modules.map((m) => m._id);
    const moduleToCourse = new Map(modules.map((m) => [String(m._id), String(m.course)]));
    const assignmentCountsByCourse = new Map();

    if (moduleIds.length) {
      const countsByModule = await Assignment.aggregate([
        { $match: { module: { $in: moduleIds } } },
        { $group: { _id: '$module', count: { $sum: 1 } } },
      ]);
      for (const row of countsByModule) {
        const courseId = moduleToCourse.get(String(row._id));
        if (!courseId) continue;
        assignmentCountsByCourse.set(
          courseId,
          (assignmentCountsByCourse.get(courseId) || 0) + row.count
        );
      }
    }

    const coursesWithStats = courses.map((course) => {
      let status = course.operationalStatus || 'active';
      if (status === 'active' && !course.published) {
        status = 'draft';
      }

      return {
        _id: course._id,
        title: course.title,
        description: course.description,
        instructor: course.instructor
          ? `${course.instructor.firstName} ${course.instructor.lastName}`
          : 'Unknown',
        published: course.published,
        enrollmentCount: course.students?.length || 0,
        assignmentCount: assignmentCountsByCourse.get(String(course._id)) || 0,
        catalog: course.catalog,
        createdAt: course.createdAt,
        lastUpdated: course.updatedAt,
        status,
      };
    });
    
    // Filter by status if provided
    let filteredCourses = coursesWithStats;
    if (status && status !== 'all') {
      filteredCourses = coursesWithStats.filter(c => c.status === status);
    }

    res.json({
      success: true,
      data: filteredCourses,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (error) {
    console.error('Error fetching courses:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch courses',
      error: error.message
    });
  }
};

// @desc    Get security statistics
// @route   GET /api/admin/security/stats
// @access  Private (Admin)
exports.getSecurityStats = async (req, res) => {
  try {
    // Get total successful logins
    const totalLogins = await LoginActivity.countDocuments({ success: true });
    
    // Get failed logins (last 30 days for suspicious activities)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const failedLogins = await LoginActivity.countDocuments({ 
      success: false,
      timestamp: { $gte: thirtyDaysAgo }
    });
    
    // Suspicious activities - multiple failed logins from same IP in short time
    // For now, we'll count IPs with 5+ failed attempts in last 24 hours as suspicious
    const oneDayAgo = new Date();
    oneDayAgo.setDate(oneDayAgo.getDate() - 1);
    const suspiciousIPs = await LoginActivity.aggregate([
      {
        $match: {
          success: false,
          timestamp: { $gte: oneDayAgo }
        }
      },
      {
        $group: {
          _id: '$ipAddress',
          count: { $sum: 1 }
        }
      },
      {
        $match: {
          count: { $gte: 5 }
        }
      }
    ]);
    const suspiciousActivities = suspiciousIPs.length;
    
    // Blocked IPs - not implemented yet, return 0
    const blockedIPs = 0;
    
    // Calculate security score (0-100)
    // Perfect score starts at 100, deduct points for issues
    let securityScore = 100;
    if (failedLogins > 0) {
      // Deduct up to 30 points based on failed login ratio
      const totalAttempts = await LoginActivity.countDocuments({ timestamp: { $gte: thirtyDaysAgo } });
      if (totalAttempts > 0) {
        const failureRate = (failedLogins / totalAttempts) * 100;
        securityScore -= Math.min(30, failureRate / 10);
      }
    }
    if (suspiciousActivities > 0) {
      // Deduct up to 20 points for suspicious activities
      securityScore -= Math.min(20, suspiciousActivities * 5);
    }
    securityScore = Math.max(0, Math.round(securityScore));
    
    res.json({
      success: true,
      data: {
        totalLogins,
        failedLogins,
        suspiciousActivities,
        blockedIPs,
        securityScore
      }
    });
  } catch (err) {
    console.error('Error in getSecurityStats:', err);
    res.status(500).json({
      success: false,
      message: 'Error fetching security statistics',
      error: err.message
    });
  }
};

// @desc    Get security events
// @route   GET /api/admin/security/events
// @access  Private (Admin)
exports.getSecurityEvents = async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    
    // Get recent login activities
    const activities = await LoginActivity.find({
      timestamp: { $gte: thirtyDaysAgo }
    })
    .populate('userId', 'firstName lastName email')
    .sort({ timestamp: -1 })
    .limit(limit);
    
    // Convert to security events format
    const events = activities.map((activity) => {
      let type = 'login_attempt';
      let severity = 'low';
      let description = '';
      
      if (activity.success) {
        if (activity.userId) {
          description = `Successful login: ${activity.userId.firstName} ${activity.userId.lastName} (${activity.userId.email})`;
        } else {
          description = 'Successful login';
        }
      } else {
        type = 'failed_login';
        severity = 'medium';
        if (activity.userId) {
          description = `Failed login attempt: ${activity.userId.email} - ${activity.failureReason || 'Invalid credentials'}`;
        } else {
          description = `Failed login attempt: ${activity.failureReason || 'User not found'}`;
        }
      }
      
      return {
        id: activity._id.toString(),
        type,
        description,
        timestamp: activity.timestamp.toISOString(),
        severity,
        ipAddress: activity.ipAddress,
        userAgent: activity.userAgent
      };
    });
    
    res.json({
      success: true,
      data: events
    });
  } catch (err) {
    console.error('Error in getSecurityEvents:', err);
    res.status(500).json({
      success: false,
      message: 'Error fetching security events',
      error: err.message
    });
  }
};

// @desc    Security posture checklist (env + runtime)
// @route   GET /api/admin/security/posture
exports.getSecurityPosture = async (req, res) => {
  try {
    const { getSecurityPosture } = require('../services/securityPosture.service');
    res.json({ success: true, data: getSecurityPosture() });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// @desc    Editable security policies
// @route   GET /api/admin/security/config
exports.getSecurityConfig = async (req, res) => {
  try {
    const { getSecurityPolicy } = require('../services/securityPolicy.service');
    const { passwordPolicyMessage } = require('../utils/passwordPolicy');
    const policy = getSecurityPolicy();
    res.json({
      success: true,
      data: {
        ...policy,
        passwordPolicyHint: passwordPolicyMessage(policy),
        envRegistrationLocked: process.env.DISABLE_PUBLIC_REGISTRATION === 'true',
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// @desc    Update security policies
// @route   PATCH /api/admin/security/config
exports.patchSecurityConfig = async (req, res) => {
  try {
    const {
      passwordMinLength,
      requireStrongPassword,
      maxLoginAttempts,
      disablePublicRegistration,
      maintenanceMode,
      sessionTimeout,
    } = req.body;

    const settings = await SystemSettings.getSettings();

    if (passwordMinLength != null) {
      settings.security.passwordMinLength = Math.max(6, Math.min(128, parseInt(passwordMinLength, 10) || 8));
    }
    if (requireStrongPassword != null) {
      settings.security.requireStrongPassword = Boolean(requireStrongPassword);
    }
    if (maxLoginAttempts != null) {
      settings.security.maxLoginAttempts = Math.max(3, Math.min(20, parseInt(maxLoginAttempts, 10) || 5));
    }
    if (sessionTimeout != null) {
      settings.security.sessionTimeout = Math.max(5, Math.min(60 * 24 * 30, parseInt(sessionTimeout, 10) || 30));
    }
    if (disablePublicRegistration != null) {
      settings.security.disablePublicRegistration = Boolean(disablePublicRegistration);
    }
    if (maintenanceMode != null) {
      settings.general.maintenanceMode = Boolean(maintenanceMode);
    }

    await settings.save();
    const { refreshSecurityPolicyCache } = require('../services/securityPolicy.service');
    await refreshSecurityPolicyCache(settings.rootAccountId);
    const { getSecurityPolicy } = require('../services/securityPolicy.service');
    const { passwordPolicyMessage } = require('../utils/passwordPolicy');
    const policy = getSecurityPolicy(settings.rootAccountId);

    res.json({
      success: true,
      data: {
        ...policy,
        passwordPolicyHint: passwordPolicyMessage(policy),
        envRegistrationLocked: process.env.DISABLE_PUBLIC_REGISTRATION === 'true',
      },
      message: 'Security settings updated',
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// @desc    Export signed login activity CSV
// @route   GET /api/admin/security/login-export
exports.exportLoginLog = async (req, res) => {
  try {
    const crypto = require('crypto');
    const days = Math.min(parseInt(req.query.days || '30', 10), 90);
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const activities = await LoginActivity.find({ timestamp: { $gte: since } })
      .populate('userId', 'email firstName lastName')
      .sort({ timestamp: -1 })
      .limit(5000)
      .lean();

    const escape = (v) => {
      const s = String(v ?? '').replace(/"/g, '""');
      return `"${s}"`;
    };

    const rows = [
      'timestamp,email,name,success,ip_address,failure_reason,user_agent',
      ...activities.map((a) => {
        const user = a.userId;
        const email = user?.email || '';
        const name = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : '';
        return [
          escape(new Date(a.timestamp).toISOString()),
          escape(email),
          escape(name),
          escape(a.success ? 'yes' : 'no'),
          escape(a.ipAddress),
          escape(a.failureReason),
          escape(a.userAgent),
        ].join(',');
      }),
    ];
    const csvBody = rows.join('\n');
    const sha256 = crypto.createHash('sha256').update(csvBody).digest('hex');
    const signature = crypto
      .createHmac('sha256', process.env.JWT_SECRET || 'dev-secret')
      .update(sha256)
      .digest('hex');

    const lines = [
      '# MySl8te signed login activity export',
      `# generated_at=${new Date().toISOString()}`,
      `# window_days=${days}`,
      `# row_count=${activities.length}`,
      `# sha256=${sha256}`,
      `# hmac_sha256=${signature}`,
      '# verify_hmac_with=JWT_SECRET',
      csvBody,
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="signed-login-activity-${days}d.csv"`);
    res.setHeader('X-Audit-Export-Sha256', sha256);
    res.setHeader('X-Audit-Export-Signature', signature);
    res.send(lines.join('\n'));
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// @desc    Get system settings
// @route   GET /api/admin/settings
// @access  Private (Admin)
exports.getSystemSettings = async (req, res) => {
  try {
    const tenantId = rootAccountIdFromRequest(req);
    const settings = await SystemSettings.getSettings(tenantId);
    
    // Don't send the password in response
    const settingsResponse = settings.toObject();
    if (settingsResponse.email && settingsResponse.email.smtpPassword) {
      settingsResponse.email.smtpPassword = settingsResponse.email.smtpPassword ? '***' : '';
    }
    
    res.json({
      success: true,
      data: settingsResponse
    });
  } catch (err) {
    console.error('Error in getSystemSettings:', err);
    res.status(500).json({
      success: false,
      message: 'Error fetching system settings',
      error: err.message
    });
  }
};

/** Settings that must stay inside a range: a zero here could lock everyone out or stop all uploads. */
const SETTING_LIMITS = [
  ['general', 'maxFileSize', 'Maximum file size', 1, 2048],
  ['security', 'passwordMinLength', 'Minimum password length', 6, 128],
  ['security', 'sessionTimeout', 'Session timeout', 5, 60 * 24 * 30],
  ['security', 'maxLoginAttempts', 'Maximum login attempts', 3, 20],
  ['email', 'smtpPort', 'SMTP port', 1, 65535],
  ['storage', 'maxStoragePerUser', 'Storage per user', 1, 100000],
  ['storage', 'retentionDays', 'Retention days', 1, 3650],
  ['storage', 'deletedBlobRetentionDays', 'Deleted blob retention', 1, 3650],
  ['storage', 'deletedFileRetentionDays', 'Deleted file retention', 1, 3650],
  ['storage', 'zipRetentionHours', 'ZIP export retention', 1, 8760],
];

function settingsProblem(body) {
  for (const [group, key, label, min, max] of SETTING_LIMITS) {
    const value = body[group]?.[key];
    if (value === undefined || value === null) continue;
    const n = value === '' ? NaN : Number(value);
    if (!Number.isFinite(n) || n < min || n > max) return `${label} must be a number from ${min} to ${max}`;
  }
  const { siteName, siteDescription } = body.general || {};
  if (siteName !== undefined && !String(siteName || '').trim()) return 'Give the school a name';
  if (String(siteName || '').length > 200) return 'The school name is too long (up to 200 characters)';
  if (String(siteDescription || '').length > 1000) return 'The description is too long (up to 1000 characters)';
  if (body.email?.fromEmail && !isEmail(body.email.fromEmail)) return 'Enter a valid “from” email address';
  return '';
}

// @desc    Update system settings
// @route   PUT /api/admin/settings
// @access  Private (Admin)
exports.updateSystemSettings = async (req, res) => {
  try {
    const wrong = settingsProblem(req.body || {});
    if (wrong) return res.status(400).json({ success: false, message: wrong });
    const tenantId = rootAccountIdFromRequest(req);
    const settings = await SystemSettings.getSettings(tenantId);

    if (req.body.general) {
      settings.general = { ...settings.general.toObject?.() || settings.general || {}, ...req.body.general };
      settings.markModified('general');
    }
    if (req.body.security) {
      settings.security = { ...settings.security.toObject?.() || settings.security || {}, ...req.body.security };
      settings.markModified('security');
    }
    if (req.body.email) {
      const emailUpdate = { ...req.body.email };
      if (emailUpdate.smtpPassword === '***' || emailUpdate.smtpPassword === '' || /^\*+$/.test(String(emailUpdate.smtpPassword || '').trim())) {
        delete emailUpdate.smtpPassword;
      }
      if (emailUpdate.smtpPort != null) {
        const port = Number(emailUpdate.smtpPort);
        emailUpdate.smtpPort = Number.isFinite(port) && port > 0 ? port : 587;
      }
      settings.email = { ...settings.email.toObject?.() || settings.email || {}, ...emailUpdate };
      settings.markModified('email');
    }
    if (req.body.storage) {
      settings.storage = { ...settings.storage.toObject?.() || settings.storage || {}, ...req.body.storage };
      settings.markModified('storage');
    }
    if (req.body.academic) {
      const academicPatch = {
        ...(settings.academic?.toObject?.() || settings.academic || {}),
        ...req.body.academic,
      };
      const wrongAcademic = academicSettingsProblem(req.body.academic);
      if (wrongAcademic) return res.status(400).json({ success: false, message: wrongAcademic });
      if (req.body.academic.institutionMode != null && settings.rootAccountId) {
        const { setInstitutionMode } = require('../services/tenancy/institutionMode.service');
        await setInstitutionMode(settings.rootAccountId, req.body.academic.institutionMode);
        academicPatch.institutionMode = req.body.academic.institutionMode;
      }
      settings.academic = academicPatch;
      settings.markModified('academic');
    }
    if (req.body.messaging) {
      settings.messaging = {
        ...(settings.messaging?.toObject?.() || settings.messaging || {}),
        ...req.body.messaging,
      };
      settings.markModified('messaging');
    }

    await settings.save();

    // Canvas: Account.name is canonical — siteName mirrors identity
    if (req.body.general?.siteName && settings.rootAccountId) {
      const { syncInstitutionIdentity } = require('../services/tenancy/institutionIdentity.service');
      await syncInstitutionIdentity(settings.rootAccountId, req.body.general.siteName);
    }

    const { refreshSecurityPolicyCache } = require('../services/securityPolicy.service');
    await refreshSecurityPolicyCache(settings.rootAccountId);

    try {
      const { clearUploadSettingsCache } = require('../utils/fileSettings');
      clearUploadSettingsCache();
    } catch {
      /* optional */
    }

    if (req.body.email) {
      try {
        const { initializeEmailService, resetEmailTransporter } = require('../utils/emailService');
        if (typeof resetEmailTransporter === 'function') resetEmailTransporter();
        await initializeEmailService(settings.rootAccountId);
      } catch (emailError) {
        console.warn('Warning: Could not re-initialize email service:', emailError.message);
      }
    }

    const settingsResponse = settings.toObject();
    if (settingsResponse.email && settingsResponse.email.smtpPassword) {
      settingsResponse.email.smtpPassword = '***';
    }

    res.json({
      success: true,
      data: settingsResponse,
      message: 'System settings updated successfully',
    });
  } catch (err) {
    console.error('Error in updateSystemSettings:', err);
    res.status(500).json({
      success: false,
      message: 'Error updating system settings',
      error: err.message,
    });
  }
};

// @desc    Test email configuration
// @route   POST /api/admin/settings/test-email
// @access  Private (Admin)
exports.testEmailConfig = async (req, res) => {
  try {
    const { sendEmail, initializeEmailService } = require('../utils/emailService');
    const User = require('../models/user.model');
    
    // Get the current user's email for testing
    const user = await User.findById(req.user._id);
    if (!user || !user.email) {
      return res.status(400).json({
        success: false,
        message: 'Your user account does not have an email address configured'
      });
    }
    
    // Re-initialize email service with new settings
    const initialized = await initializeEmailService();
    if (!initialized) {
      return res.status(400).json({
        success: false,
        message: 'Email service could not be initialized. Please check your SMTP settings.'
      });
    }
    
    // Send test email
    const testSubject = 'LMS Email Configuration Test';
    const testHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #4F46E5;">Email Configuration Test</h2>
        <p>This is a test email from your LMS system.</p>
        <p>If you received this email, your SMTP configuration is working correctly!</p>
        <hr style="margin: 20px 0; border: none; border-top: 1px solid #e5e7eb;">
        <p style="color: #6b7280; font-size: 12px;">
          Sent at: ${new Date().toLocaleString()}<br>
          From: ${req.body.fromEmail || req.body.smtpUser}
        </p>
      </div>
    `;
    const testText = 'This is a test email from your LMS system. If you received this email, your SMTP configuration is working correctly!';
    
    const result = await sendEmail(user.email, testSubject, testHtml, testText);
    
    if (result.success) {
      res.json({
        success: true,
        message: `Test email sent successfully to ${user.email}. Please check your inbox.`,
        messageId: result.messageId
      });
    } else {
      res.status(400).json({
        success: false,
        message: `Failed to send test email: ${result.error}`
      });
    }
  } catch (err) {
    console.error('Error in testEmailConfig:', err);
    res.status(500).json({
      success: false,
      message: 'Error testing email configuration',
      error: err.message
    });
  }
};

