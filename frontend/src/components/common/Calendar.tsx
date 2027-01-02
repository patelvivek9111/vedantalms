import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, dateFnsLocalizer, SlotInfo } from 'react-big-calendar';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import {
  addDays,
  addHours,
  addMonths,
  addWeeks,
  endOfWeek,
  format,
  getDay,
  isSameDay,
  isSameMonth,
  parse,
  startOfHour,
  startOfWeek,
} from 'date-fns';
import { enUS } from 'date-fns/locale';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, FileText, Plus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useCourse } from '../../contexts/CourseContext';
import api from '../../services/api';
import { useBottomNavSwipe } from '../../hooks/useBottomNavSwipe';
import { useUserPreferencesQuery } from '../../hooks/useUserPreferencesQuery';
import { BurgerMenu } from '../layout/BurgerMenu';
import CalendarList from '../calendar/CalendarList';
import EventDialog, { EventDraft } from '../calendar/EventDialog';
import MonthPicker, { calendarWeeks, DayGrid } from '../calendar/MonthPicker';
import { CALENDAR_COLORS, CalendarEntry, CalendarOption, TIMETABLE_ID } from '../calendar/types';
import BaseModal from './BaseModal';
import MobileTopNav from './MobileTopNav';
import SwipeableContainer from './SwipeableContainer';
import { ToDoPanel } from './ToDoPanel';
import { ms } from '../../styles/ms';
import '../../styles/msTheme.css';
import '../../styles/calendar.css';

// Dates are stored in UTC and always shown and entered in the person's own time zone.

const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek: () => startOfWeek(new Date(), { weekStartsOn: 0 }),
  getDay,
  locales: { 'en-US': enUS },
});

/**
 * In a month cell, deadlines and one-off events go above class periods, which repeat every week and would
 * otherwise push them under "more". The library compares only dates, so class periods are known by theirs.
 */
const classStarts = new WeakSet<Date>();
const byTime = localizer.sortEvents;
localizer.sortEvents = ({ evtA, evtB }: any) =>
  isSameDay(evtA.start, evtB.start) && classStarts.has(evtA.start) !== classStarts.has(evtB.start)
    ? Number(classStarts.has(evtA.start)) - Number(classStarts.has(evtB.start))
    : byTime({ evtA, evtB });

type View = 'month' | 'week' | 'day' | 'agenda';

const VIEWS: { value: View; label: string }[] = [
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
  { value: 'agenda', label: 'Agenda' },
];

const AGENDA_DAYS = 30;
const TIME = 'h:mm aaa';
/** Week and day views open at the start of the working day instead of midnight. */
const DAY_START = new Date(1970, 0, 1, 7);
/** What a course has before anyone picks a colour. Shared by many courses, so useless for telling them apart. */
const UNSET_COURSE_COLOR = '#556B2F';

const timeRange = ({ start, end }: { start: Date; end: Date }) => `${format(start, TIME)} – ${format(end, TIME)}`;

const FORMATS = {
  dateFormat: 'd',
  weekdayFormat: 'EEE',
  dayFormat: 'EEE d',
  timeGutterFormat: 'h aaa',
  dayHeaderFormat: 'EEEE, MMM d',
  agendaDateFormat: 'EEE, MMM d',
  agendaTimeFormat: TIME,
  agendaTimeRangeFormat: timeRange,
  eventTimeRangeFormat: timeRange,
  selectRangeFormat: timeRange,
};

const MESSAGES = {
  showMore: (count: number) => `${count} more`,
  noEventsInRange: `Nothing in these ${AGENDA_DAYS} days`,
};

const isAssignment = (entry: CalendarEntry) =>
  entry.source === 'assignment' || entry.type?.toLowerCase() === 'assignment';

const timeText = (entry: CalendarEntry) => {
  if (isAssignment(entry)) return `Due ${format(entry.start, TIME)}`;
  return entry.start.getTime() === entry.end.getTime() ? format(entry.start, TIME) : timeRange(entry);
};

