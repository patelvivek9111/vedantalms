import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { useUserPreferencesQuery } from '../../hooks/useUserPreferencesQuery';
import { useAuth } from '../../contexts/AuthContext';
import { useCourse } from '../../contexts/CourseContext';
import { startOfWeek, endOfDay, addDays, isWithinInterval, parseISO, format, isToday, isTomorrow } from 'date-fns';
import { Check, Clock, X } from 'lucide-react';
import { useMobileDevice } from '../../hooks/useMobileDevice';
import {
  dismissPlannerItem,
  fetchPlannerFeed,
  isPlannerUxEnabled,
  snoozePlannerItem,
} from '../../services/plannerUxService';
import { ms } from '../../styles/ms';
import '../../styles/msTheme.css';
import { collapseRow, preloadMotion } from '../../utils/motion';

const ICON_BUTTON =
  'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md !p-0 text-ms-muted transition-colors hover:bg-ms-sunk hover:text-ms-ink';

const rowOf = (event: React.MouseEvent) => event.currentTarget.closest<HTMLElement>('[data-task-row]');

export const ToDoPanel: React.FC = () => {
  const { user } = useAuth();
  const { courses } = useCourse();
  const isMobileDevice = useMobileDevice();
  const [todoAssignments, setTodoAssignments] = useState<any[]>([]);
  const [todoLoading, setTodoLoading] = useState(false);
  const [todoError, setTodoError] = useState<string | null>(null);
  const [personalTodos, setPersonalTodos] = useState<any[]>([]);
  const [personalLoading, setPersonalLoading] = useState(false);
  const [personalError, setPersonalError] = useState<string | null>(null);
  const [studentDueItems, setStudentDueItems] = useState<any[]>([]);
  const [studentDueLoading, setStudentDueLoading] = useState(false);
  const [studentDueError, setStudentDueError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [plannerFeedItems, setPlannerFeedItems] = useState<any[]>([]);
  const [plannerFeedLoading, setPlannerFeedLoading] = useState(false);
  const [plannerFeedError, setPlannerFeedError] = useState(false);

  const isTeacherOrAdmin = user?.role === 'teacher' || user?.role === 'admin';
  const plannerUxOn = isPlannerUxEnabled();

  const { data: preferences } = useUserPreferencesQuery(Boolean(user?._id));
  const userCourseColors = preferences?.courseColors || {};

  useEffect(() => preloadMotion(), []);

  useEffect(() => {
    if (!plannerUxOn) return undefined;

    const loadPlannerFeed = async () => {
      setPlannerFeedLoading(true);
      setPlannerFeedError(false);
      try {
        const { items } = await fetchPlannerFeed();
        setPlannerFeedItems(Array.isArray(items) ? items : []);
      } catch {
        setPlannerFeedError(true);
        setPlannerFeedItems([]);
      } finally {
        setPlannerFeedLoading(false);
      }
    };

    loadPlannerFeed();
    return undefined;
  }, [plannerUxOn, refreshKey]);

  useEffect(() => {
    if (plannerUxOn) return undefined;

    if (isTeacherOrAdmin) {
      const fetchTodo = async () => {
        setTodoLoading(true);
        setTodoError(null);
        try {
          const res = await api.get('/assignments/todo/ungraded');
          setTodoAssignments(Array.isArray(res.data) ? res.data : []);
        } catch (err: any) {
          setTodoError('Failed to load To-Do assignments');
          setTodoAssignments([]);
        } finally {
          setTodoLoading(false);
        }
      };
      fetchTodo();
    } else {
      // Student: fetch all items due this week (assignments + discussions)
      const fetchStudentDue = async () => {
        setStudentDueLoading(true);
        setStudentDueError(null);
        try {
          const res = await api.get('/assignments/todo/due-all');
          setStudentDueItems(Array.isArray(res.data) ? res.data : []);
        } catch (err: any) {
          setStudentDueError('Failed to load items due this week');
          setStudentDueItems([]);
        } finally {
          setStudentDueLoading(false);
        }
      };
      fetchStudentDue();
    }
  }, [isTeacherOrAdmin, refreshKey, plannerUxOn]);

  useEffect(() => {
    if (plannerUxOn) return undefined;

    const fetchPersonalTodos = async () => {
      setPersonalLoading(true);
      setPersonalError(null);
      try {
        const res = await api.get('/todos');
        setPersonalTodos(Array.isArray(res.data) ? res.data : []);
      } catch (err: any) {
        setPersonalError('Failed to load personal to-dos');
        setPersonalTodos([]);
      } finally {
        setPersonalLoading(false);
      }
    };
    fetchPersonalTodos();
    return undefined;
  }, [plannerUxOn, refreshKey]);

  // Listen for assignment submission events to refresh the ToDo panel
  useEffect(() => {
    const handleAssignmentSubmitted = () => {
      setTimeout(() => {
        refreshToDo();
      }, 500);
    };

    window.addEventListener('assignmentSubmitted', handleAssignmentSubmitted);
    return () => {
      window.removeEventListener('assignmentSubmitted', handleAssignmentSubmitted);
    };
  }, []);

  const handleMarkDone = async (id: string, row: HTMLElement | null) => {
    try {
      await api.delete(`/todos/${id}`);
    } catch {
      toast.error("Couldn't mark that as done. Please try again.");
      return;
    }
    await collapseRow(row);
    setPersonalTodos(todos => todos.filter((t: any) => t._id !== id));
    setPlannerFeedItems(items => items.filter((t: any) => t._id !== id));
  };

  const handleEnrollmentNotificationClick = async (todo: any) => {
    try {
      await api.delete(`/todos/${todo._id}`);
      setPersonalTodos(todos => todos.filter((t: any) => t._id !== todo._id));
      window.location.href = `/courses/${todo.courseId}/students`;
    } catch (err) {
    }
  };

  const refreshToDo = () => {
    setRefreshKey((prev) => prev + 1);
  };

  const removePlannerItem = async (
    itemKey: string,
    row: HTMLElement | null,
    request: () => Promise<unknown>
  ) => {
    try {
      await request();
    } catch {
      toast.error("Couldn't update that item. Please try again.");
      return;
    }
    await collapseRow(row);
    setPlannerFeedItems(items => items.filter((item: any) => item.plannerItemKey !== itemKey));
    refreshToDo();
  };

  // Filter personalTodos to only show those due this week (Monday to Sunday)
  const now = new Date();
  const weekStart = startOfWeek(now, { weekStartsOn: 1 });
  const weekEnd = endOfDay(addDays(now, 7)); // the next seven days, so Monday's work shows on Sunday
  const personalTodosThisWeek = personalTodos.filter(todo => {
    if (!todo.dueDate) return false;
    const due = typeof todo.dueDate === 'string' ? parseISO(todo.dueDate) : new Date(todo.dueDate);
    return isWithinInterval(due, { start: weekStart, end: weekEnd });
  });

  const enrollmentRequests = personalTodosThisWeek.filter(todo => todo.type === 'enrollment_request' && todo.action === 'pending');
  const waitlistPromotions = personalTodosThisWeek.filter(todo => todo.type === 'waitlist_promotion');
  const regularTodos = personalTodosThisWeek.filter(
    todo =>
      todo.type !== 'enrollment_request' && todo.type !== 'enrollment_summary' && todo.type !== 'waitlist_promotion'
  );

  // Get course color
  const getCourseColor = (courseId: string) => {
    if (!courseId) return '#556B2F';
    const course = courses.find(c => c._id === courseId);
    if (isTeacherOrAdmin) {
      return course?.defaultColor || '#556B2F';
    } else {
      if (userCourseColors[courseId]) {
        return userCourseColors[courseId];
      }
      return course?.defaultColor || '#556B2F';
    }
  };

  // Get course name/code
  const getCourseName = (courseId: string) => {
    if (!courseId) return 'Unknown Course';
    const course = courses.find(c => c._id === courseId);
    return course?.catalog?.courseCode || course?.title || 'Unknown Course';
  };

  // Format due date
  const formatDueDate = (dueDate: string | Date) => {
    if (!dueDate) return '';
    const date = typeof dueDate === 'string' ? parseISO(dueDate) : new Date(dueDate);
    const timeStr = format(date, 'h:mm a');
    
    if (isToday(date)) {
      return `Due today at ${timeStr}`;
    } else if (isTomorrow(date)) {
      return `Due tomorrow at ${timeStr}`;
    } else {
      return `Due ${format(date, date.getFullYear() === now.getFullYear() ? 'EEE, MMM d' : 'EEE, MMM d, yyyy')} at ${timeStr}`;
    }
  };

  // Combine all tasks for students
  const studentDueSource = plannerUxOn
    ? plannerFeedItems.filter((item) => item.type === 'assignment' || item.type === 'discussion')
    : studentDueItems;

  const allStudentTasks = studentDueSource.map(item => ({
    ...item,
    courseId: item.course?._id || item.module?.course?._id,
    courseName: getCourseName(item.course?._id || item.module?.course?._id),
    taskType: item.itemType || item.type,
    dueDate: item.dueDate,
    formattedDueDate: formatDueDate(item.dueDate),
    color: getCourseColor(item.course?._id || item.module?.course?._id),
    link: item.type === 'assignment' 
      ? `/assignments/${item._id}/view`
      : `/courses/${item.course?._id || item.module?.course?._id}/threads/${item._id}`
  })).sort((a, b) => {
    const dateA = new Date(a.dueDate).getTime();
    const dateB = new Date(b.dueDate).getTime();
    return dateA - dateB;
  });

  // Combine teacher tasks
  const teacherTodoSource = plannerUxOn
    ? plannerFeedItems.filter((item) => item.ungradedCount != null)
    : todoAssignments;

  const allTeacherTasks = teacherTodoSource.map(item => ({
    ...item,
    courseId: item.course?._id,
    courseName: item.course?.catalog?.courseCode || item.course?.title || 'Unknown Course',
    taskType: 'Ungraded Assignment',
    dueDate: null,
    formattedDueDate: '',
    color: getCourseColor(item.course?._id),
    link: `/assignments/${item.id}/grade`
  }));

  // Combine personal todos
  const personalSource = plannerUxOn
    ? plannerFeedItems.filter(
        (item) =>
          item.type === 'enrollment_request' ||
          item.type === 'waitlist_promotion' ||
          item.type === 'general' ||
          !item.type
      )
    : personalTodosThisWeek;

  const plannerWaitlist = personalSource.filter((todo) => todo.type === 'waitlist_promotion');
  const plannerEnrollment = personalSource.filter(
    (todo) => todo.type === 'enrollment_request' && todo.action === 'pending'
  );
  const plannerRegular = personalSource.filter(
    (todo) =>
      todo.type !== 'enrollment_request' &&
      todo.type !== 'enrollment_summary' &&
      todo.type !== 'waitlist_promotion'
  );

  const allPersonalTasks = [
    ...(plannerUxOn ? plannerWaitlist : waitlistPromotions).map(todo => ({
      ...todo,
      courseId: todo.courseId,
      courseName: todo.courseName || 'Course',
      taskType: 'Waitlist Promotion',
      dueDate: todo.dueDate,
      formattedDueDate: formatDueDate(todo.dueDate),
      color: getCourseColor(todo.courseId),
      link: `/courses/${todo.courseId}/students`,
      onClick: () => handleEnrollmentNotificationClick(todo)
    })),
    ...(plannerUxOn ? plannerEnrollment : enrollmentRequests).map(todo => ({
      ...todo,
      courseId: todo.courseId,
      courseName: todo.courseName || 'Course',
      taskType: 'Enrollment Request',
      dueDate: todo.dueDate,
      formattedDueDate: formatDueDate(todo.dueDate),
      color: getCourseColor(todo.courseId),
      link: `/courses/${todo.courseId}/students`
    })),
    ...(plannerUxOn ? plannerRegular : regularTodos).map(todo => ({
      ...todo,
      courseId: null,
      courseName: 'Personal',
      taskType: 'Personal Task',
      dueDate: todo.dueDate,
      formattedDueDate: formatDueDate(todo.dueDate),
      color: '#6B7280',
      link: null,
      isPersonal: true
    }))
  ].sort((a, b) => {
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    const dateA = new Date(a.dueDate).getTime();
    const dateB = new Date(b.dueDate).getTime();
    return dateA - dateB;
  });

  // Combine all tasks
  const allTasks = isTeacherOrAdmin 
    ? [...allTeacherTasks, ...allPersonalTasks]
    : [...allStudentTasks, ...allPersonalTasks];

  const isLoading = plannerUxOn
    ? plannerFeedLoading
    : personalLoading || (isTeacherOrAdmin ? todoLoading : studentDueLoading);
  const hasError = plannerUxOn
    ? plannerFeedError
    : Boolean(personalError || (isTeacherOrAdmin ? todoError : studentDueError));

  const renderTaskText = (task: any) => (
    <>
      <span className="block break-words text-[17px] font-medium leading-snug text-ms-ink">{task.title}</span>
      <span className="mt-1 flex items-center gap-2 text-[15px] leading-snug text-ms-muted">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
          style={{ backgroundColor: task.color }}
          aria-hidden="true"
        />
        <span className="min-w-0 truncate">{task.courseName}</span>
      </span>
      {task.formattedDueDate && (
        <span className="mt-0.5 block text-[15px] leading-snug text-ms-muted">{task.formattedDueDate}</span>
      )}
    </>
  );

  const renderTask = (task: any, index: number) => {
    const target = 'flex min-w-0 flex-1 items-center gap-4 px-5 py-3.5 text-left transition-colors hover:bg-ms-sunk focus-visible:![outline-offset:-2px]';
    const body = (
      <>
        <span className="min-w-0 flex-1">{renderTaskText(task)}</span>
        {task.ungradedCount != null && (
          <span className="shrink-0 text-right">
            <span className="ms-display block text-[26px] tabular-nums text-ms-ink">{task.ungradedCount}</span>
            <span className="mt-0.5 block text-[14px] leading-tight text-ms-muted">to grade</span>
          </span>
        )}
      </>
    );

    return (
      <li key={task.plannerItemKey || task._id || task.id || index} data-task-row className="flex items-center">
        {task.onClick ? (
          <button type="button" onClick={task.onClick} className={target}>
            {body}
          </button>
        ) : task.link ? (
          <Link to={task.link} className={target}>
            {body}
          </Link>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-4 px-5 py-3.5">{body}</div>
        )}

        {plannerUxOn && task.plannerItemKey ? (
          <div className="flex shrink-0 pr-2">
            <button
              type="button"
              onClick={(event) =>
                void removePlannerItem(task.plannerItemKey, rowOf(event), () =>
                  snoozePlannerItem(task.plannerItemKey, 24)
                )
              }
              className={ICON_BUTTON}
              title="Snooze 24 hours"
              aria-label={`Snooze ${task.title} for 24 hours`}
            >
              <Clock className="h-[18px] w-[18px]" aria-hidden />
            </button>
            <button
              type="button"
              onClick={(event) =>
                void removePlannerItem(task.plannerItemKey, rowOf(event), () =>
                  dismissPlannerItem(task.plannerItemKey)
                )
              }
              className={ICON_BUTTON}
              title="Dismiss"
              aria-label={`Dismiss ${task.title}`}
            >
              <X className="h-[18px] w-[18px]" aria-hidden />
            </button>
          </div>
        ) : task.isPersonal ? (
          <button
            type="button"
            onClick={(event) => void handleMarkDone(task._id, rowOf(event))}
            className={`${ICON_BUTTON} mr-3 border border-ms-line`}
            title="Mark as done"
            aria-label={`Mark ${task.title} as done`}
          >
            <Check className="h-[18px] w-[18px]" aria-hidden />
          </button>
        ) : null}
      </li>
    );
  };

  return (
    <section className={`ms-theme ms-app ${ms.sheet}`} aria-label="Up next">
      {/* The phone to-do page has its own title bar */}
      {!isMobileDevice && (
        <div className="border-b border-ms-line px-5 pb-3.5 pt-4">
          <h2 className="ms-display text-[26px]">Up next</h2>
          <p className="mt-1.5 text-[15px] text-ms-muted">Due soon and waiting on you</p>
        </div>
      )}

      {hasError && (
        <div role="alert" className="flex items-center justify-between gap-3 border-b border-ms-line px-5 py-3">
          <p className="text-[15px] text-ms-ink">Some items didn't load.</p>
          <button
            type="button"
            onClick={refreshToDo}
            className="shrink-0 rounded-md px-1 py-1.5 text-[15px] font-semibold text-ms-accent underline underline-offset-4"
          >
            Try again
          </button>
        </div>
      )}

      {allTasks.length > 0 ? (
        <ul className="divide-y divide-ms-line">{allTasks.map(renderTask)}</ul>
      ) : isLoading ? (
        <p role="status" className="px-5 py-8 text-[16px] text-ms-muted">
          Loading…
        </p>
      ) : hasError ? null : (
        <p className="px-5 py-8 text-[16px] text-ms-muted">Nothing due right now</p>
      )}
    </section>
  );
};
