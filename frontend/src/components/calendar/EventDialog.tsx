import React, { useState } from 'react';
import { addDays, differenceInCalendarDays, format } from 'date-fns';
import api from '../../services/api';
import BaseModal from '../common/BaseModal';
import { ms } from '../../styles/ms';
import { CalendarOption } from './types';

const TODO = 'My To Do';

const EVENT_TYPES = [
  { label: 'Event', value: 'Event' },
  { label: 'To-do', value: TODO },
  { label: 'Appointment group', value: 'Appointment Group' },
];

export interface EventDraft {
  /** Present when editing. */
  _id?: string;
  title: string;
  start: Date;
  end: Date;
  type: string;
  location?: string;
  calendar: string;
}

interface EventDialogProps {
  draft: EventDraft;
  calendars: CalendarOption[];
  onClose: () => void;
  onSaved: (kind: 'event' | 'todo') => void;
}

const errorText = (error: any, fallback: string) =>
  error?.response?.data?.error || error?.response?.data?.message || fallback;

const EventDialog: React.FC<EventDialogProps> = ({ draft, calendars, onClose, onSaved }) => {
  const isEdit = Boolean(draft._id);
  const [type, setType] = useState(draft.type);
  const [title, setTitle] = useState(draft.title);
  const [date, setDate] = useState(format(draft.start, 'yyyy-MM-dd'));
  const [startTime, setStartTime] = useState(format(draft.start, 'HH:mm'));
  const [endTime, setEndTime] = useState(format(draft.end, 'HH:mm'));
  const [location, setLocation] = useState(draft.location ?? '');
  const [calendar, setCalendar] = useState(draft.calendar);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const isTodo = type === TODO && !isEdit;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError('Add a title.');
      return;
    }

    // The form edits one day; an event that already runs past midnight keeps its length in days.
    const extraDays = isEdit ? differenceInCalendarDays(draft.end, draft.start) : 0;
    const start = new Date(`${date}T${startTime}`);
    const end = addDays(new Date(`${date}T${endTime}`), extraDays);
    if (!isTodo && !(end > start)) {
      setError('The end time must be after the start time.');
      return;
    }

    setBusy(true);
    try {
      if (isTodo) {
        await api.post('/todos', { title: title.trim(), dueDate: date });
      } else {
        const payload = {
          title: title.trim(),
          start: start.toISOString(),
          end: end.toISOString(),
          type,
          color: calendars.find((option) => option.id === calendar)?.color,
          location,
          calendar,
        };
        if (isEdit) await api.put(`/events/${draft._id}`, payload);
        else await api.post('/events', payload);
      }
      onSaved(isTodo ? 'todo' : 'event');
    } catch (err) {
      setError(errorText(err, "That didn't save. Check your connection, then try again."));
      setBusy(false);
    }
  };

  const remove = async () => {
    setError(null);
    setBusy(true);
    try {
      await api.delete(`/events/${draft._id}`);
      onSaved('event');
    } catch (err) {
      setError(errorText(err, "That event wasn't deleted. Try again."));
      setBusy(false);
      setConfirmingDelete(false);
    }
  };

  return (
    <BaseModal
      isOpen
      onClose={onClose}
      title={isEdit ? 'Edit event' : isTodo ? 'New to-do' : 'New event'}
      size="xl"
      ariaLabelledBy="calendar-event-title"
      overlayClassName="ms-theme ms-app"
      className="!bg-ms-page"
      headerClassName="!border-ms-line"
      closeOnOverlayClick={!busy}
      closeOnEscape={!busy}
    >
      <form onSubmit={save} className="space-y-5" noValidate>
        {!isEdit && (
          <div className="flex flex-wrap gap-1" role="group" aria-label="What to add">
            {EVENT_TYPES.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={type === option.value}
                onClick={() => setType(option.value)}
                className={`rounded-md px-3 py-2.5 text-[16px] leading-none transition-colors ${
                  type === option.value
                    ? 'bg-ms-accent font-semibold text-ms-on-accent'
                    : 'text-ms-muted hover:bg-ms-sunk hover:text-ms-ink'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}

        <div>
          <label htmlFor="event-title" className={ms.label}>
            Title
          </label>
          <input
            id="event-title"
            className={ms.input}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            autoFocus
          />
        </div>

        <div className={isTodo ? '' : 'grid gap-5 sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)] sm:gap-3'}>
          <div>
            <label htmlFor="event-date" className={ms.label}>
              {isTodo ? 'Due date' : 'Date'}
            </label>
            <input
              id="event-date"
              type="date"
              className={`${ms.input} ms-native-picker`}
              value={date}
              onChange={(event) => setDate(event.target.value)}
              required
            />
          </div>
          {!isTodo && (
            <>
              <div>
                <label htmlFor="event-start" className={ms.label}>
                  Starts
                </label>
                <input
                  id="event-start"
                  type="time"
                  className={`${ms.input} ms-native-picker`}
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="event-end" className={ms.label}>
                  Ends
                </label>
                <input
                  id="event-end"
                  type="time"
                  className={`${ms.input} ms-native-picker`}
                  value={endTime}
                  onChange={(event) => setEndTime(event.target.value)}
                  required
                />
              </div>
            </>
          )}
        </div>

        {!isTodo && (
          <>
            <div>
              <label htmlFor="event-location" className={ms.label}>
                Location <span className="font-normal text-ms-muted">(optional)</span>
              </label>
              <input
                id="event-location"
                className={ms.input}
                value={location}
                onChange={(event) => setLocation(event.target.value)}
              />
            </div>

            {calendars.length > 1 && (
              <div>
                <label htmlFor="event-calendar" className={ms.label}>
                  Calendar
                </label>
                <select
                  id="event-calendar"
                  className={ms.input}
                  value={calendar}
                  onChange={(event) => setCalendar(event.target.value)}
                >
                  {calendars.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        )}

        {error && (
          <p role="alert" className="text-[16px] text-red-700 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-ms-line pt-5">
          {isEdit && (
            <button
              type="button"
              disabled={busy}
              onClick={() => (confirmingDelete ? void remove() : setConfirmingDelete(true))}
              className={`mr-auto rounded-md px-3 py-3 text-[16px] font-semibold leading-none transition-colors disabled:opacity-60 ${
                confirmingDelete
                  ? 'bg-red-700 text-white hover:bg-red-800'
                  : 'text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40'
              }`}
            >
              {confirmingDelete ? 'Yes, delete it' : 'Delete'}
            </button>
          )}
          <button type="button" onClick={onClose} disabled={busy} className={ms.btnSecondary}>
            Cancel
          </button>
          <button type="submit" disabled={busy} className={ms.btnPrimary}>
            {busy ? 'Saving…' : isEdit ? 'Save changes' : isTodo ? 'Add to-do' : 'Add event'}
          </button>
        </div>
      </form>
    </BaseModal>
  );
};

export default EventDialog;
