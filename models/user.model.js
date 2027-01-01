const mongoose = require('mongoose');
const { DUTIES } = require('../utils/roles');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { resolveJwtSecret } = require('../utils/jwtSecret');
const { tenantScopePlugin } = require('./plugins/tenantScope.plugin');

const userSchema = new mongoose.Schema({
  firstName: {
    type: String,
    required: [true, 'First name is required'],
    trim: true
  },
  middleName: {
    type: String,
    default: '',
    trim: true
  },
  lastName: {
    type: String,
    required: [true, 'Last name is required'],
    trim: true
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    lowercase: true,
    trim: true,
    match: [/^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/, 'Please enter a valid email']
  },
  /** Personal / contact email (e.g. for activation invites and account recovery). */
  personalEmail: {
    type: String,
    default: '',
    lowercase: true,
    trim: true
  },
  /** True when account was created via self-service activation and password is not set yet. */
  pendingPasswordSetup: {
    type: Boolean,
    default: false
  },
  password: {
    type: String,
    required: [true, 'Password is required'],
    minlength: [8, 'Password must be at least 8 characters'],
    select: false
  },
  tokenVersion: {
    type: Number,
    default: 0,
  },
  privacyConsentAt: {
    type: Date,
    default: null,
  },
  role: {
    type: String,
    enum: [
      'student',
      'teaching_assistant',
      'teacher',
      'department_admin',
      'registrar',
      'admin',
      'platform_admin',
      // School roles whose features ship later (see utils/roles.js).
      'accountant',
      'parent',
    ],
    default: 'student',
  },
  /** Extra duties switched on for this person (see utils/roles.js DUTIES). Never a new role. */
  duties: {
    type: [{ type: String, enum: DUTIES }],
    default: undefined,
  },
  /** Office staff limited to one branch or department account subtree. */
  branchAccountId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Account',
    default: null,
  },
  accountStatus: {
    type: String,
    enum: ['active', 'suspended'],
    default: 'active',
  },
  /** Set when the login was turned off because the student left, so that coming back can undo it. */
  suspendedReason: { type: String, enum: ['', 'left_school'], default: '' },
  /**
   * Synthetic Test Student used for Instructor Student View (course-scoped).
   * Never flip a real instructor account to this; create a dedicated user instead.
   */
  isTestStudent: {
    type: Boolean,
    default: false,
    index: true,
  },
  /** Course that owns this Test Student identity (when isTestStudent). */
  testStudentCourseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    default: null,
    index: true,
  },
  bio: {
    type: String,
    default: '',
    trim: true
  },
  profilePicture: {
    type: String,
    default: ''
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  lastLogin: {
    type: Date,
    default: null
  },
  preferences: {
    language: { type: String, default: 'en' },
    timeZone: { type: String, default: 'UTC' },
    theme: { type: String, enum: ['light', 'dark'], default: 'light' },
    courseColors: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }
  },
  /** Registrar student record (Phase R3). Optional for non-students. */
  studentProfile: {
    studentId: { type: String, default: '', trim: true },
    admissionNumber: { type: String, default: '', trim: true },
    programId: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', default: null },
    batch: { type: String, default: '', trim: true },
    currentYear: { type: Number, default: null },
    division: { type: String, default: '', trim: true },
    dateOfBirth: { type: Date, default: null },
    guardianName: { type: String, default: '', trim: true },
    guardianPhone: { type: String, default: '', trim: true },
    address: {
      line1: { type: String, default: '' },
      line2: { type: String, default: '' },
      city: { type: String, default: '' },
      state: { type: String, default: '' },
      pincode: { type: String, default: '' },
      country: { type: String, default: '' },
    },
    documents: [
      {
        type: { type: String, default: '', trim: true },
        fileAssetId: { type: mongoose.Schema.Types.ObjectId, ref: 'FileAsset', default: null },
        verifiedAt: { type: Date, default: null },
        label: { type: String, default: '', trim: true },
      },
    ],
    externalIds: {
      sis: { type: String, default: '', trim: true },
    },
  },
});

// Encrypt password before saving
userSchema.pre('save', async function() {
  if (!this.isModified('password')) {
    return;
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  return;
});

// Ensure bio is properly handled - allow empty strings and trim whitespace
userSchema.pre('save', function() {
  // If bio is undefined or null, set it to empty string
  if (this.bio === undefined || this.bio === null) {
    this.bio = '';
  } else {
    // Trim whitespace (this will also handle empty strings correctly)
    this.bio = this.bio.trim();
  }
  return;
});

// Sign JWT and return
/** `app` marks a phone app's sign-in, which has its own length instead of the school's browser session time. */
userSchema.methods.getSignedJwtToken = function({ app = null } = {}) {
  const payload = {
    id: this._id,
    role: this.role,
    email: this.email,
    tv: this.tokenVersion || 0,
    rid: this.rootAccountId ? String(this.rootAccountId) : undefined,
    ...(app ? { app: true } : {}),
  };
  const secret = resolveJwtSecret();
  const { resolveJwtExpireString } = require('../utils/jwtExpire');
  const expire = app ? app.expiresIn : resolveJwtExpireString(this.rootAccountId);
  const token = jwt.sign(payload, secret, { expiresIn: expire });
  return token;
};

userSchema.methods.suspendedMessage = function() {
  return this.suspendedReason === 'left_school'
    ? 'Your school record is closed, so this login no longer works. Contact the school office if this is a mistake.'
    : 'Your account has been suspended. Please contact an administrator.';
};

userSchema.methods.invalidateSessions = async function() {
  this.tokenVersion = (this.tokenVersion || 0) + 1;
  await this.save();
  // Phones signed in with the app stop getting this person's notifications too.
  await require('./pushDevice.model').deleteMany({ user: this._id });
};

// Match user entered password to hashed password in database
userSchema.methods.matchPassword = async function(enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

userSchema.plugin(tenantScopePlugin);

userSchema.index({ role: 1, createdAt: -1 });
userSchema.index({ rootAccountId: 1, role: 1, email: 1 });
userSchema.index(
  { rootAccountId: 1, email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } }
);
userSchema.index({ rootAccountId: 1, 'studentProfile.admissionNumber': 1 });
userSchema.index({ rootAccountId: 1, 'studentProfile.studentId': 1 });
userSchema.index({ rootAccountId: 1, 'studentProfile.programId': 1 });
userSchema.index(
  { rootAccountId: 1, 'studentProfile.externalIds.sis': 1 },
  {
    partialFilterExpression: {
      'studentProfile.externalIds.sis': { $type: 'string', $gt: '' },
    },
  }
);

const User = mongoose.model('User', userSchema);

module.exports = User; 