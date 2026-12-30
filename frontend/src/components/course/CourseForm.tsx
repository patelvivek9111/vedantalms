import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useCourse } from '../../contexts/CourseContext';
import FloatingLabelInput from '../common/FloatingLabelInput';
import FloatingLabelTextarea from '../common/FloatingLabelTextarea';
import FloatingLabelSelect from '../common/FloatingLabelSelect';
import DatePicker from '../common/DatePicker';
import FormFieldGroup from '../common/FormFieldGroup';
import { useDraftManager } from '../../hooks/useDraftManager';
import { FormCheckboxOption, FormPageHeader, FormActions } from '../common/FormControls';
import { FORM_ERROR } from '../common/formStyles';
import { MobileAppShell } from '../common/MobileAppShell';
import GradingPeriodSetupModal from '../grades/GradingPeriodSetupModal';
import { fetchAcademicSettings, type AcademicSettingsResponse } from '../../services/academicApi';
import { fetchCatalogOptions, type CatalogOptions } from '../../services/catalogOptions';
import { fetchCourseGradingPeriods } from '../../services/gradingApi';
import api from '../../services/api';
import type { AcademicTerm } from '../../pages/registrar/registrarApi';
import '../../styles/msTheme.css';

export type CourseScheduleType = 'single_term' | 'full_year' | 'custom';

const TERM_STATUS_PRIORITY: Record<string, number> = {
  active: 0,
  grading: 1,
  upcoming: 2,
  closed: 3,
  archived: 4,
};

function termDropdownLabel(term: AcademicTerm): string {
  const parts = [term.name];
  if (term.academicYearLabel) parts.push(term.academicYearLabel);
  else if (term.legacyYear) parts.push(String(term.legacyYear));
  if (term.status && term.status !== 'active') {
    parts.push(`(${term.status})`);
  }
  return parts.join(' · ');
}

function semesterFromTerm(term: AcademicTerm): { term: string; year: string } {
  const yearFromStart = term.startDate ? new Date(term.startDate).getFullYear() : null;
  const yearFromLabel = term.academicYearLabel?.match(/\d{4}/)?.[0];
  return {
    term: term.legacyTermLabel || term.name || 'Fall',
    year: String(term.legacyYear || yearFromStart || yearFromLabel || new Date().getFullYear()),
  };
}

function pickDefaultTerm(terms: AcademicTerm[]): AcademicTerm | null {
  if (!terms.length) return null;
  const preferred = terms.find((t) => t.isDefault);
  if (preferred) return preferred;
  const ranked = [...terms].sort(
    (a, b) =>
      (TERM_STATUS_PRIORITY[a.status || ''] ?? 9) - (TERM_STATUS_PRIORITY[b.status || ''] ?? 9)
  );
  return ranked[0] || null;
}

interface CourseFormProps {
  mode: 'create' | 'edit';
}

const SCHEDULE_TYPE_OPTIONS: Array<{
  value: CourseScheduleType;
  title: string;
  description: string;
}> = [
  {
    value: 'single_term',
    title: 'Single term (~one semester)',
    description:
      'One reporting period — typical for college classes or school subjects that run one term only.',
  },
  {
    value: 'full_year',
    title: 'Full year (quarters or terms inside one course)',
    description:
      'Year-long subject with grading periods (Q1–Q4 or Term 1–2). One course, one final transcript grade.',
  },
  {
    value: 'custom',
    title: 'Custom',
    description: 'Set dates and grading yourself with no assumptions.',
  },
];

