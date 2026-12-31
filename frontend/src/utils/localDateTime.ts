import { format } from 'date-fns';

/**
 * A date-and-time box gives the teacher's own local time with no time zone.
 * The server runs on UTC, so the time must be sent with its zone or it moves
 * by 5½ hours for a school in India.
 */
export function localInputToIso(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

/** A saved time, as a date-and-time box shows it. */
export function isoToLocalInput(value: string | Date | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : format(d, "yyyy-MM-dd'T'HH:mm");
}

/** The calendar day on the user's own clock. (toISOString gives the UTC day, which is yesterday for an Indian midnight.) */
export function localDay(date: Date = new Date()): string {
  return format(date, 'yyyy-MM-dd');
}

/** "2026-11" as "November 2026". */
export function monthLabel(month: string): string {
  const date = new Date(`${month}-01T00:00:00`);
  return Number.isNaN(date.getTime()) ? month : date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

/** "2026-12-30" as "30 December 2026". */
export function dayLabel(day: string): string {
  const date = new Date(`${day}T00:00:00`);
  return Number.isNaN(date.getTime()) ? day : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
}
