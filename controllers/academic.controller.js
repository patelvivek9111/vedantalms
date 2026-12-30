const { permissionRole } = require('../utils/roles');
const { academicSettingsProblem, isValidationProblem, plainValidationMessage } = require('../utils/fieldChecks');
const academicCalendarService = require('../services/academicCalendar.service');

/** Office sections a school can switch on or off. */
const OFFICE_MODULES = ['transport', 'hostel', 'library', 'stores', 'college'];

exports.getAcademicSettings = async (req, res) => {
  try {
    const data = await academicCalendarService.getAcademicSettings();
    res.json({
      success: true,
      data: {
        ...data,
        calendarPresets: academicCalendarService.listCalendarPresets(),
        termOptions: academicCalendarService.getTermOptionsForMode(data.institutionMode),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateAcademicSettings = async (req, res) => {
  try {
    if (!['admin', 'registrar'].includes(permissionRole(req.user))) {
      return res.status(403).json({ success: false, message: 'Admin or registrar only' });
    }
    const patch = { ...(req.body || {}) };
    if (patch.officeModules !== undefined) {
      if (!Array.isArray(patch.officeModules)) {
        return res.status(400).json({ success: false, message: 'officeModules must be a list' });
      }
      patch.officeModules = [...new Set(patch.officeModules.map(String))].filter((m) => OFFICE_MODULES.includes(m));
    }
    const wrong = academicSettingsProblem(patch);
    if (wrong) return res.status(400).json({ success: false, message: wrong });
    const data = await academicCalendarService.updateAcademicSettings(patch);
    res.json({ success: true, data });
  } catch (error) {
    if (isValidationProblem(error)) return res.status(400).json({ success: false, message: plainValidationMessage(error) });
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.applyInstitutionCalendar = async (req, res) => {
  try {
    if (!['admin', 'registrar'].includes(permissionRole(req.user))) {
      return res.status(403).json({ success: false, message: 'Admin or registrar only' });
    }
    const result = await academicCalendarService.applyInstitutionCalendarToAllFullYearCourses(
      req.user._id
    );
    res.json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
