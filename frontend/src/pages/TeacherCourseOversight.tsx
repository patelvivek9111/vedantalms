import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'react-toastify';
import { Archive, ArchiveRestore, Copy, Edit, Plus, Search, Trash2 } from 'lucide-react';
import { API_URL } from '../config';
import { getMemoryAuthToken } from '../utils/authToken';
import { useCourse } from '../contexts/CourseContext';
import { archiveCourse, restoreCourse } from '../services/courseOpsApi';
import { attachClassAveragesToCourses } from '../services/gradeAveragesService';
import { BurgerMenu } from '../components/layout/BurgerMenu';
import BaseModal from '../components/common/BaseModal';
import ConfirmationModal from '../components/common/ConfirmationModal';
import DataTable, { Column } from '../components/common/DataTable';
import MobileTopNav from '../components/common/MobileTopNav';
import CourseCopyModal from '../components/course/CourseCopyModal';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';
import { usePhoneDevice } from '../utils/adminPhoneAccess';

type CourseStatus = 'active' | 'draft' | 'archived';
type CourseAction = 'edit' | 'copy' | 'archive' | 'restore' | 'delete';

interface Course {
  _id: string;
  title: string;
  description: string;
  published: boolean;
  enrollmentCount: number;
  classAverage?: number;
  catalog?: { courseCode?: string };
  updatedAt: string;
  status: CourseStatus;
}

/** A course is a draft exactly when it is unpublished, so one label covers both. */
const STATUS: Record<CourseStatus, { label: string; mark: string }> = {
  active: { label: 'Published', mark: 'bg-emerald-600 dark:bg-emerald-400' },
  draft: { label: 'Draft', mark: 'border-2 border-amber-600 dark:border-amber-400' },
  archived: { label: 'Archived', mark: 'bg-ms-muted' },
};
const STATUS_ORDER: CourseStatus[] = ['active', 'draft', 'archived'];

const PAGE = 'mx-auto w-full max-w-[1440px] px-4 pb-8 pt-[88px] sm:px-6 lg:px-10 lg:pt-10';
const ICON_BUTTON =
  'inline-flex h-10 w-10 items-center justify-center rounded-md !p-0 text-ms-muted transition-colors hover:bg-ms-line/60 hover:text-ms-ink';

const authHeaders = () => ({ Authorization: `Bearer ${getMemoryAuthToken()}` });

const errorMessage = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

const plural = (count: number) => `${count} course${count === 1 ? '' : 's'}`;

const toCourse = (course: any): Course => ({
  _id: course._id,
  title: course.title,
  description: course.description || '',
  published: course.published || false,
  enrollmentCount: course.students?.length || 0,
  classAverage: course.classAverage,
  catalog: course.catalog,
  updatedAt: course.updatedAt,
  status: course.operationalStatus === 'archived' ? 'archived' : course.published ? 'active' : 'draft',
});

const courseName = (course: Course) => course.catalog?.courseCode || course.title;

const formatAverage = (course: Course) =>
  course.classAverage == null ? '—' : `${course.classAverage.toFixed(1)}%`;

const formatDate = (value: string) =>
  new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