const tooltip = (entry: CalendarEntry) => [entry.title, timeText(entry), entry.location].filter(Boolean).join('\n');

const EventMark: React.FC<{ entry: CalendarEntry }> = ({ entry }) =>
  isAssignment(entry) ? <FileText className="h-3.5 w-3.5" aria-label="Assignment" /> : <span className="ms-event-mark" aria-hidden />;

const MonthEvent: React.FC<{ event: CalendarEntry }> = ({ event }) => (
  <div className="ms-event" title={tooltip(event)}>
    <span className="ms-event-line">
      <EventMark entry={event} />
      <span className="ms-event-time">{format(event.start, event.start.getMinutes() ? TIME : 'h aaa')}</span>
      <span className="ms-event-title">{event.title}</span>
    </span>
  </div>
);

const TimeGridEvent: React.FC<{ event: CalendarEntry }> = ({ event }) => (
  <div className="ms-event" title={tooltip(event)}>
    <span className="ms-event-line font-medium">
      {isAssignment(event) && <EventMark entry={event} />}
      <span className="ms-event-title">{event.title}</span>
    </span>
    <span className="block truncate text-[14px] text-ms-muted">{timeText(event)}</span>
    {event.location && <span className="block truncate text-[14px] text-ms-muted">{event.location}</span>}
  </div>
);

const AgendaEvent: React.FC<{ event: CalendarEntry }> = ({ event }) => (
  <span className="ms-event-line">
    <EventMark entry={event} />
    <span className="min-w-0 break-words">{event.title}</span>
    {event.location && <span className="text-[15px] text-ms-muted">{event.location}</span>}
  </span>
);

const COMPONENTS = {
  event: TimeGridEvent,
  month: { event: MonthEvent },
  agenda: { event: AgendaEvent },
};

function periodLabel(date: Date, view: View) {
  if (view === 'month') return format(date, 'MMMM yyyy');
  if (view === 'day') return format(date, 'EEEE, MMMM d');
  const from = view === 'week' ? startOfWeek(date) : date;
  const to = view === 'week' ? endOfWeek(date) : addDays(date, AGENDA_DAYS);
  return `${format(from, 'MMM d')} – ${format(to, isSameMonth(from, to) ? 'd, yyyy' : 'MMM d, yyyy')}`;
}

function shiftDate(date: Date, view: View, direction: 1 | -1) {
  if (view === 'month') return addMonths(date, direction);
  if (view === 'week') return addWeeks(date, direction);
  return addDays(date, view === 'day' ? direction : direction * AGENDA_DAYS);
}

interface SavedChoices {
  colors: Record<string, string>;
  hidden: string[];
}

const choicesKey = (userId?: string) => `mysl8te:calendar:${userId}`;

function readChoices(userId?: string): SavedChoices {
  try {
    const saved = JSON.parse(localStorage.getItem(choicesKey(userId)) || '{}');
    return { colors: saved.colors ?? {}, hidden: Array.isArray(saved.hidden) ? saved.hidden : [] };
  } catch {
    return { colors: {}, hidden: [] };
  }
}

const SQUARE_BUTTON =
  'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md !p-0 text-ms-ink transition-colors hover:bg-ms-sunk';

