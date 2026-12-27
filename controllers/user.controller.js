const { permissionRole } = require('../utils/roles');
const User = require('../models/user.model');
const bcrypt = require('bcryptjs');
const { validatePassword } = require('../utils/passwordPolicy');

// @desc    Search users by email or name
// @route   GET /api/users/search
// @access  Private (Teacher/Admin)
exports.searchUsers = async (req, res) => {
  try {
    const { email, name, role, courseId } = req.query;
    

    // If no search parameters provided, return error
    if (!email && !name && !role) {
      return res.status(400).json({
        success: false,
        message: 'At least one of email, name, or role query parameter is required'
      });
    }

    // Build $or conditions for name and email search.
    // Escape user input so it is matched literally (prevents regex injection / ReDoS).
    const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const orConditions = [];
    
    // If both name and email are provided with the same value, treat it as a general search
    if (email && name && email === name) {
      const searchTerm = email; // or name, they're the same
      orConditions.push(
        { email: { $regex: escapeRegex(searchTerm), $options: 'i' } },
        { firstName: { $regex: escapeRegex(searchTerm), $options: 'i' } },
        { lastName: { $regex: escapeRegex(searchTerm), $options: 'i' } }
      );
    } else {
      // Handle individual parameters
      if (email) {
        orConditions.push({ email: { $regex: escapeRegex(email), $options: 'i' } });
      }
      if (name) {
        orConditions.push({ firstName: { $regex: escapeRegex(name), $options: 'i' } });
        orConditions.push({ lastName: { $regex: escapeRegex(name), $options: 'i' } });
      }
    }

    const searchQuery = {};
    
    // Add role filter if specified
    if (role) {
      searchQuery.role = { $in: role.split(',') };
    }
    
    // Add search conditions
    if (orConditions.length > 0) {
      searchQuery.$or = orConditions;
    }
    
    // Add course filter if specified
    if (courseId) {
      const mongoose = require('mongoose');
      // Validate courseId
      if (!mongoose.Types.ObjectId.isValid(courseId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid course ID'
        });
      }
      searchQuery.courses = courseId;
    }


    // Search for users with matching criteria (cap results — typeahead never needs thousands)
    // Tenant scoping (COURSE_ACCESS_MODE): "enforce" limits results to the caller's school;
    // "log" (default) keeps today's results but logs when other schools' users are returned.
    const { getMode } = require('../services/courseAccess.service');
    const accessMode = getMode();
    const tenantId = req.rootAccountId || req.user?.rootAccountId;
    const scopeToTenant = accessMode === 'enforce' && tenantId && permissionRole(req.user) !== 'platform_admin';
    if (scopeToTenant) {
      searchQuery.rootAccountId = tenantId;
    }

    const users = await User.find(searchQuery)
      .select('firstName lastName email role profilePicture rootAccountId')
      .limit(50);

    if (accessMode === 'log' && tenantId && permissionRole(req.user) !== 'platform_admin') {
      const crossTenant = users.filter(
        (u) => u.rootAccountId && String(u.rootAccountId) !== String(tenantId)
      ).length;
      if (crossTenant > 0) {
        const entry = {
          event: 'course_access.denied',
          mode: 'log',
          route: 'user.searchUsers',
          reason: 'cross_tenant',
          userId: String(req.user._id),
          role: req.user.role,
          requestRootAccountId: String(tenantId),
          crossTenantResults: crossTenant,
          requestId: req.requestId,
        };
        if (req.log && typeof req.log.warn === 'function') req.log.warn(entry, 'course_access.denied');
        else console.warn(JSON.stringify(entry));
      }
    }
    

    res.json({
      success: true,
      data: users.map((u) => {
        const row = u.toObject();
        delete row.rootAccountId;
        return row;
      }),
    });
  } catch (err) {
    console.error('Search users error:', err);
    res.status(500).json({
      success: false,
      message: 'Server error while searching users',
      error: err.message
    });
  }
};

// @desc    Update current user's profile
// @route   PUT /api/users/me
// @access  Private
exports.updateMe = async (req, res) => {
  try {
    const userId = req.user._id;
    const { firstName, lastName, bio, profilePicture } = req.body;
    
    // Validate firstName and lastName if provided
    if (firstName !== undefined) {
      if (!firstName || !firstName.trim()) {
        return res.status(400).json({ 
          success: false, 
          message: 'First name cannot be empty' 
        });
      }
    }
    if (lastName !== undefined) {
      if (!lastName || !lastName.trim()) {
        return res.status(400).json({ 
          success: false, 
          message: 'Last name cannot be empty' 
        });
      }
    }
    
    const updateFields = {};
    if (firstName !== undefined) updateFields.firstName = firstName.trim();
    if (lastName !== undefined) updateFields.lastName = lastName.trim();
    if (bio !== undefined) {
      if (bio === null) {
        updateFields.bio = '';
      } else {
        updateFields.bio = String(bio).trim(); // Allow empty string, trim whitespace
      }
    }
    if (profilePicture !== undefined) updateFields.profilePicture = profilePicture;
    const updatedUser = await User.findByIdAndUpdate(userId, updateFields, { returnDocument: 'after', runValidators: true }).select('-password');
    res.json({ success: true, user: updatedUser });
  } catch (err) {
    console.error('Update profile error:', err);
    // Check if it's a validation error
    if (err.name === 'ValidationError') {
      return res.status(400).json({ 
        success: false, 
        message: 'Validation error', 
        error: err.message 
      });
    }
    res.status(500).json({ success: false, message: 'Server error while updating profile', error: err.message });
  }
};