const CourseForm: React.FC<CourseFormProps> = ({ mode }) => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const { createCourse, updateCourse, getCourse, loading, error } = useCourse();
  const getCourseRef = useRef(getCourse);

  // Update ref when getCourse changes
  useEffect(() => {
    getCourseRef.current = getCourse;
  }, [getCourse]);

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    courseCode: '',
    // Catalog fields
    subject: '',
    catalogDescription: '',
    prerequisites: '',
    levels: [] as string[],
    maxStudents: '',
    creditHours: '3',
    enrollmentDeadline: '',
    startDate: '',
    endDate: '',
    isPublic: false,
    allowTeacherEnrollment: false,
    scheduleType: 'single_term' as CourseScheduleType,
    academicYearLabel: '',
    academicTermId: '',
    semesterTerm: 'Fall',
    semesterYear: new Date().getFullYear().toString()
  });

  const [gradingSetup, setGradingSetup] = useState<{
    show: boolean;
    courseId: string;
    courseTitle: string;
  }>({ show: false, courseId: '', courseTitle: '' });
  const [academicTerms, setAcademicTerms] = useState<AcademicTerm[]>([]);
  const [termsLoaded, setTermsLoaded] = useState(false);
  const [catalogOptions, setCatalogOptions] = useState<CatalogOptions | null>(null);
  const [academicDefaults, setAcademicDefaults] = useState<AcademicSettingsResponse | null>(null);

  const [formErrors, setFormErrors] = useState({
    title: '',
    description: '',
    subject: '',
    catalogDescription: '',
    maxStudents: '',
    creditHours: '',
    enrollmentDeadline: '',
    startDate: '',
    endDate: '',
    allowTeacherEnrollment: '',
    academicTermId: '',
  });

  // Draft manager
  const formId = mode === 'create' ? 'course-create' : `course-edit-${id}`;
  const { draft, isDraftSaved, saveDraft, autoSave, clearDraft } = useDraftManager<typeof formData>({
    formId,
    autoSaveDelay: 2000
  });

  useEffect(() => {
    void api
      .get<{ success: boolean; data: AcademicTerm[] }>('/academic-structure/terms')
      .then((res) => {
        const terms = Array.isArray(res.data?.data) ? res.data.data : [];
        const usable = terms.filter((t) => t.status !== 'archived');
        setAcademicTerms(usable.length ? usable : terms);
        setTermsLoaded(true);
        if (mode !== 'create') return;
        setFormData((prev) => {
          if (prev.academicTermId) return prev;
          const picked = pickDefaultTerm(usable.length ? usable : terms);
          if (!picked) return prev;
          const sem = semesterFromTerm(picked);
          return {
            ...prev,
            academicTermId: picked._id,
            semesterTerm: sem.term,
            semesterYear: sem.year,
            academicYearLabel:
              prev.scheduleType === 'full_year'
                ? prev.academicYearLabel || picked.academicYearLabel || ''
                : prev.academicYearLabel,
            startDate:
              prev.startDate ||
              (picked.startDate ? new Date(picked.startDate).toISOString().slice(0, 10) : ''),
            endDate:
              prev.endDate ||
              (picked.endDate ? new Date(picked.endDate).toISOString().slice(0, 10) : ''),
          };
        });
      })
      .catch(() => {
        setAcademicTerms([]);
        setTermsLoaded(true);
      });
  }, [mode]);

  useEffect(() => {
    // Without the options the form still works: subject is typed and classes are left out.
    fetchCatalogOptions().then(setCatalogOptions).catch(() => {});
  }, []);

  useEffect(() => {
    if (mode !== 'create') return;
    void fetchAcademicSettings()
      .then((res) => {
        if (!res?.success) return;
      setAcademicDefaults(res.data);
      setFormData((prev) => ({
        ...prev,
        scheduleType: res.data.defaultScheduleType || prev.scheduleType,
        semesterYear: prev.academicTermId
          ? prev.semesterYear
          : String(res.data.academicYearStart || new Date().getFullYear()),
        academicYearLabel:
          prev.academicYearLabel ||
          (res.data.defaultScheduleType === 'full_year' && res.data.academicYearStart
            ? `${res.data.academicYearStart}–${String(res.data.academicYearStart + 1).slice(-2)}`
            : ''),
        creditHours:
          res.data.institutionMode === 'school'
            ? String(res.data.defaultCreditHoursSchool ?? 0)
            : String(res.data.defaultCreditHoursCollege ?? 3),
      }));
      })
      .catch(() => {});
  }, [mode]);

  useEffect(() => {
    if (mode === 'create' && draft) {
      setFormData((prev) => ({ ...prev, ...draft }));
    }
  }, [mode, draft]);

  // Keep the course's current term visible even if it was later archived.
  useEffect(() => {
    if (!formData.academicTermId || !termsLoaded) return;
    if (academicTerms.some((t) => t._id === formData.academicTermId)) return;
    void api
      .get<{ success: boolean; data: AcademicTerm }>(
        `/academic-structure/terms/${formData.academicTermId}`
      )
      .then((res) => {
        if (res.data?.success && res.data.data) {
          setAcademicTerms((prev) =>
            prev.some((t) => t._id === res.data.data._id) ? prev : [...prev, res.data.data]
          );
        }
      })
      .catch(() => {});
  }, [formData.academicTermId, termsLoaded, academicTerms]);

  // Auto-save draft on form changes
  useEffect(() => {
    if (mode === 'create' && formData.title) {
      autoSave(formData);
    }
  }, [formData, mode, autoSave]);

  useEffect(() => {
    if (mode === 'edit' && id) {
      const fetchCourse = async () => {
        try {
                  const course = await getCourseRef.current(id);
        setFormData({
          title: course.title,
          description: course.description,
          courseCode: course.catalog?.courseCode || '',
          subject: course.catalog?.subject || '',
          catalogDescription: course.catalog?.description || '',
          prerequisites: (course.catalog?.prerequisites || []).join(', '),
          levels: course.catalog?.levels || [],
          maxStudents: course.catalog?.maxStudents?.toString() || '',
          creditHours: course.catalog?.creditHours?.toString() || '3',
          enrollmentDeadline: course.catalog?.enrollmentDeadline ? new Date(course.catalog.enrollmentDeadline).toISOString().split('T')[0] : '',
          startDate: course.catalog?.startDate ? new Date(course.catalog.startDate).toISOString().split('T')[0] : '',
          endDate: course.catalog?.endDate ? new Date(course.catalog.endDate).toISOString().split('T')[0] : '',
          isPublic: course.catalog?.isPublic || false,
          allowTeacherEnrollment: course.catalog?.allowTeacherEnrollment || false,
          scheduleType: (course.scheduleType as CourseScheduleType) || 'single_term',
          academicYearLabel: course.academicYearLabel || '',
          academicTermId: course.academicTermId
            ? String(course.academicTermId)
            : '',
          semesterTerm: course.semester?.term || 'Fall',
          semesterYear: course.semester?.year?.toString() || new Date().getFullYear().toString()
        });
        } catch (err) {
          // Error handling
          }
      };
      fetchCourse();
    }
  }, [mode, id]);

  // Validation functions
  const validateTitle = (value: string) => {
    if (!value.trim()) {
      setFormErrors(prev => ({ ...prev, title: 'Title is required' }));
      return false;
    }
    if (value.trim().length < 3) {
      setFormErrors(prev => ({ ...prev, title: 'Title must be at least 3 characters long' }));
      return false;
    }
    setFormErrors(prev => ({ ...prev, title: '' }));
    return true;
  };

  const validateDescription = (value: string) => {
    if (!value.trim()) {
      setFormErrors(prev => ({ ...prev, description: 'Description is required' }));
      return false;
    }
    if (value.trim().length < 10) {
      setFormErrors(prev => ({ ...prev, description: 'Description must be at least 10 characters long' }));
      return false;
    }
    setFormErrors(prev => ({ ...prev, description: '' }));
    return true;
  };

  const validateDates = () => {
    let isValid = true;
    if (formData.startDate && formData.endDate) {
      if (new Date(formData.startDate) > new Date(formData.endDate)) {
        setFormErrors(prev => ({ ...prev, endDate: 'End date must be after start date' }));
      isValid = false;
      } else {
        setFormErrors(prev => ({ ...prev, endDate: '' }));
      }
    }
    if (formData.enrollmentDeadline && formData.startDate) {
      if (new Date(formData.enrollmentDeadline) > new Date(formData.startDate)) {
        setFormErrors(prev => ({ ...prev, enrollmentDeadline: 'Enrollment deadline must be before start date' }));
      isValid = false;
      } else {
        setFormErrors(prev => ({ ...prev, enrollmentDeadline: '' }));
      }
    }
    return isValid;
  };

  const isFullYear = formData.scheduleType === 'full_year';
  const creditHoursRequired = formData.scheduleType !== 'full_year';

  const handleScheduleTypeChange = (scheduleType: CourseScheduleType) => {
    setFormData((prev) => {
      const next = { ...prev, scheduleType };
      if (scheduleType === 'full_year' && !prev.startDate && !prev.endDate) {
        const year = parseInt(prev.semesterYear, 10) || new Date().getFullYear();
        next.startDate = academicDefaults?.calendarStyle === 'india' ? `${year}-04-01` : `${year}-08-01`;
        next.endDate =
          academicDefaults?.calendarStyle === 'india' ? `${year + 1}-03-31` : `${year + 1}-06-30`;
        next.academicYearLabel = `${year}–${String(year + 1).slice(-2)}`;
      }
      return next;
    });
  };

  const academicSectionTitle =
    formData.scheduleType === 'full_year'
      ? 'Academic year & reporting term'
      : 'Academic term';

  const academicSectionDescription =
    formData.scheduleType === 'full_year'
      ? 'Pick the registrar term where the final year-end grade should appear on the transcript.'
      : formData.scheduleType === 'single_term'
        ? 'Used for transcript grouping and grade finalize at the end of this term.'
        : 'Registrar term for transcript grouping.';

  const scheduleDatesDescription =
    formData.scheduleType === 'full_year'
      ? 'Full-year course dates (e.g. August through June).'
      : 'Course start, end, and enrollment deadline.';

  const subjectChoices = catalogOptions?.subjects?.length
    ? [...new Set([...catalogOptions.subjects, ...(formData.subject ? [formData.subject] : [])])]
    : null;
  const levelChoices = [...new Set([...(catalogOptions?.levels ?? []), ...formData.levels])];

  const termSelectOptions = academicTerms.map((t) => ({
    value: t._id,
    label: termDropdownLabel(t),
  }));

  const handleAcademicTermChange = (termId: string) => {
    const term = academicTerms.find((t) => t._id === termId);
    setFormErrors((prev) => ({ ...prev, academicTermId: '' }));
    if (!term) {
      setFormData((prev) => ({ ...prev, academicTermId: termId }));
      return;
    }
    const sem = semesterFromTerm(term);
    setFormData((prev) => ({
      ...prev,
      academicTermId: term._id,
      semesterTerm: sem.term,
      semesterYear: sem.year,
      academicYearLabel:
        prev.scheduleType === 'full_year'
          ? term.academicYearLabel || prev.academicYearLabel
          : prev.academicYearLabel,
      startDate:
        prev.startDate ||
        (term.startDate ? new Date(term.startDate).toISOString().slice(0, 10) : ''),
      endDate:
        prev.endDate ||
        (term.endDate ? new Date(term.endDate).toISOString().slice(0, 10) : ''),
    }));
  };

  const validateForm = () => {
    const isTitleValid = validateTitle(formData.title);
    const isDescriptionValid = validateDescription(formData.description);
    const areDatesValid = validateDates();
    let termValid = true;
    if (termsLoaded && academicTerms.length > 0 && !formData.academicTermId) {
      setFormErrors((prev) => ({
        ...prev,
        academicTermId: 'Select the academic term created by the registrar',
      }));
      termValid = false;
    }
    return isTitleValid && isDescriptionValid && areDatesValid && termValid;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    // Clear draft on successful submit
    if (mode === 'create') {
      clearDraft();
    }

    try {
      // Prepare catalog data
      const catalogData = {
        subject: formData.subject,
        description: formData.catalogDescription,
        courseCode: formData.courseCode,
        prerequisites: String(formData.prerequisites)
          .split(',')
          .map((code) => code.trim().toUpperCase())
          .filter(Boolean),
        levels: formData.levels,
        maxStudents: formData.maxStudents ? parseInt(formData.maxStudents) : null,
        creditHours: formData.creditHours
          ? parseInt(formData.creditHours, 10)
          : isFullYear
            ? 0
            : 3,
        enrollmentDeadline: formData.enrollmentDeadline ? new Date(formData.enrollmentDeadline) : null,
        startDate: formData.startDate ? new Date(formData.startDate) : null,
        endDate: formData.endDate ? new Date(formData.endDate) : null,
        isPublic: formData.isPublic,
        allowTeacherEnrollment: formData.allowTeacherEnrollment
      };

      // Prepare semester data - always include it (also derived from registrar term when selected)
      const selectedTerm = academicTerms.find((t) => t._id === formData.academicTermId);
      const fromTerm = selectedTerm ? semesterFromTerm(selectedTerm) : null;
      const semesterData = {
        term:
          fromTerm?.term ||
          (mode === 'create' && formData.scheduleType === 'full_year'
            ? academicDefaults?.reportingTermSchool || 'Academic Year'
            : formData.semesterTerm || 'Fall'),
        year: parseInt(fromTerm?.year || formData.semesterYear, 10) || new Date().getFullYear(),
      };

      if (mode === 'create') {
        const academicYearLabel =
          formData.scheduleType === 'full_year'
            ? formData.academicYearLabel ||
              selectedTerm?.academicYearLabel ||
              `${formData.semesterYear}–${String(Number(formData.semesterYear) + 1).slice(-2)}`
            : undefined;
        const created = await createCourse(
          formData.title,
          formData.description,
          catalogData,
          semesterData,
          formData.scheduleType,
          {
            academicYearLabel,
            academicTermId: formData.academicTermId || null,
          }
        );
        if (created?._id && formData.scheduleType === 'full_year') {
          const periodsRes = await fetchCourseGradingPeriods(created._id);
          if (periodsRes.success && (periodsRes.data?.length ?? 0) > 0) {
            navigate(`/courses/${created._id}`);
            return;
          }
          setGradingSetup({
            show: true,
            courseId: created._id,
            courseTitle: formData.title,
          });
          return;
        }
        navigate(created?._id ? `/courses/${created._id}` : '/dashboard');
      } else if (mode === 'edit' && id) {
        const academicYearLabel =
          formData.scheduleType === 'full_year'
            ? formData.academicYearLabel ||
              `${formData.semesterYear}–${String(Number(formData.semesterYear) + 1).slice(-2)}`
            : null;
        await updateCourse(
          id,
          formData.title,
          formData.description,
          catalogData,
          semesterData,
          undefined,
          formData.scheduleType,
          {
            academicYearLabel,
            academicTermId: formData.academicTermId || null,
          }
        );
        navigate(`/courses/${id}`);
      }
    } catch (err) {
      // Error handling
      }
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
    // Clear error when user starts typing
    setFormErrors((prev) => ({
      ...prev,
      [name]: '',
    }));
  };

  const handleResetForm = () => {
    const picked = pickDefaultTerm(academicTerms);
    const sem = picked ? semesterFromTerm(picked) : null;
    setFormData({
      title: '',
      description: '',
      courseCode: '',
      subject: '',
      catalogDescription: '',
      prerequisites: '',
      levels: [],
      maxStudents: '',
      creditHours: '3',
      enrollmentDeadline: '',
      startDate: '',
      endDate: '',
      isPublic: false,
      allowTeacherEnrollment: false,
      scheduleType: 'single_term' as CourseScheduleType,
      academicYearLabel: '',
      academicTermId: picked?._id || '',
      semesterTerm: sem?.term || 'Fall',
      semesterYear: sem?.year || new Date().getFullYear().toString(),
    });
    setFormErrors({
      title: '',
      description: '',
      subject: '',
      catalogDescription: '',
      maxStudents: '',
      creditHours: '',
      enrollmentDeadline: '',
      startDate: '',
      endDate: '',
      allowTeacherEnrollment: '',
      academicTermId: '',
    });
    if (mode === 'create') {
      clearDraft();
    }
  };

  const shellTitle = mode === 'create' ? 'Create Course' : 'Edit Course';
  const backPath = mode === 'edit' && id ? `/courses/${id}` : '/courses';

  return (
    <MobileAppShell title={shellTitle} backButtonPath={backPath}>
    <div className="ms-theme ms-app min-h-screen bg-ms-page px-3 py-4 text-ms-ink sm:px-4 sm:py-6 lg:px-8">
      <div className="mx-auto max-w-2xl">
        <div className="hidden lg:block">
          <FormPageHeader
            title={mode === 'create' ? 'Create course' : 'Edit course'}
            subtitle={mode === 'create' ? 'Set up a new course for your students.' : 'Update course details and catalog settings.'}
            isDraftSaved={mode === 'create' && isDraftSaved}
            onReset={mode === 'create' ? handleResetForm : undefined}
          />
        </div>

        {error && (
          <div className={`${FORM_ERROR} mb-6`} role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Basic Information Group */}
          <FormFieldGroup
            title="Basic Information"
            description="Enter the basic details for your course"
            >
            <FloatingLabelInput
              id="title"
              name="title"
              type="text"
              label="Course Title"
              required
              value={formData.title}
              onChange={handleChange}
              onBlur={(e) => validateTitle(e.target.value)}
              error={formErrors.title}
              showCharacterCount
              maxLength={100}
            />
            <FloatingLabelTextarea
              id="description"
              name="description"
              label="Description"
              required
              rows={4}
              value={formData.description}
              onChange={handleChange}
              onBlur={(e) => validateDescription(e.target.value)}
              error={formErrors.description}
              showCharacterCount
              maxLength={500}
            />
            <FloatingLabelInput
              id="courseCode"
              name="courseCode"
              type="text"
              label="Course Code"
              value={formData.courseCode}
              onChange={handleChange}
              placeholder="e.g., CS101, MATH201"
              helperText="Leave blank and a short code is made from the title (e.g. MATH9A)"
            />
          </FormFieldGroup>

          {/* Course schedule type */}
          <FormFieldGroup
            title="How is this course scheduled?"
            description="Choose how grades are reported over time. You can change this later."
          >
            <div className="space-y-2">
              {SCHEDULE_TYPE_OPTIONS.map((opt) => (
                <label
                  key={opt.value}
                  className="flex cursor-pointer gap-3 py-2"
                >
                  <input
                    type="radio"
                    name="scheduleType"
                    value={opt.value}
                    checked={formData.scheduleType === opt.value}
                    onChange={() => handleScheduleTypeChange(opt.value)}
                    className="mt-1 h-4 w-4 shrink-0 text-ms-accent"
                  />
                  <span>
                    <span className="block text-[16px] font-medium text-ms-ink">
                      {opt.title}
                    </span>
                    <span className="mt-0.5 block text-[15px] text-ms-muted">
                      {opt.description}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </FormFieldGroup>

          {/* Schedule dates */}
          <FormFieldGroup title="Dates" description={scheduleDatesDescription}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <DatePicker
                  id="startDate"
                  name="startDate"
                label="Start Date"
                  value={formData.startDate}
                  onChange={handleChange}
                error={formErrors.startDate}
                onBlur={validateDates}
              />
              <DatePicker
                  id="endDate"
                  name="endDate"
                label="End Date"
                  value={formData.endDate}
                  onChange={handleChange}
                error={formErrors.endDate}
                onBlur={validateDates}
                helperText={formData.startDate ? `Must be after ${new Date(formData.startDate).toLocaleDateString()}` : ''}
              />
              <DatePicker
                  id="enrollmentDeadline"
                  name="enrollmentDeadline"
                label="Enrollment Deadline"
                  value={formData.enrollmentDeadline}
                  onChange={handleChange}
                error={formErrors.enrollmentDeadline}
                onBlur={validateDates}
                helperText={formData.startDate ? `Must be before ${new Date(formData.startDate).toLocaleDateString()}` : ''}
              />
            </div>
          </FormFieldGroup>
              
          {/* Academic term (registrar-managed) */}
          <FormFieldGroup title={academicSectionTitle} description={academicSectionDescription}>
            {termsLoaded && academicTerms.length === 0 ? (
              <p className="text-[15px] text-amber-700 dark:text-amber-300">
                No academic terms yet. Ask the registrar to create terms (Office → Terms) before
                assigning this course to a term.
              </p>
            ) : (
              <FloatingLabelSelect
                id="academicTermId"
                name="academicTermId"
                label={isFullYear ? 'Reporting term' : 'Term'}
                required={academicTerms.length > 0}
                value={formData.academicTermId}
                onChange={(e) => handleAcademicTermChange(e.target.value)}
                options={
                  formData.academicTermId
                    ? termSelectOptions
                    : [{ value: '', label: 'Select a term…' }, ...termSelectOptions]
                }
                error={formErrors.academicTermId}
                helperText="Terms are created by the registrar for this school."
              />
            )}
            {isFullYear && (
              <div className="mt-6">
                <FloatingLabelInput
                  id="academicYearLabel"
                  name="academicYearLabel"
                  type="text"
                  label="Academic year label"
                  value={formData.academicYearLabel}
                  onChange={handleChange}
                  placeholder="2025–26"
                  helperText="Shown on transcript and report cards (e.g. 2025–26)."
                />
              </div>
            )}
          </FormFieldGroup>

          {/* Catalog Information Group */}
          <FormFieldGroup
            title="Catalog Information"
            description="Details that will appear in the course catalog"
          >
             <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {subjectChoices ? (
                <FloatingLabelSelect
                  id="subject"
                  name="subject"
                  label="Subject"
                  value={formData.subject}
                  onChange={(e) => setFormData((prev) => ({ ...prev, subject: e.target.value }))}
                  options={[{ value: '', label: 'No subject' }, ...subjectChoices.map((s) => ({ value: s, label: s }))]}
                  error={formErrors.subject}
                  helperText="The school office keeps this list."
                />
              ) : (
              <FloatingLabelInput
                   id="subject"
                   name="subject"
                type="text"
                label="Subject"
                   value={formData.subject}
                   onChange={handleChange}
                error={formErrors.subject}
                   placeholder="e.g., Computer Science, Mathematics"
                 />
              )}
              <FloatingLabelTextarea
                   id="catalogDescription"
                   name="catalogDescription"
                label="Catalog Description"
                rows={3}
                   value={formData.catalogDescription}
                   onChange={handleChange}
                error={formErrors.catalogDescription}
                showCharacterCount
                maxLength={300}
                   placeholder="Brief description for the course catalog"
                 />
              <FloatingLabelInput
                  id="maxStudents"
                  name="maxStudents"
                type="number"
                label="Maximum Students"
                  value={formData.maxStudents}
                  onChange={handleChange}
                error={formErrors.maxStudents}
                  placeholder="Leave empty for unlimited"
                helperText="Optional: Maximum number of students"
              />
              <FloatingLabelInput
                  id="creditHours"
                  name="creditHours"
                type="number"
                label="Credit Hours"
                required={creditHoursRequired}
                min="0"
                max="10"
                  value={formData.creditHours}
                  onChange={handleChange}
                error={formErrors.creditHours}
                helperText={
                  isFullYear
                    ? 'Optional for year-long school courses (leave 0 if not used).'
                    : 'Number of credit hours for this course'
                }
              />
              <FloatingLabelInput
                id="prerequisites"
                name="prerequisites"
                type="text"
                label="Prerequisites"
                value={formData.prerequisites}
                onChange={handleChange}
                placeholder="e.g., BIO101, CHEM101"
                helperText="Course codes students must take first, separated by commas"
              />
              </div>
              {levelChoices.length > 0 && (
                <fieldset className="mt-6">
                  <legend className="text-[16px] font-medium text-ms-ink">
                    {catalogOptions?.mode === 'college' ? 'Level' : 'Classes this course is for'}
                  </legend>
                  <p className="text-[15px] text-ms-muted">Choose none if it is open to everyone.</p>
                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
                    {levelChoices.map((level) => (
                      <label key={level} className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-[16px] text-ms-ink">
                        <input
                          type="checkbox"
                          className="h-4 w-4 text-ms-accent"
                          checked={formData.levels.includes(level)}
                          onChange={() =>
                            setFormData((prev) => ({
                              ...prev,
                              levels: prev.levels.includes(level)
                                ? prev.levels.filter((l) => l !== level)
                                : [...prev.levels, level],
                            }))
                          }
                        />
                        {level}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
          </FormFieldGroup>

          {/* Options Group */}
          <FormFieldGroup
            title="Course options"
            description="Additional settings for your course"
          >
            <div className="grid grid-cols-1 gap-3">
              <FormCheckboxOption
                id="isPublic"
                checked={formData.isPublic}
                onChange={(e) => setFormData((prev) => ({ ...prev, isPublic: e.target.checked }))}
                title="List in the course catalog"
                description="Students can find this course once it is published and has dates. When this is off, they need a join code or you add them."
              />
              {formData.isPublic && !(formData.startDate && formData.endDate) && (
                <p role="status" className="text-[15px] text-amber-700 dark:text-amber-300">
                  Add a start date and an end date above, or students won’t see this course in the catalog.
                </p>
              )}
              <FormCheckboxOption
                id="allowTeacherEnrollment"
                checked={formData.allowTeacherEnrollment}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, allowTeacherEnrollment: e.target.checked }))
                }
                title="Allow teacher enrollment"
                description="Let other teachers enroll in this course."
              />
            </div>
          </FormFieldGroup>

          <FormActions
            onCancel={() => navigate('/dashboard')}
            submitLabel={mode === 'create' ? 'Create course' : 'Save changes'}
            loading={loading}
            loadingLabel={mode === 'create' ? 'Creating…' : 'Saving…'}
          />
        </form>
      </div>
    </div>
    <GradingPeriodSetupModal
      show={gradingSetup.show}
      courseId={gradingSetup.courseId}
      courseTitle={gradingSetup.courseTitle}
      onComplete={() => navigate(`/courses/${gradingSetup.courseId}`)}
      onSkip={() => navigate(`/courses/${gradingSetup.courseId}`)}
    />
    </MobileAppShell>
  );
};

export default CourseForm; 
