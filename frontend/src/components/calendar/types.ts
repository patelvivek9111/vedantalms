export interface CalendarEntry {
  _id: string;
  title: string;
  start: Date;
  end: Date;
  type: string;
  /** Id of the calendar it belongs to; class periods use `TIMETABLE_ID`. */
  calendar: string;
  source?: string;
  location?: string;
  description?: string;
  assignmentId?: string;
  createdBy?: string;
  color: string;
}

export interface CalendarOption {
  id: string;
  label: string;
  color: string;
}

/** Class periods arrive under the person's own calendar; here they get a row, and a colour, of their own. */
export const TIMETABLE_ID = 'timetable';

export const CALENDAR_COLORS = [
  { name: 'Indigo', value: '#5C6BC0' },
  { name: 'Green', value: '#33B679' },
  { name: 'Purple', value: '#8E24AA' },
  { name: 'Coral', value: '#E67C73' },
  { name: 'Yellow', value: '#F6BF26' },
  { name: 'Orange', value: '#F4511E' },
  { name: 'Blue', value: '#039BE5' },
  { name: 'Navy', value: '#3F51B5' },
  { name: 'Forest', value: '#0B8043' },
  { name: 'Red', value: '#D50000' },
  { name: 'Grey', value: '#616161' },
  { name: 'Magenta', value: '#AD1457' },
  { name: 'Teal', value: '#00897B' },
  { name: 'Lime', value: '#7CB342' },
  { name: 'Slate', value: '#78909C' },
] as const;