// @desc    Upload and update profile picture
// @route   POST /api/users/me/profile-picture
// @access  Private
exports.uploadProfilePicture = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }

    const fileAssetService = require('../services/fileAsset.service');
    const currentUser = await User.findById(req.user._id);

    const asset = await fileAssetService.createFileAsset({
      file: req.file,
      uploadedBy: req.user,
      category: 'profile',
      visibility: 'public',
      accessScope: { ownerOnly: false },
      cloudinaryFolder: 'lms/profile-pictures',
      resourceType: 'image',
      skipLifecycleCheck: true,
      metadata: { ip: req.ip, requestId: req.requestId },
    });

    let profilePictureUrl;
    if (asset.provider === 'cloudinary' && asset.metadata?.providerUrl) {
      profilePictureUrl = asset.metadata.providerUrl;
    } else if (asset.provider === 'r2') {
      profilePictureUrl = require('../services/publicImage.service').publicImageUrl(asset);
    } else {
      profilePictureUrl = `/uploads/${asset.storageKey}`;
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { profilePicture: profilePictureUrl },
      { returnDocument: 'after', runValidators: true }
    ).select('-password');

    // Remove the old picture only once the new one is saved.
    const oldMatch = String(currentUser?.profilePicture || '').match(/\/api\/files\/([a-f0-9]{24})\//i);
    if (oldMatch) {
      await fileAssetService.deleteFileAsset(oldMatch[1], req.user, { ip: req.ip }).catch(() => {});
    }

    res.json({ success: true, user: updatedUser });
  } catch (err) {
    console.error('Profile picture upload error:', err);
    res.status(err.statusCode || 500).json({
      success: false,
      message: err.message || 'Server error while uploading profile picture',
      error: err.message,
    });
  }
};

// @desc    Get current user's preferences
// @route   GET /api/users/me/preferences
// @access  Private
exports.getPreferences = async (req, res) => {
  try {
    const userId = req.user._id;
    const user = await User.findById(userId).select('preferences');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    
    // Ensure preferences object exists and courseColors is properly formatted
    const preferences = user.preferences || {};
    if (!preferences.courseColors) {
      preferences.courseColors = {};
    }
    
    // If it's a Map, convert to object
    if (preferences.courseColors instanceof Map) {
      preferences.courseColors = Object.fromEntries(preferences.courseColors);
    }
    
    res.json({ success: true, preferences });
  } catch (err) {
    console.error('Get preferences error:', err);
    res.status(500).json({ success: false, message: 'Server error while getting preferences', error: err.message });
  }
};

// @desc    Update current user's preferences
// @route   PUT /api/users/me/preferences
// @access  Private
exports.updatePreferences = async (req, res) => {
  try {
    const userId = req.user._id;
    const { language, timeZone, theme, courseColors, showOnlineStatus } = req.body;
    const updateFields = {};
    if (language !== undefined) updateFields['preferences.language'] = language;
    if (timeZone !== undefined) updateFields['preferences.timeZone'] = timeZone;
    if (theme !== undefined) updateFields['preferences.theme'] = theme;
    if (showOnlineStatus !== undefined) updateFields['preferences.showOnlineStatus'] = showOnlineStatus;
    
    // Handle courseColors - update specific course color(s)
    if (courseColors !== undefined) {
      const user = await User.findById(userId).select('preferences');
      if (!user) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      
      // Get current courseColors, handling both Map and object formats
      let currentColors = {};
      if (user.preferences && user.preferences.courseColors) {
        if (user.preferences.courseColors instanceof Map) {
          currentColors = Object.fromEntries(user.preferences.courseColors);
        } else {
          currentColors = user.preferences.courseColors || {};
        }
      }
      
      // Merge new colors with existing ones
      const mergedColors = { ...currentColors, ...courseColors };
      updateFields['preferences.courseColors'] = mergedColors;
    }
    
    const updatedUser = await User.findByIdAndUpdate(userId, updateFields, { returnDocument: 'after', runValidators: true }).select('preferences');
    
    // Ensure preferences object exists and courseColors is properly formatted
    const preferences = updatedUser.preferences || {};
    if (!preferences.courseColors) {
      preferences.courseColors = {};
    }
    
    // If it's a Map, convert to object
    if (preferences.courseColors instanceof Map) {
      preferences.courseColors = Object.fromEntries(preferences.courseColors);
    }
    
    res.json({ success: true, preferences });
  } catch (err) {
    console.error('Update preferences error:', err);
    res.status(500).json({ success: false, message: 'Server error while updating preferences', error: err.message });
  }
};

// @desc    Update current user's password
// @route   PUT /api/users/me/password
// @access  Private
exports.updatePassword = async (req, res) => {
  try {
    const userId = req.user._id;
    const { currentPassword, newPassword, confirmPassword } = req.body;

    // Validate all fields are provided
    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Current password, new password, and confirm password are required'
      });
    }

    // Validate new password matches confirm password
    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'New password and confirm password do not match'
      });
    }

    const passwordCheck = validatePassword(newPassword);
    if (!passwordCheck.valid) {
      return res.status(400).json({
        success: false,
        message: passwordCheck.message,
      });
    }

    // Validate new password is different from current
    if (currentPassword === newPassword) {
      return res.status(400).json({
        success: false,
        message: 'New password must be different from current password'
      });
    }

    // Get user with password
    const user = await User.findById(userId).select('+password');
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Verify current password
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: 'Current password is incorrect'
      });
    }

    // Update password and invalidate other sessions
    user.password = newPassword;
    await user.invalidateSessions();

    res.json({
      success: true,
      message: 'Password updated successfully'
    });
  } catch (err) {
    console.error('Update password error:', err);
    res.status(500).json({
      success: false,
      message: 'Server error while updating password',
      error: err.message
    });
  }
}; 