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