const CalendarPage: React.FC = () => {
  const { user } = useAuth();
  const { courses } = useCourse();
  const navigate = useNavigate();
  const { data: preferences } = useUserPreferencesQuery(Boolean(user?._id));
  const { handleSwipeLeft, handleSwipeRight, enabled: swipeEnabled } = useBottomNavSwipe();

  const [date, setDate] = useState(() => new Date());
  const [view, setView] = useState<View>('month');
  const [phoneSpan, setPhoneSpan] = useState<'month' | 'week'>('month');

  const [rawEvents, setRawEvents] = useState<Omit<CalendarEntry, 'color'>[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [todoVersion, setTodoVersion] = useState(0);

  const [choices, setChoices] = useState<SavedChoices>(() => readChoices(user?._id));
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [detailsOf, setDetailsOf] = useState<CalendarEntry | null>(null);
  const [showCalendars, setShowCalendars] = useState(false);
  const [showBurgerMenu, setShowBurgerMenu] = useState(false);

  useEffect(() => setChoices(readChoices(user?._id)), [user?._id]);

  const updateChoices = (next: SavedChoices) => {
    setChoices(next);
    try {
      localStorage.setItem(choicesKey(user?._id), JSON.stringify(next));
    } catch {
      // Private browsing: the choice still holds for this visit.
    }
  };

  // Admins see their own calendar; students see published courses; teachers see all of theirs.
  const calendars = useMemo<CalendarOption[]>(() => {
    if (!user) return [];
    const listed =
      user.role === 'admin'
        ? []
        : user.role === 'student'
          ? courses.filter((course: any) => course.published)
          : courses;

    const pick = (id: string, index: number, courseColor?: string) =>
      choices.colors[id] || courseColor || CALENDAR_COLORS[index % CALENDAR_COLORS.length].value;

    return [
      { id: user._id, label: `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || 'My calendar', color: pick(user._id, 0) },
      ...listed.map((course: any, index: number) => {
        // The same colour the course has on the dashboard, once someone has chosen one.
        const own = user.role === 'student' ? preferences?.courseColors?.[course._id] : undefined;
        const shared = course.defaultColor?.toUpperCase() === UNSET_COURSE_COLOR ? undefined : course.defaultColor;
        return { id: course._id, label: course.title, color: pick(course._id, index + 1, own || shared) };
      }),
    ];
  }, [user, courses, preferences, choices.colors]);

  const hasTimetable = rawEvents.some((event) => event.calendar === TIMETABLE_ID);
  const options = useMemo<CalendarOption[]>(
    () =>
      hasTimetable
        ? [
            { id: TIMETABLE_ID, label: 'Class timetable', color: choices.colors[TIMETABLE_ID] || '#00897B' },
            ...calendars,
          ]
        : calendars,
    [calendars, hasTimetable, choices.colors]
  );

  // Everything loads once; ticking a calendar on or off only filters what is already here.
  const calendarIds = calendars.map((option) => option.id).join(',');
  useEffect(() => {
    if (!calendarIds) return undefined;
    let current = true;

    api
      .get(`/calendar/feed?calendarIds=${encodeURIComponent(calendarIds)}`)
      .then((res: any) => {
        if (!current) return;
        const seen = new Set<string>();
        const feed: any[] = res.data?.data?.events || [];
        setRawEvents(
          feed
            .filter((event) => {
              if (!isAssignment(event)) return true;
              const id = String(event.assignmentId || event._id || '');
              if (!id || seen.has(id)) return false;
              seen.add(id);
              return true;
            })
            .map((event) => {
              const start = new Date(event.start);
              const isClass = event.source === 'timetable';
              if (isClass) classStarts.add(start);
              return {
                ...event,
                start,
                end: new Date(event.end),
                type: event.type || 'Event',
                calendar: isClass ? TIMETABLE_ID : event.calendar,
              };
            })
        );
        setLoadFailed(false);
      })
      .catch(() => {
        if (current) setLoadFailed(true);
      });

    return () => {
      current = false;
    };
  }, [calendarIds, refreshKey]);

  const events = useMemo<CalendarEntry[]>(() => {
    const colors = new Map(options.map((option) => [option.id, option.color]));
    return rawEvents
      .filter((event) => !choices.hidden.includes(event.calendar))
      .map((event) => ({ ...event, color: colors.get(event.calendar) || CALENDAR_COLORS[0].value }))
      .sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [rawEvents, options, choices.hidden]);

  const eventsOn = (day: Date) => events.filter((event) => isSameDay(event.start, day));

  const toggleCalendar = (id: string) =>
    updateChoices({
      ...choices,
      hidden: choices.hidden.includes(id) ? choices.hidden.filter((other) => other !== id) : [...choices.hidden, id],
    });

  const changeColor = (id: string, color: string) =>
    updateChoices({ ...choices, colors: { ...choices.colors, [id]: color } });

  const startNew = (start: Date, end = addHours(start, 1)) => {
    if (!user) return;
    setDraft({ title: '', start, end, type: 'Event', calendar: user._id });
  };

  /** The next full hour, on whichever day is selected. */
  const startNewOnSelectedDay = () => {
    const start = new Date(date);
    start.setHours(new Date().getHours());
    const next = startOfHour(addHours(start, 1));
    startNew(isSameDay(next, date) ? next : startOfHour(start));
  };

  const handleSelectSlot = (slot: SlotInfo) => {
    const start = new Date(slot.start);
    // A day in the month view has no time of its own.
    if (view === 'month') {
      start.setHours(9, 0, 0, 0);
      startNew(start);
    } else {
      startNew(start, slot.end > slot.start ? new Date(slot.end) : undefined);
    }
  };

  const openEntry = (entry: CalendarEntry) => {
    if (isAssignment(entry)) {
      navigate(`/assignments/${entry.assignmentId || entry._id.replace(/^assignment:/, '')}/view`);
      return;
    }
    // The server only lets admins and whoever created an event change it.
    const canEdit =
      entry.calendar !== TIMETABLE_ID &&
      (user?.role === 'admin' || !entry.createdBy || String(entry.createdBy) === user?._id);
    if (canEdit) setDraft({ ...entry });
    else setDetailsOf(entry);
  };

  const handleSaved = (kind: 'event' | 'todo') => {
    setDraft(null);
    if (kind === 'todo') setTodoVersion((version) => version + 1);
    else setRefreshKey((key) => key + 1);
  };

  const calendarLabel = (id: string) => options.find((option) => option.id === id)?.label;

  const loadError = loadFailed && (
    <div
      role="alert"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ms-line px-5 py-3"
    >
      <p className="text-[16px] text-ms-ink">Your events didn't load. Check your connection, then try again.</p>
      <button
        type="button"
        onClick={() => setRefreshKey((key) => key + 1)}
        className="rounded-md px-1 py-1.5 text-[16px] font-semibold text-ms-accent underline underline-offset-4"
      >
        Try again
      </button>
    </div>
  );

  const selectedEvents = eventsOn(date);

  return (
    <SwipeableContainer
      onSwipeLeft={swipeEnabled ? handleSwipeLeft : undefined}
      onSwipeRight={swipeEnabled ? handleSwipeRight : undefined}
      enabled={swipeEnabled}
      preventScrollInterference={true}
      className="ms-theme ms-app ms-app-page min-h-full flex-1 bg-ms-page text-ms-ink"
    >
      {/* Phone and tablet */}
      <div className="lg:hidden">
        <MobileTopNav
          title="Calendar"
          leftAction="user"
          onLeftActionClick={() => setShowBurgerMenu(true)}
          rightAction="custom"
          customRightAction={
            <button
              type="button"
              onClick={() => setShowCalendars(true)}
              className={SQUARE_BUTTON}
              aria-label="Choose calendars"
            >
              <CalendarDays className="h-[22px] w-[22px]" aria-hidden />
            </button>
          }
        />
        <BurgerMenu showBurgerMenu={showBurgerMenu} setShowBurgerMenu={setShowBurgerMenu} />

        <div className="mx-auto max-w-2xl px-4 pb-28 pt-[88px]">
          {loadError}
          <div className="mb-3 flex items-center gap-1">
            <h1 className="ms-display min-w-0 flex-1 text-[27px]" aria-live="polite">
              {periodLabel(date, phoneSpan)}
            </h1>
            <button
              type="button"
              className={SQUARE_BUTTON}
              onClick={() => setDate(shiftDate(date, phoneSpan, -1))}
              aria-label={`Previous ${phoneSpan}`}
            >
              <ChevronLeft className="h-5 w-5" aria-hidden />
            </button>
            <button
              type="button"
              className={SQUARE_BUTTON}
              onClick={() => setDate(shiftDate(date, phoneSpan, 1))}
              aria-label={`Next ${phoneSpan}`}
            >
              <ChevronRight className="h-5 w-5" aria-hidden />
            </button>
          </div>

          <DayGrid
            large
            month={date}
            weeks={calendarWeeks(date, phoneSpan)}
            selected={date}
            onSelect={setDate}
            dotsFor={(day) => [...new Set(eventsOn(day).map((event) => event.color))].slice(0, 3)}
          />

          <div className="mt-2 flex justify-between">
            <button
              type="button"
              onClick={() => setPhoneSpan(phoneSpan === 'month' ? 'week' : 'month')}
              className="rounded-md px-2 py-3 text-[16px] font-semibold leading-none text-ms-accent"
            >
              {phoneSpan === 'month' ? 'Show week' : 'Show month'}
            </button>
            <button
              type="button"
              onClick={() => setDate(new Date())}
              className="rounded-md px-2 py-3 text-[16px] font-semibold leading-none text-ms-accent"
            >
              Today
            </button>
          </div>

          <section className="mt-3 border-t border-ms-line pt-5" aria-label="Events on the selected day">
            <h2 className={ms.h3}>{format(date, 'EEEE, MMMM d')}</h2>
            {selectedEvents.length === 0 ? (
              <p className={`${ms.body} mt-2`}>Nothing on this day</p>
            ) : (
              <ul className="mt-2 divide-y divide-ms-line">
                {selectedEvents.map((event) => (
                  <li key={event._id}>
                    <button
                      type="button"
                      onClick={() => openEntry(event)}
                      className="flex w-full items-start gap-3 rounded-md px-0 py-3 text-left"
                      style={{ '--event': event.color } as React.CSSProperties}
                    >
                      <span className="ms-event-line h-6">
                        <EventMark entry={event} />
                      </span>
                      <span className="min-w-0">
                        <span className="block break-words text-[17px] font-medium leading-6 text-ms-ink">{event.title}</span>
                        <span className={`${ms.small} block`}>
                          {[timeText(event), event.location].filter(Boolean).join(', ')}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <button
          type="button"
          onClick={startNewOnSelectedDay}
          className="mobile-fixed-chrome fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] right-4 z-[90] inline-flex h-14 w-14 items-center justify-center rounded-lg bg-ms-accent !p-0 text-ms-on-accent shadow-lg"
          aria-label="New event"
        >
          <Plus className="h-7 w-7" aria-hidden />
        </button>
      </div>

      {/* Desktop */}
      <div className="hidden gap-8 px-8 py-8 lg:flex xl:gap-10 xl:px-10">
        <div className="min-w-0 flex-1">
          <header className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-4">
            <h1 className="ms-display mr-auto whitespace-nowrap text-[38px]" aria-live="polite">
              {periodLabel(date, view)}
            </h1>

            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setDate(new Date())} className={`${ms.btnSecondary} !px-4`}>
                Today
              </button>
              <button
                type="button"
                className={SQUARE_BUTTON}
                onClick={() => setDate(shiftDate(date, view, -1))}
                aria-label="Earlier"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden />
              </button>
              <button
                type="button"
                className={SQUARE_BUTTON}
                onClick={() => setDate(shiftDate(date, view, 1))}
                aria-label="Later"
              >
                <ChevronRight className="h-5 w-5" aria-hidden />
              </button>
            </div>

            <div className="flex gap-0.5" role="group" aria-label="View">
              {VIEWS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={view === option.value}
                  onClick={() => setView(option.value)}
                  className={`rounded-md px-3 py-3 text-[16px] leading-none transition-colors ${
                    view === option.value
                      ? 'bg-ms-sunk font-semibold text-ms-ink'
                      : 'text-ms-muted hover:bg-ms-sunk hover:text-ms-ink'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <button type="button" onClick={startNewOnSelectedDay} className={`${ms.btnPrimary} gap-2`}>
              <Plus className="h-[18px] w-[18px]" aria-hidden />
              New event
            </button>
          </header>

          {loadError}

          <div className="ms-calendar h-[max(660px,calc(100dvh-11rem))]">
            <Calendar
              localizer={localizer}
              events={events}
              startAccessor="start"
              endAccessor="end"
              toolbar={false}
              popup
              selectable
              showMultiDayTimes
              dayLayoutAlgorithm="no-overlap"
              date={date}
              onNavigate={(next: Date) => setDate(next)}
              view={view}
              onView={(next: string) => setView(next as View)}
              length={AGENDA_DAYS}
              scrollToTime={DAY_START}
              formats={FORMATS}
              messages={MESSAGES}
              components={COMPONENTS}
              onSelectSlot={handleSelectSlot}
              onSelectEvent={(event: any) => openEntry(event as CalendarEntry)}
              eventPropGetter={(event: any) => ({ style: { '--event': event.color } })}
              dayPropGetter={(day: Date) => (isSameDay(day, date) ? { className: 'ms-calendar-selected' } : {})}
            />
          </div>
        </div>

        <aside className="w-[272px] shrink-0 space-y-7 xl:w-[300px]" aria-label="Calendars and tasks">
          <MonthPicker selected={date} onSelect={setDate} />
          <section className="border-t border-ms-line pt-5" aria-labelledby="calendar-list-title">
            <h2 id="calendar-list-title" className="mb-1.5 text-[17px] font-semibold text-ms-ink">
              Calendars
            </h2>
            <CalendarList
              idPrefix="calendar"
              options={options}
              hidden={choices.hidden}
              onToggle={toggleCalendar}
              onColorChange={changeColor}
            />
          </section>
          <ToDoPanel key={todoVersion} />
        </aside>
      </div>

      {draft && (
        <EventDialog draft={draft} calendars={calendars} onClose={() => setDraft(null)} onSaved={handleSaved} />
      )}

      {detailsOf && (
        <BaseModal
          isOpen
          onClose={() => setDetailsOf(null)}
          title={detailsOf.title}
          ariaLabelledBy="calendar-details-title"
          overlayClassName="ms-theme ms-app"
          className="!bg-ms-page"
          headerClassName="!border-ms-line"
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-[16px]">
            {[
              ['When', `${format(detailsOf.start, 'EEEE, MMMM d')}, ${timeRange(detailsOf)}`],
              ['Where', detailsOf.location],
              ['Teacher', detailsOf.calendar === TIMETABLE_ID ? detailsOf.description : undefined],
              ['Calendar', calendarLabel(detailsOf.calendar)],
            ].map(
              ([term, value]) =>
                value && (
                  <React.Fragment key={term}>
                    <dt className="text-ms-muted">{term}</dt>
                    <dd className="break-words text-ms-ink">{value}</dd>
                  </React.Fragment>
                )
            )}
          </dl>
        </BaseModal>
      )}

      <BaseModal
        isOpen={showCalendars}
        onClose={() => setShowCalendars(false)}
        title="Calendars"
        ariaLabelledBy="calendars-dialog-title"
        overlayClassName="ms-theme ms-app"
        className="!bg-ms-page"
        headerClassName="!border-ms-line"
      >
        <CalendarList
          idPrefix="phone-calendar"
          showAll
          options={options}
          hidden={choices.hidden}
          onToggle={toggleCalendar}
          onColorChange={changeColor}
        />
      </BaseModal>
    </SwipeableContainer>
  );
};

export default CalendarPage;