function StatusLabel({ status }: { status: CourseStatus }) {
  return (
    <span className="inline-flex items-center gap-2 text-[15px] text-ms-ink">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-[3px] ${STATUS[status].mark}`} aria-hidden />
      {STATUS[status].label}
    </span>
  );
}

function CourseNameLink({ course }: { course: Course }) {
  const code = course.catalog?.courseCode;
  return (
    <>
      <Link
        to={`/courses/${course._id}`}
        onClick={(event) => event.stopPropagation()}
        className="break-words !p-0 text-[17px] font-semibold leading-snug text-ms-ink underline-offset-4 hover:text-ms-accent hover:underline"
      >
        {courseName(course)}
      </Link>
      {code && code !== course.title && (
        <span className="mt-0.5 block break-words text-[15px] leading-snug text-ms-muted">{course.title}</span>
      )}
    </>
  );
}

function CourseActions({
  course,
  onAction,
}: {
  course: Course;
  onAction: (action: CourseAction, course: Course) => void;
}) {
  const actions = [
    { id: 'edit' as const, label: 'Edit', icon: Edit },
    { id: 'copy' as const, label: 'Copy', icon: Copy },
    course.status === 'archived'
      ? { id: 'restore' as const, label: 'Restore', icon: ArchiveRestore }
      : { id: 'archive' as const, label: 'Archive', icon: Archive },
    { id: 'delete' as const, label: 'Delete', icon: Trash2 },
  ];
  return (
    <div className="-ml-2.5 flex" onClick={(event) => event.stopPropagation()}>
      {actions.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => onAction(id, course)}
          title={label}
          aria-label={`${label} ${courseName(course)}`}
          className={`${ICON_BUTTON} ${id === 'delete' ? 'hover:!text-red-700 dark:hover:!text-red-400' : ''}`}
        >
          <Icon className="h-[18px] w-[18px]" aria-hidden />
        </button>
      ))}
    </div>
  );
}

export function TeacherCourseOversight() {
  const navigate = useNavigate();
  const isPhone = usePhoneDevice();
  const { deleteCourse: deleteCourseInContext } = useCourse();
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<CourseStatus | 'all'>('all');
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [bulkActionLoading, setBulkActionLoading] = useState(false);
  const [showBurgerMenu, setShowBurgerMenu] = useState(false);

  const [courseToEdit, setCourseToEdit] = useState<Course | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editFormData, setEditFormData] = useState({ title: '', description: '', published: false });
  const [saving, setSaving] = useState(false);
  const [courseToDelete, setCourseToDelete] = useState<Course | null>(null);
  const [courseToCopy, setCourseToCopy] = useState<Course | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Course | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<Course | null>(null);

  const refreshCourses = useCallback(async () => {
    const headers = authHeaders();
    // The API already limits the list to this teacher's courses.
    const response = await axios.get(`${API_URL}/api/courses`, { headers });
    const list = response.data?.data || response.data;
    const withAverages = await attachClassAveragesToCourses(Array.isArray(list) ? list : [], headers);
    setCourses(withAverages.map(toCourse));
  }, []);

  const loadCourses = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      await refreshCourses();
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [refreshCourses]);

  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

  const searchedCourses = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return courses;
    return courses.filter((course) =>
      [course.title, course.catalog?.courseCode, course.description].some((text) =>
        text?.toLowerCase().includes(term)
      )
    );
  }, [courses, searchTerm]);

  const visibleCourses = useMemo(
    () =>
      statusFilter === 'all'
        ? searchedCourses
        : searchedCourses.filter((course) => course.status === statusFilter),
    [searchedCourses, statusFilter]
  );

  const statusFilters = [
    { id: 'all' as const, label: 'All', count: searchedCourses.length },
    ...STATUS_ORDER.map((id) => ({
      id,
      label: STATUS[id].label,
      count: searchedCourses.filter((course) => course.status === id).length,
    })),
  ];

  const handleCourseAction = useCallback((action: CourseAction, course: Course) => {
    switch (action) {
      case 'edit':
        setCourseToEdit(course);
        setEditFormData({
          title: course.title,
          description: course.description,
          published: course.published,
        });
        setShowEditModal(true);
        break;
      case 'copy':
        setCourseToCopy(course);
        break;
      case 'archive':
        setArchiveTarget(course);
        break;
      case 'restore':
        setRestoreTarget(course);
        break;
      case 'delete':
        setCourseToDelete(course);
        break;
    }
  }, []);

  const applyArchive = async () => {
    if (!archiveTarget) return;
    try {
      await archiveCourse(archiveTarget._id);
      setCourses((prev) =>
        prev.map((c) => (c._id === archiveTarget._id ? { ...c, status: 'archived' as const } : c))
      );
      toast.success('Course archived. Content is read-only for students.');
    } catch (error) {
      toast.error(errorMessage(error, 'Failed to archive course'));
    } finally {
      setArchiveTarget(null);
    }
  };

  const applyRestore = async () => {
    if (!restoreTarget) return;
    try {
      await restoreCourse(restoreTarget._id);
      setCourses((prev) =>
        prev.map((c) =>
          c._id === restoreTarget._id ? { ...c, status: 'active' as const, published: true } : c
        )
      );
      toast.success('Course restored.');
    } catch (error) {
      toast.error(errorMessage(error, 'Failed to restore course'));
    } finally {
      setRestoreTarget(null);
    }
  };

  const handleSaveCourse = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!courseToEdit) return;

    setSaving(true);
    try {
      await axios.put(`${API_URL}/api/courses/${courseToEdit._id}`, editFormData, {
        headers: authHeaders(),
      });
      await refreshCourses();
      setShowEditModal(false);
    } catch (error) {
      toast.error(errorMessage(error, 'Failed to update course'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCourse = async (courseId: string) => {
    try {
      await deleteCourseInContext(courseId);
      setCourses((prev) => prev.filter((c) => c._id !== courseId));
      setSelectedCourseIds((prev) => prev.filter((id) => id !== courseId));
      toast.success('Course deleted successfully');
    } catch (error) {
      toast.error(errorMessage(error, 'Failed to delete course'));
    }
  };

  const handleBulkPublish = async (published: boolean) => {
    const verb = published ? 'publish' : 'unpublish';
    setBulkActionLoading(true);
    try {
      const results = await Promise.allSettled(
        selectedCourseIds.map((id) =>
          axios.patch(`${API_URL}/api/courses/${id}/publish`, { published }, { headers: authHeaders() })
        )
      );
      const done = results.filter((result) => result.status === 'fulfilled').length;
      const failed = results.length - done;

      if (failed > 0) toast.error(`Failed to ${verb} ${plural(failed)}`);
      if (done > 0) {
        toast.success(`Successfully ${verb}ed ${plural(done)}`);
        await refreshCourses();
      }
      setSelectedCourseIds([]);
    } catch {
      toast.error("The list didn't refresh. Reload the page to see the latest.");
    } finally {
      setBulkActionLoading(false);
    }
  };

  const columns = useMemo<Column<Course>[]>(
    () => [
      {
        key: 'title',
        label: 'Course',
        sortable: true,
        render: (course) => <CourseNameLink course={course} />,
        className: 'w-[38%] min-w-[240px] !whitespace-normal',
        sortFn: (a, b) => courseName(a).localeCompare(courseName(b)),
      },
      {
        key: 'status',
        label: 'Status',
        sortable: true,
        render: (course) => <StatusLabel status={course.status} />,
        sortFn: (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status),
      },
      {
        key: 'enrollmentCount',
        label: 'Students',
        sortable: true,
        className: 'tabular-nums',
        sortFn: (a, b) => a.enrollmentCount - b.enrollmentCount,
      },
      {
        key: 'classAverage',
        label: 'Class average',
        sortable: true,
        render: formatAverage,
        className: 'tabular-nums',
        sortFn: (a, b) => (a.classAverage ?? -1) - (b.classAverage ?? -1),
      },
      {
        key: 'updatedAt',
        label: 'Updated',
        sortable: true,
        render: (course) => <span className="text-ms-muted">{formatDate(course.updatedAt)}</span>,
        className: 'tabular-nums',
        sortFn: (a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime(),
      },
      {
        key: 'actions',
        label: 'Actions',
        render: (course) => <CourseActions course={course} onAction={handleCourseAction} />,
      },
    ],
    [handleCourseAction]
  );

  const renderMobileCard = (course: Course) => {
    const selected = selectedCourseIds.includes(course._id);
    return (
      <div className={`${ms.sheet} px-4 pb-1.5 pt-4`}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <CourseNameLink course={course} />
          </div>
          <input
            type="checkbox"
            checked={selected}
            onChange={() =>
              setSelectedCourseIds((prev) =>
                selected ? prev.filter((id) => id !== course._id) : [...prev, course._id]
              )
            }
            aria-label={`Select ${courseName(course)}`}
            className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--ms-accent))]"
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[15px] tabular-nums text-ms-muted">
          <StatusLabel status={course.status} />
          <span>
            {course.enrollmentCount} {course.enrollmentCount === 1 ? 'student' : 'students'}
          </span>
          {course.classAverage != null && <span>{formatAverage(course)} average</span>}
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <CourseActions course={course} onAction={handleCourseAction} />
          <span className="text-[15px] text-ms-muted">{formatDate(course.updatedAt)}</span>
        </div>
      </div>
    );
  };

  const renderCourses = () => {
    if (loading) {
      return (
        <div className={`${ms.sheet} divide-y divide-ms-line`} role="status" aria-label="Loading courses">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="flex animate-pulse items-center gap-8 px-6 py-5">
              <span className="h-5 w-1/3 rounded bg-ms-sunk" />
              <span className="h-5 w-24 rounded bg-ms-sunk" />
              <span className="hidden h-5 w-16 rounded bg-ms-sunk sm:block" />
            </div>
          ))}
        </div>
      );
    }

    if (loadFailed) {
      return (
        <div className="rounded-lg bg-ms-sunk px-6 py-8 sm:px-8" role="alert">
          <h2 className={ms.h3}>Your courses didn't load</h2>
          <p className={`${ms.body} mt-1`}>Check your connection, then try again.</p>
          <button type="button" onClick={() => void loadCourses()} className={`${ms.btnPrimary} mt-5`}>
            Try again
          </button>
        </div>
      );
    }

    if (courses.length === 0) {
      return (
        <div className="rounded-lg bg-ms-sunk px-6 py-8 sm:px-8">
          <h2 className={ms.h3}>You haven't created any courses yet</h2>
          <p className={`${ms.body} mt-1`}>A new course starts as a draft. Students see it once you publish it.</p>
          {!isPhone && (
          <Link to="/courses/create" className={`${ms.btnPrimary} mt-5`}>
            Create course
          </Link>
          )}
        </div>
      );
    }

    return (
      <DataTable<Course>
        data={visibleCourses}
        columns={columns}
        keyExtractor={(course) => course._id}
        tableClassName="ms-table"
        tableContainerClassName="hidden overflow-auto rounded-lg border border-ms-line lg:block"
        emptyStateComponent={
          <div className="rounded-lg bg-ms-sunk px-6 py-8 sm:px-8">
            <p className={ms.h3}>No courses match</p>
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('all');
              }}
              className={`${ms.btnSecondary} mt-4`}
            >
              Show all courses
            </button>
          </div>
        }
        pageSize={25}
        renderMobileCard={renderMobileCard}
        selectable
        selectedKeys={selectedCourseIds}
        onSelectionChange={setSelectedCourseIds}
        virtualScrolling
        virtualScrollingThreshold={100}
        virtualScrollingHeight={600}
        estimatedRowHeight={72}
        bulkActionsClassName="!border-ms-line !bg-ms-sunk [&_span]:!text-[16px] [&_span]:!text-ms-ink [&>div:first-child>button]:!text-[15px] [&>div:first-child>button]:!text-ms-accent"
        bulkActions={
          <>
            <button
              type="button"
              onClick={() => void handleBulkPublish(true)}
              disabled={bulkActionLoading}
              className={ms.btnPrimary}
            >
              Publish
            </button>
            <button
              type="button"
              onClick={() => void handleBulkPublish(false)}
              disabled={bulkActionLoading}
              className={`${ms.btnSecondary} bg-ms-page disabled:cursor-not-allowed disabled:opacity-60`}
            >
              Unpublish
            </button>
          </>
        }
        onRowClick={(course) => navigate(`/courses/${course._id}`)}
      />
    );
  };

  return (
    <div className="ms-theme ms-app ms-app-page flex-1 bg-ms-page text-ms-ink">
      <MobileTopNav
        title="My courses"
        leftAction="user"
        onLeftActionClick={() => setShowBurgerMenu(true)}
      />
      <BurgerMenu showBurgerMenu={showBurgerMenu} setShowBurgerMenu={setShowBurgerMenu} />

      <div className={PAGE}>
        <header className="mb-6 flex items-end justify-between gap-5 lg:mb-8">
          <h1 className="ms-display hidden text-[44px] lg:block">My courses</h1>
          {!isPhone && (
          <Link to="/courses/create" className={`${ms.btnPrimary} w-full gap-2 sm:w-auto`}>
            <Plus className="h-[18px] w-[18px] shrink-0" aria-hidden />
            Create course
          </Link>
          )}
        </header>

        {courses.length > 0 && (
          <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
            <div className="relative w-full lg:max-w-[440px]">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ms-muted"
                aria-hidden
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search by title, code or description"
                aria-label="Search courses"
                className={`${ms.input} !mt-0 !pl-11`}
              />
            </div>
            <div
              role="group"
              aria-label="Filter by status"
              className="-mx-1 flex gap-1 overflow-x-auto p-1 [scrollbar-width:none]"
            >
              {statusFilters.map(({ id, label, count }) => {
                const active = statusFilter === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(id)}
                    className={`shrink-0 rounded-md px-3 py-2.5 text-[16px] font-medium leading-none transition-colors ${
                      active ? 'bg-ms-accent text-ms-on-accent' : 'text-ms-muted hover:bg-ms-sunk hover:text-ms-ink'
                    }`}
                  >
                    {label} <span className="ml-1 font-normal tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {renderCourses()}
      </div>

      <BaseModal
        isOpen={showEditModal}
        onClose={() => setShowEditModal(false)}
        title="Edit course"
        size="xl"
        ariaLabelledBy="edit-course-title"
        overlayClassName="ms-theme ms-app"
        className="!bg-ms-page"
        headerClassName="!border-ms-line"
        closeOnOverlayClick={!saving}
        closeOnEscape={!saving}
      >
        <form onSubmit={handleSaveCourse} className="space-y-5">
          <div>
            <label htmlFor="teacherEditCourseTitle" className={ms.label}>
              Title
            </label>
            <input
              id="teacherEditCourseTitle"
              type="text"
              required
              value={editFormData.title}
              onChange={(event) => setEditFormData({ ...editFormData, title: event.target.value })}
              className={ms.input}
            />
          </div>
          <div>
            <label htmlFor="teacherEditCourseDescription" className={ms.label}>
              Description
            </label>
            <textarea
              id="teacherEditCourseDescription"
              rows={4}
              value={editFormData.description}
              onChange={(event) => setEditFormData({ ...editFormData, description: event.target.value })}
              className={ms.input}
            />
          </div>
          {courseToEdit?.status !== 'archived' && (
            <div>
              <label htmlFor="teacherEditCourseStatus" className={ms.label}>
                Status
              </label>
              <select
                id="teacherEditCourseStatus"
                value={editFormData.published ? 'published' : 'draft'}
                onChange={(event) =>
                  setEditFormData({ ...editFormData, published: event.target.value === 'published' })
                }
                className={ms.input}
              >
                <option value="published">Published</option>
                <option value="draft">Draft</option>
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setShowEditModal(false)}
              disabled={saving}
              className={ms.btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={ms.btnPrimary}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </BaseModal>

      {courseToCopy && (
        <CourseCopyModal
          open
          courseId={courseToCopy._id}
          sourceTitle={courseToCopy.title}
          onClose={() => setCourseToCopy(null)}
          onSuccess={(newId) => {
            toast.success('Course copied');
            navigate(`/courses/${newId}`);
          }}
        />
      )}

      <ConfirmationModal
        isOpen={!!archiveTarget}
        onClose={() => setArchiveTarget(null)}
        onConfirm={applyArchive}
        title="Archive course"
        message={`Archive "${archiveTarget?.title}"? Students lose write access; grades and transcripts are unchanged.`}
        confirmText="Archive"
        cancelText="Cancel"
        variant="warning"
      />

      <ConfirmationModal
        isOpen={!!restoreTarget}
        onClose={() => setRestoreTarget(null)}
        onConfirm={applyRestore}
        title="Restore course"
        message={`Restore "${restoreTarget?.title}" to active operation?`}
        confirmText="Restore"
        cancelText="Cancel"
      />

      <ConfirmationModal
        isOpen={!!courseToDelete}
        onClose={() => setCourseToDelete(null)}
        onConfirm={() => {
          if (courseToDelete) void handleDeleteCourse(courseToDelete._id);
          setCourseToDelete(null);
        }}
        title="Delete course"
        message={`Are you sure you want to delete "${courseToDelete?.title}"? This action cannot be undone.`}
        confirmText="Delete"
        cancelText="Cancel"
        variant="danger"
      />
    </div>
  );
}
