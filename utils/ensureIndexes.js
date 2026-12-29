const Message = require('../models/Message');
const ConversationParticipant = require('../models/ConversationParticipant');
const Submission = require('../models/Submission');
const Assignment = require('../models/Assignment');
const Thread = require('../models/thread.model');
const Course = require('../models/course.model');
const CourseGradeLifecycle = require('../models/courseGradeLifecycle.model');
const StudentCourseGradeSnapshot = require('../models/studentCourseGradeSnapshot.model');
const SystemAuditEvent = require('../models/systemAuditEvent.model');
const Module = require('../models/module.model');
const Group = require('../models/Group');
const StudentRecord = require('../models/sis/studentRecord.model');
const Guardian = require('../models/sis/guardian.model');
const GuardianLink = require('../models/sis/guardianLink.model');
const ConsentRecord = require('../models/sis/consentRecord.model');
const AdmissionCycle = require('../models/sis/admissionCycle.model');
const AdmissionApplication = require('../models/sis/admissionApplication.model');
const SisCounter = require('../models/sis/sisCounter.model');
const ClassGroup = require('../models/sis/classGroup.model');
const ClassSubject = require('../models/sis/classSubject.model');
const BellSchedule = require('../models/sis/bellSchedule.model');
const TimetableSlot = require('../models/sis/timetableSlot.model');
const Substitution = require('../models/sis/substitution.model');
const DailyAttendance = require('../models/sis/dailyAttendance.model');
const LeaveRequest = require('../models/sis/leaveRequest.model');
const ParentMessage = require('../models/sis/parentMessage.model');
const Circular = require('../models/sis/circular.model');
const CircularDelivery = require('../models/sis/circularDelivery.model');
const MessageTemplate = require('../models/sis/messageTemplate.model');
const FeeSettings = require('../models/sis/feeSettings.model');
const FeeHead = require('../models/sis/feeHead.model');
const FeeStructure = require('../models/sis/feeStructure.model');
const FeeConcession = require('../models/sis/feeConcession.model');
const FeeDemand = require('../models/sis/feeDemand.model');
const FeePayment = require('../models/sis/feePayment.model');
const FeeOrder = require('../models/sis/feeOrder.model');
const FeeHold = require('../models/sis/feeHold.model');
const Exam = require('../models/sis/exam.model');
const ExamMark = require('../models/sis/examMark.model');
const ReportCardSettings = require('../models/sis/reportCardSettings.model');
const TermAssessment = require('../models/sis/termAssessment.model');
const PromotionRecord = require('../models/sis/promotionRecord.model');
const SemesterMove = require('../models/sis/semesterMove.model');
const SchoolProfile = require('../models/sis/schoolProfile.model');
const Certificate = require('../models/sis/certificate.model');
const ProgramStructure = require('../models/sis/programStructure.model');
const CourseRegistration = require('../models/sis/courseRegistration.model');
const CourseResult = require('../models/sis/courseResult.model');
const UniExam = require('../models/sis/uniExam.model');
const ExamForm = require('../models/sis/examForm.model');
const Incident = require('../models/sis/incident.model');
const CounsellingNote = require('../models/sis/counsellingNote.model');
const HealthVisit = require('../models/sis/healthVisit.model');
const TransportRoute = require('../models/sis/transportRoute.model');
const TransportAllocation = require('../models/sis/transportAllocation.model');
const BusTrip = require('../models/sis/busTrip.model');
const Hostel = require('../models/sis/hostel.model');
const HostelAllocation = require('../models/sis/hostelAllocation.model');
const HostelLeave = require('../models/sis/hostelLeave.model');
const LibraryBook = require('../models/sis/libraryBook.model');
const LibraryLoan = require('../models/sis/libraryLoan.model');
const InventoryItem = require('../models/sis/inventoryItem.model');
const Asset = require('../models/sis/asset.model');
const PurchaseRequest = require('../models/sis/purchaseRequest.model');
const SavedReport = require('../models/sis/savedReport.model');
const StudentDocument = require('../models/sis/studentDocument.model');
const WebhookEndpoint = require('../models/sis/webhookEndpoint.model');
const WebhookDelivery = require('../models/sis/webhookDelivery.model');
const StaffRecord = require('../models/hr/staffRecord.model');
const StaffAttendance = require('../models/hr/staffAttendance.model');
const StaffLeave = require('../models/hr/staffLeave.model');
const Appraisal = require('../models/hr/appraisal.model');
const HrSettings = require('../models/hr/hrSettings.model');
const PayrollSettings = require('../models/payroll/payrollSettings.model');
const SalaryStructure = require('../models/payroll/salaryStructure.model');
const PayrollRun = require('../models/payroll/payrollRun.model');
const Payslip = require('../models/payroll/payslip.model');
const LedgerAccount = require('../models/accounts/ledgerAccount.model');
const JournalEntry = require('../models/accounts/journalEntry.model');
const Expense = require('../models/accounts/expense.model');
const Budget = require('../models/accounts/budget.model');
const BankStatementLine = require('../models/accounts/bankStatementLine.model');
const AccountsSettings = require('../models/accounts/accountsSettings.model');

const criticalModels = [
  Message,
  ConversationParticipant,
  Submission,
  Assignment,
  Thread,
  Course,
  CourseGradeLifecycle,
  StudentCourseGradeSnapshot,
  SystemAuditEvent,
  Module,
  Group,
  StudentRecord,
  Guardian,
  GuardianLink,
  ConsentRecord,
  AdmissionCycle,
  AdmissionApplication,
  SisCounter,
  ClassGroup,
  ClassSubject,
  BellSchedule,
  TimetableSlot,
  Substitution,
  DailyAttendance,
  LeaveRequest,
  ParentMessage,
  Circular,
  CircularDelivery,
  MessageTemplate,
  FeeSettings,
  FeeHead,
  FeeStructure,
  FeeConcession,
  FeeDemand,
  FeePayment,
  FeeOrder,
  FeeHold,
  Exam,
  ExamMark,
  ReportCardSettings,
  TermAssessment,
  PromotionRecord,
  SemesterMove,
  SchoolProfile,
  Certificate,
  ProgramStructure,
  CourseRegistration,
  CourseResult,
  UniExam,
  Incident,
  CounsellingNote,
  HealthVisit,
  TransportRoute,
  TransportAllocation,
  BusTrip,
  Hostel,
  HostelAllocation,
  HostelLeave,
  LibraryBook,
  LibraryLoan,
  InventoryItem,
  Asset,
  PurchaseRequest,
  SavedReport,
  StudentDocument,
  WebhookEndpoint,
  WebhookDelivery,
  StaffRecord,
  StaffAttendance,
  StaffLeave,
  Appraisal,
  HrSettings,
  PayrollSettings,
  SalaryStructure,
  PayrollRun,
  Payslip,
  LedgerAccount,
  JournalEntry,
  Expense,
  Budget,
  BankStatementLine,
  AccountsSettings,
  ExamForm,
];

const ensureCriticalIndexes = async (logger = console) => {
  const shouldSync = process.env.SYNC_INDEXES_ON_BOOT === 'true' || process.env.NODE_ENV !== 'production';
  if (!shouldSync) {
    logger.info?.('Skipping index sync on boot');
    return;
  }

  for (const model of criticalModels) {
    await model.syncIndexes();
    logger.info?.({ model: model.modelName }, 'indexes.synced');
  }
};

module.exports = { ensureCriticalIndexes };
