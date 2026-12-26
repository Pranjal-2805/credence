/**
 * Event times are entered and displayed in Indian Standard Time (IST, UTC+05:30)
 * — the college's timezone — no matter what timezone the server or the
 * visitor's device is in.
 *
 * Why this file exists: an HTML `datetime-local` input gives us a string like
 * "2027-02-14T09:30" with no timezone attached. If we let the browser or the
 * server guess, the same string means different moments on different machines
 * (Vercel servers run in UTC; a laptop in Dhanbad runs in IST). Fixing the zone
 * in one place removes that ambiguity and also keeps server-rendered and
 * browser-rendered values identical, so React never complains about a
 * hydration mismatch.
 */

export const EVENT_TIME_ZONE = "Asia/Kolkata";
export const EVENT_TIME_ZONE_LABEL = "IST";
const IST_OFFSET = "+05:30";

const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: EVENT_TIME_ZONE,
});

/** "14 Feb 2027, 9:30 am IST" — for headings, cards and the public page. */
export function formatEventDateTime(date: Date): string {
  return `${dateTimeFormatter.format(date)} ${EVENT_TIME_ZONE_LABEL}`;
}

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeZone: EVENT_TIME_ZONE,
});

/** "14 Feb 2027" — for compact places like the certificate PDF. */
export function formatEventDate(date: Date): string {
  return dateFormatter.format(date);
}

const inputPartsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: EVENT_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Date -> "YYYY-MM-DDTHH:mm" in IST, the exact format a datetime-local input expects. */
export function toIstInputValue(date: Date): string {
  const parts = inputPartsFormatter.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? "";

  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

/**
 * "YYYY-MM-DDTHH:mm" entered in IST -> a real Date (an exact instant).
 * Returns null for anything malformed, including impossible dates like 31 Feb.
 */
export function parseIstInputValue(value: string): Date | null {
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) return null;

  const withSeconds = trimmed.length === 16 ? `${trimmed}:00` : trimmed;
  const date = new Date(`${withSeconds}${IST_OFFSET}`);
  if (Number.isNaN(date.getTime())) return null;

  // JS silently rolls "2027-02-31" over into March; a round-trip catches that.
  if (toIstInputValue(date) !== `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}`) {
    return null;
  }

  return date;
}
